import { icon } from '../../icons.ts';
import { mountAppShell } from '../ui/appShell.ts';
import { getPublicConfig, signOut, isSafePictureUrl } from '../services/authService.ts';
import {
  exportWorkspaceData,
  importWorkspaceData,
  clearWorkspaceData
} from '../services/storageService.ts';
import { getPwaState, promptInstall } from '../services/pwaService.ts';
import { escapeHtml, openConfirmDialog, showToast } from '../ui/states.ts';

async function init(): Promise<void> {
  const { main, session, redirected } = await mountAppShell({
    activeNav: 'settings',
    pageTitle: 'Settings'
  });
  if (redirected || !main) return;

  const config = await getPublicConfig();
  const pwa = getPwaState();
  const user = session.user;

  main.innerHTML = `
    <div class="bento-grid">
      <section class="card bento-span-6">
        <h3>Google Account</h3>
        ${
          session.authenticated && user
            ? `
          <div class="row-wrap">
            ${
              isSafePictureUrl(user.picture)
                ? `<img src="${escapeHtml(user.picture)}" alt="${escapeHtml(user.name)}" referrerPolicy="no-referrer" style="width: 48px; height: 48px; border-radius: 50%; border: 1px solid var(--border-color)" />`
                : `<span class="user-avatar" style="width: 48px; height: 48px">${escapeHtml(user.name.slice(0, 2).toUpperCase())}</span>`
            }
            <div>
              <div style="font-weight: 700">${escapeHtml(user.name)}</div>
              <div class="muted" style="font-size: 0.9rem">${escapeHtml(user.email)}</div>
            </div>
          </div>
          <div class="row-wrap" style="margin-top: auto">
            <button type="button" class="btn btn--danger js-signout">
              ${icon('right-from-bracket')}
              <span>Sign out</span>
            </button>
          </div>`
            : `
          <p class="muted">Sign in with your Google account to access your workspace.</p>
          <div class="row-wrap" style="margin-top: auto">
            <a href="auth.html" class="btn btn--primary">${icon('user')}<span>Sign in with Google</span></a>
          </div>`
        }
      </section>

      <section class="card bento-span-6">
        <h3>Local Data &amp; Backups</h3>
        <p class="muted" style="font-size: 0.92rem">
          Export your decks and quiz history to a JSON file, or restore from a previous backup.
        </p>
        <div class="row-wrap" style="margin-top: auto">
          <button type="button" class="btn js-export-btn">
            ${icon('download')}
            <span>Export</span>
          </button>

          <label class="btn" style="cursor: pointer">
            ${icon('upload')}
            <span>Import</span>
            <input type="file" accept="application/json,.json" class="sr-only js-import-input" />
          </label>

          <button type="button" class="btn btn--danger js-clear-btn">
            ${icon('trash')}
            <span>Clear Data</span>
          </button>
        </div>
      </section>

      <section class="card bento-span-12">
        <div class="row-between">
          <div>
            <h3>App &amp; Connection</h3>
            <div class="meta-line" style="margin-top: 0.25rem">
              <span>${pwa.isOnline ? 'Online' : 'Offline'}</span>
              <span aria-hidden="true">·</span>
              <span>Gemini AI: ${config.geminiConfigured ? 'Ready' : 'Not configured'}</span>
              <span aria-hidden="true">·</span>
              <span>Google Auth: ${config.firebaseConfigured || config.googleAuthConfigured ? 'Configured' : 'Not configured'}</span>
            </div>
          </div>
          ${
            !pwa.isStandalone && pwa.canInstall
              ? `<button type="button" class="btn btn--primary btn--sm js-settings-install">${icon('download')}<span>Install App</span></button>`
              : ''
          }
        </div>
      </section>
    </div>
  `;

  main.querySelector('.js-signout')?.addEventListener('click', async () => {
    await signOut();
    window.location.href = 'auth.html';
  });

  main.querySelector('.js-settings-install')?.addEventListener('click', async () => {
    const res = await promptInstall();
    if (res.outcome === 'accepted') showToast('App installed!', 'success');
  });

  main.querySelector('.js-export-btn')?.addEventListener('click', async () => {
    const data = await exportWorkspaceData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `flashlearn-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Backup exported', 'success');
  });

  main.querySelector<HTMLInputElement>('.js-import-input')?.addEventListener('change', async (e) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      importWorkspaceData(JSON.parse(text));
      showToast('Backup imported!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Invalid backup file', 'error');
    }
    input.value = '';
  });

  main.querySelector('.js-clear-btn')?.addEventListener('click', async () => {
    const confirmed = await openConfirmDialog({
      title: 'Clear all local data?',
      message: 'This permanently deletes all PDFs, flashcard decks, and quiz history stored in this browser.',
      confirmLabel: 'Clear Everything',
      danger: true
    });
    if (!confirmed) return;
    await clearWorkspaceData();
    showToast('Local data cleared');
    setTimeout(() => window.location.reload(), 450);
  });
}

await init();
