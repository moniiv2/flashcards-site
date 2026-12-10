import { icon } from '../../icons.ts';
import { mountAppShell } from '../ui/appShell.ts';
import {
  listDocuments,
  deleteDocument,
  listDecks,
  deleteDeck,
  createManualDeck
} from '../services/storageService.ts';
import { formatFileSize } from '../services/pdfService.ts';
import {
  escapeHtml,
  formatDate,
  openConfirmDialog,
  openCreateDeckDialog,
  renderEmptyState,
  showToast
} from '../ui/states.ts';
import { openPdfPreviewModal } from '../ui/pdfPreviewModal.ts';

async function init(): Promise<void> {
  const { main, redirected } = await mountAppShell({
    activeNav: 'library',
    pageTitle: 'Library'
  });
  if (redirected || !main) return;
  const rootMain = main;

  const urlParams = new URL(window.location.href).searchParams;
  let activeTab: 'pdfs' | 'decks' = urlParams.get('tab') === 'decks' ? 'decks' : 'pdfs';
  let searchQuery = '';

  async function render(): Promise<void> {
    const [docs, decks] = await Promise.all([
      listDocuments(),
      Promise.resolve(listDecks())
    ]);

    const filteredDocs = docs.filter((d) =>
      d.name.toLowerCase().includes(searchQuery.toLowerCase())
    );
    const filteredDecks = decks.filter(
      (d) =>
        d.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (d.sourceDocName || '').toLowerCase().includes(searchQuery.toLowerCase())
    );

    rootMain.innerHTML = `
      <div class="stack-lg">
        <div class="card" style="padding: var(--space-4) var(--space-5)">
          <div class="row-between">
            <div class="tabs" role="tablist">
              <button type="button" class="tab-btn js-tab ${activeTab === 'pdfs' ? 'is-active' : ''}" data-tab="pdfs">
                PDFs (${docs.length})
              </button>
              <button type="button" class="tab-btn js-tab ${activeTab === 'decks' ? 'is-active' : ''}" data-tab="decks">
                Study Sets (${decks.length})
              </button>
            </div>

            <div class="row-wrap" style="flex: 1 1 260px; justify-content: flex-end">
              <div style="flex: 1 1 200px; max-width: 300px">
                <input
                  type="search"
                  class="input js-search"
                  placeholder="Search ${activeTab === 'pdfs' ? 'PDFs' : 'study sets'}..."
                  value="${escapeHtml(searchQuery)}"
                />
              </div>
              ${
                activeTab === 'pdfs'
                  ? `<a href="upload.html" class="btn btn--primary">${icon('upload')}<span>Upload PDF</span></a>`
                  : `<button type="button" class="btn btn--primary js-new-manual">${icon('plus')}<span>New Deck</span></button>`
              }
            </div>
          </div>
        </div>

        <div class="js-library-content"></div>
      </div>
    `;

    const contentEl = rootMain.querySelector<HTMLElement>('.js-library-content');
    if (!contentEl) return;

    if (activeTab === 'pdfs') {
      if (filteredDocs.length === 0) {
        contentEl.innerHTML = renderEmptyState({
          iconName: 'file-pdf',
          title: searchQuery ? 'No matching PDFs' : 'No PDFs yet',
          description: searchQuery
            ? 'Try a different search term.'
            : 'Upload a PDF to generate flashcards or quizzes.',
          actionHtml: `<a href="upload.html" class="btn btn--primary">${icon('upload')}<span>Upload PDF</span></a>`
        });
      } else {
        contentEl.innerHTML = `
          <div class="bento-grid">
            ${filteredDocs
              .map((doc) => {
                const linked = decks.filter((d) => d.sourceDocId === doc.id);
                return `
                  <article class="card bento-span-6" style="padding: var(--space-5)">
                    <div class="row-between" style="align-items: flex-start">
                      <div style="min-width: 0; flex: 1">
                        <h3 style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${escapeHtml(doc.name)}</h3>
                        <div class="meta-line" style="margin-top: 0.25rem">
                          <span>${doc.pageCount} pages</span>
                          <span aria-hidden="true">·</span>
                          <span>${formatFileSize(doc.size)}</span>
                          <span aria-hidden="true">·</span>
                          <span>${linked.length} ${linked.length === 1 ? 'set' : 'sets'}</span>
                          <span aria-hidden="true">·</span>
                          <span>${formatDate(doc.uploadedAt)}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        class="btn btn--sm btn--icon btn--ghost js-del-doc"
                        data-doc-id="${escapeHtml(doc.id)}"
                        data-doc-name="${escapeHtml(doc.name)}"
                        aria-label="Delete ${escapeHtml(doc.name)}"
                        title="Delete PDF"
                      >
                        ${icon('trash')}
                      </button>
                    </div>

                    <div class="row-wrap" style="margin-top: auto">
                      <button type="button" class="btn btn--sm js-preview-doc" data-doc-id="${escapeHtml(doc.id)}">
                        ${icon('eye')}
                        <span>Preview</span>
                      </button>
                      <a href="flashcards.html?docId=${encodeURIComponent(doc.id)}" class="btn btn--sm btn--primary">
                        <span>Flashcards</span>
                      </a>
                      <a href="quiz.html?docId=${encodeURIComponent(doc.id)}" class="btn btn--sm">
                        <span>Quiz</span>
                      </a>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>
        `;
      }
    } else {
      if (filteredDecks.length === 0) {
        contentEl.innerHTML = renderEmptyState({
          iconName: 'layer-group',
          title: searchQuery ? 'No matching study sets' : 'No study sets yet',
          description: 'Generate sets from an uploaded PDF or create a manual flashcard deck.',
          actionHtml: `
            <a href="upload.html" class="btn btn--primary">${icon('upload')}<span>Upload PDF</span></a>
            <button type="button" class="btn js-new-manual-empty">${icon('plus')}<span>New Deck</span></button>
          `
        });
      } else {
        contentEl.innerHTML = `
          <div class="bento-grid">
            ${filteredDecks
              .map((deck) => {
                const isQuiz = deck.mode === 'quiz';
                const count = isQuiz ? deck.questions?.length || 0 : deck.cards?.length || 0;
                const studyHref = isQuiz
                  ? `quiz.html?deckId=${encodeURIComponent(deck.id)}`
                  : `flashcards.html?deckId=${encodeURIComponent(deck.id)}`;

                return `
                  <article class="card bento-span-4" style="padding: var(--space-5)">
                    <div class="row-between" style="align-items: flex-start">
                      <div class="stack-sm" style="gap: 0.25rem; min-width: 0; flex: 1">
                        <h3>${escapeHtml(deck.title)}</h3>
                        <div class="meta-line">
                          <span>${isQuiz ? 'Quiz' : 'Flashcards'}</span>
                          <span aria-hidden="true">·</span>
                          <span>${count} ${isQuiz ? 'questions' : 'cards'}</span>
                          <span aria-hidden="true">·</span>
                          <span>${escapeHtml(deck.sourceDocName || 'Manual')}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        class="btn btn--sm btn--icon btn--ghost js-del-deck"
                        data-deck-id="${escapeHtml(deck.id)}"
                        data-deck-title="${escapeHtml(deck.title)}"
                        aria-label="Delete ${escapeHtml(deck.title)}"
                      >
                        ${icon('trash')}
                      </button>
                    </div>

                    <div class="row-wrap" style="margin-top: auto">
                      <a href="${studyHref}" class="btn btn--sm btn--primary">
                        ${icon('play')}
                        <span>${isQuiz ? 'Take Quiz' : 'Study'}</span>
                      </a>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>
        `;
      }
    }

    rootMain.querySelectorAll<HTMLButtonElement>('.js-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab === 'decks' ? 'decks' : 'pdfs';
        render();
      });
    });

    const searchInput = rootMain.querySelector<HTMLInputElement>('.js-search');
    searchInput?.addEventListener('input', (e) => {
      const target = e.currentTarget as HTMLInputElement;
      searchQuery = target.value;
      const caret = target.selectionStart;
      render().then(() => {
        const nextInput = rootMain.querySelector<HTMLInputElement>('.js-search');
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(caret, caret);
        }
      });
    });

    rootMain.querySelectorAll<HTMLButtonElement>('.js-preview-doc').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.docId) openPdfPreviewModal(btn.dataset.docId);
      });
    });

    rootMain.querySelectorAll<HTMLButtonElement>('.js-del-doc').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const docId = btn.dataset.docId || '';
        const docName = btn.dataset.docName || 'this PDF';
        const ok = await openConfirmDialog({
          title: 'Delete PDF?',
          message: `Remove "${docName}" from this browser?`,
          confirmLabel: 'Delete',
          danger: true
        });
        if (!ok || !docId) return;
        await deleteDocument(docId);
        showToast(`Removed "${docName}"`);
        render();
      });
    });

    rootMain.querySelectorAll<HTMLButtonElement>('.js-del-deck').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const deckId = btn.dataset.deckId || '';
        const deckTitle = btn.dataset.deckTitle || 'this study set';
        const ok = await openConfirmDialog({
          title: 'Delete study set?',
          message: `Remove "${deckTitle}" from this browser?`,
          confirmLabel: 'Delete',
          danger: true
        });
        if (!ok || !deckId) return;
        deleteDeck(deckId);
        showToast('Study set deleted');
        render();
      });
    });

    const handleNewManual = async () => {
      const result = await openCreateDeckDialog({
        title: 'New Flashcard Deck',
        submitLabel: 'Create & Add Cards'
      });
      if (!result) return;
      const deck = createManualDeck(result);
      window.location.href = `flashcards.html?deckId=${encodeURIComponent(deck.id)}`;
    };

    rootMain.querySelector('.js-new-manual')?.addEventListener('click', handleNewManual);
    rootMain.querySelector('.js-new-manual-empty')?.addEventListener('click', handleNewManual);
  }

  await render();
}

await init();
