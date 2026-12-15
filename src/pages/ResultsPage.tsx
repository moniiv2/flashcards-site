import React, { useCallback, useEffect, useState } from 'react';
import type { AppRoute, QuizAttempt, QuizQuestionDoc } from '../types.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { fetchAttemptById, fetchQuizQuestions } from '../services/firestoreService.ts';
import { Icon } from '../components/Icon.tsx';

export interface ResultsPageProps {
  attemptId: string;
  onNavigate: (route: AppRoute, params?: Record<string, string>) => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

export const ResultsPage: React.FC<ResultsPageProps> = ({ attemptId, onNavigate }) => {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [attempt, setAttempt] = useState<QuizAttempt | null>(null);
  const [questions, setQuestions] = useState<QuizQuestionDoc[]>([]);
  const [filter, setFilter] = useState<'all' | 'incorrect'>('all');
  const [loading, setLoading] = useState<boolean>(true);

  const loadResults = useCallback(async () => {
    if (!user || !attemptId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const loadedAttempt = await fetchAttemptById(user.uid, attemptId);
      setAttempt(loadedAttempt);
      if (loadedAttempt) {
        const qList = await fetchQuizQuestions(user.uid, loadedAttempt.quizId);
        setQuestions(qList);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load quiz results.', 'warn');
    } finally {
      setLoading(false);
    }
  }, [user, attemptId, showToast]);

  useEffect(() => {
    void loadResults();
  }, [loadResults]);

  if (loading) {
    return (
      <div className="loading-card">
        <Icon name="rotate" className="spin" />
        <span>Calculating and loading answer review...</span>
      </div>
    );
  }

  if (!attempt) {
    return (
      <div className="empty-state">
        <Icon name="face-frown" />
        <h2>Quiz result not found</h2>
        <p>The attempt you selected could not be found.</p>
        <button type="button" className="btn" onClick={() => onNavigate('/quiz')}>
          <Icon name="arrow-left" />
          <span>Back to Quiz Hub</span>
        </button>
      </div>
    );
  }

  const reviewItems = questions
    .map((q, index) => {
      const selectedIndex = attempt.selectedIndices[index] ?? -1;
      const isCorrect = selectedIndex === q.correctIndex;
      return { q, index, selectedIndex, isCorrect };
    })
    .filter((item) => (filter === 'incorrect' ? !item.isCorrect : true));

  return (
    <>
      <div className="header header--split">
        <div className="header-title-block">
          <h1>Quiz Results: {attempt.quizTitle}</h1>
          <p className="header-subtitle">
            Review every answer and verify explanations against your study source.
          </p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => onNavigate('/quiz')}
          >
            <Icon name="arrow-left" />
            <span>Quiz Hub</span>
          </button>
          <button
            type="button"
            className="add"
            onClick={() => onNavigate('/quiz', { quizId: attempt.quizId })}
          >
            <Icon name="rotate" />
            <span>Retake Quiz</span>
          </button>
        </div>
      </div>

      <section className="results-summary-card">
        <div className="results-score-block">
          <span className="kpi-label">Final Score</span>
          <strong className="results-percent tabular-nums">{attempt.scorePercent}%</strong>
          <span className="muted-meta tabular-nums">
            {attempt.correctCount} out of {attempt.totalQuestions} correct
          </span>
        </div>

        <div className="segmented-tabs" role="tablist" aria-label="Review filter">
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'all'}
            className={`seg-tab${filter === 'all' ? ' is-active' : ''}`}
            onClick={() => setFilter('all')}
          >
            All Questions ({questions.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'incorrect'}
            className={`seg-tab${filter === 'incorrect' ? ' is-active' : ''}`}
            onClick={() => setFilter('incorrect')}
          >
            Incorrect Only ({questions.length - attempt.correctCount})
          </button>
        </div>
      </section>

      {reviewItems.length === 0 ? (
        <div className="done-card">
          <Icon name="face-smile" />
          <h2>Perfect score!</h2>
          <p>You answered every single question correctly in this round.</p>
        </div>
      ) : (
        <div className="review-list">
          {reviewItems.map(({ q, index, selectedIndex, isCorrect }) => {
            const options = [q.optionA, q.optionB, q.optionC, q.optionD];
            return (
              <article
                key={q.id}
                className={`surface-panel review-card${isCorrect ? ' is-correct' : ' is-incorrect'}`}
              >
                <div className="section-head">
                  <span className="muted-meta tabular-nums">Question {index + 1}</span>
                  <span className={`status-label ${isCorrect ? 'status-ok' : 'status-bad'}`}>
                    <Icon name={isCorrect ? 'circle-check' : 'circle-xmark'} />
                    <span>{isCorrect ? 'Correct' : 'Incorrect'}</span>
                  </span>
                </div>

                <h3>{q.question}</h3>

                <div className="review-options">
                  {options.map((opt, optIdx) => {
                    const isUserPick = selectedIndex === optIdx;
                    const isAnswer = q.correctIndex === optIdx;
                    let cls = 'review-opt';
                    if (isAnswer) cls += ' is-answer';
                    else if (isUserPick) cls += ' is-wrong-pick';

                    return (
                      <div key={optIdx} className={cls}>
                        <span className="quiz-option-letter">{OPTION_LETTERS[optIdx]}</span>
                        <span>{opt}</span>
                        {isAnswer && <strong className="opt-tag">Correct Answer</strong>}
                        {!isAnswer && isUserPick && <strong className="opt-tag">Your Answer</strong>}
                      </div>
                    );
                  })}
                </div>

                <p className="review-explanation">
                  <strong>Explanation:</strong> {q.explanation}
                </p>

                {q.sourcePage && (
                  <div className="source-citation">
                    <strong>Source: Page {q.sourcePage}</strong>
                    {q.sourceExcerpt && (
                      <span> &mdash; &ldquo;{q.sourceExcerpt}&rdquo;</span>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </>
  );
};
