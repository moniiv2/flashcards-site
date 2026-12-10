import { icon } from '../../icons.js';
import { mountAppShell } from '../ui/appShell.js';
import {
  listDecks,
  getDeckById,
  saveDeck,
  createManualDeck,
  createId,
  logStudySession,
  updatePrefs
} from '../services/storageService.js';
import { mountGenerationPanel } from '../ui/generationPanel.js';
import { openPdfPreviewModal } from '../ui/pdfPreviewModal.js';
import { escapeHtml, renderEmptyState, showToast } from '../ui/states.js';

const { main } = await mountAppShell({
  activeNav: 'flashcards',
  pageTitle: 'Flashcard Studio'
});

const params = new URL(window.location.href).searchParams;
const initialDocId = params.get('docId');
let activeDeckId = params.get('deckId');
const legacyCourseIndex = params.get('courseIndex');

if (!activeDeckId && legacyCourseIndex !== null) {
  const match = listDecks().find((d) => String(d.legacyCourseIndex) === String(legacyCourseIndex));
  if (match) activeDeckId = match.id;
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

async function renderHub() {
  const decks = listDecks().filter((d) => d.mode !== 'quiz');

  main.innerHTML = `
    <div class="bento-grid">
      <section class="card bento-span-12">
        <div class="card-header">
          <div>
            <span class="card-eyebrow">Your Flashcard Decks</span>
            <h2>Select a deck to study or create a new one</h2>
          </div>
          <button type="button" class="btn btn--primary js-create-manual-btn">
            ${icon('plus')}
            <span>New Manual Deck</span>
          </button>
        </div>

        <div class="js-decks-grid"></div>
      </section>

      <section class="bento-span-12 js-ai-gen-slot"></section>
    </div>
  `;

  const decksGrid = main.querySelector('.js-decks-grid');
  if (decks.length === 0) {
    decksGrid.innerHTML = renderEmptyState({
      iconName: 'layer-group',
      title: 'No flashcard decks yet',
      description: 'Generate a PDF-grounded flashcard set below or create a manual deck.'
    });
  } else {
    decksGrid.innerHTML = `
      <div class="bento-grid">
        ${decks
          .map(
            (d) => `
              <div class="card bento-span-4 card--interactive" style="box-shadow: var(--shadow-sm)">
                <div class="row-between">
                  <span class="badge ${d.sourceType === 'manual' ? 'badge--lavender' : 'badge--accent'}">
                    ${d.sourceType === 'manual' ? 'Manual' : 'Gemini PDF'}
                  </span>
                  <span class="mono field-hint">${d.cards?.length || 0} cards</span>
                </div>
                <h3>${escapeHtml(d.title)}</h3>
                <p class="muted" style="font-size: 0.9rem">${escapeHtml(d.description || d.sourceDocName || '')}</p>
                <button type="button" class="btn btn--primary btn--sm js-open-deck" data-deck-id="${escapeHtml(d.id)}" style="margin-top: auto">
                  ${icon('play')}
                  <span>Study Deck</span>
                </button>
              </div>
            `
          )
          .join('')}
      </div>
    `;
  }

  decksGrid.querySelectorAll('.js-open-deck').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeDeckId = btn.dataset.deckId;
      window.history.replaceState(null, '', `flashcards.html?deckId=${encodeURIComponent(activeDeckId)}`);
      renderStudyView(activeDeckId);
    });
  });

  main.querySelector('.js-create-manual-btn')?.addEventListener('click', () => {
    const title = window.prompt('Enter a title for your new manual flashcard deck:');
    if (!title || !title.trim()) return;
    const deck = createManualDeck({ title: title.trim() });
    activeDeckId = deck.id;
    window.history.replaceState(null, '', `flashcards.html?deckId=${encodeURIComponent(activeDeckId)}`);
    renderStudyView(deck.id, { openEditor: true });
  });

  await mountGenerationPanel(main.querySelector('.js-ai-gen-slot'), {
    initialDocId,
    defaultMode: 'flashcards',
    lockMode: true,
    onSaved(deck) {
      activeDeckId = deck.id;
      window.history.replaceState(null, '', `flashcards.html?deckId=${encodeURIComponent(deck.id)}`);
      renderStudyView(deck.id);
    }
  });
}

