import { icon } from '../../icons.js';

export function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  } catch {
    return '';
  }
}

export function showToast(message, variant = 'default', duration = 3000) {
  let container = document.querySelector('.toast-container');
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container';
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  const iconName =
    variant === 'success'
      ? 'circle-check'
      : variant === 'error'
      ? 'circle-xmark'
      : variant === 'warning'
      ? 'triangle-exclamation'
      : 'circle-info';

  toast.className = `toast${variant !== 'default' ? ` toast--${variant}` : ''}`;
  toast.innerHTML = `${icon(iconName)}<span>${escapeHtml(message)}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, duration);
}

export function renderEmptyState({
  iconName = 'layer-group',
  title,
  description,
  actionHtml = ''
}) {
  return `
    <div class="state-panel">
      <div class="state-panel__icon">${icon(iconName)}</div>
      <h3>${escapeHtml(title)}</h3>
      <p class="muted" style="max-width: 46ch">${escapeHtml(description)}</p>
      ${actionHtml ? `<div class="row-wrap" style="margin-top: 0.35rem">${actionHtml}</div>` : ''}
    </div>
  `;
}

export function renderLoadingState({ title = 'Loading...', description = '' } = {}) {
  return `
    <div class="state-panel" role="status" aria-live="polite">
      <div class="spinner" aria-hidden="true"></div>
      <h3>${escapeHtml(title)}</h3>
      ${description ? `<p class="muted">${escapeHtml(description)}</p>` : ''}
    </div>
  `;
}

export function renderErrorState({
  title = 'Something went wrong',
  description,
  actionHtml = ''
}) {
  return `
    <div class="state-panel state-panel--error" role="alert">
      <div class="state-panel__icon">${icon('triangle-exclamation')}</div>
      <h3>${escapeHtml(title)}</h3>
      <p class="muted" style="max-width: 50ch">${escapeHtml(description)}</p>
      ${actionHtml ? `<div class="row-wrap" style="margin-top: 0.35rem">${actionHtml}</div>` : ''}
    </div>
  `;
}
