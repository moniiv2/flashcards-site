import { icon } from '../../icons.js';
import { mountAppShell } from '../ui/appShell.js';
import {
  extractPdfDocument,
  formatFileSize,
  MAX_PDF_BYTES
} from '../services/pdfService.js';
import { saveDocument, createId, updatePrefs } from '../services/storageService.js';
import { mountGenerationPanel } from '../ui/generationPanel.js';
import { openPdfPreviewModal } from '../ui/pdfPreviewModal.js';
import { escapeHtml, showToast } from '../ui/states.js';

const { main } = await mountAppShell({
  activeNav: 'upload',
  pageTitle: 'Upload & Process PDF'
});

let uploadedDoc = null;
let uploadError = '';
let progressState = null;
let genPanelHandle = null;

main.innerHTML = `
  <div class="bento-grid">
    <section class="card bento-span-12">
      <div class="card-header">
        <div>
          <span class="card-eyebrow">Step 1 · Document Ingestion</span>
          <h2>Upload a PDF Study Document</h2>
        </div>
        <span class="badge">Max ${Math.round(MAX_PDF_BYTES / (1024 * 1024))} MB · Text-based PDF</span>
      </div>

      <label
        for="pdf-file-input"
        class="state-panel js-dropzone"
        style="cursor: pointer; transition: background-color 150ms ease"
        tabindex="0"
      >
        <div class="state-panel__icon" style="background: var(--accent-soft); color: var(--accent-primary)">
          ${icon('upload')}
        </div>
        <h3>Drag and drop your PDF here, or click to browse</h3>
        <p class="muted">
          Text is extracted page-by-page inside your browser and stored in IndexedDB so generated flashcards and quizzes cite exact pages.
        </p>
        <input id="pdf-file-input" type="file" accept=".pdf,application/pdf" class="sr-only js-file-input" />
      </label>

      <div class="js-upload-status"></div>
      <div class="js-uploaded-summary"></div>
    </section>

    <section class="bento-span-12 js-gen-container"></section>
  </div>
`;

const dropzone = main.querySelector('.js-dropzone');
const fileInput = main.querySelector('.js-file-input');
const statusEl = main.querySelector('.js-upload-status');
const summaryEl = main.querySelector('.js-uploaded-summary');
const genContainer = main.querySelector('.js-gen-container');

function renderStatus() {
  if (uploadError) {
    statusEl.innerHTML = `
      <div class="alert alert--danger" role="alert">
        ${icon('triangle-exclamation')}
        <div>
          <strong>Upload Failed</strong>
          <div>${escapeHtml(uploadError)}</div>
        </div>
      </div>
    `;
    return;
  }

  if (progressState) {
    statusEl.innerHTML = `
      <div class="stack-sm">
        <div class="row-between">
          <span style="font-weight: 700">${escapeHtml(progressState.message)}</span>
          <span class="mono">${progressState.percent}%</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width: ${progressState.percent}%"></div>
        </div>
      </div>
    `;
    return;
  }

  statusEl.innerHTML = '';
}

function renderSummary() {
  if (!uploadedDoc) {
    summaryEl.innerHTML = '';
    return;
  }

  summaryEl.innerHTML = `
    <div class="alert alert--success" style="justify-content: space-between; align-items: center; flex-wrap: wrap">
      <div class="row-wrap">
        ${icon('circle-check')}
        <div>
          <strong>${escapeHtml(uploadedDoc.name)}</strong>
          <div class="field-hint mono">${uploadedDoc.pageCount} pages · ${formatFileSize(uploadedDoc.size)} · Ready for generation</div>
        </div>
      </div>
      <button type="button" class="btn btn--sm js-preview-uploaded">
        ${icon('eye')}<span>Preview Pages</span>
      </button>
    </div>
  `;

  summaryEl.querySelector('.js-preview-uploaded')?.addEventListener('click', () => {
    openPdfPreviewModal(uploadedDoc.id);
  });
}

async function handleFile(file) {
  if (!file) return;
  uploadError = '';
  uploadedDoc = null;
  progressState = { percent: 4, message: 'Validating PDF...' };
  renderStatus();
  renderSummary();

  try {
    const extracted = await extractPdfDocument(file, (prog) => {
      progressState = prog;
      renderStatus();
    });

    const record = await saveDocument({
      id: createId('doc'),
      uploadedAt: new Date().toISOString(),
      ...extracted
    });

    updatePrefs({ lastDocId: record.id });
    uploadedDoc = record;
    progressState = null;
    renderStatus();
    renderSummary();
    showToast(`Processed "${record.name}" (${record.pageCount} pages)`, 'success');
    genPanelHandle?.setDoc(record.id);
  } catch (err) {
    progressState = null;
    uploadError = err.message || 'Could not process PDF.';
    renderStatus();
  }
}

fileInput.addEventListener('change', (e) => {
  handleFile(e.target.files?.[0]);
  fileInput.value = '';
});

dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.style.backgroundColor = 'var(--surface-lavender)';
});

dropzone.addEventListener('dragleave', () => {
  dropzone.style.backgroundColor = '';
});

dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.style.backgroundColor = '';
  handleFile(e.dataTransfer?.files?.[0]);
});

dropzone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fileInput.click();
  }
});

genPanelHandle = await mountGenerationPanel(genContainer, {
  defaultMode: 'flashcards',
  lockMode: false
});
