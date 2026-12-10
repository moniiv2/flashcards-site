import { icon } from '../../icons.ts';
import { mountAppShell } from '../ui/appShell.ts';
import {
  listDocuments,
  listDecks,
  listQuizAttempts,
  listStudySessions,
  getPrefs
} from '../services/storageService.ts';
import { formatFileSize } from '../services/pdfService.ts';
import { escapeHtml, formatDate, renderEmptyState } from '../ui/states.ts';
import { openPdfPreviewModal } from '../ui/pdfPreviewModal.ts';

async function init(): Promise<void> {
  const { main, session, redirected } = await mountAppShell({
    activeNav: 'dashboard',
    pageTitle: 'Dashboard'
  });
  if (redirected || !main) return;

  const [docs, decks, attempts, sessions] = await Promise.all([
    listDocuments(),
    Promise.resolve(listDecks()),
    Promise.resolve(listQuizAttempts()),
    Promise.resolve(listStudySessions())
  ]);

  const prefs = getPrefs();
  const firstName = session.user?.name ? session.user.name.split(' ')[0] : 'Learner';
  const flashcardDecks = decks.filter((d) => d.mode !== 'quiz');
  const totalCardsReviewed = sessions.reduce((sum, s) => sum + Number(s.cardsReviewed || 0), 0);
  const avgQuizPct =
    attempts.length > 0
      ? Math.round(attempts.reduce((sum, a) => sum + Number(a.percentage || 0), 0) / attempts.length)
      : null;

  const continueDeck = decks.find((d) => d.id === prefs.lastDeckId) || decks[0] || null;
  const continueHref = continueDeck
    ? continueDeck.mode === 'quiz'
      ? `quiz.html?deckId=${encodeURIComponent(continueDeck.id)}`
      : `flashcards.html?deckId=${encodeURIComponent(continueDeck.id)}`
    : 'upload.html';

  const recentDecksHtml =
    decks.length === 0
      ? renderEmptyState({
          iconName: 'layer-group',
          title: 'No study sets yet',
          description: 'Upload a PDF or create a manual flashcard deck to get started.',
          actionHtml: `
            <a href="upload.html" class="btn btn--primary btn--sm">${icon('upload')}<span>Upload PDF</span></a>
            <a href="flashcards.html" class="btn btn--sm">${icon('layer-group')}<span>Flashcards</span></a>
          `
        })
      : `
        <div class="divider-list">
          ${decks
            .slice(0, 5)
            .map((d) => {
              const isQuiz = d.mode === 'quiz';
              const count = isQuiz ? d.questions?.length || 0 : d.cards?.length || 0;
              const href = isQuiz
                ? `quiz.html?deckId=${encodeURIComponent(d.id)}`
                : `flashcards.html?deckId=${encodeURIComponent(d.id)}`;
              return `
                <div class="list-row">
                  <div style="min-width: 0; flex: 1">
                    <div style="font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${escapeHtml(d.title)}</div>
                    <div class="meta-line">
                      <span>${isQuiz ? 'Quiz' : 'Flashcards'}</span>
                      <span aria-hidden="true">·</span>
                      <span>${count} ${isQuiz ? 'questions' : 'cards'}</span>
                      <span aria-hidden="true">·</span>
                      <span>${escapeHtml(d.sourceDocName || 'Manual')}</span>
                    </div>
                  </div>
                  <a href="${href}" class="btn btn--sm">
                    ${icon('play')}
                    <span>${isQuiz ? 'Start' : 'Study'}</span>
                  </a>
                </div>
              `;
            })
            .join('')}
        </div>
      `;

  const recentDocsHtml =
    docs.length === 0
      ? renderEmptyState({
          iconName: 'file-pdf',
          title: 'No PDFs uploaded',
          description: 'Upload lecture slides or study guides to generate flashcards and quizzes.',
          actionHtml: `<a href="upload.html" class="btn btn--primary btn--sm">${icon('upload')}<span>Upload PDF</span></a>`
        })
      : `
        <div class="divider-list">
          ${docs
            .slice(0, 5)
            .map((doc) => {
              const linkedCount = decks.filter((d) => d.sourceDocId === doc.id).length;
              return `
                <div class="list-row">
                  <div style="min-width: 0; flex: 1">
                    <div style="font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${escapeHtml(doc.name)}</div>
                    <div class="meta-line">
                      <span>${doc.pageCount} pages</span>
                      <span aria-hidden="true">·</span>
                      <span>${formatFileSize(doc.size)}</span>
                      <span aria-hidden="true">·</span>
                      <span>${linkedCount} ${linkedCount === 1 ? 'set' : 'sets'}</span>
                    </div>
                  </div>
                  <div class="row-wrap" style="gap: 0.4rem">
                    <button type="button" class="btn btn--sm btn--ghost js-preview-doc" data-doc-id="${escapeHtml(doc.id)}" title="Preview PDF" aria-label="Preview ${escapeHtml(doc.name)}">
                      ${icon('eye')}
                    </button>
                    <a href="flashcards.html?docId=${encodeURIComponent(doc.id)}" class="btn btn--sm">Cards</a>
                    <a href="quiz.html?docId=${encodeURIComponent(doc.id)}" class="btn btn--sm">Quiz</a>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `;

  main.innerHTML = `
    <div class="stack-lg">
      <section class="card card--lavender">
        <div class="row-between">
          <div class="stack-sm" style="gap: 0.25rem">
            <h1>Welcome back, ${escapeHtml(firstName)}</h1>
            <p class="muted">
              ${
                continueDeck
                  ? `Ready to continue "${escapeHtml(continueDeck.title)}"?`
                  : 'Upload a PDF to generate flashcards and quizzes, or create a deck manually.'
              }
            </p>
          </div>
          <div class="row-wrap">
            ${
              continueDeck
                ? `<a href="${continueHref}" class="btn btn--primary">
                    ${icon('play')}
                    <span>Resume ${continueDeck.mode === 'quiz' ? 'Quiz' : 'Studying'}</span>
                  </a>`
                : `<a href="upload.html" class="btn btn--primary">
                    ${icon('upload')}
                    <span>Upload PDF</span>
                  </a>`
            }
            <a href="flashcards.html" class="btn">
              ${icon('layer-group')}
              <span>Flashcards</span>
            </a>
            <a href="quiz.html" class="btn">
              ${icon('clipboard-check')}
              <span>Quizzes</span>
            </a>
          </div>
        </div>
      </section>

      <section class="bento-grid">
        <div class="card card--lavender bento-span-4" style="padding: var(--space-5)">
          <span class="card-eyebrow">Study Sets</span>
          <div class="tabular" style="font-size: 1.85rem; font-weight: 800">${decks.length}</div>
          <div class="field-hint">${flashcardDecks.length} flashcard decks · ${decks.length - flashcardDecks.length} quizzes</div>
        </div>

        <div class="card card--sage bento-span-4" style="padding: var(--space-5)">
          <span class="card-eyebrow">Cards &amp; Questions Practiced</span>
          <div class="tabular" style="font-size: 1.85rem; font-weight: 800">${totalCardsReviewed}</div>
          <div class="field-hint">Across ${sessions.length} ${sessions.length === 1 ? 'session' : 'sessions'}</div>
        </div>

        <div class="card card--amber bento-span-4" style="padding: var(--space-5)">
          <span class="card-eyebrow">Average Quiz Score</span>
          <div class="tabular" style="font-size: 1.85rem; font-weight: 800">${avgQuizPct !== null ? `${avgQuizPct}%` : '—'}</div>
          <div class="field-hint">
            ${
              attempts[0]
                ? `<a href="results.html?attemptId=${encodeURIComponent(attempts[0].id)}" style="color: var(--accent-primary); font-weight: 700">View latest results</a>`
                : 'No quizzes completed yet'
            }
          </div>
        </div>
      </section>

      <section class="bento-grid">
        <div class="card bento-span-6">
          <div class="card-header">
            <h3>Recent Study Sets</h3>
            <a href="library.html?tab=decks" class="btn btn--sm btn--ghost">View all</a>
          </div>
          ${recentDecksHtml}
        </div>

        <div class="card bento-span-6">
          <div class="card-header">
            <h3>Recent PDFs</h3>
            <a href="library.html" class="btn btn--sm btn--ghost">View all</a>
          </div>
          ${recentDocsHtml}
        </div>
      </section>

      ${
        sessions.length > 0
          ? `
        <section class="card">
          <div class="card-header">
            <h3>Recent Activity</h3>
            ${
              attempts[0]
                ? `<a href="results.html?attemptId=${encodeURIComponent(attempts[0].id)}" class="btn btn--sm btn--ghost">Latest Quiz Review</a>`
                : ''
            }
          </div>
          <div class="divider-list">
            ${sessions
              .slice(0, 4)
              .map(
                (s) => `
              <div class="list-row">
                <div>
                  <div style="font-weight: 600">${escapeHtml(s.deckTitle || 'Study Session')}</div>
                  <div class="meta-line">
                    <span>${s.mode === 'quiz' ? `Score: ${s.scorePercentage}%` : `${s.cardsReviewed} cards reviewed`}</span>
                    <span aria-hidden="true">·</span>
                    <span>${formatDate(s.completedAt)}</span>
                  </div>
                </div>
              </div>
            `
              )
              .join('')}
          </div>
        </section>`
          : ''
      }
    </div>
  `;

  main.querySelectorAll<HTMLButtonElement>('.js-preview-doc').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.docId) openPdfPreviewModal(btn.dataset.docId);
    });
  });
}

await init();
