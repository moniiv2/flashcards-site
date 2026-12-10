let deferredPrompt = null;
const listeners = new Set();

function notify() {
  listeners.forEach((fn) => fn(getPwaState()));
}

export function getPwaState() {
  return {
    canInstall: Boolean(deferredPrompt),
    isStandalone:
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.navigator?.standalone === true,
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    swSupported: 'serviceWorker' in navigator
  };
}

export function subscribePwa(fn) {
  listeners.add(fn);
  fn(getPwaState());
  return () => listeners.delete(fn);
}

export async function promptInstall() {
  if (!deferredPrompt) return { outcome: 'unavailable' };
  deferredPrompt.prompt();
  const choice = await deferredPrompt.userChoice;
  deferredPrompt = null;
  notify();
  return choice;
}

export function initPwa() {
  if (typeof window === 'undefined') return;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    notify();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    notify();
  });

  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // Registration may fail on non-HTTPS origins other than localhost
      });
    });
  }
}
