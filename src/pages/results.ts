import { icon } from '../../icons.ts';
import { mountAppShell } from '../ui/appShell.ts';
import { getQuizAttemptById, listQuizAttempts } from '../services/storageService.ts';
import { openPdfPreviewModal } from '../ui/pdfPreviewModal.ts';
import { escapeHtml, formatDate, renderEmptyState } from '../ui/states.ts';

async function init(): Promise<void> {
  const { main, redirected } = await mountAppShell({
    activeNav: 'quiz',
    pageTitle: 'Quiz Results'
  });
  if (redirected || !main) return;
  const rootMain = main;

  const params = new URL(window.location.href).searchParams;
  const attemptId = params.get('attemptId');
  const allAttempts = listQuizAttempts();
  const attempt = attemptId ? getQuizAttemptById(attemptId) : allAttempts[0] || null;
  let filter: 'all' | 'incorrect' | 'correct' = 'all';

  function formatDuration(sec = 0): string {
    const s = Math.max(0, Number(sec) || 0);
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return m > 0 ? `${m}m ${rem}s` : `${rem}s`;
  }

  function render(): void {
    if (!attempt) {
      rootMain.innerHTML = renderEmptyState({
        iconName: 'chart-column',
        title: 'No quiz results yet',
        description: 'Complete a quiz to view your score and answer explanations.',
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

    rootMain.innerHTML = `
      <div class="stack-lg">
        <section class="card">
          <div class="row-between">
            <div class="stack-sm" style="gap: 0.3rem">
              <h1>${escapeHtml(attempt.deckTitle)}</h1>
              <div class="meta-line">
                <span>${attempt.score} / ${attempt.total} correct (${attempt.percentage}%)</span>
                <span aria-hidden="true">·</span>
                <span>${formatDuration(attempt.durationSec)}</span>
                <span aria-hidden="true">·</span>
                <span>${formatDate(attempt.completedAt)}</span>
              </div>
            </div>

            <div class="row-wrap">
              ${
                wrongCount > 0
                  ? `<a href="quiz.html?deckId=${encodeURIComponent(attempt.deckId)}&retryAttemptId=${encodeURIComponent(attempt.id)}" class="btn btn--primary">
                      ${icon('rotate')}
                      <span>Retry Missed (${wrongCount})</span>
                    </a>`
                  : ''
              }
              <a href="quiz.html?deckId=${encodeURIComponent(attempt.deckId)}" class="btn">
                ${icon('play')}
                <span>Retake Quiz</span>
              </a>
              <a href="dashboard.html" class="btn btn--ghost">Dashboard</a>
            </div>
          </div>
        </section>

        <section class="card">
          <div class="row-between">
            <h3>Answer Review</h3>
            <div class="tabs">
              <button type="button" class="tab-btn js-res-filter ${filter === 'all' ? 'is-active' : ''}" data-filter="all">
                All (${attempt.total})
              </button>
              <button type="button" class="tab-btn js-res-filter ${filter === 'incorrect' ? 'is-active' : ''}" data-filter="incorrect">
                Missed (${wrongCount})
              </button>
              <button type="button" class="tab-btn js-res-filter ${filter === 'correct' ? 'is-active' : ''}" data-filter="correct">
                Correct (${attempt.score})
              </button>
            </div>
          </div>

          <div class="divider-list">
            ${
              filteredAnswers.length === 0
                ? `<p class="muted" style="padding: 1rem 0">No questions match this filter.</p>`
                : filteredAnswers
                    .map(
                      (a, idx) => `
                    <div class="list-row" style="flex-direction: column; align-items: stretch; gap: 0.75rem; padding: 1.15rem 0">
                      <div class="row-between">
                        <span class="badge ${a.isCorrect ? 'badge--success' : 'badge--danger'}">
                          ${a.isCorrect ? 'Correct' : 'Incorrect'} · Question ${idx + 1}
                        </span>
                        ${
                          a.sourcePage
                            ? `<button type="button" class="btn btn--sm btn--ghost js-res-cite" data-page="${a.sourcePage}" ${
                                attempt.sourceDocId ? '' : 'disabled'
                              }>PDF Page ${a.sourcePage}</button>`
                            : ''
                        }
                      </div>

                      <div style="font-weight: 600; font-size: 1.02rem">${escapeHtml(a.question)}</div>

                      <div class="stack-sm" style="gap: 0.35rem">
                        ${(a.options || [])
                          .map((opt, oIdx) => {
                            const isRight = oIdx === a.correctIndex;
                            const isChosen = oIdx === a.chosenIndex;
                            let bg = 'var(--surface-primary)';
                            let border = 'var(--border-color)';
                            if (isRight) {
                              bg = 'var(--success-bg)';
                              border = 'var(--success)';
                            } else if (isChosen && !isRight) {
                              bg = 'var(--danger-bg)';
                              border = 'var(--danger)';
                            }
                            return `
                              <div style="padding: 0.5rem 0.75rem; border-radius: 8px; border: 1px solid ${border}; background: ${bg}; display: flex; justify-content: space-between; gap: 0.5rem; font-size: 0.92rem">
                                <span><strong class="mono">${String.fromCharCode(65 + oIdx)}.</strong> ${escapeHtml(opt)}</span>
                                <span class="field-hint">${isRight ? 'Correct' : isChosen ? 'Your answer' : ''}</span>
                              </div>
                            `;
                          })
                          .join('')}
                      </div>

                      <div class="field-hint" style="line-height: 1.5">
                        <strong>Explanation:</strong> ${escapeHtml(a.explanation)}
                      </div>
                    </div>
                  `
                    )
                    .join('')
            }
          </div>
        </section>
      </div>
    `;

    rootMain.querySelectorAll<HTMLButtonElement>('.js-res-filter').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.filter;
        filter = val === 'incorrect' || val === 'correct' ? val : 'all';
        render();
      });
    });

    rootMain.querySelectorAll<HTMLButtonElement>('.js-res-cite').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (attempt.sourceDocId) {
          openPdfPreviewModal(attempt.sourceDocId, Number(btn.dataset.page));
        }
      });
    });
  }

  render();
}

await init();
