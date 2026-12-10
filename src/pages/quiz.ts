import { icon } from '../../icons.ts';
import type { QuizAnswerRecord } from '../types.ts';
import { mountAppShell } from '../ui/appShell.ts';
import {
  listDecks,
  getDeckById,
  deleteDeck,
  getQuizAttemptById,
  saveQuizAttempt,
  updatePrefs
} from '../services/storageService.ts';
import { mountGenerationPanel } from '../ui/generationPanel.ts';
import { openPdfPreviewModal } from '../ui/pdfPreviewModal.ts';
import { escapeHtml, openConfirmDialog, renderEmptyState, showToast } from '../ui/states.ts';

async function init(): Promise<void> {
  const { main, redirected } = await mountAppShell({
    activeNav: 'quiz',
    pageTitle: 'Quizzes'
  });
  if (redirected || !main) return;
  const rootMain = main;

  const params = new URL(window.location.href).searchParams;
  const initialDocId = params.get('docId');
  let activeDeckId = params.get('deckId');
  const retryAttemptId = params.get('retryAttemptId');
  let cleanupKeys: (() => void) | null = null;

  async function renderHub(): Promise<void> {
    if (cleanupKeys) {
      cleanupKeys();
      cleanupKeys = null;
    }

    const quizzes = listDecks().filter((d) => d.mode === 'quiz');

    rootMain.innerHTML = `
      <div class="stack-lg">
        <section class="card">
          <div class="card-header">
            <div>
              <h2>Your Quizzes</h2>
              <p class="muted" style="font-size: 0.9rem">Practice multiple-choice questions generated from your PDFs or study notes.</p>
            </div>
            <a href="upload.html" class="btn btn--sm">
              ${icon('upload')}
              <span>Upload PDF</span>
            </a>
          </div>
          <div class="js-quiz-list"></div>
        </section>

        <section class="js-quiz-gen-slot"></section>
      </div>
    `;

    const listEl = rootMain.querySelector<HTMLElement>('.js-quiz-list');
    if (listEl) {
      if (quizzes.length === 0) {
        listEl.innerHTML = renderEmptyState({
          iconName: 'clipboard-check',
          title: 'No quizzes yet',
          description: 'Upload a PDF or paste your study notes below to generate a multiple-choice quiz.',
          actionHtml: `<a href="upload.html" class="btn btn--primary">${icon('upload')}<span>Upload PDF</span></a>`
        });
      } else {
        listEl.innerHTML = `
          <div class="bento-grid">
            ${quizzes
              .map((q) => {
                const count = q.questions?.length || 0;
                return `
                  <article class="card bento-span-4 card--interactive" style="padding: var(--space-5)">
                    <div class="row-between" style="align-items: flex-start">
                      <div class="stack-sm" style="gap: 0.25rem; min-width: 0; flex: 1">
                        <h3>${escapeHtml(q.title)}</h3>
                        <div class="meta-line">
                          <span>${count} questions</span>
                          <span aria-hidden="true">·</span>
                          <span>${escapeHtml(q.difficulty || 'medium')}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        class="btn btn--sm btn--icon btn--ghost js-del-quiz"
                        data-deck-id="${escapeHtml(q.id)}"
                        data-deck-title="${escapeHtml(q.title)}"
                        aria-label="Delete ${escapeHtml(q.title)}"
                      >
                        ${icon('trash')}
                      </button>
                    </div>
                    <div class="row-wrap" style="margin-top: auto">
                      <button type="button" class="btn btn--primary btn--sm js-start-quiz" data-deck-id="${escapeHtml(q.id)}">
                        ${icon('play')}
                        <span>Start Quiz</span>
                      </button>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>
        `;
      }

      listEl.querySelectorAll<HTMLButtonElement>('.js-start-quiz').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.deckId || '';
          if (!id) return;
          activeDeckId = id;
          window.history.replaceState(null, '', `quiz.html?deckId=${encodeURIComponent(id)}`);
          renderAssessment(id);
        });
      });

      listEl.querySelectorAll<HTMLButtonElement>('.js-del-quiz').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const deckId = btn.dataset.deckId || '';
          const deckTitle = btn.dataset.deckTitle || 'this quiz';
          const ok = await openConfirmDialog({
            title: 'Delete quiz?',
            message: `Remove "${deckTitle}" from this browser?`,
            confirmLabel: 'Delete',
            danger: true
          });
          if (!ok || !deckId) return;
          deleteDeck(deckId);
          showToast('Quiz deleted');
          renderHub();
        });
      });
    }

    await mountGenerationPanel(rootMain.querySelector<HTMLElement>('.js-quiz-gen-slot'), {
      initialDocId,
      defaultMode: 'quiz',
      lockMode: true,
      allowTextSource: true,
      onSaved(deck) {
        activeDeckId = deck.id;
        window.history.replaceState(null, '', `quiz.html?deckId=${encodeURIComponent(deck.id)}`);
        renderAssessment(deck.id);
      }
    });
  }

  function renderAssessment(deckId: string): void {
    if (cleanupKeys) {
      cleanupKeys();
      cleanupKeys = null;
    }

    const deck = getDeckById(deckId);
    if (!deck || !Array.isArray(deck.questions) || deck.questions.length === 0) {
      renderHub();
      return;
    }

    updatePrefs({ lastDeckId: deck.id });

    let questions = [...deck.questions];
    if (retryAttemptId) {
      const prev = getQuizAttemptById(retryAttemptId);
      if (prev && Array.isArray(prev.answers)) {
        const wrongIds = new Set(prev.answers.filter((a) => !a.isCorrect).map((a) => a.questionId));
        const subset = questions.filter((q) => wrongIds.has(q.id));
        if (subset.length > 0) questions = subset;
      }
    }

    let currentIdx = 0;
    let feedbackMode: 'immediate' | 'end' = 'immediate';
    const selections = new Map<number, number>();
    const revealed = new Set<number>();
    const startedAt = Date.now();

    function render(): void {
      if (!deck) return;
      const total = questions.length;
      const q = questions[currentIdx];
      const selectedOpt = selections.get(currentIdx);
      const isRevealed = feedbackMode === 'immediate' && revealed.has(currentIdx);
      const answeredCount = selections.size;
      const progressPct = Math.round(((currentIdx + 1) / total) * 100);

      rootMain.innerHTML = `
        <div class="stack-md">
          <div class="card" style="padding: var(--space-4) var(--space-5)">
            <div class="row-between">
              <div class="row-wrap">
                <button type="button" class="btn btn--sm js-exit-quiz">
                  ${icon('arrow-left')}
                  <span>Quizzes</span>
                </button>
                <div>
                  <h2 style="font-size: 1.15rem">${escapeHtml(deck.title)}</h2>
                  <div class="meta-line">
                    <span class="mono">Question ${currentIdx + 1} / ${total}</span>
                    <span aria-hidden="true">·</span>
                    <span class="mono">${answeredCount} answered</span>
                    ${retryAttemptId ? '<span aria-hidden="true">·</span><span>Incorrect retry</span>' : ''}
                  </div>
                </div>
              </div>

              <div class="tabs" role="group" aria-label="Feedback mode">
                <button type="button" class="tab-btn js-fb-mode ${feedbackMode === 'immediate' ? 'is-active' : ''}" data-mode="immediate">
                  Instant Feedback
                </button>
                <button type="button" class="tab-btn js-fb-mode ${feedbackMode === 'end' ? 'is-active' : ''}" data-mode="end">
                  Exam Mode
                </button>
              </div>
            </div>

            <div class="progress-track">
              <div class="progress-fill" style="width: ${progressPct}%"></div>
            </div>
          </div>

          <div class="study-stage">
            <section class="card">
              <div class="row-between">
                <span class="card-eyebrow">Question ${currentIdx + 1}</span>
                ${q.sourcePage ? `<span class="meta-line mono">PDF Page ${q.sourcePage}</span>` : ''}
              </div>

              <h3 style="font-size: clamp(1.15rem, 2vw, 1.4rem); line-height: 1.4">
                ${escapeHtml(q.question)}
              </h3>

              <div class="quiz-options">
                ${q.options
                  .map((opt, oIdx) => {
                    const isSelected = selectedOpt === oIdx;
                    let cls = 'quiz-option';
                    if (isRevealed) {
                      if (oIdx === q.correctIndex) cls += ' is-correct';
                      else if (isSelected) cls += ' is-wrong';
                    } else if (isSelected) {
                      cls += ' is-selected';
                    }
                    return `
                      <button
                        type="button"
                        class="${cls} js-quiz-opt"
                        data-opt-idx="${oIdx}"
                        ${isRevealed ? 'disabled' : ''}
                      >
                        <span class="quiz-letter">${String.fromCharCode(65 + oIdx)}</span>
                        <span>${escapeHtml(opt)}</span>
                      </button>
                    `;
                  })
                  .join('')}
              </div>

              ${
                isRevealed
                  ? `
                <div class="alert ${selectedOpt === q.correctIndex ? 'alert--success' : 'alert--warning'}">
                  ${icon(selectedOpt === q.correctIndex ? 'circle-check' : 'circle-info')}
                  <div class="stack-sm" style="gap: 0.25rem; flex: 1">
                    <strong>${selectedOpt === q.correctIndex ? 'Correct' : `Correct Answer: ${String.fromCharCode(65 + q.correctIndex)}`}</strong>
                    <div>${escapeHtml(q.explanation)}</div>
                    ${
                      q.sourceExcerpt
                        ? `<div class="field-hint mono">"${escapeHtml(q.sourceExcerpt)}" ${
                            deck.sourceDocId && q.sourcePage
                              ? `<button type="button" class="btn btn--sm btn--ghost js-cite-page" data-page="${q.sourcePage}">View Page ${q.sourcePage}</button>`
                              : ''
                          }</div>`
                        : ''
                    }
                  </div>
                </div>`
                  : ''
              }

              <div class="row-between" style="padding-top: 0.4rem">
                <button type="button" class="btn js-prev-q" ${currentIdx === 0 ? 'disabled' : ''}>
                  ${icon('arrow-left')}
                  <span>Previous</span>
                </button>

                <div class="row-wrap">
                  ${
                    feedbackMode === 'immediate' && !isRevealed
                      ? `<button type="button" class="btn btn--lavender js-check-q" ${selectedOpt === undefined ? 'disabled' : ''}>
                          ${icon('check')}
                          <span>Check</span>
                        </button>`
                      : ''
                  }
                  ${
                    currentIdx + 1 < total
                      ? `<button type="button" class="btn btn--primary js-next-q">
                          <span>Next</span>
                          ${icon('arrow-right')}
                        </button>`
                      : `<button type="button" class="btn btn--primary js-submit-quiz">
                          ${icon('clipboard-check')}
                          <span>Submit Quiz</span>
                        </button>`
                  }
                </div>
              </div>
            </section>

            <aside class="card card--subtle" style="padding: var(--space-5)">
              <span class="card-eyebrow">Questions</span>
              <div class="q-nav-grid">
                ${questions
                  .map((_, idx) => {
                    const cls = [
                      'q-nav-dot',
                      idx === currentIdx ? 'is-current' : '',
                      selections.has(idx) ? 'is-answered' : ''
                    ]
                      .filter(Boolean)
                      .join(' ');
                    return `<button type="button" class="${cls} js-nav-dot" data-idx="${idx}">${idx + 1}</button>`;
                  })
                  .join('')}
              </div>

              <div style="border-top: 1px solid var(--border-subtle); padding-top: 0.75rem" class="stack-sm">
                <div class="field-hint">Keys: 1–4 select · Left/Right move</div>
                <button type="button" class="btn btn--ink js-submit-quiz" style="width: 100%">
                  ${icon('clipboard-check')}
                  <span>Submit Quiz</span>
                </button>
              </div>
            </aside>
          </div>
        </div>
      `;

      wireEvents();
    }

    async function submitQuiz(): Promise<void> {
      if (!deck) return;
      if (selections.size < questions.length) {
        const remaining = questions.length - selections.size;
        const ok = await openConfirmDialog({
          title: 'Submit incomplete quiz?',
          message: `You have ${remaining} unanswered ${remaining === 1 ? 'question' : 'questions'}. Submit anyway?`,
          confirmLabel: 'Submit Quiz'
        });
        if (!ok) return;
      }

      let score = 0;
      const answers: QuizAnswerRecord[] = questions.map((q, idx) => {
        const chosen = selections.has(idx) ? (selections.get(idx) ?? null) : null;
        const isCorrect = chosen === q.correctIndex;
        if (isCorrect) score += 1;
        return {
          questionId: q.id,
          question: q.question,
          options: q.options,
          chosenIndex: chosen,
          correctIndex: q.correctIndex,
          isCorrect,
          explanation: q.explanation,
          sourcePage: q.sourcePage,
          sourceExcerpt: q.sourceExcerpt
        };
      });

      const total = questions.length;
      const percentage = Math.round((score / total) * 100);
      const attempt = saveQuizAttempt({
        deckId: deck.id,
        deckTitle: deck.title,
        sourceDocId: deck.sourceDocId || null,
        sourceDocName: deck.sourceDocName || '',
        difficulty: deck.difficulty || 'medium',
        score,
        total,
        percentage,
        durationSec: Math.round((Date.now() - startedAt) / 1000),
        answers
      });

      window.location.href = `results.html?attemptId=${encodeURIComponent(attempt.id)}`;
    }

    function wireEvents(): void {
      rootMain.querySelector('.js-exit-quiz')?.addEventListener('click', () => {
        activeDeckId = null;
        window.history.replaceState(null, '', 'quiz.html');
        renderHub();
      });

      rootMain.querySelectorAll<HTMLButtonElement>('.js-fb-mode').forEach((btn) => {
        btn.addEventListener('click', () => {
          feedbackMode = btn.dataset.mode === 'end' ? 'end' : 'immediate';
          render();
        });
      });

      rootMain.querySelectorAll<HTMLButtonElement>('.js-quiz-opt').forEach((btn) => {
        btn.addEventListener('click', () => {
          selections.set(currentIdx, Number(btn.dataset.optIdx));
          render();
        });
      });

      rootMain.querySelector('.js-check-q')?.addEventListener('click', () => {
        if (!selections.has(currentIdx)) {
          showToast('Select an answer first', 'warning');
          return;
        }
        revealed.add(currentIdx);
        render();
      });

      rootMain.querySelector('.js-prev-q')?.addEventListener('click', () => {
        if (currentIdx > 0) {
          currentIdx -= 1;
          render();
        }
      });

      rootMain.querySelector('.js-next-q')?.addEventListener('click', () => {
        if (currentIdx + 1 < questions.length) {
          currentIdx += 1;
          render();
        }
      });

      rootMain.querySelectorAll<HTMLButtonElement>('.js-nav-dot').forEach((btn) => {
        btn.addEventListener('click', () => {
          currentIdx = Number(btn.dataset.idx);
          render();
        });
      });

      rootMain.querySelectorAll('.js-submit-quiz').forEach((btn) => {
        btn.addEventListener('click', submitQuiz);
      });

      rootMain.querySelector<HTMLButtonElement>('.js-cite-page')?.addEventListener('click', (e) => {
        const page = Number((e.currentTarget as HTMLButtonElement).dataset.page);
        if (deck?.sourceDocId) openPdfPreviewModal(deck.sourceDocId, page);
      });
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (!document.body.contains(rootMain) || !activeDeckId) return;
      const activeTag = document.activeElement?.tagName;
      if (activeTag && ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeTag)) return;
      if (document.querySelector('.modal-backdrop')) return;
      if (['1', '2', '3', '4'].includes(e.key) && !(feedbackMode === 'immediate' && revealed.has(currentIdx))) {
        const optIdx = Number(e.key) - 1;
        if (questions[currentIdx]?.options?.[optIdx] !== undefined) {
          selections.set(currentIdx, optIdx);
          render();
        }
      } else if (e.key === 'ArrowRight' && currentIdx + 1 < questions.length) {
        currentIdx += 1;
        render();
      } else if (e.key === 'ArrowLeft' && currentIdx > 0) {
        currentIdx -= 1;
        render();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    cleanupKeys = () => window.removeEventListener('keydown', onKeyDown);
    render();
  }

  if (activeDeckId) {
    renderAssessment(activeDeckId);
  } else {
    await renderHub();
  }
}

await init();
