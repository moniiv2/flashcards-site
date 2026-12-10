import { icon } from '../../icons.js';
import { mountAppShell } from '../ui/appShell.js';
import {
  listDocuments,
  listDecks,
  listQuizAttempts,
  listStudySessions,
  getPrefs
} from '../services/storageService.js';
import { formatFileSize } from '../services/pdfService.js';
import { escapeHtml, formatDate, renderEmptyState } from '../ui/states.js';
import { openPdfPreviewModal } from '../ui/pdfPreviewModal.js';

const { main, session } = await mountAppShell({
  activeNav: 'dashboard',
  pageTitle: 'Dashboard'
});

const [docs, decks, attempts, sessions] = await Promise.all([
  listDocuments(),
  Promise.resolve(listDecks()),
  Promise.resolve(listQuizAttempts()),
  Promise.resolve(listStudySessions())
]);

const prefs = getPrefs();
const firstName = session.user?.name ? session.user.name.split(' ')[0] : 'Learner';

const flashcardDecks = decks.filter((d) => d.mode !== 'quiz');
const quizDecks = decks.filter((d) => d.mode === 'quiz');
const totalCards = flashcardDecks.reduce((sum, d) => sum + (d.cards?.length || 0), 0);

const avgQuizPct =
  attempts.length > 0
    ? Math.round(attempts.reduce((sum, a) => sum + Number(a.percentage || 0), 0) / attempts.length)
    : null;

const totalCardsReviewed = sessions.reduce((sum, s) => sum + Number(s.cardsReviewed || 0), 0);
const continueDeck =
  decks.find((d) => d.id === prefs.lastDeckId) || decks[0] || null;

const continueHtml = continueDeck
  ? `
    <div class="stack-sm">
      <div class="row-between">
        <span class="badge ${continueDeck.mode === 'quiz' ? 'badge--accent' : 'badge--lavender'}">
          ${continueDeck.mode === 'quiz' ? 'Quiz' : 'Flashcards'}
        </span>
        <span class="field-hint mono">${escapeHtml(continueDeck.sourceDocName || 'Manual Deck')}</span>
      </div>
      <h3>${escapeHtml(continueDeck.title)}</h3>
      <p class="muted">
        ${
          continueDeck.mode === 'quiz'
            ? `${continueDeck.questions?.length || 0} multiple-choice questions`
            : `${continueDeck.cards?.length || 0} study cards`
        }
      </p>
      <div class="row-wrap" style="margin-top: 0.4rem">
        <a
          href="${continueDeck.mode === 'quiz' ? `quiz.html?deckId=${encodeURIComponent(continueDeck.id)}` : `flashcards.html?deckId=${encodeURIComponent(continueDeck.id)}`}"
          class="btn btn--primary"
        >
          ${icon('play')}
          <span>Resume ${continueDeck.mode === 'quiz' ? 'Quiz' : 'Studying'}</span>
        </a>
      </div>
    </div>
  `
  : renderEmptyState({
      iconName: 'wand-magic-sparkles',
      title: 'No active deck yet',
      description: 'Upload a PDF to generate flashcards or quizzes with Gemini, or build a manual deck.',
      actionHtml: `
        <a href="upload.html" class="btn btn--primary btn--sm">
          ${icon('upload')}<span>Upload PDF</span>
        </a>
        <a href="flashcards.html" class="btn btn--sm">
          ${icon('plus')}<span>Create Manual Deck</span>
        </a>
      `
    });

