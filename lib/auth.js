import crypto from 'node:crypto';

const COOKIE_NAME = 'fl_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

// Ephemeral fallback secret for local development only if SESSION_SECRET is unset
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSecret() {
  return process.env.SESSION_SECRET || EPHEMERAL_SECRET;
}

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input) {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function signSessionToken(user) {
  const payload = {
    sub: user.id,
    name: user.name,
    email: user.email,
    picture: user.picture || '',
    provider: 'google',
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

export function verifySessionToken(token) {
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
    const payload = JSON.parse(base64UrlDecode(encoded));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader = '') {
  const cookies = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

export function getSessionFromRequest(req) {
  const cookies = parseCookies(req.headers?.cookie || '');
  const token = cookies[COOKIE_NAME];
  const payload = verifySessionToken(token);
  if (!payload) {
    return { authenticated: false, user: null };
  }
  return {
    authenticated: true,
    user: {
      id: payload.sub,
      name: payload.name,
      email: payload.email,
      picture: payload.picture,
      provider: 'google'
    }
  };
}

export function makeSessionCookie(token) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${secure}`;
}

export function makeClearSessionCookie() {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export async function verifyGoogleCredential(credential, options = {}) {
  const clientId = options.clientId || process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    const err = new Error('GOOGLE_CLIENT_ID is not configured on the server.');
    err.code = 'MISSING_GOOGLE_CLIENT_ID';
    err.status = 503;
    throw err;
  }

  if (!credential || typeof credential !== 'string') {
    const err = new Error('Missing Google credential token.');
    err.code = 'INVALID_REQUEST';
    err.status = 400;
    throw err;
  }

  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const verifyUrl = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`;
  const res = await fetchImpl(verifyUrl);
  if (!res.ok) {
    const err = new Error('Google rejected or could not verify the ID token.');
    err.code = 'INVALID_GOOGLE_TOKEN';
    err.status = 401;
    throw err;
  }

  const info = await res.json();
  if (info.aud !== clientId) {
    const err = new Error('Token audience does not match GOOGLE_CLIENT_ID.');
    err.code = 'AUDIENCE_MISMATCH';
    err.status = 401;
    throw err;
  }

  if (info.email_verified !== 'true' && info.email_verified !== true) {
    const err = new Error('Google account email is not verified.');
    err.code = 'UNVERIFIED_EMAIL';
    err.status = 403;
    throw err;
  }

  const now = Math.floor(Date.now() / 1000);
  if (info.exp && Number(info.exp) < now) {
    const err = new Error('Google credential has expired.');
    err.code = 'EXPIRED_TOKEN';
    err.status = 401;
    throw err;
  }

  return {
    id: info.sub,
    email: info.email,
    name: info.name || info.email.split('@')[0],
    picture: info.picture || ''
  };
}
