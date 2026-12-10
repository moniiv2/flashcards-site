import type { PwaState } from '../types.ts';

let deferredPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<(state: PwaState) => void>();

function notify(): void {
  const state = getPwaState();
  listeners.forEach((fn) => fn(state));
}

export function getPwaState(): PwaState {
  return {
    canInstall: Boolean(deferredPrompt),
    isStandalone:
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.navigator?.standalone === true,
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
    swSupported: 'serviceWorker' in navigator
  };
}

export function subscribePwa(fn: (state: PwaState) => void): () => void {
  listeners.add(fn);
  fn(getPwaState());
  return () => {
    listeners.delete(fn);
  };
}

export async function promptInstall(): Promise<{ outcome: 'accepted' | 'dismissed' | 'unavailable'; platform?: string }> {
  if (!deferredPrompt) return { outcome: 'unavailable' };
  await deferredPrompt.prompt();
  const choice = await deferredPrompt.userChoice;
  deferredPrompt = null;
  notify();
  return choice;
}

export function initPwa(): void {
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
