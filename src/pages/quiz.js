import { icon } from '../../icons.js';
import { mountAppShell } from '../ui/appShell.js';
import {
  listDecks,
  getDeckById,
  getQuizAttemptById,
  saveQuizAttempt,
  updatePrefs
} from '../services/storageService.js';
import { mountGenerationPanel } from '../ui/generationPanel.js';
import { openPdfPreviewModal } from '../ui/pdfPreviewModal.js';
import { escapeHtml, renderEmptyState, showToast } from '../ui/states.js';

const { main } = await mountAppShell({
  activeNav: 'quiz',
  pageTitle: 'Quiz Assessment'
});

const params = new URL(window.location.href).searchParams;
const initialDocId = params.get('docId');
let activeDeckId = params.get('deckId');
const retryAttemptId = params.get('retryAttemptId');

async function renderHub() {
  const quizzes = listDecks().filter((d) => d.mode === 'quiz');

  main.innerHTML = `
    <div class="bento-grid">
      <section class="card bento-span-12">
        <div class="card-header">
          <div>
            <span class="card-eyebrow">Saved Quizzes</span>
            <h2>Choose a quiz or generate one from a PDF</h2>
          </div>
          <a href="upload.html" class="btn btn--sm">
            ${icon('upload')}
            <span>Upload New PDF</span>
          </a>
        </div>
        <div class="js-quiz-list"></div>
      </section>

      <section class="bento-span-12 js-quiz-gen-slot"></section>
    </div>
  `;

  const listEl = main.querySelector('.js-quiz-list');
  if (quizzes.length === 0) {
    listEl.innerHTML = renderEmptyState({
      iconName: 'clipboard-check',
      title: 'No quizzes generated yet',
      description: 'Select an uploaded PDF below to generate a strictly grounded multiple-choice quiz.'
    });
  } else {
    listEl.innerHTML = `
      <div class="bento-grid">
        ${quizzes
          .map(
            (q) => `
              <div class="card bento-span-4 card--interactive" style="box-shadow: var(--shadow-sm)">
                <div class="row-between">
                  <span class="badge badge--accent">${escapeHtml(q.difficulty || 'medium')}</span>
                  <span class="mono field-hint">${q.questions?.length || 0} questions</span>
                </div>
                <h3>${escapeHtml(q.title)}</h3>
                <p class="muted" style="font-size: 0.9rem">${escapeHtml(q.sourceDocName || q.description || '')}</p>
                <button type="button" class="btn btn--primary btn--sm js-start-quiz" data-deck-id="${escapeHtml(q.id)}" style="margin-top: auto">
                  ${icon('play')}
                  <span>Start Quiz</span>
                </button>
              </div>
            `
          )
          .join('')}
      </div>
    `;
  }

  listEl.querySelectorAll('.js-start-quiz').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeDeckId = btn.dataset.deckId;
      window.history.replaceState(null, '', `quiz.html?deckId=${encodeURIComponent(activeDeckId)}`);
      renderAssessment(activeDeckId);
    });
  });

  await mountGenerationPanel(main.querySelector('.js-quiz-gen-slot'), {
    initialDocId,
    defaultMode: 'quiz',
    lockMode: true,
    onSaved(deck) {
      activeDeckId = deck.id;
      window.history.replaceState(null, '', `quiz.html?deckId=${encodeURIComponent(deck.id)}`);
      renderAssessment(deck.id);
    }
  });
}

