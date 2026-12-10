import { icon } from '../../icons.js';
import { mountAppShell } from '../ui/appShell.js';
import {
  listDocuments,
  deleteDocument,
  listDecks,
  deleteDeck,
  createManualDeck
} from '../services/storageService.js';
import { formatFileSize } from '../services/pdfService.js';
import { escapeHtml, formatDate, renderEmptyState, showToast } from '../ui/states.js';
import { openPdfPreviewModal } from '../ui/pdfPreviewModal.js';

const { main } = await mountAppShell({
  activeNav: 'library',
  pageTitle: 'Document & Deck Library'
});

const urlParams = new URL(window.location.href).searchParams;
let activeTab = urlParams.get('tab') === 'decks' ? 'decks' : 'pdfs';
let searchQuery = '';

async function render() {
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

  main.innerHTML = `
    <div class="stack-lg">
      <div class="card">
        <div class="row-between">
          <div class="tabs" role="tablist">
            <button type="button" class="tab-btn js-tab ${activeTab === 'pdfs' ? 'is-active' : ''}" data-tab="pdfs">
              Uploaded PDFs (${docs.length})
            </button>
            <button type="button" class="tab-btn js-tab ${activeTab === 'decks' ? 'is-active' : ''}" data-tab="decks">
              Study Sets &amp; Courses (${decks.length})
            </button>
          </div>

          <div class="row-wrap" style="flex: 1 1 280px; justify-content: flex-end">
            <div style="position: relative; flex: 1 1 220px; max-width: 340px">
              <input
                type="search"
                class="input js-search"
                placeholder="Search ${activeTab === 'pdfs' ? 'PDFs' : 'decks or courses'}..."
                value="${escapeHtml(searchQuery)}"
              />
            </div>
            ${
              activeTab === 'pdfs'
                ? `<a href="upload.html" class="btn btn--primary">${icon('upload')}<span>Upload PDF</span></a>`
                : `<button type="button" class="btn btn--primary js-new-manual">${icon('plus')}<span>New Manual Deck</span></button>`
            }
          </div>
        </div>

        <div class="alert alert--info" style="margin-top: 0.25rem">
          ${icon('database')}
          <div>
            <strong>Local Browser Storage (IndexedDB + localStorage)</strong> — Uploaded PDFs and generated study sets are stored in this browser and linked together by document ID. No permanent cloud synchronization is active without a connected backend database.
          </div>
        </div>
      </div>

      <div class="js-library-content"></div>
    </div>
  `;

  const contentEl = main.querySelector('.js-library-content');

  if (activeTab === 'pdfs') {
    if (filteredDocs.length === 0) {
      contentEl.innerHTML = renderEmptyState({
        iconName: 'file-pdf',
        title: searchQuery ? 'No matching PDFs found' : 'Your PDF library is empty',
        description: searchQuery
          ? 'Try a different search term or clear your filter.'
          : 'Upload a PDF document to extract its text, preview pages, and generate grounded flashcards or quizzes.',
        actionHtml: `<a href="upload.html" class="btn btn--primary">${icon('upload')}<span>Upload PDF</span></a>`
      });
    } else {
      contentEl.innerHTML = `
        <div class="bento-grid">
          ${filteredDocs
            .map((doc) => {
              const linked = decks.filter((d) => d.sourceDocId === doc.id);
              return `
                <article class="card bento-span-6">
                  <div class="card-header">
                    <div class="row-wrap" style="min-width: 0; flex: 1">
                      <span class="state-panel__icon" style="width: 42px; height: 42px; font-size: 1.1rem">${icon('file-pdf')}</span>
                      <div style="min-width: 0; flex: 1">
                        <h3 style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${escapeHtml(doc.name)}</h3>
                        <div class="field-hint mono">${doc.pageCount} pages · ${formatFileSize(doc.size)} · ${formatDate(doc.uploadedAt)}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      class="btn btn--sm btn--icon btn--danger js-del-doc"
                      data-doc-id="${escapeHtml(doc.id)}"
                      data-doc-name="${escapeHtml(doc.name)}"
                      aria-label="Delete ${escapeHtml(doc.name)}"
                      title="Delete PDF"
                    >
                      ${icon('trash')}
                    </button>
                  </div>

                  <div class="row-wrap">
                    <span class="badge badge--lavender">${linked.length} generated ${linked.length === 1 ? 'set' : 'sets'}</span>
                    ${doc.sections?.length ? `<span class="badge">${doc.sections.length} outline sections</span>` : ''}
                  </div>

                  <div class="row-wrap" style="margin-top: auto">
                    <button type="button" class="btn btn--sm js-preview-doc" data-doc-id="${escapeHtml(doc.id)}">
                      ${icon('eye')}
                      <span>Preview PDF</span>
                    </button>
                    <a href="flashcards.html?docId=${encodeURIComponent(doc.id)}" class="btn btn--sm btn--primary">
                      ${icon('layer-group')}
                      <span>Generate Flashcards</span>
                    </a>
                    <a href="quiz.html?docId=${encodeURIComponent(doc.id)}" class="btn btn--sm btn--sage">
                      ${icon('clipboard-check')}
                      <span>Generate Quiz</span>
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
        title: searchQuery ? 'No matching decks found' : 'No flashcard decks or quizzes yet',
        description: 'Generate study sets from an uploaded PDF or create a manual flashcard deck.',
        actionHtml: `
          <a href="upload.html" class="btn btn--primary">${icon('upload')}<span>Upload PDF</span></a>
          <button type="button" class="btn js-new-manual-empty">${icon('plus')}<span>New Manual Deck</span></button>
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
                <article class="card bento-span-4">
                  <div class="card-header">
                    <span class="badge ${isQuiz ? 'badge--accent' : 'badge--lavender'}">
                      ${isQuiz ? 'AI Quiz' : deck.sourceType === 'manual' ? 'Manual Course' : 'AI Flashcards'}
                    </span>
                    <button
                      type="button"
                      class="btn btn--sm btn--icon btn--danger js-del-deck"
                      data-deck-id="${escapeHtml(deck.id)}"
                      aria-label="Delete ${escapeHtml(deck.title)}"
                    >
                      ${icon('trash')}
                    </button>
                  </div>

                  <div class="stack-sm">
                    <h3>${escapeHtml(deck.title)}</h3>
                    <p class="muted" style="font-size: 0.9rem">
                      ${escapeHtml(deck.description || `Source: ${deck.sourceDocName || 'Manual'}`)}
                    </p>
                  </div>

                  <div class="row-between" style="margin-top: auto">
                    <span class="mono field-hint">${count} ${isQuiz ? 'questions' : 'cards'}</span>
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

  // Event wiring
  main.querySelectorAll('.js-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.tab;
      render();
    });
  });

  const searchInput = main.querySelector('.js-search');
  searchInput?.addEventListener('input', (e) => {
    searchQuery = e.target.value;
    const caret = e.target.selectionStart;
    render().then(() => {
      const nextInput = main.querySelector('.js-search');
      if (nextInput) {
        nextInput.focus();
        nextInput.setSelectionRange(caret, caret);
      }
    });
  });

  main.querySelectorAll('.js-preview-doc').forEach((btn) => {
    btn.addEventListener('click', () => openPdfPreviewModal(btn.dataset.docId));
  });

  main.querySelectorAll('.js-del-doc').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const { docId, docName } = btn.dataset;
      await deleteDocument(docId);
      showToast(`Removed "${docName}" from library`);
      render();
    });
  });

  main.querySelectorAll('.js-del-deck').forEach((btn) => {
    btn.addEventListener('click', () => {
      deleteDeck(btn.dataset.deckId);
      showToast('Study set deleted');
      render();
    });
  });

  const openManualModal = () => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-card" style="max-width: 520px">
        <div class="modal-head">
          <h3>Create Manual Flashcard Deck</h3>
          <button type="button" class="btn btn--sm btn--icon js-close">${icon('xmark')}</button>
        </div>
        <form class="modal-body stack-md js-manual-form">
          <div class="field">
            <label class="field-label" for="manual-title">Course / Deck Title</label>
            <input id="manual-title" class="input" type="text" placeholder="e.g. Organic Chemistry II" required />
          </div>
          <div class="field">
            <label class="field-label" for="manual-desc">Note (optional)</label>
            <input id="manual-desc" class="input" type="text" placeholder="e.g. Functional groups & reactions" />
          </div>
          <div class="row-between">
            <button type="button" class="btn js-close">Cancel</button>
            <button type="submit" class="btn btn--primary">Create &amp; Add Cards</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(backdrop);
    backdrop.querySelectorAll('.js-close').forEach((b) => b.addEventListener('click', () => backdrop.remove()));
    backdrop.querySelector('#manual-title').focus();
    backdrop.querySelector('.js-manual-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const title = backdrop.querySelector('#manual-title').value.trim();
      const description = backdrop.querySelector('#manual-desc').value.trim();
      if (!title) return;
      const deck = createManualDeck({ title, description });
      backdrop.remove();
      window.location.href = `flashcards.html?deckId=${encodeURIComponent(deck.id)}`;
    });
  };

  main.querySelector('.js-new-manual')?.addEventListener('click', openManualModal);
  main.querySelector('.js-new-manual-empty')?.addEventListener('click', openManualModal);
}

await render();