const recentDocsHtml =
  docs.length === 0
    ? renderEmptyState({
        iconName: 'file-pdf',
        title: 'No PDFs uploaded yet',
        description: 'Your uploaded PDFs are stored locally in IndexedDB and linked to generated study sets.',
        actionHtml: `<a href="upload.html" class="btn btn--primary btn--sm">${icon('upload')}<span>Upload your first PDF</span></a>`
      })
    : `
      <div class="stack-sm">
        ${docs
          .slice(0, 4)
          .map((doc) => {
            const linkedCount = decks.filter((d) => d.sourceDocId === doc.id).length;
            return `
              <div class="row-between" style="padding: 0.75rem 0.9rem; border: 1.5px solid var(--brand-ink); border-radius: 12px; background: var(--surface-elevated)">
                <div style="min-width: 0; flex: 1">
                  <div style="font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${escapeHtml(doc.name)}</div>
                  <div class="field-hint mono">${doc.pageCount} pages · ${formatFileSize(doc.size)} · ${linkedCount} sets</div>
                </div>
                <div class="row-wrap">
                  <button type="button" class="btn btn--sm btn--ghost js-preview-doc" data-doc-id="${escapeHtml(doc.id)}" title="Preview PDF">
                    ${icon('eye')}
                  </button>
                  <a href="flashcards.html?docId=${encodeURIComponent(doc.id)}" class="btn btn--sm btn--lavender">Cards</a>
                  <a href="quiz.html?docId=${encodeURIComponent(doc.id)}" class="btn btn--sm btn--sage">Quiz</a>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;

const recentDecksHtml =
  decks.length === 0
    ? renderEmptyState({
        iconName: 'layer-group',
        title: 'No study sets yet',
        description: 'Generate AI flashcards or a quiz from a PDF, or create a manual flashcard set.',
        actionHtml: `<a href="library.html" class="btn btn--sm">Open Library</a>`
      })
    : `
      <div class="stack-sm">
        ${decks
          .slice(0, 4)
          .map((d) => {
            const count = d.mode === 'quiz' ? d.questions?.length || 0 : d.cards?.length || 0;
            const href =
              d.mode === 'quiz'
                ? `quiz.html?deckId=${encodeURIComponent(d.id)}`
                : `flashcards.html?deckId=${encodeURIComponent(d.id)}`;
            return `
              <a href="${href}" class="row-between" style="padding: 0.75rem 0.9rem; border: 1.5px solid var(--brand-ink); border-radius: 12px; background: var(--surface-primary)">
                <div style="min-width: 0; flex: 1">
                  <div style="font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${escapeHtml(d.title)}</div>
                  <div class="field-hint mono">${d.mode === 'quiz' ? `${count} questions` : `${count} cards`} · ${escapeHtml(d.sourceDocName || 'Manual')}</div>
                </div>
                <span class="badge ${d.mode === 'quiz' ? 'badge--accent' : 'badge--lavender'}">
                  ${d.mode === 'quiz' ? 'Quiz' : 'Cards'}
                </span>
              </a>
            `;
          })
          .join('')}
      </div>
    `;

const activityHtml =
  sessions.length === 0 && attempts.length === 0
    ? `<p class="muted">Complete a flashcard study round or quiz to see your real performance history here.</p>`
    : `
      <div class="stack-sm">
        ${sessions
          .slice(0, 5)
          .map((s) => `
            <div class="row-between" style="padding: 0.6rem 0; border-bottom: 1px solid var(--border-subtle)">
              <div>
                <div style="font-weight: 600">${escapeHtml(s.deckTitle || 'Study Session')}</div>
                <div class="field-hint mono">${s.mode === 'quiz' ? `Quiz score: ${s.scorePercentage}%` : `${s.cardsReviewed} cards reviewed`} · ${formatDate(s.completedAt)}</div>
              </div>
              <span class="badge ${s.mode === 'quiz' ? (s.scorePercentage >= 70 ? 'badge--success' : 'badge--warning') : 'badge--lavender'}">
                ${s.mode === 'quiz' ? `${s.scorePercentage}%` : 'Studied'}
              </span>
            </div>
          `)
          .join('')}
      </div>
    `;

