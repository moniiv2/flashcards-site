import { icon } from '../../icons.js';
import { getSession, signOut } from '../services/authService.js';
import { initPwa, subscribePwa, promptInstall } from '../services/pwaService.js';
import { escapeHtml, showToast } from './states.js';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', href: 'dashboard.html', icon: 'house' },
  { id: 'library', label: 'Document Library', href: 'library.html', icon: 'file-pdf' },
  { id: 'upload', label: 'Upload PDF', href: 'upload.html', icon: 'upload' },
  { id: 'flashcards', label: 'Flashcards', href: 'flashcards.html', icon: 'layer-group' },
  { id: 'quiz', label: 'Quizzes', href: 'quiz.html', icon: 'clipboard-check' },
  { id: 'settings', label: 'Profile & Settings', href: 'settings.html', icon: 'gear' }
];

const MOBILE_TABS = [
  { id: 'dashboard', label: 'Home', href: 'dashboard.html', icon: 'house' },
  { id: 'library', label: 'Library', href: 'library.html', icon: 'file-pdf' },
  { id: 'upload', label: 'Upload', href: 'upload.html', icon: 'upload' },
  { id: 'flashcards', label: 'Study', href: 'flashcards.html', icon: 'layer-group' }
];

export async function mountAppShell({
  activeNav,
  pageTitle,
  topbarActionHtml = ''
}) {
  initPwa();
  const root = document.getElementById('app');
  if (!root) return { session: { authenticated: false, user: null } };

  const session = await getSession();
  const user = session.user;
  const initials = user?.name ? user.name.trim().slice(0, 2).toUpperCase() : 'FL';

  const userChipHtml = user
    ? `
      <a href="settings.html" class="user-chip" title="Account & Settings">
        ${
          user.picture
            ? `<img src="${escapeHtml(user.picture)}" alt="${escapeHtml(user.name)}" class="user-avatar" />`
            : `<span class="user-avatar">${escapeHtml(initials)}</span>`
        }
        <div class="user-meta">
          <div class="user-name">${escapeHtml(user.name)}</div>
          <div class="user-status">${session.mode === 'google' ? 'Google Account' : 'Local Browser Mode'}</div>
        </div>
      </a>
    `
    : `
      <a href="auth.html" class="btn btn--primary" style="width: 100%">
        ${icon('user')}
        <span>Sign in with Google</span>
      </a>
    `;

  root.innerHTML = `
    <div class="app-shell">
      <div class="sidebar-overlay js-sidebar-overlay"></div>
      <aside class="app-sidebar js-sidebar" aria-label="Main navigation">
        <a href="index.html" class="brand-lockup">
          <img src="pwa-icons/icon-192.png" alt="FlashLearn AI logo" class="brand-mark" />
          <div>
            <div class="brand-title">FlashLearn</div>
            <div class="brand-sub">AI Study Studio</div>
          </div>
        </a>

        <nav class="sidebar-nav">
          ${NAV_ITEMS.map(
            (item) => `
              <a
                href="${item.href}"
                class="nav-item ${activeNav === item.id ? 'is-active' : ''}"
                ${activeNav === item.id ? 'aria-current="page"' : ''}
              >
                ${icon(item.icon)}
                <span>${item.label}</span>
              </a>
            `
          ).join('')}
        </nav>

        <div class="sidebar-footer">
          <button type="button" class="btn btn--lavender btn--sm js-install-btn" style="display: none; width: 100%">
            ${icon('download')}
            <span>Install App</span>
          </button>
          ${userChipHtml}
          ${
            user
              ? `<button type="button" class="btn btn--ghost btn--sm js-shell-signout" style="width: 100%; justify-content: flex-start">
                  ${icon('right-from-bracket')}
                  <span>${session.mode === 'google' ? 'Sign out' : 'Exit Guest Mode'}</span>
                </button>`
              : ''
          }
        </div>
      </aside>

      <div class="app-workspace">
        <header class="app-topbar">
          <div class="topbar-left">
            <button
              type="button"
              class="btn btn--icon btn--sm mobile-menu-btn js-menu-toggle"
              aria-label="Open navigation menu"
            >
              ${icon('bars')}
            </button>
            <span class="topbar-title">${escapeHtml(pageTitle)}</span>
          </div>

          <div class="topbar-actions">
            ${topbarActionHtml}
            <a href="upload.html" class="btn btn--primary btn--sm hide-sm">
              ${icon('upload')}
              <span>Upload PDF</span>
            </a>
          </div>
        </header>

        <div class="offline-banner js-offline-banner" style="display: none" role="status">
          ${icon('wifi')}
          <span>You are offline. Saved decks and cached materials are available, while Gemini AI &amp; Google Sign-In require internet.</span>
        </div>

        <main class="app-main js-app-main"></main>
      </div>

      <nav class="mobile-bottom-nav" aria-label="Quick navigation">
        ${MOBILE_TABS.map(
          (tab) => `
            <a href="${tab.href}" class="mobile-nav-link ${activeNav === tab.id ? 'is-active' : ''}">
              ${icon(tab.icon)}
              <span>${tab.label}</span>
            </a>
          `
        ).join('')}
      </nav>
    </div>
  `;

  const sidebar = root.querySelector('.js-sidebar');
  const overlay = root.querySelector('.js-sidebar-overlay');
  const toggleBtn = root.querySelector('.js-menu-toggle');

  const closeSidebar = () => {
    sidebar.classList.remove('is-open');
    overlay.classList.remove('is-open');
  };

  toggleBtn?.addEventListener('click', () => {
    sidebar.classList.toggle('is-open');
    overlay.classList.toggle('is-open');
  });
  overlay?.addEventListener('click', closeSidebar);

  const installBtn = root.querySelector('.js-install-btn');
  const offlineBanner = root.querySelector('.js-offline-banner');

  subscribePwa((state) => {
    if (installBtn) {
      installBtn.style.display = state.canInstall ? 'inline-flex' : 'none';
    }
    if (offlineBanner) {
      offlineBanner.style.display = state.isOnline ? 'none' : 'flex';
    }
  });

  installBtn?.addEventListener('click', async () => {
    const res = await promptInstall();
    if (res.outcome === 'accepted') {
      showToast('FlashLearn AI installed!', 'success');
    }
  });

  root.querySelector('.js-shell-signout')?.addEventListener('click', async () => {
    await signOut();
    window.location.href = 'auth.html';
  });

  return {
    main: root.querySelector('.js-app-main'),
    session
  };
}
