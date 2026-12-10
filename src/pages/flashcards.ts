import { icon } from '../../icons.ts';
import type { FlashcardItem, StudyDeck } from '../types.ts';
import { mountAppShell } from '../ui/appShell.ts';
import {
  listDecks,
  getDeckById,
  saveDeck,
  deleteDeck,
  createManualDeck,
  createId,
  logStudySession,
  updatePrefs
} from '../services/storageService.ts';
import { mountGenerationPanel } from '../ui/generationPanel.ts';
import { openPdfPreviewModal } from '../ui/pdfPreviewModal.ts';
import {
  escapeHtml,
  openConfirmDialog,
  openCreateDeckDialog,
  renderEmptyState,
  showToast
} from '../ui/states.ts';

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

async function init(): Promise<void> {
  const { main, redirected } = await mountAppShell({
    activeNav: 'flashcards',
    pageTitle: 'Flashcards'
  });
  if (redirected || !main) return;
  const rootMain = main;

  const params = new URL(window.location.href).searchParams;
  const initialDocId = params.get('docId');
  let activeDeckId = params.get('deckId');
  const legacyCourseIndex = params.get('courseIndex');

  if (!activeDeckId && legacyCourseIndex !== null) {
    const match = listDecks().find((d) => String(d.legacyCourseIndex) === String(legacyCourseIndex));
    if (match) activeDeckId = match.id;
  }

  let cleanupStudyKeys: (() => void) | null = null;

  async function renderHub(): Promise<void> {
    if (cleanupStudyKeys) {
      cleanupStudyKeys();
      cleanupStudyKeys = null;
    }

    const decks = listDecks().filter((d) => d.mode !== 'quiz');

    rootMain.innerHTML = `
      <div class="stack-lg">
        <section class="card">
          <div class="card-header">
            <div>
              <h2>Your Flashcard Decks</h2>
              <p class="muted" style="font-size: 0.9rem">Select a deck to study, or create a new one.</p>
            </div>
            <div class="row-wrap">
              <a href="upload.html" class="btn">${icon('upload')}<span>Upload PDF</span></a>
              <button type="button" class="btn btn--primary js-create-manual-btn">
                ${icon('plus')}
                <span>New Deck</span>
              </button>
            </div>
          </div>

          <div class="js-decks-grid"></div>
        </section>

        <section class="js-ai-gen-slot"></section>
      </div>
    `;

    const decksGrid = rootMain.querySelector<HTMLElement>('.js-decks-grid');
    if (decksGrid) {
      if (decks.length === 0) {
        decksGrid.innerHTML = renderEmptyState({
          iconName: 'layer-group',
          title: 'No flashcard decks yet',
          description: 'Create a custom deck, upload a PDF, or paste study notes below to generate flashcards.',
          actionHtml: `
            <button type="button" class="btn btn--primary js-empty-create-btn">
              ${icon('plus')}
              <span>Create Flashcard Deck</span>
            </button>
            <a href="upload.html" class="btn">
              ${icon('upload')}
              <span>Upload PDF</span>
            </a>
          `
        });
      } else {
        decksGrid.innerHTML = `
          <div class="bento-grid">
            ${decks
              .map((d) => {
                const count = d.cards?.length || 0;
                const originLabel = d.sourceType === 'manual' ? 'Manual' : d.sourceDocName || 'PDF';
                return `
                  <article class="card bento-span-4 card--interactive" style="padding: var(--space-5)">
                    <div class="row-between" style="align-items: flex-start">
                      <div class="stack-sm" style="gap: 0.25rem; min-width: 0; flex: 1">
                        <h3 style="overflow: hidden; text-overflow: ellipsis">${escapeHtml(d.title)}</h3>
                        <div class="meta-line">
                          <span>${count} ${count === 1 ? 'card' : 'cards'}</span>
                          <span aria-hidden="true">·</span>
                          <span>${escapeHtml(originLabel)}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        class="btn btn--sm btn--icon btn--ghost js-delete-deck"
                        data-deck-id="${escapeHtml(d.id)}"
                        data-deck-title="${escapeHtml(d.title)}"
                        aria-label="Delete ${escapeHtml(d.title)}"
                        title="Delete deck"
                      >
                        ${icon('trash')}
                      </button>
                    </div>

                    ${
                      d.description
                        ? `<p class="muted" style="font-size: 0.88rem">${escapeHtml(d.description)}</p>`
                        : ''
                    }

                    <div class="row-wrap" style="margin-top: auto">
                      <button type="button" class="btn btn--primary btn--sm js-open-deck" data-deck-id="${escapeHtml(d.id)}">
                        ${icon('play')}
                        <span>${count > 0 ? 'Study' : 'Add Cards'}</span>
                      </button>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>
        `;
      }

      decksGrid.querySelectorAll<HTMLButtonElement>('.js-open-deck').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.deckId || '';
          if (!id) return;
          activeDeckId = id;
          window.history.replaceState(null, '', `flashcards.html?deckId=${encodeURIComponent(id)}`);
          renderStudyView(id);
        });
      });

      decksGrid.querySelectorAll<HTMLButtonElement>('.js-delete-deck').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const deckId = btn.dataset.deckId || '';
          const deckTitle = btn.dataset.deckTitle || 'this deck';
          const ok = await openConfirmDialog({
            title: 'Delete deck?',
            message: `Remove "${deckTitle}" and all of its cards from this browser?`,
            confirmLabel: 'Delete',
            danger: true
          });
          if (!ok || !deckId) return;
          deleteDeck(deckId);
          showToast('Deck deleted');
          renderHub();
        });
      });
    }

    const handleCreateManual = async () => {
      const result = await openCreateDeckDialog({
        title: 'Create Flashcard Deck',
        submitLabel: 'Create & Add Cards'
      });
      if (!result) return;
      const deck = createManualDeck(result);
      activeDeckId = deck.id;
      window.history.replaceState(null, '', `flashcards.html?deckId=${encodeURIComponent(deck.id)}`);
      renderStudyView(deck.id, { openEditor: true });
    };

    rootMain.querySelector('.js-create-manual-btn')?.addEventListener('click', handleCreateManual);
    rootMain.querySelector('.js-empty-create-btn')?.addEventListener('click', handleCreateManual);

    await mountGenerationPanel(rootMain.querySelector<HTMLElement>('.js-ai-gen-slot'), {
      initialDocId,
      defaultMode: 'flashcards',
      lockMode: true,
      allowTextSource: true,
      onSaved(deck) {
        activeDeckId = deck.id;
        window.history.replaceState(null, '', `flashcards.html?deckId=${encodeURIComponent(deck.id)}`);
        renderStudyView(deck.id);
      }
    });
  }

  function renderStudyView(deckId: string, { openEditor = false }: { openEditor?: boolean } = {}): void {
    if (cleanupStudyKeys) {
      cleanupStudyKeys();
      cleanupStudyKeys = null;
    }

    const foundDeck = getDeckById(deckId);
    if (!foundDeck) {
      renderHub();
      return;
    }
    let deck: StudyDeck = foundDeck;

    updatePrefs({ lastDeckId: deck.id });

    let isShuffled = false;
    const difficultIds = new Set<string>();
    let studyCards: FlashcardItem[] = [...(deck.cards || [])];
    let index = 0;
    let isFlipped = false;
    let isComplete = false;
    let showEditor = openEditor || studyCards.length === 0;
    let editingCardId: string | null = null;
    let sessionLogged = false;
    let reviewingDifficultOnly = false;
    const startedAt = Date.now();

    function rebuildQueue(onlyDifficult = false): void {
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

    function render(): void {
      const total = studyCards.length;
      const currentCard = studyCards[index] || null;
      const pct = total > 0 ? Math.round(((isComplete ? total : index + 1) / total) * 100) : 0;
      const isDiff = currentCard ? difficultIds.has(currentCard.id) : false;

      rootMain.innerHTML = `
        <div class="${showEditor ? '' : 'study-centered'} stack-md">
          <div class="card" style="padding: var(--space-4) var(--space-5)">
            <div class="row-between">
              <div class="row-wrap">
                <button type="button" class="btn btn--sm js-back-hub">
                  ${icon('arrow-left')}
                  <span>Decks</span>
                </button>
                <div>
                  <h2 style="font-size: 1.15rem">${escapeHtml(deck.title)}</h2>
                  <div class="meta-line">
                    <span>${deck.sourceType === 'manual' ? 'Manual deck' : escapeHtml(deck.sourceDocName || 'PDF')}</span>
                    ${
                      total > 0
                        ? `<span aria-hidden="true">·</span><span class="mono">${Math.min(index + 1, total)} / ${total}</span>`
                        : ''
                    }
                    ${
                      difficultIds.size > 0
                        ? `<span aria-hidden="true">·</span><span>${difficultIds.size} flagged</span>`
                        : ''
                    }
                    ${reviewingDifficultOnly ? '<span aria-hidden="true">·</span><span>Reviewing flagged</span>' : ''}
                  </div>
                </div>
              </div>

              <div class="row-wrap">
                ${
                  difficultIds.size > 0 && !reviewingDifficultOnly
                    ? `<button type="button" class="btn btn--sm js-review-difficult">
                        ${icon('flag')}
                        <span>Review Flagged (${difficultIds.size})</span>
                      </button>`
                    : ''
                }
                <button type="button" class="btn btn--sm ${isShuffled ? 'btn--lavender' : ''} js-toggle-shuffle">
                  ${icon('shuffle')}
                  <span>${isShuffled ? 'Shuffled' : 'Shuffle'}</span>
                </button>
                <button type="button" class="btn btn--sm ${showEditor ? 'btn--lavender' : ''} js-toggle-editor">
                  ${icon('pen')}
                  <span>${showEditor ? 'Done Editing' : `Edit Cards (${deck.cards?.length || 0})`}</span>
                </button>
              </div>
            </div>

            ${
              total > 0
                ? `<div class="progress-track">
                    <div class="progress-fill" style="width: ${pct}%"></div>
                  </div>`
                : ''
            }
          </div>

          <div class="${showEditor ? 'study-stage' : 'study-stage--single'}">
            <div class="stack-md">
              ${
                total === 0
                  ? renderEmptyState({
                      iconName: 'layer-group',
                      title: 'No cards in this deck yet',
                      description: 'Add your first question and answer using the card editor.',
                      actionHtml: showEditor
                        ? ''
                        : `<button type="button" class="btn btn--primary js-open-editor-empty">${icon('plus')}<span>Add Cards</span></button>`
                    })
                  : isComplete || !currentCard
                  ? renderCompletionCard()
                  : renderFlashcard(currentCard, isDiff)
              }
            </div>

            ${showEditor ? renderEditorSidebar() : ''}
          </div>
        </div>
      `;

      wireStudyEvents(currentCard);
    }

    function renderFlashcard(card: FlashcardItem, isDiff: boolean): string {
      return `
        <div class="flip-scene">
          <div
            class="flip-card ${isFlipped ? 'is-flipped' : ''} js-flip-card"
            role="button"
            tabindex="0"
            aria-label="Flashcard — click or press Space to flip"
          >
            <div class="flip-face flip-face--front" aria-hidden="${isFlipped ? 'true' : 'false'}">
              <div class="row-between">
                <span class="card-eyebrow">Question</span>
                <span class="field-hint">Click card to flip</span>
              </div>
              <div class="flip-body">
                <div class="flip-question">${escapeHtml(card.question)}</div>
              </div>
              <div class="row-between">
                <span class="field-hint">Front</span>
                <button type="button" class="btn btn--sm btn--lavender js-show-answer">
                  ${icon('eye')}
                  <span>Show Answer</span>
                </button>
              </div>
            </div>

            <div class="flip-face flip-face--back" aria-hidden="${isFlipped ? 'false' : 'true'}">
              <div class="row-between">
                <span class="card-eyebrow" style="color: var(--accent-primary)">Answer</span>
                <button type="button" class="btn btn--sm btn--ghost js-flip-front">
                  ${icon('rotate')}
                  <span>Show Question</span>
                </button>
              </div>
              <div class="flip-body">
                <div class="flip-answer">${escapeHtml(card.answer)}</div>
                ${
                  card.sourcePage
                    ? `<div class="citation-box">
                        <div class="row-between">
                          <span class="mono" style="font-size: 0.78rem; font-weight: 600">PDF Page ${card.sourcePage}</span>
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
                <span class="field-hint">Back</span>
                <button type="button" class="btn btn--sm btn--primary js-next-card">
                  <span>${index + 1 === studyCards.length ? 'Finish' : 'Next Card'}</span>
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

          <div class="row-wrap">
            <button type="button" class="btn ${isDiff ? 'btn--lavender' : ''} js-mark-diff">
              ${icon('flag')}
              <span>${isDiff ? 'Flagged' : 'Flag for Review'}</span>
            </button>
            <button type="button" class="btn js-flip-btn">
              ${icon('rotate')}
              <span>Flip</span>
            </button>
          </div>

          <button type="button" class="btn btn--primary js-next-card-bottom">
            <span>${index + 1 === studyCards.length ? 'Finish' : 'Next'}</span>
            ${icon('arrow-right')}
          </button>
        </div>

        <p class="field-hint" style="text-align: center">
          Shortcuts: Space to flip · Left / Right arrows to move · D to flag
        </p>
      `;
    }

    function renderCompletionCard(): string {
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
        <div class="card" style="align-items: center; text-align: center; padding: var(--space-10) var(--space-6)">
          <div class="state-panel__icon" style="background: var(--success-bg); color: var(--success)">${icon('circle-check')}</div>
          <h2>Round Complete</h2>
          <p class="muted" style="max-width: 44ch">
            You reviewed ${studyCards.length} ${studyCards.length === 1 ? 'card' : 'cards'} in "${escapeHtml(deck.title)}".
            ${difficultIds.size > 0 ? `${difficultIds.size} ${difficultIds.size === 1 ? 'card is' : 'cards are'} flagged for review.` : ''}
          </p>
          <div class="row-wrap" style="margin-top: 0.5rem">
            ${
              difficultIds.size > 0
                ? `<button type="button" class="btn btn--primary js-review-difficult">
                    ${icon('flag')}
                    <span>Review Flagged (${difficultIds.size})</span>
                  </button>`
                : ''
            }
            <button type="button" class="btn btn--ink js-restart-full">
              ${icon('rotate')}
              <span>Study Again</span>
            </button>
            <a href="dashboard.html" class="btn">Dashboard</a>
          </div>
        </div>
      `;
    }

    function renderEditorSidebar(): string {
      const cards = deck.cards || [];
      const editingCard = editingCardId ? cards.find((c) => c.id === editingCardId) : null;

      return `
        <aside class="card" style="padding: var(--space-5)">
          <div class="row-between">
            <h3>${editingCard ? 'Edit Card' : 'Add Card'}</h3>
            ${
              editingCard
                ? `<button type="button" class="btn btn--sm btn--ghost js-cancel-edit">Cancel</button>`
                : ''
            }
          </div>

          <form class="stack-sm js-add-card-form">
            <div class="field">
              <label class="field-label" for="card-q-input">Question (Front)</label>
              <input
                id="card-q-input"
                class="input js-new-q"
                type="text"
                placeholder="Enter question..."
                value="${escapeHtml(editingCard?.question || '')}"
                required
              />
            </div>
            <div class="field">
              <label class="field-label" for="card-a-input">Answer (Back)</label>
              <textarea
                id="card-a-input"
                class="textarea js-new-a"
                placeholder="Enter answer..."
                rows="3"
                required
              >${escapeHtml(editingCard?.answer || '')}</textarea>
            </div>
            <button type="submit" class="btn btn--primary btn--sm">
              ${icon(editingCard ? 'check' : 'plus')}
              <span>${editingCard ? 'Save Changes' : 'Add Card'}</span>
            </button>
          </form>

          ${
            cards.length > 0
              ? `<div class="divider-list" style="max-height: 280px; overflow-y: auto; border-top: 1px solid var(--border-subtle); padding-top: 0.5rem">
                  ${cards
                    .map(
                      (c, i) => `
                      <div class="list-row" style="padding: 0.45rem 0; flex-wrap: nowrap">
                        <button type="button" class="btn btn--ghost btn--sm js-jump-card" data-card-id="${escapeHtml(c.id)}" data-idx="${i}" style="flex: 1; justify-content: flex-start; text-align: left; overflow: hidden; padding-left: 0.25rem">
                          <span class="mono" style="color: var(--brand-ink-muted)">${i + 1}.</span>
                          <span style="overflow: hidden; text-overflow: ellipsis">${escapeHtml(c.question)}</span>
                        </button>
                        <button type="button" class="btn btn--sm btn--icon btn--ghost js-edit-card" data-card-id="${escapeHtml(c.id)}" aria-label="Edit card" title="Edit">
                          ${icon('pen')}
                        </button>
                        <button type="button" class="btn btn--sm btn--icon btn--ghost js-del-card" data-card-id="${escapeHtml(c.id)}" aria-label="Delete card" title="Delete">
                          ${icon('trash')}
                        </button>
                      </div>
                    `
                    )
                    .join('')}
                </div>`
              : ''
          }
        </aside>
      `;
    }

    function wireStudyEvents(currentCard: FlashcardItem | null): void {
      rootMain.querySelector('.js-back-hub')?.addEventListener('click', () => {
        activeDeckId = null;
        window.history.replaceState(null, '', 'flashcards.html');
        renderHub();
      });

      rootMain.querySelector('.js-toggle-shuffle')?.addEventListener('click', () => {
        isShuffled = !isShuffled;
        rebuildQueue(reviewingDifficultOnly);
        render();
      });

      rootMain.querySelector('.js-toggle-editor')?.addEventListener('click', () => {
        showEditor = !showEditor;
        editingCardId = null;
        render();
      });

      rootMain.querySelector('.js-open-editor-empty')?.addEventListener('click', () => {
        showEditor = true;
        render();
      });

      const toggleFlip = (next?: boolean) => {
        if (!currentCard) return;
        isFlipped = typeof next === 'boolean' ? next : !isFlipped;
        const cardEl = rootMain.querySelector<HTMLElement>('.js-flip-card');
        if (cardEl) {
          cardEl.classList.toggle('is-flipped', isFlipped);
          cardEl.querySelector('.flip-face--front')?.setAttribute('aria-hidden', String(isFlipped));
          cardEl.querySelector('.flip-face--back')?.setAttribute('aria-hidden', String(!isFlipped));
        }
      };

      const flipCardEl = rootMain.querySelector<HTMLElement>('.js-flip-card');
      flipCardEl?.addEventListener('click', (e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('button, a')) return;
        toggleFlip();
      });
      flipCardEl?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          toggleFlip();
        }
      });

      rootMain.querySelector('.js-show-answer')?.addEventListener('click', () => toggleFlip(true));
      rootMain.querySelector('.js-flip-front')?.addEventListener('click', () => toggleFlip(false));
      rootMain.querySelector('.js-flip-btn')?.addEventListener('click', () => toggleFlip());

      rootMain.querySelectorAll('.js-mark-diff').forEach((btn) => {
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

      rootMain.querySelector('.js-next-card')?.addEventListener('click', goNext);
      rootMain.querySelector('.js-next-card-bottom')?.addEventListener('click', goNext);
      rootMain.querySelector('.js-prev-card')?.addEventListener('click', goPrev);

      rootMain.querySelector<HTMLButtonElement>('.js-cite-preview')?.addEventListener('click', (e) => {
        const page = Number((e.currentTarget as HTMLButtonElement).dataset.page);
        if (deck.sourceDocId) openPdfPreviewModal(deck.sourceDocId, page);
      });

      rootMain.querySelectorAll('.js-review-difficult').forEach((btn) => {
        btn.addEventListener('click', () => {
          rebuildQueue(true);
          render();
        });
      });

      rootMain.querySelector('.js-restart-full')?.addEventListener('click', () => {
        rebuildQueue(false);
        render();
      });

      rootMain.querySelector('.js-cancel-edit')?.addEventListener('click', () => {
        editingCardId = null;
        render();
      });

      rootMain.querySelector<HTMLFormElement>('.js-add-card-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const qInput = rootMain.querySelector<HTMLInputElement>('.js-new-q');
        const aInput = rootMain.querySelector<HTMLTextAreaElement>('.js-new-a');
        const q = qInput?.value.trim() || '';
        const a = aInput?.value.trim() || '';
        if (!q || !a) return;

        if (editingCardId) {
          const editedId = editingCardId;
          deck.cards = (deck.cards || []).map((c) =>
            c.id === editedId ? { ...c, question: q, answer: a } : c
          );
          editingCardId = null;
          deck = saveDeck(deck);
          rebuildQueue(false);
          const foundIdx = studyCards.findIndex((c) => c.id === editedId);
          index = foundIdx >= 0 ? foundIdx : 0;
          showToast('Flashcard updated', 'success');
        } else {
          const newCard: FlashcardItem = {
            id: createId('card'),
            question: q,
            answer: a,
            sourcePage: null,
            sourceExcerpt: ''
          };
          deck.cards = [...(deck.cards || []), newCard];
          deck = saveDeck(deck);
          rebuildQueue(false);
          const foundIdx = studyCards.findIndex((c) => c.id === newCard.id);
          index = foundIdx >= 0 ? foundIdx : studyCards.length - 1;
          showToast('Flashcard added', 'success');
        }
        render();
      });

      rootMain.querySelectorAll<HTMLButtonElement>('.js-jump-card').forEach((btn) => {
        btn.addEventListener('click', () => {
          const cardId = btn.dataset.cardId;
          const foundIdx = cardId ? studyCards.findIndex((c) => c.id === cardId) : -1;
          index = foundIdx >= 0 ? foundIdx : Number(btn.dataset.idx) || 0;
          isFlipped = false;
          isComplete = false;
          render();
        });
      });

      rootMain.querySelectorAll<HTMLButtonElement>('.js-edit-card').forEach((btn) => {
        btn.addEventListener('click', () => {
          editingCardId = btn.dataset.cardId || null;
          render();
          rootMain.querySelector<HTMLInputElement>('.js-new-q')?.focus();
        });
      });

      rootMain.querySelectorAll<HTMLButtonElement>('.js-del-card').forEach((btn) => {
        btn.addEventListener('click', () => {
          const cardId = btn.dataset.cardId;
          if (!cardId) return;
          if (editingCardId === cardId) editingCardId = null;
          deck.cards = (deck.cards || []).filter((c) => c.id !== cardId);
          difficultIds.delete(cardId);
          deck = saveDeck(deck);
          rebuildQueue(false);
          showToast('Card deleted');
          render();
        });
      });
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (!document.body.contains(rootMain) || !activeDeckId) return;
      const activeTag = document.activeElement?.tagName;
      if (activeTag && ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeTag)) return;
      if (document.querySelector('.modal-backdrop')) return;
      if (isComplete || studyCards.length === 0) return;

      if (e.code === 'Space') {
        e.preventDefault();
        isFlipped = !isFlipped;
        const cardEl = rootMain.querySelector<HTMLElement>('.js-flip-card');
        if (cardEl) {
          cardEl.classList.toggle('is-flipped', isFlipped);
          cardEl.querySelector('.flip-face--front')?.setAttribute('aria-hidden', String(isFlipped));
          cardEl.querySelector('.flip-face--back')?.setAttribute('aria-hidden', String(!isFlipped));
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (index + 1 >= studyCards.length) isComplete = true;
        else {
          index += 1;
          isFlipped = false;
        }
        render();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (index > 0) {
          index -= 1;
          isFlipped = false;
          render();
        }
      } else if (e.key.toLowerCase() === 'd' && studyCards[index]) {
        e.preventDefault();
        const id = studyCards[index].id;
        if (difficultIds.has(id)) difficultIds.delete(id);
        else difficultIds.add(id);
        render();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    cleanupStudyKeys = () => window.removeEventListener('keydown', onKeyDown);
    render();
  }

  if (activeDeckId) {
    renderStudyView(activeDeckId);
  } else {
    await renderHub();
  }
}

await init();