main.innerHTML = `
  <div class="bento-grid">
    <!-- Welcome Bento Card -->
    <section class="card card--ink bento-span-8" style="justify-content: space-between">
      <div class="stack-sm">
        <span class="card-eyebrow">Study Command Center</span>
        <h1>Welcome back, ${escapeHtml(firstName)}</h1>
        <p style="color: rgba(255,255,255,0.78); max-width: 56ch">
          Upload a PDF to generate strictly document-grounded flashcards and quizzes with Gemini, or pick up right where you left off.
        </p>
      </div>
      <div class="row-wrap" style="margin-top: 0.5rem">
        <a href="upload.html" class="btn btn--primary">
          ${icon('upload')}
          <span>Upload PDF &amp; Generate</span>
        </a>
        <a href="flashcards.html" class="btn" style="background: #fff">
          ${icon('layer-group')}
          <span>Flashcard Studio</span>
        </a>
        <a href="quiz.html" class="btn btn--lavender">
          ${icon('clipboard-check')}
          <span>Take a Quiz</span>
        </a>
      </div>
    </section>

    <!-- Continue Learning -->
    <section class="card card--amber bento-span-4">
      <div class="card-header">
        <span class="card-eyebrow">Continue Learning</span>
        ${icon('bolt')}
      </div>
      ${continueHtml}
    </section>

    <!-- Real Metrics Row -->
    <section class="card bento-span-4">
      <span class="card-eyebrow">Total Study Sessions</span>
      <div style="font-family: var(--font-display); font-size: 2.3rem; font-weight: 700">${sessions.length}</div>
      <div class="field-hint">${totalCardsReviewed} total cards &amp; questions practiced</div>
    </section>

    <section class="card card--sage bento-span-4">
      <span class="card-eyebrow">Quiz Performance</span>
      <div style="font-family: var(--font-display); font-size: 2.3rem; font-weight: 700">
        ${avgQuizPct !== null ? `${avgQuizPct}%` : '—'}
      </div>
      <div class="field-hint">
        ${attempts.length > 0 ? `Average across ${attempts.length} quiz ${attempts.length === 1 ? 'attempt' : 'attempts'}` : 'No quizzes completed yet'}
      </div>
    </section>

    <section class="card card--lavender bento-span-4">
      <span class="card-eyebrow">Library &amp; Progress</span>
      <div style="font-family: var(--font-display); font-size: 2.3rem; font-weight: 700">
        ${docs.length} <span style="font-size: 1rem; font-weight: 600">PDFs</span> · ${decks.length} <span style="font-size: 1rem; font-weight: 600">Sets</span>
      </div>
      <div class="field-hint">${totalCards} flashcards · ${quizDecks.length} quizzes saved</div>
    </section>

    <!-- Recent PDFs -->
    <section class="card bento-span-6">
      <div class="card-header">
        <div>
          <span class="card-eyebrow">Documents</span>
          <h3>Recently Uploaded PDFs</h3>
        </div>
        <a href="library.html" class="btn btn--sm btn--ghost">View all</a>
      </div>
      ${recentDocsHtml}
    </section>

    <!-- Recent Study Sets -->
    <section class="card bento-span-6">
      <div class="card-header">
        <div>
          <span class="card-eyebrow">Generated &amp; Manual</span>
          <h3>Recent Flashcards &amp; Quizzes</h3>
        </div>
        <a href="library.html?tab=decks" class="btn btn--sm btn--ghost">View all</a>
      </div>
      ${recentDecksHtml}
    </section>

    <!-- Recent Activity -->
    <section class="card bento-span-12">
      <div class="card-header">
        <div>
          <span class="card-eyebrow">Timeline</span>
          <h3>Recent Study Activity</h3>
        </div>
        ${
          attempts[0]
            ? `<a href="results.html?attemptId=${encodeURIComponent(attempts[0].id)}" class="btn btn--sm">Latest Quiz Results</a>`
            : ''
        }
      </div>
      ${activityHtml}
    </section>
  </div>
`;

main.querySelectorAll('.js-preview-doc').forEach((btn) => {
  btn.addEventListener('click', () => openPdfPreviewModal(btn.dataset.docId));
});