function renderAssessment(deckId) {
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
  let feedbackMode = 'immediate'; // 'immediate' | 'end'
  const selections = new Map(); // qIndex -> optionIndex
  const revealed = new Set(); // qIndex checked in immediate mode
  const startedAt = Date.now();

  function render() {
    const total = questions.length;
    const q = questions[currentIdx];
    const selectedOpt = selections.get(currentIdx);
    const isRevealed = feedbackMode === 'immediate' && revealed.has(currentIdx);
    const answeredCount = selections.size;
    const progressPct = Math.round(((currentIdx + 1) / total) * 100);

    main.innerHTML = `
      <div class="stack-md">
        <div class="card" style="padding: var(--space-4) var(--space-5)">
          <div class="row-between">
            <div class="row-wrap">
              <button type="button" class="btn btn--sm js-exit-quiz">
                ${icon('arrow-left')}
                <span>All Quizzes</span>
              </button>
              <div>
                <h2 style="font-size: 1.25rem">${escapeHtml(deck.title)}</h2>
                <div class="field-hint mono">
                  ${escapeHtml(deck.sourceDocName || 'PDF Quiz')} · ${escapeHtml(deck.difficulty || 'medium')}
                  ${retryAttemptId ? ' · Incorrect Retry' : ''}
                </div>
              </div>
            </div>

            <div class="tabs" role="group" aria-label="Feedback mode">
              <button type="button" class="tab-btn js-fb-mode ${feedbackMode === 'immediate' ? 'is-active' : ''}" data-mode="immediate">
                Immediate Feedback
              </button>
              <button type="button" class="tab-btn js-fb-mode ${feedbackMode === 'end' ? 'is-active' : ''}" data-mode="end">
                End-of-Quiz Exam
              </button>
            </div>
          </div>

          <div class="stack-sm" style="margin-top: 0.35rem">
            <div class="row-between">
              <span class="mono field-hint">Question ${currentIdx + 1} of ${total}</span>
              <span class="mono field-hint">${answeredCount}/${total} answered</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width: ${progressPct}%"></div>
            </div>
          </div>
        </div>

        <div class="study-stage">
          <section class="card">
            <div class="row-between">
              <span class="badge badge--accent">Question ${currentIdx + 1}</span>
              ${q.sourcePage ? `<span class="badge badge--lavender">PDF Page ${q.sourcePage}</span>` : ''}
            </div>

            <h3 style="font-size: clamp(1.2rem, 2.3vw, 1.55rem); line-height: 1.35">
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
                  <strong>${selectedOpt === q.correctIndex ? 'Correct!' : `Correct Answer: ${String.fromCharCode(65 + q.correctIndex)}`}</strong>
                  <div>${escapeHtml(q.explanation)}</div>
                  ${
                    q.sourceExcerpt
                      ? `<div class="field-hint mono">"${escapeHtml(q.sourceExcerpt)}" ${
                          deck.sourceDocId && q.sourcePage
                            ? `<button type="button" class="btn btn--sm btn--ghost js-cite-page" data-page="${q.sourcePage}">(Preview Page ${q.sourcePage})</button>`
                            : ''
                        }</div>`
                      : ''
                  }
                </div>
              </div>`
                : ''
            }

            <div class="row-between" style="padding-top: 0.5rem">
              <button type="button" class="btn js-prev-q" ${currentIdx === 0 ? 'disabled' : ''}>
                ${icon('arrow-left')}
                <span>Previous</span>
              </button>

              <div class="row-wrap">
                ${
                  feedbackMode === 'immediate' && !isRevealed
                    ? `<button type="button" class="btn btn--lavender js-check-q" ${selectedOpt === undefined ? 'disabled' : ''}>
                        ${icon('check')}
                        <span>Check Answer</span>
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

          <aside class="card card--subtle">
            <span class="card-eyebrow">Question Navigator</span>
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

            <div style="border-top: 1.5px solid var(--border-subtle); padding-top: 0.75rem" class="stack-sm">
              <div class="field-hint mono">Keys: 1–4 select · ←/→ navigate</div>
              <button type="button" class="btn btn--ink js-submit-quiz" style="width: 100%">
                ${icon('clipboard-check')}
                <span>Finish &amp; Score Quiz</span>
              </button>
            </div>
          </aside>
        </div>
      </div>
    `;

    wireEvents();
  }

  function submitQuiz() {
    if (selections.size < questions.length) {
      const remaining = questions.length - selections.size;
      const ok = window.confirm(`You still have ${remaining} unanswered ${remaining === 1 ? 'question' : 'questions'}. Submit quiz anyway?`);
      if (!ok) return;
    }

    let score = 0;
    const answers = questions.map((q, idx) => {
      const chosen = selections.has(idx) ? selections.get(idx) : null;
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

  function wireEvents() {
    main.querySelector('.js-exit-quiz')?.addEventListener('click', () => {
      activeDeckId = null;
      window.history.replaceState(null, '', 'quiz.html');
      renderHub();
    });

    main.querySelectorAll('.js-fb-mode').forEach((btn) => {
      btn.addEventListener('click', () => {
        feedbackMode = btn.dataset.mode;
        render();
      });
    });

    main.querySelectorAll('.js-quiz-opt').forEach((btn) => {
      btn.addEventListener('click', () => {
        selections.set(currentIdx, Number(btn.dataset.optIdx));
        render();
      });
    });

    main.querySelector('.js-check-q')?.addEventListener('click', () => {
      if (!selections.has(currentIdx)) {
        showToast('Select an answer first', 'warning');
        return;
      }
      revealed.add(currentIdx);
      render();
    });

    main.querySelector('.js-prev-q')?.addEventListener('click', () => {
      if (currentIdx > 0) {
        currentIdx -= 1;
        render();
      }
    });

    main.querySelector('.js-next-q')?.addEventListener('click', () => {
      if (currentIdx + 1 < questions.length) {
        currentIdx += 1;
        render();
      }
    });

    main.querySelectorAll('.js-nav-dot').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentIdx = Number(btn.dataset.idx);
        render();
      });
    });

    main.querySelectorAll('.js-submit-quiz').forEach((btn) => {
      btn.addEventListener('click', submitQuiz);
    });

    main.querySelector('.js-cite-page')?.addEventListener('click', (e) => {
      const page = Number(e.currentTarget.dataset.page);
      if (deck.sourceDocId) openPdfPreviewModal(deck.sourceDocId, page);
    });
  }

  window.onkeydown = (e) => {
    if (!document.body.contains(main)) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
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

  render();
}

if (activeDeckId) {
  renderAssessment(activeDeckId);
} else {
  await renderHub();
}
