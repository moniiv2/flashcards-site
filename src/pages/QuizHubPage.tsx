import React, { useCallback, useEffect, useState } from 'react';
import type {
  AppRoute,
  QuizAttempt,
  QuizQuestionDoc,
  StudyDeck,
  StudyDocument,
  StudyQuiz
} from '../types.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { requestAiGeneration } from '../services/aiService.ts';
import {
  createQuizWithQuestions,
  deleteQuizWithQuestions,
  fetchDeckCards,
  fetchDocumentChunks,
  fetchQuizById,
  fetchQuizQuestions,
  fetchUserAttempts,
  fetchUserDecks,
  fetchUserDocuments,
  fetchUserQuizzes,
  saveQuizAttempt
} from '../services/firestoreService.ts';
import { Icon } from '../components/Icon.tsx';

export interface QuizHubPageProps {
  quizId?: string;
  onNavigate: (route: AppRoute, params?: Record<string, string>) => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

export const QuizHubPage: React.FC<QuizHubPageProps> = ({ quizId, onNavigate }) => {
  const { user } = useAuth();
  const { showToast } = useToast();

  // Hub state
  const [quizzes, setQuizzes] = useState<StudyQuiz[]>([]);
  const [attempts, setAttempts] = useState<QuizAttempt[]>([]);
  const [decks, setDecks] = useState<StudyDeck[]>([]);
  const [documents, setDocuments] = useState<StudyDocument[]>([]);
  const [hubLoading, setHubLoading] = useState<boolean>(true);

  // Generator form state
  const [sourceKind, setSourceKind] = useState<'pdf' | 'deck' | 'topic'>('pdf');
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [selectedDeckId, setSelectedDeckId] = useState<string>('');
  const [topicTitle, setTopicTitle] = useState<string>('');
  const [questionCount, setQuestionCount] = useState<number>(8);
  const [generating, setGenerating] = useState<boolean>(false);

  // Active Quiz Player state
  const [activeQuiz, setActiveQuiz] = useState<StudyQuiz | null>(null);
  const [questions, setQuestions] = useState<QuizQuestionDoc[]>([]);
  const [playerLoading, setPlayerLoading] = useState<boolean>(false);
  const [currentIdx, setCurrentIdx] = useState<number>(0);
  const [selectedIndices, setSelectedIndices] = useState<Array<number | null>>([]);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const loadHub = useCallback(async () => {
    if (!user) return;
    setHubLoading(true);
    try {
      const [loadedQuizzes, loadedAttempts, loadedDecks, loadedDocs] = await Promise.all([
        fetchUserQuizzes(user.uid),
        fetchUserAttempts(user.uid),
        fetchUserDecks(user.uid),
        fetchUserDocuments(user.uid)
      ]);
      setQuizzes(loadedQuizzes);
      setAttempts(loadedAttempts);
      setDecks(loadedDecks);
      setDocuments(loadedDocs);
      if (loadedDocs.length > 0) {
        setSelectedDocId((prev) => prev || loadedDocs[0].id);
      }
      if (loadedDecks.length > 0) {
        setSelectedDeckId((prev) => prev || loadedDecks[0].id);
      }
      if (loadedDocs.length === 0 && loadedDecks.length > 0) setSourceKind('deck');
      else if (loadedDocs.length === 0 && loadedDecks.length === 0) setSourceKind('topic');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load quizzes.', 'warn');
    } finally {
      setHubLoading(false);
    }
  }, [user, showToast]);

  const loadPlayer = useCallback(async () => {
    if (!user || !quizId) return;
    setPlayerLoading(true);
    try {
      const [qMeta, qList] = await Promise.all([
        fetchQuizById(user.uid, quizId),
        fetchQuizQuestions(user.uid, quizId)
      ]);
      setActiveQuiz(qMeta);
      setQuestions(qList);
      setCurrentIdx(0);
      setSelectedIndices(qList.map(() => null));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load quiz.', 'warn');
    } finally {
      setPlayerLoading(false);
    }
  }, [user, quizId, showToast]);

  useEffect(() => {
    if (quizId) {
      void loadPlayer();
    } else {
      void loadHub();
    }
  }, [quizId, loadHub, loadPlayer]);

  const handleGenerateQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || generating) return;

