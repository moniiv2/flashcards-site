import { hydrateIcons, icon } from '../../icons.ts';
import {
  getSession,
  mountGoogleAuthButton,
  getPostAuthDestination,
  mapAuthError
} from '../services/authService.ts';
import { initPwa, subscribePwa, promptInstall } from '../services/pwaService.ts';
import { escapeHtml, showToast } from '../ui/states.ts';

hydrateIcons();
initPwa();

const authSlot = document.querySelector<HTMLElement>('.js-landing-auth');
const navCta = document.querySelector<HTMLAnchorElement>('.js-nav-cta');
const installBtn = document.querySelector<HTMLButtonElement>('.js-landing-install');

subscribePwa((state) => {
  if (installBtn) {
    installBtn.style.display = state.canInstall ? 'inline-flex' : 'none';
  }
});

installBtn?.addEventListener('click', async () => {
  const res = await promptInstall();
  if (res.outcome === 'accepted') {
    showToast('FlashLearn installed!', 'success');
  }
});

const session = await getSession();

if (session.authenticated && session.user && authSlot) {
  const dest = getPostAuthDestination({ user: session.user, isNewUser: false });
  const ctaLabel = session.user.onboardingCompleted === false ? 'Continue Onboarding' : 'Open Dashboard';

  if (navCta) {
    navCta.href = dest;
    navCta.innerHTML = `${icon('arrow-right')}<span>Dashboard</span>`;
  }
  authSlot.innerHTML = `
    <div class="stack-sm">
      <div class="meta-line">
        <span>Signed in as ${escapeHtml(session.user.name)}</span>
      </div>
      <div class="row-wrap">
        <a href="${escapeHtml(dest)}" class="btn btn--primary btn--lg">
          <span>${escapeHtml(ctaLabel)}</span>
          ${icon('arrow-right')}
        </a>
        <a href="flashcards.html" class="btn btn--lg">
          ${icon('layer-group')}
          <span>Flashcards</span>
        </a>
      </div>
    </div>
  `;
} else if (authSlot) {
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

  const authPageLink = document.createElement('a');
  authPageLink.href = 'auth.html';
  authPageLink.className = 'btn btn--primary';
  authPageLink.innerHTML = `${icon('user')}<span>Sign in with Google</span>`;

  mountGoogleAuthButton(gsiTarget, {
    text: 'continue_with',
    onLoading(loading) {
      if (loading) {
        statusEl.innerHTML = `<span class="field-hint">Signing in with Google...</span>`;
      }
    },
    onSuccess({ user, isNewUser }) {
      showToast(isNewUser ? `Welcome, ${user.name}!` : `Welcome back, ${user.name}!`, 'success');
      window.location.href = getPostAuthDestination({ user, isNewUser });
    },
    onCancel(msg) {
      statusEl.innerHTML = `<span class="field-hint">${escapeHtml(msg)}</span>`;
    },
    onError(err) {
      const mapped = mapAuthError(err);
      if (!actionsRow.contains(authPageLink)) {
        actionsRow.appendChild(authPageLink);
      }
      statusEl.innerHTML = `<span class="field-hint">${escapeHtml(mapped.message)}</span>`;
    },
    onUnconfigured(config) {
      gsiTarget.innerHTML = '';
      if (!actionsRow.contains(authPageLink)) {
        actionsRow.appendChild(authPageLink);
      }
      const mapped = mapAuthError({ code: config.googleAuthReason || 'MISSING_CLIENT_ID' });
      statusEl.innerHTML = `<span class="field-hint">${escapeHtml(mapped.message)}</span>`;
    }
  });
}
