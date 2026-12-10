import { hydrateIcons, icon, type IconName } from '../../icons.ts';
import type { AuthNotice } from '../types.ts';
import {
  getSession,
  mountGoogleAuthButton,
  signOut,
  parseUrlAuthNotice,
  getPostAuthDestination,
  sanitizeRedirectUrl,
  isSafePictureUrl,
  mapAuthError
} from '../services/authService.ts';
import { initPwa } from '../services/pwaService.ts';
import { escapeHtml, showToast } from '../ui/states.ts';

hydrateIcons();
initPwa();

const stateBox = document.querySelector<HTMLElement>('.js-auth-state');
const gsiSlot = document.querySelector<HTMLElement>('.js-gsi-slot');
const gsiSection = document.querySelector<HTMLElement>('.js-gsi-section');
const signedInPanel = document.querySelector<HTMLElement>('.js-signed-in-panel');

const params = new URLSearchParams(window.location.search);
const redirectParam = params.get('redirect');

function setStatus(type: AuthNotice['type'] | '', title: string, message: string): void {
  if (!stateBox) return;
  if (!title && !message) {
    stateBox.innerHTML = '';
    return;
  }
  const cls =
    type === 'success'
      ? 'alert--success'
      : type === 'error'
      ? 'alert--danger'
      : type === 'warning'
      ? 'alert--warning'
      : 'alert--info';
  const ic: IconName =
    type === 'success'
      ? 'circle-check'
      : type === 'error'
      ? 'circle-xmark'
      : type === 'warning'
      ? 'triangle-exclamation'
      : 'circle-info';

  stateBox.innerHTML = `
    <div class="alert ${cls}" role="status">
      ${icon(ic)}
      <div>
        <strong>${escapeHtml(title)}</strong>
        <div>${escapeHtml(message)}</div>
      </div>
    </div>
  `;
}

const urlNotice = parseUrlAuthNotice();
if (urlNotice) {
  setStatus(urlNotice.type, urlNotice.title, urlNotice.message);
}

function renderGoogleSignIn(): void {
  if (!gsiSlot) return;
  mountGoogleAuthButton(gsiSlot, {
    text: 'continue_with',
    onLoading(loading) {
      if (loading) {
        setStatus('info', 'Authenticating...', 'Verifying your Google credential securely with the server.');
      }
    },
    onSuccess({ user, isNewUser }) {
      const destination = getPostAuthDestination({ user, isNewUser, redirectParam });
      const headline = isNewUser ? 'Account created with Google!' : 'Welcome back!';
      const detail = isNewUser
        ? `Welcome, ${user.name}. Redirecting you to onboarding...`
        : `Signed in as ${user.name}. Redirecting...`;

      setStatus('success', headline, detail);
      showToast(isNewUser ? `Account created — welcome, ${user.name}!` : `Signed in as ${user.name}`, 'success');
      setTimeout(() => {
        window.location.href = destination;
      }, 450);
    },
    onCancel(msg) {
      setStatus('warning', 'Sign-in cancelled', msg);
    },
    onError(err) {
      const mapped = mapAuthError(err);
      setStatus('error', mapped.title, mapped.message);
    },
    onUnconfigured(config) {
      const mapped = mapAuthError({ code: config.googleAuthReason || 'MISSING_CLIENT_ID' });
      const origin = window.location.origin;

      gsiSlot.innerHTML = `
        <div class="alert alert--warning stack-sm">
          <div class="row-wrap" style="align-items: flex-start">
            ${icon('triangle-exclamation')}
            <div class="stack-sm" style="gap: 0.35rem">
              <strong>${escapeHtml(mapped.title)}</strong>
              <div>${escapeHtml(mapped.message)}</div>
              <div class="field-hint">
                Required Authorized JavaScript Origin for this workspace:
                <code>${escapeHtml(origin)}</code>
              </div>
              <div>
                <button type="button" class="btn btn--sm js-retry-auth-config">
                  ${icon('rotate')}
                  <span>Retry Configuration Check</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      `;

      gsiSlot.querySelector('.js-retry-auth-config')?.addEventListener('click', () => {
        setStatus('', '', '');
        gsiSlot.innerHTML = '<div class="field-hint">Checking server OAuth configuration...</div>';
        renderGoogleSignIn();
      });
    }
  });
}

const session = await getSession();

if (session.authenticated && session.user) {
  const safeRedirect = sanitizeRedirectUrl(redirectParam);
  if (safeRedirect && session.user.onboardingCompleted !== false) {
    window.location.replace(safeRedirect);
  } else if (signedInPanel) {
    const dest = getPostAuthDestination({ user: session.user, isNewUser: false, redirectParam });
    const ctaLabel = session.user.onboardingCompleted === false ? 'Continue Onboarding' : 'Continue to Dashboard';

    if (gsiSection) gsiSection.style.display = 'none';
    signedInPanel.style.display = 'flex';
    signedInPanel.innerHTML = `
      <div class="row-wrap">
        ${
          isSafePictureUrl(session.user.picture)
            ? `<img src="${escapeHtml(session.user.picture)}" alt="${escapeHtml(session.user.name)}" referrerPolicy="no-referrer" style="width: 48px; height: 48px; border-radius: 50%; border: 1px solid var(--border-color)" />`
            : `<span class="user-avatar" style="width: 48px; height: 48px">${escapeHtml(session.user.name.slice(0, 2).toUpperCase())}</span>`
        }
        <div>
          <h3>${escapeHtml(session.user.name)}</h3>
          <p class="muted" style="font-size: 0.9rem">${escapeHtml(session.user.email)}</p>
        </div>
      </div>

      <div class="row-wrap" style="margin-top: 0.5rem">
        <a href="${escapeHtml(dest)}" class="btn btn--primary">
          <span>${escapeHtml(ctaLabel)}</span>
          ${icon('arrow-right')}
        </a>
        <button type="button" class="btn btn--danger js-logout-btn">
          ${icon('right-from-bracket')}
          <span>Sign out</span>
        </button>
      </div>
    `;

    signedInPanel.querySelector('.js-logout-btn')?.addEventListener('click', async () => {
      await signOut();
      window.location.href = 'auth.html';
    });
  }
} else {
  renderGoogleSignIn();
}
