import { icon, type IconName } from '../../icons.ts';
import type { AuthSession } from '../types.ts';
import { getSession, signOut, isSafePictureUrl } from '../services/authService.ts';
import { initPwa, subscribePwa, promptInstall } from '../services/pwaService.ts';
import { escapeHtml, showToast } from './states.ts';

interface NavItem {
  id: string;
  label: string;
  href: string;
  icon: IconName;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', href: 'dashboard.html', icon: 'house' },
  { id: 'upload', label: 'Upload PDF', href: 'upload.html', icon: 'upload' },
  { id: 'flashcards', label: 'Flashcards', href: 'flashcards.html', icon: 'layer-group' },
  { id: 'quiz', label: 'Quizzes', href: 'quiz.html', icon: 'clipboard-check' },
  { id: 'library', label: 'Library', href: 'library.html', icon: 'file-pdf' }
];

const MOBILE_TABS: NavItem[] = [
  { id: 'dashboard', label: 'Home', href: 'dashboard.html', icon: 'house' },
  { id: 'upload', label: 'Upload', href: 'upload.html', icon: 'upload' },
  { id: 'flashcards', label: 'Cards', href: 'flashcards.html', icon: 'layer-group' },
  { id: 'quiz', label: 'Quiz', href: 'quiz.html', icon: 'clipboard-check' }
];

export interface AppShellResult {
  main: HTMLElement | null;
  session: AuthSession;
  redirected: boolean;
}

export async function mountAppShell({
  activeNav,
  pageTitle,
  topbarActionHtml = '',
  requireAuth = true
}: {
  activeNav: string;
  pageTitle: string;
  topbarActionHtml?: string;
  requireAuth?: boolean;
}): Promise<AppShellResult> {
  initPwa();
  const root = document.getElementById('app');
  if (!root) {
    return {
      main: null,
      session: { authenticated: false, sessionExpired: false, user: null },
      redirected: false
    };
  }

  const session = await getSession();

  if (requireAuth && (!session.authenticated || !session.user)) {
    const file = window.location.pathname.split('/').pop() || 'dashboard.html';
    const currentTarget = `${file}${window.location.search || ''}`;
    const reason = session.sessionExpired ? 'session_expired' : 'auth_required';
    window.location.replace(`auth.html?reason=${reason}&redirect=${encodeURIComponent(currentTarget)}`);
    return { main: null, session, redirected: true };
  }

  const user = session.user;
  const initials = user?.name ? user.name.trim().slice(0, 2).toUpperCase() : 'FL';

  const userChipHtml = user
    ? `
      <a href="settings.html" class="user-chip" title="Profile & Settings">
        ${
          isSafePictureUrl(user.picture)
            ? `<img src="${escapeHtml(user.picture)}" alt="${escapeHtml(user.name)}" class="user-avatar" referrerPolicy="no-referrer" />`
            : `<span class="user-avatar">${escapeHtml(initials)}</span>`
        }
        <div class="user-meta">
          <div class="user-name">${escapeHtml(user.name)}</div>
          <div class="user-status">Settings</div>
        </div>
      </a>
    `
    : `
      <a href="auth.html" class="btn btn--primary" style="width: 100%">
        ${icon('user')}
        <span>Sign in with Google</span>
      </a>
    `;

  const defaultTopAction =
    activeNav === 'upload'
      ? ''
      : `<a href="upload.html" class="btn btn--primary btn--sm hide-sm">${icon('upload')}<span>Upload PDF</span></a>`;

  root.innerHTML = `
    <div class="app-shell">
      <div class="sidebar-overlay js-sidebar-overlay"></div>
      <aside class="app-sidebar js-sidebar" aria-label="Main navigation">
        <a href="dashboard.html" class="brand-lockup">
          <img src="pwa-icons/icon-192.png" alt="FlashLearn logo" class="brand-mark" />
          <span class="brand-title">FlashLearn</span>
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
                  <span>Sign out</span>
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
            ${topbarActionHtml || defaultTopAction}
          </div>
        </header>

        <div class="offline-banner js-offline-banner" style="display: none" role="status">
          ${icon('wifi')}
          <span>You are offline. Saved decks remain available; Gemini AI and Sign-In require internet.</span>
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

  const sidebar = root.querySelector<HTMLElement>('.js-sidebar');
  const overlay = root.querySelector<HTMLElement>('.js-sidebar-overlay');
  const toggleBtn = root.querySelector<HTMLButtonElement>('.js-menu-toggle');

  const closeSidebar = () => {
    sidebar?.classList.remove('is-open');
    overlay?.classList.remove('is-open');
  };

  toggleBtn?.addEventListener('click', () => {
    sidebar?.classList.toggle('is-open');
    overlay?.classList.toggle('is-open');
  });
  overlay?.addEventListener('click', closeSidebar);

  const installBtn = root.querySelector<HTMLButtonElement>('.js-install-btn');
  const offlineBanner = root.querySelector<HTMLElement>('.js-offline-banner');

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
      showToast('FlashLearn installed!', 'success');
    }
  });

  root.querySelector<HTMLButtonElement>('.js-shell-signout')?.addEventListener('click', async () => {
    await signOut();
    window.location.href = 'auth.html';
  });

  return {
    main: root.querySelector<HTMLElement>('.js-app-main'),
    session,
    redirected: false
  };
}
