import { icon } from '../../icons.js';
import { mountAppShell } from '../ui/appShell.js';
import { getPublicConfig, signOut } from '../services/authService.js';
import {
  exportWorkspaceData,
  importWorkspaceData,
  clearWorkspaceData
} from '../services/storageService.js';
import { getPwaState, promptInstall } from '../services/pwaService.js';
import { escapeHtml, showToast } from '../ui/states.js';

const { main, session } = await mountAppShell({
  activeNav: 'settings',
  pageTitle: 'Profile & Settings'
});

const config = await getPublicConfig();
const pwa = getPwaState();

const user = session.user;
const isGoogle = session.mode === 'google';

main.innerHTML = `
  <div class="bento-grid">
    <!-- Profile & Auth Card -->
    <section class="card bento-span-6">
      <div class="card-header">
        <div>
          <span class="card-eyebrow">Identity &amp; Session</span>
          <h3>Google Account Profile</h3>
        </div>
        <span class="badge ${isGoogle ? 'badge--success' : 'badge--warning'}">
          ${isGoogle ? 'Verified Google OAuth' : session.mode === 'local-guest' ? 'Local Guest Mode' : 'Not Signed In'}
        </span>
      </div>

      ${
        isGoogle && user
          ? `
        <div class="row-wrap">
          ${
            user.picture
              ? `<img src="${escapeHtml(user.picture)}" alt="${escapeHtml(user.name)}" style="width: 56px; height: 56px; border-radius: 50%; border: 2px solid var(--brand-ink)" />`
              : `<span class="user-avatar" style="width: 56px; height: 56px">${escapeHtml(user.name.slice(0, 2).toUpperCase())}</span>`
          }
          <div>
            <h3>${escapeHtml(user.name)}</h3>
            <div class="muted">${escapeHtml(user.email)}</div>
          </div>
        </div>
        <div class="row-wrap" style="margin-top: auto">
          <button type="button" class="btn btn--danger js-signout">
            ${icon('right-from-bracket')}
            <span>Sign out of Google</span>
          </button>
        </div>`
          : `
        <p class="muted">
          You are currently using local browser storage without a verified Google account. Sign in with Google OAuth to attach an authenticated session.
        </p>
        <div class="row-wrap" style="margin-top: auto">
          <a href="auth.html" class="btn btn--primary">
            ${icon('user')}
            <span>Sign in with Google</span>
          </a>
        </div>`
      }
    </section>

    <!-- Backend & Gemini Status -->
    <section class="card bento-span-6">
      <div class="card-header">
        <div>
          <span class="card-eyebrow">Server Integration</span>
          <h3>AI &amp; Auth Configuration</h3>
        </div>
        <span class="badge ${config.backendOffline ? 'badge--danger' : 'badge--success'}">
          ${config.backendOffline ? 'Server Offline' : 'Proxy Connected'}
        </span>
      </div>

      <div class="stack-sm">
        <div class="row-between">
          <span>Gemini API Key (server-side)</span>
          <span class="badge ${config.geminiConfigured ? 'badge--success' : 'badge--warning'}">
            ${config.geminiConfigured ? `Ready (${escapeHtml(config.geminiModel)})` : 'Not Configured'}
          </span>
        </div>
        <div class="row-between">
          <span>Google OAuth Client ID</span>
          <span class="badge ${config.googleAuthConfigured ? 'badge--success' : 'badge--warning'}">
            ${config.googleAuthConfigured ? 'Configured' : 'Not Configured'}
          </span>
        </div>
      </div>

      <p class="field-hint" style="margin-top: auto">
        API keys are read exclusively from server environment variables (<code>GEMINI_API_KEY</code>, <code>GOOGLE_CLIENT_ID</code>) and are never exposed in browser source code.
      </p>
    </section>

    <!-- PWA & Offline Card -->
    <section class="card card--lavender bento-span-6">
      <div class="card-header">
        <div>
          <span class="card-eyebrow">Progressive Web App</span>
          <h3>Offline &amp; Installability</h3>
        </div>
        <span class="badge ${pwa.isOnline ? 'badge--success' : 'badge--warning'}">
          ${pwa.isOnline ? 'Online' : 'Offline'}
        </span>
      </div>

      <p class="muted">
        Cached application pages, flashcards, and quiz decks stored in this browser remain accessible offline. Gemini AI generation and Google OAuth require an active internet connection.
      </p>

      <div class="row-wrap" style="margin-top: auto">
        ${
          pwa.isStandalone
            ? `<span class="badge badge--success">${icon('circle-check')}<span>Running as Installed App</span></span>`
            : pwa.canInstall
            ? `<button type="button" class="btn btn--primary js-settings-install">${icon('download')}<span>Install FlashLearn App</span></button>`
            : `<span class="field-hint">Use your browser's "Install App" / "Add to Home Screen" menu if prompted.</span>`
        }
      </div>
    </section>

    <!-- Data Management -->
    <section class="card bento-span-6">
      <div class="card-header">
        <div>
          <span class="card-eyebrow">Browser Storage</span>
          <h3>Backup &amp; Reset</h3>
        </div>
        ${icon('database')}
      </div>

      <p class="muted">
        Export your flashcard decks, quiz history, and session logs to JSON, or reset local browser storage.
      </p>

      <div class="row-wrap" style="margin-top: auto">
        <button type="button" class="btn js-export-btn">
          ${icon('download')}
          <span>Export Backup</span>
        </button>

        <label class="btn btn--lavender" style="cursor: pointer">
          ${icon('upload')}
          <span>Import Backup</span>
          <input type="file" accept="application/json,.json" class="sr-only js-import-input" />
        </label>

        <button type="button" class="btn btn--danger js-clear-btn">
          ${icon('trash')}
          <span>Clear Local Data</span>
        </button>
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
  showToast('Workspace backup exported', 'success');
});

main.querySelector('.js-import-input')?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    importWorkspaceData(JSON.parse(text));
    showToast('Backup imported successfully!', 'success');
  } catch (err) {
    showToast(err.message || 'Invalid backup JSON file', 'error');
  }
  e.target.value = '';
});

main.querySelector('.js-clear-btn')?.addEventListener('click', async () => {
  const confirmed = window.confirm(
    'This will permanently delete all locally stored PDFs, flashcard decks, and quiz history from this browser. Continue?'
  );
  if (!confirmed) return;
  await clearWorkspaceData();
  showToast('Local workspace cleared');
  setTimeout(() => window.location.reload(), 500);
});
