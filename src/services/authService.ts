import type { FirebaseUser } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';
import type {
  AuthNotice,
  AuthSession,
  AuthUser,
  GoogleSignInResult,
  MappedAuthError,
  PublicConfig
} from '../types.ts';
import type { FirebaseClientBundle } from './firebase.ts';

const ALLOWED_REDIRECT_PAGES = new Set([
  'dashboard.html',
  'library.html',
  'upload.html',
  'flashcards.html',
  'quiz.html',
  'results.html',
  'settings.html',
  'index.html'
]);

const ONBOARDING_FALLBACK_KEY = 'flashlearn_onboarded_uids';

function devLog(message: string, details: Record<string, unknown> | null = null): void {
  if (typeof window === 'undefined') return;
  const host = window.location?.hostname || '';
  if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.run.app')) {
    if (details) console.debug(`[FlashLearn Auth] ${message}`, details);
    else console.debug(`[FlashLearn Auth] ${message}`);
  }
}

function getLocalOnboardingSet(): Set<string> {
  try {
    const raw = localStorage.getItem(ONBOARDING_FALLBACK_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function markLocalOnboarding(uid: string): void {
  if (!uid) return;
  try {
    const set = getLocalOnboardingSet();
    set.add(uid);
    localStorage.setItem(ONBOARDING_FALLBACK_KEY, JSON.stringify([...set]));
  } catch {
    // Ignore storage errors
  }
}

export function sanitizeRedirectUrl(target: string | null | undefined): string | null {
  if (!target || typeof target !== 'string') return null;
  const trimmed = target.trim();
  if (!trimmed || trimmed.startsWith('//') || trimmed.includes('\\')) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return null;

  try {
    const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    const parsed = new URL(trimmed.replace(/^\/+/, ''), `${base}/`);
    if (parsed.origin !== base) return null;
    const file = parsed.pathname.replace(/^\/+/, '');
    if (!ALLOWED_REDIRECT_PAGES.has(file)) return null;
    return `${file}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

export function getPostAuthDestination({
  user,
  isNewUser = false,
  redirectParam = null
}: {
  user?: { onboardingCompleted?: boolean } | null;
  isNewUser?: boolean;
  redirectParam?: string | null;
} = {}): string {
  if (isNewUser || user?.onboardingCompleted === false) {
    return 'upload.html?onboarding=1';
  }
  const safeRedirect = sanitizeRedirectUrl(redirectParam);
  if (safeRedirect && safeRedirect !== 'index.html') {
    return safeRedirect;
  }
  return 'dashboard.html';
}

export function isSafePictureUrl(url: unknown): url is string {
  return typeof url === 'string' && url.startsWith('https://');
}

export function mapAuthError(err: unknown): MappedAuthError {
  const errObj = err as { code?: string; type?: string; message?: string } | null;
  const code = errObj?.code || errObj?.type || 'AUTH_FAILED';
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  switch (code) {
    case 'POPUP_BLOCKED':
    case 'popup_failed_to_open':
    case 'auth/popup-blocked':
      return {
        code: 'POPUP_BLOCKED',
        title: 'Sign-in popup was blocked',
        message:
          'Your browser blocked the Google Sign-In popup window. Allow popups for this site and click "Sign in with Google" again.'
      };
    case 'POPUP_CLOSED':
    case 'popup_closed':
    case 'popup_closed_by_user':
    case 'auth/popup-closed-by-user':
      return {
        code: 'POPUP_CLOSED',
        title: 'Sign-in window closed',
        message:
          'You closed the Google authentication window before signing in. Click the button again whenever you are ready.'
      };
    case 'CANCELLED':
    case 'access_denied':
    case 'auth/cancelled-popup-request':
    case 'auth/user-cancelled':
      return {
        code: 'CANCELLED',
        title: 'Sign-in cancelled',
        message: 'Google sign-in was cancelled before completion.'
      };
    case 'UNAUTHORIZED_DOMAIN':
    case 'origin_mismatch':
    case 'auth/unauthorized-domain':
      return {
        code: 'UNAUTHORIZED_DOMAIN',
        title: 'Unauthorized domain',
        message: origin
          ? `Firebase Authentication rejected this domain (${origin}). Add ${new URL(origin).hostname} to Firebase Console → Authentication → Settings → Authorized domains.`
          : 'This domain is not listed under Firebase Authorized domains.'
      };
    case 'REDIRECT_URI_MISMATCH':
    case 'redirect_uri_mismatch':
    case 'auth/redirect-uri-mismatch':
      return {
        code: 'REDIRECT_URI_MISMATCH',
        title: 'OAuth redirect URI mismatch',
        message: origin
          ? `Google reported a redirect URI mismatch. Verify your Firebase authDomain callback and ${origin} are properly authorized.`
          : 'Google reported a redirect URI mismatch for this OAuth client.'
      };
    case 'INVALID_CLIENT_ID_FORMAT':
    case 'INVALID_GOOGLE_CLIENT_ID':
    case 'invalid_client':
    case 'auth/invalid-api-key':
    case 'auth/invalid-app-credential':
    case 'auth/invalid-oauth-client-id':
      return {
        code: 'INVALID_CLIENT_ID_FORMAT',
        title: 'Invalid Firebase / Google OAuth configuration',
        message:
          'The Firebase project or OAuth client configuration is invalid. Verify firebase-applet-config.json and your Google provider settings.'
      };
    case 'MISSING_CLIENT_ID':
    case 'MISSING_GOOGLE_CLIENT_ID':
    case 'auth/operation-not-allowed':
      return {
        code: 'MISSING_CLIENT_ID',
        title: 'Google Sign-In is not enabled',
        message:
          'Google Sign-In is not enabled or Firebase configuration is missing. Enable the Google provider in Firebase Authentication.'
      };
    case 'OFFLINE':
      return {
        code: 'OFFLINE',
        title: 'You appear to be offline',
        message: 'An active internet connection is required to sign in with Google.'
      };
    case 'NETWORK_ERROR':
    case 'auth/network-request-failed':
    case 'auth/too-many-requests':
      return {
        code: 'NETWORK_ERROR',
        title: 'Network error during authentication',
        message:
          errObj?.message ||
          'Could not reach Firebase Authentication. Please check your internet connection and try again.'
      };
    case 'ACCOUNT_CONFLICT':
    case 'auth/account-exists-with-different-credential':
    case 'auth/credential-already-in-use':
      return {
        code: 'ACCOUNT_CONFLICT',
        title: 'Account already exists',
        message:
          'An account already exists with this email under a different sign-in credential.'
      };
    case 'COOKIES_BLOCKED':
    case 'auth/web-storage-unsupported':
      return {
        code: 'COOKIES_BLOCKED',
        title: 'Browser storage or cookies blocked',
        message:
          'Browser storage or third-party cookies required for Firebase Authentication are blocked in this context. Enable storage/cookies or open in a standard tab.'
      };
    case 'EXPIRED_TOKEN':
    case 'SESSION_EXPIRED':
    case 'auth/user-token-expired':
    case 'auth/invalid-user-token':
    case 'auth/requires-recent-login':
      return {
        code: 'SESSION_EXPIRED',
        title: 'Session expired',
        message: 'Your Google authentication session has expired or is no longer valid. Please sign in again.'
      };
    case 'AUDIENCE_MISMATCH':
    case 'UNVERIFIED_EMAIL':
    case 'INVALID_GOOGLE_TOKEN':
      return {
        code,
        title: 'Google credential could not be verified',
        message: errObj?.message || 'Google token verification failed. Please try signing in again.'
      };
    default:
      return {
        code,
        title: 'Authentication error',
        message: errObj?.message || 'Unable to sign in with Google. Please try again.'
      };
  }
}

export function parseUrlAuthNotice(): AuthNotice | null {
  if (typeof window === 'undefined') return null;
  const search = new URLSearchParams(window.location.search);
  const hashRaw = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : window.location.hash;
  const hash = new URLSearchParams(hashRaw);

  const oauthError = search.get('error') || hash.get('error');
  if (oauthError) {
    const mapped = mapAuthError({
      code: oauthError,
      message: search.get('error_description') || hash.get('error_description') || undefined
    });
    return { type: oauthError === 'access_denied' ? 'warning' : 'error', ...mapped };
  }

  const reason = search.get('reason');
  if (reason === 'session_expired') {
    return {
      type: 'warning',
      code: 'SESSION_EXPIRED',
      title: 'Session expired',
      message: 'Your session expired or could not be verified. Please sign in with Google again.'
    };
  }
  if (reason === 'auth_required') {
    return {
      type: 'info',
      code: 'AUTH_REQUIRED',
      title: 'Sign in required',
      message: 'Sign in with your Google account to access your study workspace.'
    };
  }
  return null;
}

export async function getPublicConfig(): Promise<PublicConfig> {
  try {
    const res = await fetch('/api/config', { cache: 'no-store' });
    if (!res.ok) throw new Error('Config endpoint unavailable');
    return (await res.json()) as PublicConfig;
  } catch (err) {
    devLog('Config fetch failed', { message: err instanceof Error ? err.message : String(err) });
    return {
      googleClientId: '',
      googleAuthConfigured: false,
      firebaseConfigured: false,
      googleAuthReason: 'BACKEND_UNREACHABLE',
      geminiConfigured: false,
      geminiModel: 'gemini-4-hydrogen',
      backendOffline: true
    };
  }
}

type FirebaseModule = FirebaseClientBundle & {
  OperationType: typeof import('./firebase.ts').OperationType;
  buildFirestoreErrorInfo: typeof import('./firebase.ts').buildFirestoreErrorInfo;
};

async function getFirebaseModule(): Promise<FirebaseModule> {
  const clientMod = await import('./firebase.ts');
  const client = await clientMod.getFirebaseClient();
  return {
    ...client,
    OperationType: clientMod.OperationType,
    buildFirestoreErrorInfo: clientMod.buildFirestoreErrorInfo
  };
}

async function syncUserProfileInFirestore(
  fb: FirebaseModule,
  firebaseUser: FirebaseUser,
  isNewFromProvider = false
): Promise<{
  isNewUser: boolean;
  accountStatus: 'created' | 'existing';
  onboardingCompleted: boolean;
}> {
  const { db, auth, sdk, OperationType, buildFirestoreErrorInfo } = fb;
  const userPath = `users/${firebaseUser.uid}`;
  const userRef = sdk.doc(db, 'users', firebaseUser.uid);

  const fallbackOnboarded = getLocalOnboardingSet().has(firebaseUser.uid);
  const displayName = (firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Learner').slice(0, 120);
  const email = (firebaseUser.email || '').slice(0, 254);
  const photoURL = isSafePictureUrl(firebaseUser.photoURL) ? firebaseUser.photoURL.slice(0, 500) : '';

  try {
    const snap = await sdk.getDoc(userRef);
    if (!snap.exists()) {
      const payload: Record<string, unknown> = {
        uid: firebaseUser.uid,
        displayName,
        email,
        onboardingCompleted: false,
        createdAt: sdk.serverTimestamp(),
        updatedAt: sdk.serverTimestamp()
      };
      if (photoURL) payload.photoURL = photoURL;

      try {
        await sdk.setDoc(userRef, payload);
      } catch (writeErr) {
        const info = buildFirestoreErrorInfo(writeErr, OperationType.CREATE, userPath, auth);
        console.error('Firestore Error: ', JSON.stringify(info));
      }

      return {
        isNewUser: true,
        accountStatus: 'created',
        onboardingCompleted: fallbackOnboarded
      };
    }

    const data = snap.data() || {};
    try {
      const updatePayload: Record<string, unknown> = {
        displayName,
        updatedAt: sdk.serverTimestamp()
      };
      if (photoURL) updatePayload.photoURL = photoURL;
      await sdk.updateDoc(userRef, updatePayload);
    } catch (updateErr) {
      const info = buildFirestoreErrorInfo(updateErr, OperationType.UPDATE, userPath, auth);
      console.error('Firestore Error: ', JSON.stringify(info));
    }

    return {
      isNewUser: false,
      accountStatus: 'existing',
      onboardingCompleted: Boolean(data.onboardingCompleted) || fallbackOnboarded
    };
  } catch (readErr) {
    const info = buildFirestoreErrorInfo(readErr, OperationType.GET, userPath, auth);
    console.error('Firestore Error: ', JSON.stringify(info));

    const createdAt = firebaseUser.metadata?.creationTime;
    const lastSignInAt = firebaseUser.metadata?.lastSignInTime;
    const inferredNew =
      Boolean(isNewFromProvider) ||
      (Boolean(createdAt && lastSignInAt && createdAt === lastSignInAt) && !fallbackOnboarded);

    return {
      isNewUser: inferredNew,
      accountStatus: inferredNew ? 'created' : 'existing',
      onboardingCompleted: fallbackOnboarded || !inferredNew
    };
  }
}

async function readUserProfileStatus(
  fb: FirebaseModule,
  firebaseUser: FirebaseUser
): Promise<{ onboardingCompleted: boolean }> {
  const { db, auth, sdk, OperationType, buildFirestoreErrorInfo } = fb;
  const fallbackOnboarded = getLocalOnboardingSet().has(firebaseUser.uid);
  const userPath = `users/${firebaseUser.uid}`;

  try {
    const snap = await sdk.getDoc(sdk.doc(db, 'users', firebaseUser.uid));
    if (snap.exists()) {
      const data = snap.data() || {};
      return { onboardingCompleted: Boolean(data.onboardingCompleted) || fallbackOnboarded };
    }
    return { onboardingCompleted: fallbackOnboarded };
  } catch (err) {
    const info = buildFirestoreErrorInfo(err, OperationType.GET, userPath, auth);
    console.error('Firestore Error: ', JSON.stringify(info));
    return { onboardingCompleted: fallbackOnboarded || true };
  }
}

export async function getSession(): Promise<AuthSession> {
  if (typeof window === 'undefined') {
    return { mode: 'anonymous', authenticated: false, sessionExpired: false, user: null };
  }

  try {
    const fb = await getFirebaseModule();
    const firebaseUser = await new Promise<FirebaseUser | null>((resolve) => {
      const unsub = fb.sdk.onAuthStateChanged(
        fb.auth,
        (user) => {
          unsub();
          resolve(user || null);
        },
        () => {
          unsub();
          resolve(null);
        }
      );
    });

    if (!firebaseUser) {
      return { mode: 'anonymous', authenticated: false, sessionExpired: false, user: null };
    }

    const { onboardingCompleted } = await readUserProfileStatus(fb, firebaseUser);

    return {
      mode: 'firebase',
      authenticated: true,
      sessionExpired: false,
      user: {
        id: firebaseUser.uid,
        name: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Learner',
        email: firebaseUser.email || '',
        picture: isSafePictureUrl(firebaseUser.photoURL) ? firebaseUser.photoURL : '',
        provider: 'google',
        onboardingCompleted
      }
    };
  } catch (err) {
    const errObj = err as { code?: string; message?: string } | null;
    devLog('Firebase session check failed', { code: errObj?.code, message: errObj?.message });
    return { mode: 'anonymous', authenticated: false, sessionExpired: false, user: null };
  }
}

export async function signInWithGoogle(): Promise<GoogleSignInResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const err = new Error('Offline') as Error & { code: string };
    err.code = 'OFFLINE';
    throw err;
  }

  const fb = await getFirebaseModule();
  const result = await fb.sdk.signInWithPopup(fb.auth, fb.googleProvider);
  const additional = fb.sdk.getAdditionalUserInfo(result);
  const sync = await syncUserProfileInFirestore(fb, result.user, Boolean(additional?.isNewUser));

  const user: AuthUser = {
    id: result.user.uid,
    name: result.user.displayName || result.user.email?.split('@')[0] || 'Learner',
    email: result.user.email || '',
    picture: isSafePictureUrl(result.user.photoURL) ? result.user.photoURL : '',
    provider: 'google',
    onboardingCompleted: sync.onboardingCompleted
  };

  devLog('Firebase Google Sign-In succeeded', {
    isNewUser: sync.isNewUser,
    accountStatus: sync.accountStatus
  });

  return {
    user,
    isNewUser: sync.isNewUser,
    accountStatus: sync.accountStatus
  };
}

export async function completeOnboarding(): Promise<{ ok: boolean } | null> {
  if (typeof window === 'undefined') return null;
  try {
    const fb = await getFirebaseModule();
    const currentUser = fb.auth.currentUser;
    if (!currentUser) return null;

    markLocalOnboarding(currentUser.uid);
    const userPath = `users/${currentUser.uid}`;
    const userRef = fb.sdk.doc(fb.db, 'users', currentUser.uid);

    try {
      const snap = await fb.sdk.getDoc(userRef);
      if (snap.exists()) {
        if (snap.data()?.onboardingCompleted === true) {
          return { ok: true };
        }
        await fb.sdk.updateDoc(userRef, {
          onboardingCompleted: true,
          updatedAt: fb.sdk.serverTimestamp()
        });
      } else {
        const displayName = (
          currentUser.displayName ||
          currentUser.email?.split('@')[0] ||
          'Learner'
        ).slice(0, 120);
        const email = (currentUser.email || '').slice(0, 254);
        const photoURL = isSafePictureUrl(currentUser.photoURL)
          ? currentUser.photoURL.slice(0, 500)
          : '';
        const payload: Record<string, unknown> = {
          uid: currentUser.uid,
          displayName,
          email,
          onboardingCompleted: false,
          createdAt: fb.sdk.serverTimestamp(),
          updatedAt: fb.sdk.serverTimestamp()
        };
        if (photoURL) payload.photoURL = photoURL;

        await fb.sdk.setDoc(userRef, payload);
        await fb.sdk.updateDoc(userRef, {
          onboardingCompleted: true,
          updatedAt: fb.sdk.serverTimestamp()
        });
      }
    } catch (err) {
      const errObj = err as { code?: string } | null;
      const opType = errObj?.code === 'not-found' ? fb.OperationType.CREATE : fb.OperationType.UPDATE;
      const info = fb.buildFirestoreErrorInfo(err, opType, userPath, fb.auth);
      console.error('Firestore Error: ', JSON.stringify(info));
    }
    return { ok: true };
  } catch {
    return null;
  }
}

export async function signOut(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const fb = await getFirebaseModule();
    await fb.sdk.firebaseSignOut(fb.auth);
    devLog('Signed out of Firebase Auth');
  } catch (err) {
    const errObj = err as { code?: string } | null;
    devLog('Sign out error', { code: errObj?.code });
  }
}

export interface MountGoogleAuthOptions {
  text?: 'signin_with' | 'continue_with';
  onLoading?: (loading: boolean) => void;
  onSuccess?: (result: GoogleSignInResult) => void;
  onCancel?: (message: string) => void;
  onError?: (err: MappedAuthError) => void;
  onUnconfigured?: (config: PublicConfig) => void;
}

export async function mountGoogleAuthButton(
  container: HTMLElement | null,
  {
    text = 'continue_with',
    onLoading = () => {},
    onSuccess = () => {},
    onCancel = () => {},
    onError = () => {},
    onUnconfigured = () => {}
  }: MountGoogleAuthOptions = {}
): Promise<{ configured: boolean }> {
  if (!container) return { configured: false };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    onError(mapAuthError({ code: 'OFFLINE' }));
    return { configured: false };
  }

  const config = await getPublicConfig();
  if (config.backendOffline) {
    onError(
      mapAuthError({
        code: 'NETWORK_ERROR',
        message: 'Backend server is unreachable. Start the server ("npm start") to continue.'
      })
    );
    return { configured: false };
  }

  if (!config.firebaseConfigured) {
    onUnconfigured(config);
    return { configured: false };
  }

  // Pre-warm Firebase SDK so click handler invokes signInWithPopup immediately inside the user gesture
  getFirebaseModule().catch((err) => {
    const errObj = err as { code?: string; message?: string } | null;
    devLog('Firebase pre-warm warning', { code: errObj?.code, message: errObj?.message });
  });

  const label = text === 'signin_with' ? 'Sign in with Google' : 'Continue with Google';

  container.innerHTML = '';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn--lg js-firebase-google-btn';
  btn.style.cssText =
    'background: #ffffff; color: #16161A; border: var(--border-width) solid var(--brand-ink); box-shadow: var(--shadow-sm); display: inline-flex; align-items: center; gap: 0.75rem; font-weight: 700; min-width: 230px; justify-content: center;';
  btn.innerHTML = `
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true" style="flex-shrink: 0">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"></path>
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"></path>
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"></path>
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"></path>
    </svg>
    <span>${label}</span>
  `;

  btn.addEventListener('click', async () => {
    btn.disabled = true;
    onLoading(true);
    try {
      const result = await signInWithGoogle();
      onSuccess(result);
    } catch (err) {
      const mapped = mapAuthError(err);
      const errObj = err as { code?: string } | null;
      devLog('Firebase Google Sign-In error', { code: mapped.code, rawCode: errObj?.code });
      if (mapped.code === 'POPUP_CLOSED' || mapped.code === 'CANCELLED') {
        onCancel(mapped.message);
      } else {
        onError(mapped);
      }
    } finally {
      btn.disabled = false;
      onLoading(false);
    }
  });

  container.appendChild(btn);
  return { configured: true };
}