function renderStudyView(deckId, { openEditor = false } = {}) {
  let deck = getDeckById(deckId);
  if (!deck) {
    renderHub();
    return;
  }

  updatePrefs({ lastDeckId: deck.id });

  let isShuffled = false;
  let difficultIds = new Set();
  let studyCards = [...(deck.cards || [])];
  let index = 0;
  let isFlipped = false;
  let isComplete = false;
  let showEditor = openEditor || studyCards.length === 0;
  let sessionLogged = false;
  let reviewingDifficultOnly = false;
  const startedAt = Date.now();

  function rebuildQueue(onlyDifficult = false) {
    const latest = getDeckById(deckId);
    deck = latest || deck;
    const base = onlyDifficult
      ? (deck.cards || []).filter((c) => difficultIds.has(c.id))
      : [...(deck.cards || [])];
    studyCards = isShuffled ? shuffleArray(base) : base;
    index = 0;
    isFlipped = false;
    isComplete = false;
    sessionLogged = false;
    reviewingDifficultOnly = onlyDifficult;
  }

  function render() {
    const total = studyCards.length;
    const currentCard = studyCards[index] || null;
    const pct = total > 0 ? Math.round(((isComplete ? total : index + 1) / total) * 100) : 0;

    main.innerHTML = `
      <div class="stack-md">
        <div class="card" style="padding: var(--space-4) var(--space-5)">
          <div class="row-between">
            <div class="row-wrap">
              <button type="button" class="btn btn--sm js-back-hub">
                ${icon('arrow-left')}
                <span>All Decks</span>
              </button>
              <div>
                <h2 style="font-size: 1.25rem">${escapeHtml(deck.title)}</h2>
                <div class="field-hint mono">
                  ${deck.sourceType === 'manual' ? 'Manual Deck' : `PDF: ${escapeHtml(deck.sourceDocName || 'Document')}`}
                  ${reviewingDifficultOnly ? ' · Reviewing Difficult Cards' : ''}
                </div>
              </div>
            </div>

            <div class="row-wrap">
              <button type="button" class="btn btn--sm ${isShuffled ? 'btn--ink' : ''} js-toggle-shuffle">
                ${icon('shuffle')}
                <span>${isShuffled ? 'Shuffled' : 'Shuffle'}</span>
              </button>
              <button type="button" class="btn btn--sm ${showEditor ? 'btn--lavender' : ''} js-toggle-editor">
                ${icon('pen')}
                <span>${showEditor ? 'Hide Editor' : `Manage Cards (${deck.cards?.length || 0})`}</span>
              </button>
            </div>
          </div>

          ${
            total > 0
              ? `
            <div class="stack-sm" style="margin-top: 0.35rem">
              <div class="row-between">
                <span class="mono field-hint">Card ${Math.min(index + 1, total)} of ${total}</span>
                <span class="mono field-hint">${difficultIds.size} marked difficult</span>
              </div>
              <div class="progress-track">
                <div class="progress-fill" style="width: ${pct}%"></div>
              </div>
            </div>`
              : ''
          }
        </div>

        <div class="study-stage">
          <div class="stack-md">
            ${
              total === 0
                ? renderEmptyState({
                    iconName: 'layer-group',
                    title: 'This deck has no flashcards yet',
                    description: 'Use the Card Manager on the right to add your first question and answer.'
                  })
                : isComplete
                ? renderCompletionCard()
                : renderFlashcard(currentCard)
            }
          </div>

          ${
            showEditor
              ? renderEditorSidebar()
              : `<aside class="card card--subtle">
                  <span class="card-eyebrow">Study Controls</span>
                  <div class="stack-sm" style="font-size: 0.9rem">
                    <div class="row-between"><span>Flip card</span><kbd class="badge">Space</kbd></div>
                    <div class="row-between"><span>Previous card</span><kbd class="badge">←</kbd></div>
                    <div class="row-between"><span>Next card</span><kbd class="badge">→</kbd></div>
                    <div class="row-between"><span>Mark difficult</span><kbd class="badge">D</kbd></div>
                  </div>
                  ${
                    difficultIds.size > 0
                      ? `<button type="button" class="btn btn--sm btn--primary js-review-difficult" style="margin-top: 0.5rem">
                          ${icon('flag')}
                          <span>Study Difficult (${difficultIds.size})</span>
                        </button>`
                      : ''
                  }
                </aside>`
          }
        </div>
      </div>
    `;

    wireStudyEvents(currentCard);
  }

  function renderFlashcard(card) {
    const isDiff = difficultIds.has(card.id);
    return `
      <div class="flip-scene">
        <div class="flip-card ${isFlipped ? 'is-flipped' : ''} js-flip-card">
          <div class="flip-face flip-face--front">
            <div class="row-between">
              <span class="badge badge--accent">Question</span>
              <span class="mono field-hint">Tap card or press Space to flip</span>
            </div>
            <div class="flip-body js-flip-trigger">
              <div class="flip-question">${escapeHtml(card.question)}</div>
            </div>
            <div class="row-between">
              <button type="button" class="btn btn--sm ${isDiff ? 'btn--primary' : ''} js-mark-diff">
                ${icon('flag')}
                <span>${isDiff ? 'Marked Difficult' : 'Mark Difficult'}</span>
              </button>
              <button type="button" class="btn btn--primary js-show-answer">
                ${icon('eye')}
                <span>Show Answer</span>
              </button>
            </div>
          </div>

          <div class="flip-face flip-face--back">
            <div class="row-between">
              <span class="badge badge--success">Answer</span>
              <button type="button" class="btn btn--sm js-flip-front">
                ${icon('rotate')}
                <span>Question Side</span>
              </button>
            </div>
            <div class="flip-body js-flip-trigger">
              <div class="flip-answer">${escapeHtml(card.answer)}</div>
              ${
                card.sourcePage
                  ? `<div class="citation-box">
                      <div class="row-between">
                        <strong class="mono">Source: PDF Page ${card.sourcePage}</strong>
                        ${
                          deck.sourceDocId
                            ? `<button type="button" class="btn btn--sm btn--ghost js-cite-preview" data-page="${card.sourcePage}">View Page</button>`
                            : ''
                        }
                      </div>
                      ${card.sourceExcerpt ? `<div class="muted" style="margin-top: 0.25rem">"${escapeHtml(card.sourceExcerpt)}"</div>` : ''}
                    </div>`
                  : ''
              }
            </div>
            <div class="row-between">
              <button type="button" class="btn btn--sm ${isDiff ? 'btn--primary' : ''} js-mark-diff">
                ${icon('flag')}
                <span>${isDiff ? 'Difficult ✓' : 'Revisit Later'}</span>
              </button>
              <button type="button" class="btn btn--primary js-next-card">
                <span>${index + 1 === studyCards.length ? 'Finish Session' : 'Next Card'}</span>
                ${icon('arrow-right')}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div class="row-between">
        <button type="button" class="btn js-prev-card" ${index === 0 ? 'disabled' : ''}>
          ${icon('arrow-left')}
          <span>Previous</span>
        </button>
        <button type="button" class="btn js-next-card-bottom">
          <span>${index + 1 === studyCards.length ? 'Complete Round' : 'Next'}</span>
          ${icon('arrow-right')}
        </button>
      </div>
    `;
  }

  function renderCompletionCard() {
    if (!sessionLogged) {
      sessionLogged = true;
      logStudySession({
        deckId: deck.id,
        deckTitle: deck.title,
        mode: 'flashcards',
        cardsReviewed: studyCards.length,
        durationSec: Math.round((Date.now() - startedAt) / 1000)
      });
    }

    return `
      <div class="card card--sage" style="align-items: center; text-align: center; padding: var(--space-10) var(--space-6)">
        <div class="state-panel__icon" style="background: #fff">${icon('face-smile')}</div>
        <h2>Study Session Complete!</h2>
        <p class="muted" style="max-width: 44ch">
          You reviewed all ${studyCards.length} ${studyCards.length === 1 ? 'card' : 'cards'} in "${escapeHtml(deck.title)}".
          ${difficultIds.size > 0 ? `You marked ${difficultIds.size} ${difficultIds.size === 1 ? 'card' : 'cards'} as difficult.` : ''}
        </p>
        <div class="row-wrap" style="margin-top: 0.5rem">
          ${
            difficultIds.size > 0
              ? `<button type="button" class="btn btn--primary js-review-difficult">
                  ${icon('flag')}
                  <span>Revisit Difficult (${difficultIds.size})</span>
                </button>`
              : ''
          }
          <button type="button" class="btn btn--ink js-restart-full">
            ${icon('rotate')}
            <span>Study Full Deck Again</span>
          </button>
          <a href="dashboard.html" class="btn">Back to Dashboard</a>
        </div>
      </div>
    `;
  }

  function renderEditorSidebar() {
    const cards = deck.cards || [];
    return `
      <aside class="card">
        <span class="card-eyebrow">Card Editor</span>
        <h3>Add or Edit Cards</h3>
        <form class="stack-sm js-add-card-form">
          <div class="field">
            <label class="field-label" for="card-q-input">Question</label>
            <input id="card-q-input" class="input js-new-q" type="text" placeholder="Enter question..." required />
          </div>
          <div class="field">
            <label class="field-label" for="card-a-input">Answer</label>
            <textarea id="card-a-input" class="textarea js-new-a" placeholder="Enter answer..." rows="3" required></textarea>
          </div>
          <button type="submit" class="btn btn--primary btn--sm">
            ${icon('plus')}
            <span>Add Flashcard</span>
          </button>
        </form>

        <div class="stack-sm" style="max-height: 280px; overflow-y: auto; border-top: 1.5px solid var(--border-subtle); padding-top: 0.75rem">
          ${cards
            .map(
              (c, i) => `
              <div class="row-between" style="padding: 0.5rem 0.65rem; border: 1.5px solid var(--border-subtle); border-radius: 10px">
                <button type="button" class="btn btn--ghost btn--sm js-jump-card" data-idx="${i}" style="flex: 1; justify-content: flex-start; text-align: left; overflow: hidden">
                  <span class="mono">Q${i + 1}:</span>
                  <span style="overflow: hidden; text-overflow: ellipsis">${escapeHtml(c.question)}</span>
                </button>
                <button type="button" class="btn btn--sm btn--icon btn--danger js-del-card" data-card-id="${escapeHtml(c.id)}" aria-label="Delete card">
                  ${icon('trash')}
                </button>
              </div>
            `
            )
            .join('')}
        </div>
      </aside>
    `;
  }

  function wireStudyEvents(currentCard) {
    main.querySelector('.js-back-hub')?.addEventListener('click', () => {
      activeDeckId = null;
      window.history.replaceState(null, '', 'flashcards.html');
      renderHub();
    });

    main.querySelector('.js-toggle-shuffle')?.addEventListener('click', () => {
      isShuffled = !isShuffled;
      rebuildQueue(reviewingDifficultOnly);
      render();
    });

    main.querySelector('.js-toggle-editor')?.addEventListener('click', () => {
      showEditor = !showEditor;
      render();
    });

    const toggleFlip = (next) => {
      isFlipped = typeof next === 'boolean' ? next : !isFlipped;
      const cardEl = main.querySelector('.js-flip-card');
      cardEl?.classList.toggle('is-flipped', isFlipped);
    };

    main.querySelectorAll('.js-flip-trigger').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        toggleFlip();
      });
    });

    main.querySelector('.js-show-answer')?.addEventListener('click', () => toggleFlip(true));
    main.querySelector('.js-flip-front')?.addEventListener('click', () => toggleFlip(false));

    main.querySelectorAll('.js-mark-diff').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!currentCard) return;
        if (difficultIds.has(currentCard.id)) {
          difficultIds.delete(currentCard.id);
        } else {
          difficultIds.add(currentCard.id);
        }
        render();
      });
    });

    const goNext = () => {
      if (index + 1 >= studyCards.length) {
        isComplete = true;
      } else {
        index += 1;
        isFlipped = false;
      }
      render();
    };

    const goPrev = () => {
      if (index > 0) {
        index -= 1;
        isFlipped = false;
        render();
      }
    };

    main.querySelector('.js-next-card')?.addEventListener('click', goNext);
    main.querySelector('.js-next-card-bottom')?.addEventListener('click', goNext);
    main.querySelector('.js-prev-card')?.addEventListener('click', goPrev);

    main.querySelector('.js-cite-preview')?.addEventListener('click', (e) => {
      const page = Number(e.currentTarget.dataset.page);
      if (deck.sourceDocId) openPdfPreviewModal(deck.sourceDocId, page);
    });

    main.querySelectorAll('.js-review-difficult').forEach((btn) => {
      btn.addEventListener('click', () => {
        rebuildQueue(true);
        render();
      });
    });

    main.querySelector('.js-restart-full')?.addEventListener('click', () => {
      rebuildQueue(false);
      render();
    });

    main.querySelector('.js-add-card-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = main.querySelector('.js-new-q').value.trim();
      const a = main.querySelector('.js-new-a').value.trim();
      if (!q || !a) return;
      deck.cards = [...(deck.cards || []), { id: createId('card'), question: q, answer: a, sourcePage: null, sourceExcerpt: '' }];
      deck = saveDeck(deck);
      rebuildQueue(false);
      index = studyCards.length - 1;
      showToast('Flashcard added!', 'success');
      render();
    });

    main.querySelectorAll('.js-jump-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        index = Number(btn.dataset.idx);
        isFlipped = false;
        isComplete = false;
        render();
      });
    });

    main.querySelectorAll('.js-del-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cardId = btn.dataset.cardId;
        deck.cards = (deck.cards || []).filter((c) => c.id !== cardId);
        difficultIds.delete(cardId);
        deck = saveDeck(deck);
        rebuildQueue(false);
        showToast('Card deleted');
        render();
      });
    });
  }

  const onKeyDown = (e) => {
    if (!document.body.contains(main)) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if (isComplete || studyCards.length === 0) return;

    if (e.code === 'Space') {
      e.preventDefault();
      isFlipped = !isFlipped;
      main.querySelector('.js-flip-card')?.classList.toggle('is-flipped', isFlipped);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (index + 1 >= studyCards.length) isComplete = true;
      else { index += 1; isFlipped = false; }
      render();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (index > 0) { index -= 1; isFlipped = false; render(); }
    } else if (e.key.toLowerCase() === 'd' && studyCards[index]) {
      e.preventDefault();
      const id = studyCards[index].id;
      if (difficultIds.has(id)) difficultIds.delete(id);
      else difficultIds.add(id);
      render();
    }
  };

  window.onkeydown = onKeyDown;
  render();
}

if (activeDeckId) {
  renderStudyView(activeDeckId);
} else {
  await renderHub();
}
