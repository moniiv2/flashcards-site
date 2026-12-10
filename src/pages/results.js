import { icon } from '../../icons.js';
import { mountAppShell } from '../ui/appShell.js';
import { getQuizAttemptById, listQuizAttempts } from '../services/storageService.js';
import { openPdfPreviewModal } from '../ui/pdfPreviewModal.js';
import { escapeHtml, formatDate, renderEmptyState } from '../ui/states.js';

const { main } = await mountAppShell({
  activeNav: 'quiz',
  pageTitle: 'Quiz Results & Review'
});

const params = new URL(window.location.href).searchParams;
const attemptId = params.get('attemptId');
const allAttempts = listQuizAttempts();
const attempt = attemptId ? getQuizAttemptById(attemptId) : allAttempts[0] || null;

let filter = 'all'; // 'all' | 'incorrect' | 'correct'

function formatDuration(sec = 0) {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}m ${rem}s` : `${rem}s`;
}

function render() {
  if (!attempt) {
    main.innerHTML = renderEmptyState({
      iconName: 'chart-column',
      title: 'No quiz results yet',
      description: 'Complete a quiz to view your score breakdown, explanations, and PDF citations.',
      actionHtml: `<a href="quiz.html" class="btn btn--primary">${icon('clipboard-check')}<span>Go to Quizzes</span></a>`
    });
    return;
  }

  const wrongCount = attempt.total - attempt.score;
  const filteredAnswers = (attempt.answers || []).filter((a) => {
    if (filter === 'incorrect') return !a.isCorrect;
    if (filter === 'correct') return a.isCorrect;
    return true;
  });

  main.innerHTML = `
    <div class="bento-grid">
      <section class="card card--ink bento-span-8" style="justify-content: space-between">
        <div class="stack-sm">
          <span class="card-eyebrow">Quiz Performance Review</span>
          <h1>${escapeHtml(attempt.deckTitle)}</h1>
          <div class="row-wrap">
            <span class="badge" style="background: #262938; color: #fff; border-color: rgba(255,255,255,0.28)">
              ${escapeHtml(attempt.difficulty || 'medium')}
            </span>
            ${
              attempt.sourceDocName
                ? `<span class="badge" style="background: #262938; color: #fff; border-color: rgba(255,255,255,0.28)">PDF: ${escapeHtml(attempt.sourceDocName)}</span>`
                : ''
            }
            <span class="mono" style="font-size: 0.8rem; color: rgba(255,255,255,0.72)">${formatDate(attempt.completedAt)}</span>
          </div>
        </div>

        <div class="row-wrap" style="margin-top: 0.75rem">
          ${
            wrongCount > 0
              ? `<a href="quiz.html?deckId=${encodeURIComponent(attempt.deckId)}&retryAttemptId=${encodeURIComponent(attempt.id)}" class="btn btn--primary">
                  ${icon('rotate')}
                  <span>Retry Incorrect (${wrongCount})</span>
                </a>`
              : ''
          }
          <a href="quiz.html?deckId=${encodeURIComponent(attempt.deckId)}" class="btn" style="background: #fff">
            ${icon('play')}
            <span>Retake Full Quiz</span>
          </a>
          <a href="dashboard.html" class="btn btn--lavender">Dashboard</a>
        </div>
      </section>

      <section class="card ${attempt.percentage >= 70 ? 'card--sage' : 'card--amber'} bento-span-4" style="justify-content: center; text-align: center">
        <span class="card-eyebrow">Final Score</span>
        <div style="font-family: var(--font-display); font-size: 3.3rem; font-weight: 700; line-height: 1">
          ${attempt.percentage}%
        </div>
        <div style="font-weight: 700">${attempt.score} / ${attempt.total} correct</div>
        <div class="field-hint mono">Completed in ${formatDuration(attempt.durationSec)}</div>
      </section>

      <section class="card bento-span-12">
        <div class="row-between">
          <div>
            <span class="card-eyebrow">Answer Breakdown</span>
            <h3>Question-by-Question Review</h3>
          </div>
          <div class="tabs">
            <button type="button" class="tab-btn js-res-filter ${filter === 'all' ? 'is-active' : ''}" data-filter="all">
              All (${attempt.total})
            </button>
            <button type="button" class="tab-btn js-res-filter ${filter === 'incorrect' ? 'is-active' : ''}" data-filter="incorrect">
              Incorrect (${wrongCount})
            </button>
            <button type="button" class="tab-btn js-res-filter ${filter === 'correct' ? 'is-active' : ''}" data-filter="correct">
              Correct (${attempt.score})
            </button>
          </div>
        </div>

        <div class="stack-md">
          ${
            filteredAnswers.length === 0
              ? `<p class="muted">No questions match this filter.</p>`
              : filteredAnswers
                  .map((a, idx) => `
                    <div class="card" style="box-shadow: var(--shadow-xs); background: ${a.isCorrect ? 'var(--surface-elevated)' : '#fff8f7'}">
                      <div class="row-between">
                        <span class="badge ${a.isCorrect ? 'badge--success' : 'badge--danger'}">
                          ${a.isCorrect ? 'Correct' : 'Incorrect'} · Question ${idx + 1}
                        </span>
                        ${
                          a.sourcePage
                            ? `<button type="button" class="btn btn--sm btn--lavender js-res-cite" data-page="${a.sourcePage}" ${
                                attempt.sourceDocId ? '' : 'disabled'
                              }>PDF Page ${a.sourcePage}</button>`
                            : ''
                        }
                      </div>

                      <div style="font-weight: 700; font-size: 1.06rem">${escapeHtml(a.question)}</div>

                      <div class="stack-sm" style="gap: 0.35rem">
                        ${(a.options || [])
                          .map((opt, oIdx) => {
                            const isRight = oIdx === a.correctIndex;
                            const isChosen = oIdx === a.chosenIndex;
                            let bg = '#fff';
                            let border = 'var(--border-subtle)';
                            if (isRight) {
                              bg = 'var(--success-bg)';
                              border = 'var(--success)';
                            } else if (isChosen && !isRight) {
                              bg = 'var(--danger-bg)';
                              border = 'var(--danger)';
                            }
                            return `
                              <div style="padding: 0.5rem 0.75rem; border-radius: 10px; border: 1.5px solid ${border}; background: ${bg}; display: flex; justify-content: space-between; gap: 0.5rem">
                                <span><strong class="mono">${String.fromCharCode(65 + oIdx)}.</strong> ${escapeHtml(opt)}</span>
                                <span class="mono" style="font-size: 0.78rem">
                                  ${isRight ? 'Correct Answer' : isChosen ? 'Your Answer' : ''}
                                </span>
                              </div>
                            `;
                          })
                          .join('')}
                        ${
                          a.chosenIndex === null
                            ? `<div class="badge badge--warning" style="width: fit-content">Unanswered</div>`
                            : ''
                        }
                      </div>

                      <div class="alert alert--info" style="padding: 0.75rem 0.95rem">
                        ${icon('lightbulb')}
                        <div>
                          <strong>Explanation:</strong> ${escapeHtml(a.explanation)}
                          ${a.sourceExcerpt ? `<div class="field-hint mono" style="margin-top: 0.25rem">"${escapeHtml(a.sourceExcerpt)}"</div>` : ''}
                        </div>
                      </div>
                    </div>
                  `)
                  .join('')
          }
        </div>
      </section>
    </div>
  `;

  main.querySelectorAll('.js-res-filter').forEach((btn) => {
    btn.addEventListener('click', () => {
      filter = btn.dataset.filter;
      render();
    });
  });

  main.querySelectorAll('.js-res-cite').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (attempt.sourceDocId) {
        openPdfPreviewModal(attempt.sourceDocId, Number(btn.dataset.page));
      }
    });
  });
}

render();
