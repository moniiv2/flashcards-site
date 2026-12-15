import React, { useCallback, useEffect, useState } from 'react';
import type { AppRoute, QuizAttempt, StudyDeck, StudyDocument } from '../types.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import {
  deleteDeckWithCards,
  fetchUserAttempts,
  fetchUserDecks,
  fetchUserDocuments
} from '../services/firestoreService.ts';
import { formatFileSize } from '../services/pdfService.ts';
import { Icon } from '../components/Icon.tsx';

export interface DashboardPageProps {
  onNavigate: (route: AppRoute, params?: Record<string, string>) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [decks, setDecks] = useState<StudyDeck[]>([]);
  const [documents, setDocuments] = useState<StudyDocument[]>([]);
  const [attempts, setAttempts] = useState<QuizAttempt[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const [loadedDecks, loadedDocs, loadedAttempts] = await Promise.all([
        fetchUserDecks(user.uid),
        fetchUserDocuments(user.uid),
        fetchUserAttempts(user.uid)
      ]);
      setDecks(loadedDecks);
      setDocuments(loadedDocs);
      setAttempts(loadedAttempts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load your study workspace.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleDeleteDeck = async (deck: StudyDeck) => {
    if (!user) return;
    try {
      await deleteDeckWithCards(user.uid, deck.id);
      setDecks((prev) => prev.filter((item) => item.id !== deck.id));
      showToast(`Deleted "${deck.courseName}"`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete course.', 'warn');
    }
  };

  const totalCards = decks.reduce((sum, d) => sum + d.cardCount, 0);
  const firstName = user?.displayName?.split(' ')[0] || 'Learner';

  return (
    <>
      <div className="header header--split">
        <div className="header-title-block">
          <h1>Welcome back, {firstName}!</h1>
          <p className="header-subtitle">
            Manage your flashcard courses, uploaded PDFs, and AI-powered practice quizzes.
          </p>
        </div>
        <div className="header-actions dashboard-header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => onNavigate('/library')}
          >
            <Icon name="upload" />
            <span>Upload PDF</span>
          </button>
          <button
            type="button"
            className="add"
            onClick={() => onNavigate('/add-course')}
          >
            <Icon name="plus" />
            <span>Add Course</span>
          </button>
        </div>
      </div>

      <section className="kpi-strip" aria-label="Study overview">
        <div className="kpi-card">
          <span className="kpi-label">Courses</span>
          <strong className="kpi-value tabular-nums">{decks.length}</strong>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Flashcards</span>
          <strong className="kpi-value tabular-nums">{totalCards}</strong>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">PDF Documents</span>
          <strong className="kpi-value tabular-nums">{documents.length}</strong>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Quizzes Taken</span>
          <strong className="kpi-value tabular-nums">{attempts.length}</strong>
        </div>
      </section>

      {error && (
        <div className="inline-alert inline-alert--warn" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-compact" onClick={() => void loadDashboard()}>
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="loading-card">
          <Icon name="rotate" className="spin" />
          <span>Loading your study materials...</span>
        </div>
      ) : (
        <div className="dashboard-grid">
          <section className="dashboard-main-col">
            <div className="section-head">
              <h2>Here are all your courses!</h2>
              <span className="muted-meta tabular-nums">
                {decks.length} {decks.length === 1 ? 'course' : 'courses'}
              </span>
            </div>

            {decks.length === 0 ? (
              <div className="empty-state">
                <Icon name="face-frown" />
                <h3>You have no courses yet</h3>
                <p>
                  Create a manual flashcard deck, generate one from a topic, or upload a PDF
                  document to get started.
                </p>
                <div className="card-actions courses-empty-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-compact-soft"
                    onClick={() => onNavigate('/library')}
                  >
                    <Icon name="file-pdf" />
                    <span>Upload PDF</span>
                  </button>
                  <button
                    type="button"
                    className="add btn-compact-soft"
                    onClick={() => onNavigate('/add-course')}
                  >
                    <Icon name="plus" />
                    <span>Add a Course</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="courses-list">
                {decks.map((deck) => {
                  const noteText =
                    deck.note.trim() || 'Basically a course I should study';
                  const sourceText =
                    deck.sourceType === 'pdf'
                      ? `PDF: ${deck.sourceDocumentTitle || 'Document'}`
                      : deck.sourceType === 'ai_topic'
                        ? 'AI Topic Deck'
                        : 'Manual Deck';

                  return (
                    <article key={deck.id} className="course-00">
                      <a
                        className="course-link"
                        href={`/deck?deckId=${encodeURIComponent(deck.id)}`}
                        onClick={(e) => {
                          e.preventDefault();
                          onNavigate('/deck', { deckId: deck.id });
                        }}
                      >
                        <h3>{deck.courseName}</h3>
                        <p className="notes">note: {noteText}</p>
                        <div className="course-meta-line tabular-nums">
                          <span>
                            {deck.cardCount} {deck.cardCount === 1 ? 'card' : 'cards'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{sourceText}</span>
                        </div>
                      </a>

                      <div className="course-card-controls">
                        <button
                          type="button"
                          className="btn btn-compact"
                          disabled={deck.cardCount === 0}
                          onClick={() => onNavigate('/flashcards', { deckId: deck.id })}
                          title={
                            deck.cardCount === 0
                              ? 'Add cards to practice'
                              : 'Practice flashcards'
                          }
                        >
                          <Icon name="bolt" />
                          <span>Study</span>
                        </button>
                        <button
                          type="button"
                          className="del-butt"
                          aria-label={`Delete ${deck.courseName}`}
                          title="Delete course"
                          onClick={() => void handleDeleteDeck(deck)}
                        >
                          <Icon name="trash" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <aside className="dashboard-side-col">
            <div className="surface-panel">
              <div className="section-head">
                <h3>PDF Study Library</h3>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => onNavigate('/library')}
                >
                  Open Library
                </button>
              </div>
              {documents.length === 0 ? (
                <p className="helper-text">
                  No PDFs uploaded yet. Upload lecture slides or study guides to generate grounded
                  cards and quizzes.
                </p>
              ) : (
                <ul className="compact-list">
                  {documents.slice(0, 4).map((docItem) => (
                    <li key={docItem.id}>
                      <a
                        href={`/document?docId=${encodeURIComponent(docItem.id)}`}
                        className="compact-list-link"
                        onClick={(e) => {
                          e.preventDefault();
                          onNavigate('/document', { docId: docItem.id });
                        }}
                      >
                        <span className="compact-list-title">{docItem.title}</span>
                        <span className="muted-meta tabular-nums">
                          {docItem.pageCount} {docItem.pageCount === 1 ? 'page' : 'pages'} ·{' '}
                          {formatFileSize(docItem.fileSize)}
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="surface-panel">
              <div className="section-head">
                <h3>Recent Quiz Results</h3>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => onNavigate('/quiz')}
                >
                  All Quizzes
                </button>
              </div>
              {attempts.length === 0 ? (
                <p className="helper-text">
                  No quiz attempts yet. Start a quiz from any deck or PDF to track your scores.
                </p>
              ) : (
                <ul className="compact-list">
                  {attempts.slice(0, 4).map((att) => (
                    <li key={att.id}>
                      <a
                        href={`/results?attemptId=${encodeURIComponent(att.id)}`}
                        className="compact-list-link"
                        onClick={(e) => {
                          e.preventDefault();
                          onNavigate('/results', { attemptId: att.id });
                        }}
                      >
                        <span className="compact-list-title">{att.quizTitle}</span>
                        <span className="muted-meta tabular-nums">
                          {att.scorePercent}% ({att.correctCount}/{att.totalQuestions})
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>
        </div>
      )}
    </>
  );
};
