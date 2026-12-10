import { getPrefs, updatePrefs } from './storageService.js';

let cachedConfig = null;
let gisLoadPromise = null;

export async function getPublicConfig() {
  if (cachedConfig) return cachedConfig;
  try {
    const res = await fetch('/api/config', { cache: 'no-store' });
    if (!res.ok) throw new Error('Config endpoint unavailable');
    cachedConfig = await res.json();
    return cachedConfig;
  } catch {
    return {
      googleClientId: '',
      googleAuthConfigured: false,
      geminiConfigured: false,
      geminiModel: 'gemini-2.5-flash',
      backendOffline: true
    };
  }
}

export async function getSession() {
  try {
    const res = await fetch('/api/auth/session', {
      credentials: 'same-origin',
      cache: 'no-store'
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.authenticated && data?.user) {
        return {
          mode: 'google',
          authenticated: true,
          user: data.user
        };
      }
    }
  } catch {
    // Backend unreachable or offline
  }

  const prefs = getPrefs();
  if (prefs.guestWorkspace) {
    return {
      mode: 'local-guest',
      authenticated: false,
      user: {
        name: 'Local Study Mode',
        email: 'Browser storage only (not synced)',
        picture: '',
        provider: 'local'
      }
    };
  }

  return {
    mode: 'anonymous',
    authenticated: false,
    user: null
  };
}

export function enableLocalGuestMode() {
  updatePrefs({ guestWorkspace: true });
}

export async function signOut() {
  updatePrefs({ guestWorkspace: false });
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin'
    });
  } catch {
    // Ignore if offline
  }
  if (window.google?.accounts?.id) {
    window.google.accounts.id.disableAutoSelect();
  }
}

function loadGisScript() {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Identity Services')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Could not load Google Identity Services. Check your internet connection.'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

async function exchangeGoogleCredential(credential) {
  const res = await fetch('/api/auth/google', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.authenticated) {
    const err = new Error(data.error || 'Google sign-in verification failed.');
    err.code = data.code || 'AUTH_FAILED';
    throw err;
  }
  updatePrefs({ guestWorkspace: false });
  return data.user;
}

/**
 * Mounts an official Google Identity Services Sign-In / Sign-Up button.
 * Handles loading, success, cancellation, configuration-missing, and error states.
 */
export async function mountGoogleAuthButton(
  container,
  {
    text = 'continue_with',
    onLoading = () => {},
    onSuccess = () => {},
    onCancel = () => {},
    onError = () => {},
    onUnconfigured = () => {}
  } = {}
) {
  const config = await getPublicConfig();

  if (config.backendOffline) {
    onError(new Error('Backend server is unreachable. Start the app with "npm start" for Google OAuth verification.'));
    return { configured: false };
  }

  if (!config.googleAuthConfigured || !config.googleClientId) {
    onUnconfigured(config);
    return { configured: false };
  }

  try {
    await loadGisScript();
  } catch (err) {
    onError(err);
    return { configured: true };
  }

  window.google.accounts.id.initialize({
    client_id: config.googleClientId,
    callback: async (response) => {
      if (!response?.credential) {
        onCancel('Google sign-in was cancelled before completion.');
        return;
      }
      onLoading(true);
      try {
        const user = await exchangeGoogleCredential(response.credential);
        onSuccess(user);
      } catch (err) {
        onError(err);
      } finally {
        onLoading(false);
      }
    },
    cancel_on_tap_outside: true
  });

  container.innerHTML = '';
  const width = Math.min(340, Math.max(240, container.clientWidth || 300));
  window.google.accounts.id.renderButton(container, {
    type: 'standard',
    theme: 'outline',
    size: 'large',
    text,
    shape: 'rectangular',
    width
  });

  return { configured: true };
}
