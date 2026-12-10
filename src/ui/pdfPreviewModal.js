import { icon } from '../../icons.js';
import { getDocumentById } from '../services/storageService.js';
import { renderPdfPageToCanvas, formatFileSize } from '../services/pdfService.js';
import { escapeHtml } from './states.js';

export async function openPdfPreviewModal(docId, initialPage = 1) {
  const doc = await getDocumentById(docId);
  if (!doc) return;

  let currentPage = Math.min(Math.max(1, Number(initialPage) || 1), doc.pageCount || 1);
  let viewMode = doc.fileData ? 'rendered' : 'text';

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', `Preview ${doc.name}`);

  backdrop.innerHTML = `
    <div class="modal-card">
      <div class="modal-head">
        <div style="min-width: 0">
          <h3 style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${escapeHtml(doc.name)}</h3>
          <span class="field-hint mono">${doc.pageCount} pages · ${formatFileSize(doc.size)}</span>
        </div>
        <button type="button" class="btn btn--sm btn--icon js-modal-close" aria-label="Close preview">
          ${icon('xmark')}
        </button>
      </div>

      <div class="modal-body stack-md">
        <div class="row-between">
          <div class="row-wrap">
            <button type="button" class="btn btn--sm js-prev-page">
              ${icon('chevron-left')}
              <span>Prev</span>
            </button>
            <span class="badge js-page-label">Page ${currentPage} / ${doc.pageCount}</span>
            <button type="button" class="btn btn--sm js-next-page">
              <span>Next</span>
              ${icon('chevron-right')}
            </button>
          </div>

          <div class="tabs">
            ${
              doc.fileData
                ? `<button type="button" class="tab-btn js-mode-btn ${viewMode === 'rendered' ? 'is-active' : ''}" data-mode="rendered">Page View</button>`
                : ''
            }
            <button type="button" class="tab-btn js-mode-btn ${viewMode === 'text' ? 'is-active' : ''}" data-mode="text">Extracted Text</button>
          </div>
        </div>

        <div class="js-preview-stage" style="display: flex; justify-content: center; background: var(--surface-subtle); border: 2px solid var(--brand-ink); border-radius: 12px; padding: 1rem; min-height: 360px; overflow: auto">
          <canvas class="js-pdf-canvas" style="max-width: 100%; height: auto; background: #fff; border: 1px solid rgba(0,0,0,0.12)"></canvas>
          <div class="js-text-view" style="display: none; width: 100%; white-space: pre-wrap; font-size: 0.94rem; line-height: 1.6"></div>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  const canvas = backdrop.querySelector('.js-pdf-canvas');
  const textView = backdrop.querySelector('.js-text-view');
  const pageLabel = backdrop.querySelector('.js-page-label');
  const prevBtn = backdrop.querySelector('.js-prev-page');
  const nextBtn = backdrop.querySelector('.js-next-page');

  async function renderCurrent() {
    pageLabel.textContent = `Page ${currentPage} / ${doc.pageCount}`;
    prevBtn.disabled = currentPage <= 1;
    nextBtn.disabled = currentPage >= doc.pageCount;

    if (viewMode === 'rendered' && doc.fileData) {
      canvas.style.display = 'block';
      textView.style.display = 'none';
      await renderPdfPageToCanvas(doc.fileData, currentPage, canvas, 760);
    } else {
      canvas.style.display = 'none';
      textView.style.display = 'block';
      const pageObj = (doc.pages || []).find((p) => Number(p.pageNumber) === currentPage);
      textView.textContent = pageObj?.text || 'No extracted text on this page.';
    }
  }

  prevBtn.addEventListener('click', () => {
    if (currentPage > 1) {
      currentPage -= 1;
      renderCurrent();
    }
  });

  nextBtn.addEventListener('click', () => {
    if (currentPage < doc.pageCount) {
      currentPage += 1;
      renderCurrent();
    }
  });

  backdrop.querySelectorAll('.js-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewMode = btn.dataset.mode;
      backdrop.querySelectorAll('.js-mode-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderCurrent();
    });
  });

  const close = () => backdrop.remove();
  backdrop.querySelector('.js-modal-close').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  renderCurrent();
}
