import { hydrateIcons, icon } from '../../icons.js';
import { getSession, mountGoogleAuthButton, enableLocalGuestMode } from '../services/authService.js';
import { initPwa, subscribePwa, promptInstall } from '../services/pwaService.js';
import { escapeHtml, showToast } from '../ui/states.js';

hydrateIcons();
initPwa();

const authSlot = document.querySelector('.js-landing-auth');
const navCta = document.querySelector('.js-nav-cta');
const installBtn = document.querySelector('.js-landing-install');

subscribePwa((state) => {
  if (installBtn) {
    installBtn.style.display = state.canInstall ? 'inline-flex' : 'none';
  }
});

installBtn?.addEventListener('click', async () => {
  const res = await promptInstall();
  if (res.outcome === 'accepted') {
    showToast('FlashLearn installed to your device!', 'success');
  }
});

const session = await getSession();

if (session.authenticated && session.user) {
  navCta.href = 'dashboard.html';
  navCta.innerHTML = `${icon('arrow-right')}<span>Open Dashboard</span>`;
  authSlot.innerHTML = `
    <div class="stack-sm">
      <div class="badge badge--success" style="width: fit-content">
        ${icon('circle-check')}
        <span>Signed in as ${escapeHtml(session.user.name)}</span>
      </div>
      <div class="row-wrap">
        <a href="dashboard.html" class="btn btn--primary btn--lg">
          <span>Go to Dashboard</span>
          ${icon('arrow-right')}
        </a>
        <a href="upload.html" class="btn btn--lg">
          ${icon('upload')}
          <span>Upload a PDF</span>
        </a>
      </div>
    </div>
  `;
} else {
  const gisBox = document.createElement('div');
  gisBox.className = 'stack-sm';
  authSlot.appendChild(gisBox);

  const gsiTarget = document.createElement('div');
  const statusEl = document.createElement('div');
  const actionsRow = document.createElement('div');
  actionsRow.className = 'row-wrap';

  gisBox.appendChild(gsiTarget);
  gisBox.appendChild(actionsRow);
  gisBox.appendChild(statusEl);

  const localBtn = document.createElement('button');
  localBtn.type = 'button';
  localBtn.className = 'btn';
  localBtn.innerHTML = `${icon('play')}<span>Continue in Local Study Mode</span>`;
  localBtn.addEventListener('click', () => {
    enableLocalGuestMode();
    window.location.href = 'dashboard.html';
  });

  const authPageLink = document.createElement('a');
  authPageLink.href = 'auth.html';
  authPageLink.className = 'btn btn--primary';
  authPageLink.innerHTML = `${icon('user')}<span>Sign in with Google</span>`;

  mountGoogleAuthButton(gsiTarget, {
    text: 'continue_with',
    onLoading(loading) {
      if (loading) {
        statusEl.innerHTML = `<span class="badge badge--lavender">Verifying Google session...</span>`;
      }
    },
    onSuccess(user) {
      showToast(`Welcome, ${user.name}!`, 'success');
      window.location.href = 'dashboard.html';
    },
    onCancel(msg) {
      statusEl.innerHTML = `<span class="field-hint">${escapeHtml(msg)}</span>`;
    },
    onError(err) {
      actionsRow.appendChild(authPageLink);
      actionsRow.appendChild(localBtn);
      statusEl.innerHTML = `<span class="field-hint">${escapeHtml(err.message)}</span>`;
    },
    onUnconfigured() {
      gsiTarget.innerHTML = '';
      actionsRow.appendChild(authPageLink);
      actionsRow.appendChild(localBtn);
      statusEl.innerHTML = `<span class="field-hint">Google OAuth client ID not yet set — open the Sign-In page for setup details or start in Local Study Mode.</span>`;
    }
  });
}
