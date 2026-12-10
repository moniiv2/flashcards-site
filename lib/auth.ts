import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ApiRequest,
  AuthSession,
  AuthUser,
  GoogleSignInResult,
  SessionPayload,
  StoredAuthUser
} from '../src/types.ts';

const COOKIE_NAME = 'fl_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const USER_STORE_PATH = process.env.AUTH_STORE_PATH || '/tmp/flashlearn-users.json';

// Ephemeral fallback secret for local development only if SESSION_SECRET is unset
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

const globalAuthStore = globalThis as typeof globalThis & {
  __flashlearnUsers?: Map<string, StoredAuthUser>;
};

export interface AuthError extends Error {
  code: string;
  status: number;
}

function createAuthError(code: string, message: string, status: number, cause?: unknown): AuthError {
  const err = new Error(message) as AuthError;
  err.code = code;
  err.status = status;
  if (cause !== undefined) {
    err.cause = cause;
  }
  return err;
}

function getSecret(): string {
  return process.env.SESSION_SECRET || EPHEMERAL_SECRET;
}

function getUserMap(): Map<string, StoredAuthUser> {
  if (!globalAuthStore.__flashlearnUsers) {
    const map = new Map<string, StoredAuthUser>();
    try {
      if (fs.existsSync(USER_STORE_PATH)) {
        const raw = JSON.parse(fs.readFileSync(USER_STORE_PATH, 'utf8'));
        if (Array.isArray(raw)) {
          for (const entry of raw) {
            if (entry && typeof entry === 'object' && 'id' in entry && typeof entry.id === 'string') {
              map.set(entry.id, entry as StoredAuthUser);
            }
          }
        }
      }
    } catch {
      // Ignore corrupt/unreadable ephemeral user store
    }
    globalAuthStore.__flashlearnUsers = map;
  }
  return globalAuthStore.__flashlearnUsers;
}

function persistUserMap(map: Map<string, StoredAuthUser>): void {
  try {
    fs.mkdirSync(path.dirname(USER_STORE_PATH), { recursive: true });
    fs.writeFileSync(USER_STORE_PATH, JSON.stringify([...map.values()]), 'utf8');
  } catch {
    // Non-fatal on read-only or restricted environments
  }
}

export function _resetUserStoreForTests(): void {
  globalAuthStore.__flashlearnUsers = new Map();
  try {
    if (fs.existsSync(USER_STORE_PATH)) {
      fs.unlinkSync(USER_STORE_PATH);
    }
  } catch {
    // Ignore
  }
}

function maskEmail(email = ''): string {
  const [local, domain] = String(email).split('@');
  if (!domain) return '***';
  return `${local.slice(0, 2)}***@${domain}`;
}

export function logAuthEvent(event: string, meta: Record<string, unknown> = {}): void {
  if (process.env.NODE_ENV === 'test') return;
  const safeMeta: Record<string, unknown> = { ...meta };
  if (typeof safeMeta.email === 'string') safeMeta.email = maskEmail(safeMeta.email);
  delete safeMeta.credential;
  delete safeMeta.token;
  delete safeMeta.id_token;
  delete safeMeta.secret;
  console.info(`[Auth] ${event}`, Object.keys(safeMeta).length ? JSON.stringify(safeMeta) : '');
}

export function isValidGoogleClientId(clientId: unknown): boolean {
  if (typeof clientId !== 'string') return false;
  const trimmed = clientId.trim();
  return /^[0-9]+-[a-z0-9._-]+\.apps\.googleusercontent\.com$/i.test(trimmed);
}

export function isSecureContext(req?: Pick<ApiRequest, 'headers' | 'socket'>): boolean {
  const xfProto = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (xfProto === 'https') return true;
  if (xfProto === 'http') return false;
  const socketWithTls = req?.socket as { encrypted?: boolean } | undefined;
  if (socketWithTls?.encrypted) return true;
  if ((process.env.APP_URL || '').startsWith('https://')) return true;
  return process.env.NODE_ENV === 'production';
}