    setGenerating(true);
    try {
      if (sourceKind === 'pdf') {
        const docItem = documents.find((d) => d.id === selectedDocId);
        if (!docItem) {
          showToast('Please upload or choose a PDF first.', 'warn');
          setGenerating(false);
          return;
        }
        const chunks = await fetchDocumentChunks(user.uid, docItem.id);
        const res = await requestAiGeneration({
          mode: 'quiz',
          sourceKind: 'pdf',
          count: questionCount,
          title: docItem.title,
          chunks: chunks.map((c) => ({
            chunkIndex: c.chunkIndex,
            startPage: c.startPage,
            endPage: c.endPage,
            text: c.text
          }))
        });
        const created = await createQuizWithQuestions(user.uid, {
          title: `${docItem.title} Quiz`,
          sourceType: 'pdf',
          sourceDocumentId: docItem.id,
          sourceDocumentTitle: docItem.title,
          questions: res.questions ?? []
        });
        showToast(`Created ${created.questionCount}-question quiz!`, 'success');
        onNavigate('/quiz', { quizId: created.id });
        return;
      }

      if (sourceKind === 'deck') {
        const deckItem = decks.find((d) => d.id === selectedDeckId);
        if (!deckItem) {
          showToast('Please select a course deck first.', 'warn');
          setGenerating(false);
          return;
        }
        const deckCards = await fetchDeckCards(user.uid, deckItem.id);
        if (deckCards.length === 0) {
          showToast('Add flashcards to this course before generating a quiz.', 'warn');
          setGenerating(false);
          return;
        }
        const res = await requestAiGeneration({
          mode: 'quiz',
          sourceKind: 'deck',
          count: questionCount,
          title: deckItem.courseName,
          deckCards: deckCards.map((c) => ({ question: c.question, answer: c.answer }))
        });
        const created = await createQuizWithQuestions(user.uid, {
          title: `${deckItem.courseName} Quiz`,
          sourceType: 'deck',
          sourceDeckId: deckItem.id,
          questions: res.questions ?? []
        });
        showToast(`Created ${created.questionCount}-question quiz!`, 'success');
        onNavigate('/quiz', { quizId: created.id });
        return;
      }

      const trimmedTopic = topicTitle.trim();
      if (!trimmedTopic) {
        showToast('Enter a topic to generate a quiz.', 'warn');
        setGenerating(false);
        return;
      }
      const res = await requestAiGeneration({
        mode: 'quiz',
        sourceKind: 'topic',
        count: questionCount,
        title: trimmedTopic
      });
      const created = await createQuizWithQuestions(user.uid, {
        title: `${trimmedTopic} Quiz`,
        sourceType: 'ai_topic',
        questions: res.questions ?? []
      });
      showToast(`Created ${created.questionCount}-question quiz!`, 'success');
      onNavigate('/quiz', { quizId: created.id });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Quiz generation failed.', 'warn');
    } finally {
      setGenerating(false);
    }
  };

  const handleDeleteQuiz = async (quiz: StudyQuiz) => {
    if (!user) return;
    try {
      await deleteQuizWithQuestions(user.uid, quiz.id);
      setQuizzes((prev) => prev.filter((item) => item.id !== quiz.id));
      showToast(`Deleted "${quiz.title}"`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete quiz.', 'warn');
    }
  };

  const handleSubmitQuiz = async () => {
    if (!user || !activeQuiz || questions.length === 0 || submitting) return;
    if (selectedIndices.some((idx) => idx === null)) {
      showToast('Please select an answer for every question before submitting.', 'warn');
      return;
    }

    const finalizedIndices = selectedIndices.map((v) => v ?? 0);
    let correctCount = 0;
    questions.forEach((q, idx) => {
      if (finalizedIndices[idx] === q.correctIndex) {
        correctCount += 1;
      }
    });
    const scorePercent = Math.round((correctCount / questions.length) * 100);

    setSubmitting(true);
    try {
      const attempt = await saveQuizAttempt(user.uid, {
        quizId: activeQuiz.id,
        quizTitle: activeQuiz.title,
        totalQuestions: questions.length,
        correctCount,
        scorePercent,
        selectedIndices: finalizedIndices
      });
      onNavigate('/results', { attemptId: attempt.id });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save quiz results.', 'warn');
      setSubmitting(false);
    }
  };

  // Interactive Quiz Player Mode
  if (quizId) {
    if (playerLoading) {
      return (
        <div className="loading-card">
          <Icon name="rotate" className="spin" />
          <span>Loading quiz questions...</span>
        </div>
      );
    }

    if (!activeQuiz || questions.length === 0) {
      return (
        <div className="empty-state">
          <Icon name="face-frown" />
          <h2>Quiz not found</h2>
          <p>This quiz may have been deleted or contains no questions.</p>
          <button type="button" className="btn" onClick={() => onNavigate('/quiz')}>
            <Icon name="arrow-left" />
            <span>Back to Quiz Hub</span>
          </button>
        </div>
      );
    }

    const currentQ = questions[currentIdx];
    const currentChoice = selectedIndices[currentIdx];
    const options = [currentQ.optionA, currentQ.optionB, currentQ.optionC, currentQ.optionD];
    const isLast = currentIdx + 1 === questions.length;
    const progressPct = Math.round(((currentIdx + 1) / questions.length) * 100);

    return (
      <div className="quiz-player-wrap">
        <div className="header header--split">
          <div className="header-title-block">
            <h1>{activeQuiz.title}</h1>
            <p className="header-subtitle tabular-nums">
              Question {currentIdx + 1} of {questions.length}
              {activeQuiz.sourceDocumentTitle
                ? ` · Grounded in ${activeQuiz.sourceDocumentTitle}`
                : ''}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => onNavigate('/quiz')}
          >
            <Icon name="arrow-left" />
            <span>Exit Quiz</span>
          </button>
        </div>

        <progress className="progress-bar" value={progressPct} max={100} />

        <div className="surface-panel quiz-question-card">
          <h2 className="quiz-stem">{currentQ.question}</h2>

          <div className="quiz-options-list" role="radiogroup" aria-label="Answer options">
            {options.map((optText, optIndex) => {
              const isSelected = currentChoice === optIndex;
              return (
                <button
                  key={optIndex}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  className={`quiz-option-btn${isSelected ? ' is-selected' : ''}`}
                  onClick={() => {
                    setSelectedIndices((prev) =>
                      prev.map((val, idx) => (idx === currentIdx ? optIndex : val))
                    );
                  }}
                >
                  <span className="quiz-option-letter">{OPTION_LETTERS[optIndex]}</span>
                  <span className="quiz-option-text">{optText}</span>
                </button>
              );
            })}
          </div>

          <div className="actions-row">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={currentIdx === 0}
              onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
            >
              <Icon name="arrow-left" />
              <span>Previous</span>
            </button>

            <span className="helper-text">
              {currentChoice === null ? 'Select an answer to continue' : 'Answer selected'}
            </span>

            {isLast ? (
              <button
                type="button"
                className="add"
                disabled={currentChoice === null || submitting}
                onClick={() => void handleSubmitQuiz()}
              >
                <Icon name={submitting ? 'rotate' : 'circle-check'} className={submitting ? 'spin' : ''} />
                <span>{submitting ? 'Scoring...' : 'Submit Quiz'}</span>
              </button>
            ) : (
              <button
                type="button"
                className="add"
                disabled={currentChoice === null}
                onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
              >
                <span>Next Question</span>
                <Icon name="arrow-right" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Quiz Hub Mode
  return (
    <>
      <div className="header header--split">
        <div className="header-title-block">
          <h1>Quiz Hub</h1>
          <p className="header-subtitle">
            Generate multiple-choice quizzes from your uploaded PDFs, flashcard courses, or any study
            topic.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => onNavigate('/dashboard')}
        >
          <Icon name="arrow-left" />
          <span>Dashboard</span>
        </button>
      </div>

      <div className="dashboard-grid">
        <section className="surface-panel">
          <h2>Create a New Quiz</h2>

          <div className="segmented-tabs" role="tablist" aria-label="Quiz source">
            <button
              type="button"
              role="tab"
              aria-selected={sourceKind === 'pdf'}
              className={`seg-tab${sourceKind === 'pdf' ? ' is-active' : ''}`}
              onClick={() => setSourceKind('pdf')}
            >
              <Icon name="file-pdf" />
              <span>From PDF</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceKind === 'deck'}
              className={`seg-tab${sourceKind === 'deck' ? ' is-active' : ''}`}
              onClick={() => setSourceKind('deck')}
            >
              <Icon name="layer-group" />
              <span>From Course</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceKind === 'topic'}
              className={`seg-tab${sourceKind === 'topic' ? ' is-active' : ''}`}
              onClick={() => setSourceKind('topic')}
            >
              <Icon name="sparkles" />
              <span>AI Topic</span>
            </button>
          </div>

          <form onSubmit={(e) => void handleGenerateQuiz(e)}>
            {sourceKind === 'pdf' && (
              <div className="field-group">
                <label className="field-label" htmlFor="quiz-pdf-select">
                  Select Uploaded PDF
                </label>
                {documents.length === 0 ? (
                  <p className="helper-text">
                    No PDFs uploaded yet.{' '}
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => onNavigate('/library')}
                    >
                      Upload a PDF first
                    </button>
                    .
                  </p>
                ) : (
                  <select
                    id="quiz-pdf-select"
                    className="select-input"
                    value={selectedDocId}
                    onChange={(e) => setSelectedDocId(e.target.value)}
                  >
                    {documents.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title} ({d.pageCount} pages)
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            {sourceKind === 'deck' && (
              <div className="field-group">
                <label className="field-label" htmlFor="quiz-deck-select">
                  Select Flashcard Course
                </label>
                {decks.length === 0 ? (
                  <p className="helper-text">
                    No courses yet.{' '}
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => onNavigate('/add-course')}
                    >
                      Create a course first
                    </button>
                    .
                  </p>
                ) : (
                  <select
                    id="quiz-deck-select"
                    className="select-input"
                    value={selectedDeckId}
                    onChange={(e) => setSelectedDeckId(e.target.value)}
                  >
                    {decks.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.courseName} ({d.cardCount} cards)
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            {sourceKind === 'topic' && (
              <div className="field-group">
                <label className="field-label" htmlFor="quiz-topic-input">
                  Study Topic
                </label>
                <input
                  id="quiz-topic-input"
                  type="text"
                  value={topicTitle}
                  maxLength={140}
                  onChange={(e) => setTopicTitle(e.target.value)}
                  placeholder="e.g. Thermodynamics, World War II, Python Lists..."
                />
              </div>
            )}

            <div className="field-group">
              <label className="field-label" htmlFor="quiz-q-count">
                Number of Questions
              </label>
              <select
                id="quiz-q-count"
                className="select-input"
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value))}
              >
                <option value={5}>5 questions</option>
                <option value={8}>8 questions</option>
                <option value={10}>10 questions</option>
                <option value={15}>15 questions</option>
                <option value={20}>20 questions</option>
              </select>
            </div>

            <button type="submit" className="add btn-full" disabled={generating}>
              <Icon name={generating ? 'rotate' : 'clipboard-check'} className={generating ? 'spin' : ''} />
              <span>{generating ? 'Generating Quiz...' : 'Generate & Start Quiz'}</span>
            </button>
          </form>
        </section>

        <section className="dashboard-side-col">
          <div className="surface-panel">
            <div className="section-head">
              <h3>Saved Quizzes</h3>
              <span className="muted-meta tabular-nums">{quizzes.length} saved</span>
            </div>
            {hubLoading ? (
              <div className="loading-card">
                <Icon name="rotate" className="spin" />
                <span>Loading quizzes...</span>
              </div>
            ) : quizzes.length === 0 ? (
              <p className="helper-text">
                Generate your first quiz on the left to test your knowledge!
              </p>
            ) : (
              <div className="stack-list">
                {quizzes.map((q) => (
                  <div key={q.id} className="course-00 compact-card">
                    <div className="course-link">
                      <h4>{q.title}</h4>
                      <span className="muted-meta tabular-nums">
                        {q.questionCount} questions ·{' '}
                        {q.sourceType === 'pdf'
                          ? 'PDF Grounded'
                          : q.sourceType === 'deck'
                            ? 'From Course'
                            : 'AI Topic'}
                      </span>
                    </div>
                    <div className="course-card-controls">
                      <button
                        type="button"
                        className="btn btn-compact"
                        onClick={() => onNavigate('/quiz', { quizId: q.id })}
                      >
                        Start
                      </button>
                      <button
                        type="button"
                        className="del-butt"
                        aria-label={`Delete ${q.title}`}
                        onClick={() => void handleDeleteQuiz(q)}
                      >
                        <Icon name="trash" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="surface-panel">
            <div className="section-head">
              <h3>Completed Attempts</h3>
              <span className="muted-meta tabular-nums">{attempts.length} total</span>
            </div>
            {attempts.length === 0 ? (
              <p className="helper-text">No quiz scores recorded yet.</p>
            ) : (
              <ul className="compact-list">
                {attempts.slice(0, 6).map((att) => (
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
        </section>
      </div>
    </>
  );
};
