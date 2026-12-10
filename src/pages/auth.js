import { hydrateIcons, icon } from '../../icons.js';
import {
  getSession,
  mountGoogleAuthButton,
  enableLocalGuestMode,
  signOut
} from '../services/authService.js';
import { initPwa } from '../services/pwaService.js';
import { escapeHtml, showToast } from '../ui/states.js';

hydrateIcons();
initPwa();

const stateBox = document.querySelector('.js-auth-state');
const gsiSlot = document.querySelector('.js-gsi-slot');
const gsiSection = document.querySelector('.js-gsi-section');
const guestBtn = document.querySelector('.js-guest-btn');
const signedInPanel = document.querySelector('.js-signed-in-panel');

function setStatus(type, title, message) {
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
  const ic =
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

const session = await getSession();

if (session.authenticated && session.user) {
  gsiSection.style.display = 'none';
  signedInPanel.style.display = 'flex';
  signedInPanel.innerHTML = `
    <div class="row-wrap">
      ${
        session.user.picture
          ? `<img src="${escapeHtml(session.user.picture)}" alt="${escapeHtml(session.user.name)}" style="width: 52px; height: 52px; border-radius: 50%; border: 2px solid var(--brand-ink)" />`
          : `<span class="user-avatar" style="width: 52px; height: 52px">${escapeHtml(session.user.name.slice(0, 2).toUpperCase())}</span>`
      }
      <div>
        <h3>${escapeHtml(session.user.name)}</h3>
        <p class="muted">${escapeHtml(session.user.email)}</p>
        <span class="badge badge--success" style="margin-top: 0.25rem">Verified Google Session</span>
      </div>
    </div>

    <div class="row-wrap" style="margin-top: 0.5rem">
      <a href="dashboard.html" class="btn btn--primary">
        <span>Continue to Dashboard</span>
        ${icon('arrow-right')}
      </a>
      <button type="button" class="btn btn--danger js-logout-btn">
        ${icon('right-from-bracket')}
        <span>Sign out</span>
      </button>
    </div>
  `;

  signedInPanel.querySelector('.js-logout-btn').addEventListener('click', async () => {
    await signOut();
    window.location.reload();
  });
} else {
  mountGoogleAuthButton(gsiSlot, {
    text: 'signin_with',
    onLoading(loading) {
      if (loading) {
        setStatus('info', 'Authenticating...', 'Verifying your Google credential securely with the server.');
      }
    },
    onSuccess(user) {
      setStatus('success', 'Signed in!', `Welcome, ${user.name}. Redirecting to your dashboard...`);
      showToast(`Signed in as ${user.name}`, 'success');
      setTimeout(() => {
        window.location.href = 'dashboard.html';
      }, 650);
    },
    onCancel(msg) {
      setStatus('warning', 'Sign-in cancelled', msg);
    },
    onError(err) {
      setStatus('error', 'Authentication error', err.message || 'Unable to sign in with Google.');
    },
    onUnconfigured() {
      gsiSlot.innerHTML = `
        <div class="alert alert--warning">
          ${icon('triangle-exclamation')}
          <div>
            <strong>Google OAuth Client ID Not Configured</strong>
            <div>
              To enable live Google Sign-In &amp; Sign-Up, set <code>GOOGLE_CLIENT_ID</code> in your server <code>.env</code> file
              (see <code>README.md</code>). FlashLearn never fakes Google authentication on the client.
            </div>
          </div>
        </div>
      `;
    }
  });
}

guestBtn?.addEventListener('click', () => {
  enableLocalGuestMode();
  window.location.href = 'dashboard.html';
});