export function validateRequestOrigin(
  req?: Pick<ApiRequest, 'headers'>
): { ok: true } | { ok: false; reason: string } {
  const originHeader = req?.headers?.origin;
  const secFetchSite = String(req?.headers?.['sec-fetch-site'] || '').toLowerCase();

  if (secFetchSite === 'cross-site') {
    return { ok: false, reason: 'CROSS_SITE_BLOCKED' };
  }

  if (!originHeader || typeof originHeader !== 'string') {
    return { ok: true };
  }

  let parsedOrigin: string;
  try {
    parsedOrigin = new URL(originHeader).origin;
  } catch {
    return { ok: false, reason: 'INVALID_ORIGIN' };
  }

  const allowedOrigins = new Set<string>();
  const xfHost = String(req?.headers?.['x-forwarded-host'] || '').split(',')[0].trim();
  const host = String(req?.headers?.host || '').trim();

  if (xfHost) {
    allowedOrigins.add(`https://${xfHost}`);
    allowedOrigins.add(`http://${xfHost}`);
  }
  if (host) {
    allowedOrigins.add(`https://${host}`);
    allowedOrigins.add(`http://${host}`);
  }
  if (process.env.APP_URL) {
    try {
      allowedOrigins.add(new URL(process.env.APP_URL).origin);
    } catch {
      // Ignore invalid APP_URL
    }
  }

  if (allowedOrigins.size > 0 && !allowedOrigins.has(parsedOrigin)) {
    return { ok: false, reason: 'ORIGIN_MISMATCH' };
  }

  return { ok: true };
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export interface GoogleProfileInput {
  id: string;
  name: string;
  email: string;
  picture?: string;
}

export function upsertGoogleUser(profile: GoogleProfileInput): GoogleSignInResult {
  const users = getUserMap();
  const normalizedEmail = String(profile.email || '').trim().toLowerCase();
  const existingBySub = users.get(profile.id);

  if (!existingBySub && normalizedEmail) {
    for (const candidate of users.values()) {
      if (String(candidate.email || '').trim().toLowerCase() === normalizedEmail && candidate.id !== profile.id) {
        throw createAuthError(
          'ACCOUNT_CONFLICT',
          'An account with this email already exists under a different Google identity.',
          409
        );
      }
    }
  }

  const now = new Date().toISOString();
  if (existingBySub) {
    const updated: StoredAuthUser = {
      ...existingBySub,
      name: profile.name || existingBySub.name,
      email: profile.email || existingBySub.email,
      picture: profile.picture || existingBySub.picture || '',
      lastLoginAt: now
    };
    users.set(updated.id, updated);
    persistUserMap(users);
    return {
      user: {
        id: updated.id,
        name: updated.name,
        email: updated.email,
        picture: updated.picture,
        provider: 'google',
        onboardingCompleted: Boolean(updated.onboardingCompleted)
      },
      isNewUser: false,
      accountStatus: 'existing'
    };
  }

  const created: StoredAuthUser = {
    id: profile.id,
    name: profile.name,
    email: profile.email,
    picture: profile.picture || '',
    provider: 'google',
    onboardingCompleted: false,
    createdAt: now,
    lastLoginAt: now
  };
  users.set(created.id, created);
  persistUserMap(users);

  return {
    user: {
      id: created.id,
      name: created.name,
      email: created.email,
      picture: created.picture,
      provider: 'google',
      onboardingCompleted: false
    },
    isNewUser: true,
    accountStatus: 'created'
  };
}

export function markUserOnboardingComplete(userId: string): AuthUser | null {
  if (!userId) return null;
  const users = getUserMap();
  const existing = users.get(userId);
  if (!existing) return null;
  const updated: StoredAuthUser = {
    ...existing,
    onboardingCompleted: true,
    updatedAt: new Date().toISOString()
  };
  users.set(userId, updated);
  persistUserMap(users);
  return {
    id: updated.id,
    name: updated.name,
    email: updated.email,
    picture: updated.picture || '',
    provider: 'google',
    onboardingCompleted: true
  };
}

export function signSessionToken(user: {
  id: string;
  name: string;
  email: string;
  picture?: string;
  onboardingCompleted?: boolean;
}): string {
  const payload: SessionPayload = {
    sub: user.id,
    name: user.name,
    email: user.email,
    picture: user.picture || '',
    provider: 'google',
    onboardingCompleted: Boolean(user.onboardingCompleted),
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', getSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(base64UrlDecode(encoded)) as SessionPayload;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader = ''): Record<string, string> {
  const cookies: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

export function getSessionFromRequest(req: Pick<ApiRequest, 'headers'>): AuthSession {
  const cookies = parseCookies(typeof req.headers?.cookie === 'string' ? req.headers.cookie : '');
  const token = cookies[COOKIE_NAME];
  if (!token) {
    return { authenticated: false, user: null, sessionExpired: false };
  }
  const payload = verifySessionToken(token);
  if (!payload) {
    return { authenticated: false, user: null, sessionExpired: true };
  }

  const users = getUserMap();
  const stored = users.get(payload.sub);
  const onboardingCompleted = stored
    ? Boolean(stored.onboardingCompleted)
    : Boolean(payload.onboardingCompleted);

  return {
    authenticated: true,
    sessionExpired: false,
    user: {
      id: payload.sub,
      name: stored?.name || payload.name,
      email: stored?.email || payload.email,
      picture: stored?.picture || payload.picture || '',
      provider: 'google',
      onboardingCompleted
    }
  };
}

export function makeSessionCookie(
  token: string,
  req?: Pick<ApiRequest, 'headers' | 'socket'>
): string {
  const encoded = encodeURIComponent(token);
  if (isSecureContext(req)) {
    return `${COOKIE_NAME}=${encoded}; Path=/; HttpOnly; SameSite=None; Secure; Partitioned; Max-Age=${SESSION_TTL_SECONDS}`;
  }
  return `${COOKIE_NAME}=${encoded}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}`;
}

export function makeClearSessionCookie(req?: Pick<ApiRequest, 'headers' | 'socket'>): string {
  if (isSecureContext(req)) {
    return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=None; Secure; Partitioned; Max-Age=0`;
  }
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

interface TokenInfoResponse {
  aud?: string;
  iss?: string;
  sub?: string;
  email?: string;
  email_verified?: string | boolean;
  name?: string;
  picture?: string;
  exp?: string | number;
}

export interface VerifyGoogleOptions {
  clientId?: string;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<{ ok: boolean; json: () => Promise<TokenInfoResponse> }>;
}

export async function verifyGoogleCredential(
  credential: unknown,
  options: VerifyGoogleOptions = {}
): Promise<GoogleProfileInput> {
  const clientId = (options.clientId ?? process.env.GOOGLE_CLIENT_ID ?? '').trim();
  if (!clientId) {
    throw createAuthError('MISSING_GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_ID is not configured on the server.', 503);
  }

  if (!options.fetchImpl && !isValidGoogleClientId(clientId)) {
    throw createAuthError(
      'INVALID_GOOGLE_CLIENT_ID',
      'GOOGLE_CLIENT_ID is invalid. Expected a Google OAuth 2.0 Web Client ID ending in .apps.googleusercontent.com.',
      503
    );
  }

  if (!credential || typeof credential !== 'string') {
    throw createAuthError('INVALID_REQUEST', 'Missing Google credential token.', 400);
  }

  const fetchImpl =
    options.fetchImpl ||
    ((url: string, init?: RequestInit) =>
      globalThis.fetch(url, init) as Promise<{ ok: boolean; json: () => Promise<TokenInfoResponse> }>);
  const verifyUrl = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`;

  let res: { ok: boolean; json: () => Promise<TokenInfoResponse> };
  try {
    res = await fetchImpl(verifyUrl, {
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined
    });
  } catch (networkErr) {
    throw createAuthError(
      'NETWORK_ERROR',
      'Network error while verifying Google sign-in token. Please try again.',
      502,
      networkErr
    );
  }

  if (!res.ok) {
    throw createAuthError('INVALID_GOOGLE_TOKEN', 'Google rejected or could not verify the ID token.', 401);
  }

  let info: TokenInfoResponse;
  try {
    info = await res.json();
  } catch {
    throw createAuthError(
      'INVALID_GOOGLE_TOKEN',
      'Received an unreadable response from Google token verification.',
      502
    );
  }

  if (info.aud !== clientId) {
    throw createAuthError('AUDIENCE_MISMATCH', 'Token audience does not match GOOGLE_CLIENT_ID.', 401);
  }

  if (info.iss && info.iss !== 'https://accounts.google.com' && info.iss !== 'accounts.google.com') {
    throw createAuthError('INVALID_GOOGLE_TOKEN', 'Google token issuer is invalid.', 401);
  }

  if (info.email_verified !== 'true' && info.email_verified !== true) {
    throw createAuthError('UNVERIFIED_EMAIL', 'Google account email is not verified.', 403);
  }

  const now = Math.floor(Date.now() / 1000);
  if (info.exp && Number(info.exp) < now) {
    throw createAuthError('EXPIRED_TOKEN', 'Google credential has expired.', 401);
  }

  if (!info.sub || !info.email) {
    throw createAuthError('INVALID_GOOGLE_TOKEN', 'Google token is missing required user profile fields.', 401);
  }

  return {
    id: info.sub,
    email: info.email,
    name: info.name || info.email.split('@')[0],
    picture: typeof info.picture === 'string' && info.picture.startsWith('https://') ? info.picture : ''
  };
}
