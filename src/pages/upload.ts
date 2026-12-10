import { icon } from '../../icons.ts';
import type { PdfDocumentRecord, PdfExtractionProgress } from '../types.ts';
import { mountAppShell } from '../ui/appShell.ts';
import {
  extractPdfDocument,
  formatFileSize,
  MAX_PDF_BYTES
} from '../services/pdfService.ts';
import { completeOnboarding } from '../services/authService.ts';
import { saveDocument, createId, updatePrefs } from '../services/storageService.ts';
import { mountGenerationPanel, type GenerationPanelHandle } from '../ui/generationPanel.ts';
import { openPdfPreviewModal } from '../ui/pdfPreviewModal.ts';
import { escapeHtml, showToast } from '../ui/states.ts';

async function init(): Promise<void> {
  const { main, session, redirected } = await mountAppShell({
    activeNav: 'upload',
    pageTitle: 'Upload PDF'
  });
  if (redirected || !main) return;
  const rootMain = main;

  const isOnboarding =
    new URLSearchParams(window.location.search).get('onboarding') === '1' ||
    session.user?.onboardingCompleted === false;
  const firstName = session.user?.name ? session.user.name.split(' ')[0] : 'Learner';

  let uploadedDoc: PdfDocumentRecord | null = null;
  let uploadError = '';
  let progressState: Pick<PdfExtractionProgress, 'percent' | 'message'> | null = null;
  let genPanelHandle: GenerationPanelHandle | null = null;

  rootMain.innerHTML = `
    <div class="stack-lg">
      ${
        isOnboarding
          ? `
        <section class="alert alert--info js-onboarding-card" style="justify-content: space-between; align-items: center; flex-wrap: wrap">
          <div>
            <strong>Welcome, ${escapeHtml(firstName)}!</strong>
            <div class="muted">Upload a PDF below to create your first flashcards or quiz, or skip to your dashboard.</div>
          </div>
          <button type="button" class="btn btn--sm js-skip-onboarding">
            <span>Skip to Dashboard</span>
            ${icon('arrow-right')}
          </button>
        </section>`
          : ''
      }

      <section class="card">
        <div class="card-header">
          <div>
            <h2>Upload a PDF</h2>
            <p class="muted" style="font-size: 0.9rem">Max ${Math.round(MAX_PDF_BYTES / (1024 * 1024))} MB · Text is extracted locally in your browser.</p>
          </div>
        </div>

        <label
          for="pdf-file-input"
          class="state-panel js-dropzone"
          style="cursor: pointer; transition: background-color 150ms ease"
          tabindex="0"
        >
          <div class="state-panel__icon">
            ${icon('upload')}
          </div>
          <h3>Drop a PDF here, or click to choose a file</h3>
          <p class="muted">Lecture notes, chapters, and study guides work best.</p>
          <input id="pdf-file-input" type="file" accept=".pdf,application/pdf" class="sr-only js-file-input" />
        </label>

        <div class="js-upload-status"></div>
        <div class="js-uploaded-summary"></div>
      </section>

      <section class="js-gen-container"></section>
    </div>
  `;

  rootMain.querySelector('.js-skip-onboarding')?.addEventListener('click', async () => {
    await completeOnboarding();
    window.location.href = 'dashboard.html';
  });

  const dropzone = rootMain.querySelector<HTMLLabelElement>('.js-dropzone');
  const fileInput = rootMain.querySelector<HTMLInputElement>('.js-file-input');
  const statusEl = rootMain.querySelector<HTMLElement>('.js-upload-status');
  const summaryEl = rootMain.querySelector<HTMLElement>('.js-uploaded-summary');
  const genContainer = rootMain.querySelector<HTMLElement>('.js-gen-container');

  function renderStatus(): void {
    if (!statusEl) return;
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
            <span style="font-weight: 600">${escapeHtml(progressState.message)}</span>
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

  function renderSummary(): void {
    if (!summaryEl) return;
    if (!uploadedDoc) {
      summaryEl.innerHTML = '';
      return;
    }
    const activeUploaded = uploadedDoc;

    summaryEl.innerHTML = `
      <div class="alert alert--success" style="justify-content: space-between; align-items: center; flex-wrap: wrap">
        <div class="row-wrap">
          ${icon('circle-check')}
          <div>
            <strong>${escapeHtml(activeUploaded.name)}</strong>
            <div class="meta-line"><span>${activeUploaded.pageCount} pages</span><span aria-hidden="true">·</span><span>${formatFileSize(activeUploaded.size)}</span></div>
          </div>
        </div>
        <button type="button" class="btn btn--sm js-preview-uploaded">
          ${icon('eye')}<span>Preview</span>
        </button>
      </div>
    `;

    summaryEl.querySelector('.js-preview-uploaded')?.addEventListener('click', () => {
      openPdfPreviewModal(activeUploaded.id);
    });
  }

  async function handleFile(file: File | undefined): Promise<void> {
    if (!file) return;
    uploadError = '';
    uploadedDoc = null;
    progressState = { percent: 4, message: 'Reading PDF...' };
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
      if (isOnboarding) {
        await completeOnboarding();
        rootMain.querySelector('.js-onboarding-card')?.remove();
      }
      uploadedDoc = record;
      progressState = null;
      renderStatus();
      renderSummary();
      showToast(`Uploaded "${record.name}" (${record.pageCount} pages)`, 'success');
      genPanelHandle?.setDoc(record.id);
    } catch (err) {
      progressState = null;
      uploadError = err instanceof Error ? err.message : 'Could not process PDF.';
      renderStatus();
    }
  }

  fileInput?.addEventListener('change', (e) => {
    const input = e.currentTarget as HTMLInputElement;
    handleFile(input.files?.[0]);
    input.value = '';
  });

  if (dropzone) {
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.style.backgroundColor = 'var(--accent-soft)';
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
        fileInput?.click();
      }
    });
  }

  genPanelHandle = await mountGenerationPanel(genContainer, {
    defaultMode: 'flashcards',
    lockMode: false
  });
}

await init();
