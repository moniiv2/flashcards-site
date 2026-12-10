import { icon, type IconName } from '../../icons.ts';

export function escapeHtml(str: unknown = ''): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatDate(iso?: string): string {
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

export type ToastVariant = 'default' | 'success' | 'error' | 'warning';

export function showToast(
  message: string,
  variant: ToastVariant = 'default',
  duration = 3000
): void {
  let container = document.querySelector<HTMLElement>('.toast-container');
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container';
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  const iconName: IconName =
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
}: {
  iconName?: IconName;
  title: string;
  description: string;
  actionHtml?: string;
}): string {
  return `
    <div class="state-panel">
      <div class="state-panel__icon">${icon(iconName)}</div>
      <h3>${escapeHtml(title)}</h3>
      <p class="muted" style="max-width: 46ch">${escapeHtml(description)}</p>
      ${actionHtml ? `<div class="row-wrap" style="margin-top: 0.35rem">${actionHtml}</div>` : ''}
    </div>
  `;
}

export function renderLoadingState({
  title = 'Loading...',
  description = ''
}: {
  title?: string;
  description?: string;
} = {}): string {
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
}: {
  title?: string;
  description: string;
  actionHtml?: string;
}): string {
  return `
    <div class="state-panel state-panel--error" role="alert">
      <div class="state-panel__icon">${icon('triangle-exclamation')}</div>
      <h3>${escapeHtml(title)}</h3>
      <p class="muted" style="max-width: 50ch">${escapeHtml(description)}</p>
      ${actionHtml ? `<div class="row-wrap" style="margin-top: 0.35rem">${actionHtml}</div>` : ''}
    </div>
  `;
}

export function openConfirmDialog({
  title = 'Confirm action',
  message = '',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false
}: {
  title?: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
} = {}): Promise<boolean> {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.innerHTML = `
      <div class="modal-card" style="max-width: 440px">
        <div class="modal-head">
          <h3>${escapeHtml(title)}</h3>
          <button type="button" class="btn btn--sm btn--icon btn--ghost js-dlg-cancel" aria-label="Close">
            ${icon('xmark')}
          </button>
        </div>
        <div class="modal-body stack-md">
          <p class="muted">${escapeHtml(message)}</p>
          <div class="row-between" style="justify-content: flex-end">
            <button type="button" class="btn js-dlg-cancel">${escapeHtml(cancelLabel)}</button>
            <button type="button" class="btn ${danger ? 'btn--danger' : 'btn--primary'} js-dlg-ok">
              ${escapeHtml(confirmLabel)}
            </button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(false);
    };
    const close = (val: boolean) => {
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
      resolve(val);
    };

    document.addEventListener('keydown', onKey);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close(false);
    });
    backdrop.querySelectorAll('.js-dlg-cancel').forEach((b) =>
      b.addEventListener('click', () => close(false))
    );
    const okBtn = backdrop.querySelector<HTMLButtonElement>('.js-dlg-ok');
    okBtn?.addEventListener('click', () => close(true));
    okBtn?.focus();
  });
}

export function openCreateDeckDialog({
  title = 'New Flashcard Deck',
  submitLabel = 'Create Deck'
}: {
  title?: string;
  submitLabel?: string;
} = {}): Promise<{ title: string; description: string } | null> {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.innerHTML = `
      <div class="modal-card" style="max-width: 460px">
        <div class="modal-head">
          <h3>${escapeHtml(title)}</h3>
          <button type="button" class="btn btn--sm btn--icon btn--ghost js-dlg-cancel" aria-label="Close">
            ${icon('xmark')}
          </button>
        </div>
        <form class="modal-body stack-md js-deck-form">
          <div class="field">
            <label class="field-label" for="dlg-deck-title">Deck Title</label>
            <input id="dlg-deck-title" class="input js-deck-title" type="text" placeholder="e.g. Biology Chapter 4" required maxlength="120" />
          </div>
          <div class="field">
            <label class="field-label" for="dlg-deck-desc">Description (optional)</label>
            <input id="dlg-deck-desc" class="input js-deck-desc" type="text" placeholder="Short note about this deck" maxlength="200" />
          </div>
          <div class="row-between" style="justify-content: flex-end">
            <button type="button" class="btn js-dlg-cancel">Cancel</button>
            <button type="submit" class="btn btn--primary">${escapeHtml(submitLabel)}</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(backdrop);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(null);
    };
    const close = (val: { title: string; description: string } | null) => {
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
      resolve(val);
    };

    document.addEventListener('keydown', onKey);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close(null);
    });
    backdrop.querySelectorAll('.js-dlg-cancel').forEach((b) =>
      b.addEventListener('click', () => close(null))
    );

    const titleInput = backdrop.querySelector<HTMLInputElement>('.js-deck-title');
    const descInput = backdrop.querySelector<HTMLInputElement>('.js-deck-desc');
    titleInput?.focus();
    backdrop.querySelector<HTMLFormElement>('.js-deck-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const deckTitle = titleInput?.value.trim() || '';
      const description = descInput?.value.trim() || '';
      if (!deckTitle) return;
      close({ title: deckTitle, description });
    });
  });
}
