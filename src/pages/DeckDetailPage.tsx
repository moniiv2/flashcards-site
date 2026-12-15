import React, { useCallback, useEffect, useState } from 'react';
import type { AppRoute, FlashcardItem, StudyDeck } from '../types.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { requestAiGeneration } from '../services/aiService.ts';
import {
  addCardToDeck,
  createQuizWithQuestions,
  deleteCardFromDeck,
  fetchDeckById,
  fetchDeckCards
} from '../services/firestoreService.ts';
import { Icon } from '../components/Icon.tsx';

export interface DeckDetailPageProps {
  deckId: string;
  onNavigate: (route: AppRoute, params?: Record<string, string>) => void;
}

export const DeckDetailPage: React.FC<DeckDetailPageProps> = ({ deckId, onNavigate }) => {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [deck, setDeck] = useState<StudyDeck | null>(null);
  const [cards, setCards] = useState<FlashcardItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [questionText, setQuestionText] = useState<string>('');
  const [answerText, setAnswerText] = useState<string>('');
  const [addingCard, setAddingCard] = useState<boolean>(false);
  const [generatingQuiz, setGeneratingQuiz] = useState<boolean>(false);
  const [quizCount, setQuizCount] = useState<number>(8);

  const loadDeck = useCallback(async () => {
    if (!user || !deckId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [loadedDeck, loadedCards] = await Promise.all([
        fetchDeckById(user.uid, deckId),
        fetchDeckCards(user.uid, deckId)
      ]);
      setDeck(loadedDeck);
      setCards(loadedCards);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load course.', 'warn');
    } finally {
      setLoading(false);
    }
  }, [user, deckId, showToast]);

  useEffect(() => {
    void loadDeck();
  }, [loadDeck]);

  const handleAddCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !deck || addingCard) return;

    const q = questionText.trim();
    const a = answerText.trim();
    if (!q || !a) {
      showToast('Please add both a question and an answer.', 'warn');
      return;
    }

    setAddingCard(true);
    try {
      const nextOrder = cards.length > 0 ? cards[cards.length - 1].orderIndex + 1 : 0;
      const createdCard = await addCardToDeck(
        user.uid,
        deck.id,
        { question: q, answer: a },
        nextOrder,
        cards.length
      );
      setCards((prev) => [...prev, createdCard]);
      setDeck((prev) => (prev ? { ...prev, cardCount: prev.cardCount + 1 } : prev));
      setQuestionText('');
      setAnswerText('');
      showToast('Flashcard added!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add flashcard.', 'warn');
    } finally {
      setAddingCard(false);
    }
  };

  const handleDeleteCard = async (card: FlashcardItem) => {
    if (!user || !deck) return;
    try {
      await deleteCardFromDeck(user.uid, deck.id, card.id, cards.length);
      setCards((prev) => prev.filter((item) => item.id !== card.id));
      setDeck((prev) => (prev ? { ...prev, cardCount: Math.max(0, prev.cardCount - 1) } : prev));
      showToast('Question removed');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to remove question.', 'warn');
    }
  };

  const handleGenerateQuiz = async () => {
    if (!user || !deck || cards.length === 0 || generatingQuiz) return;
    setGeneratingQuiz(true);
    try {
      const res = await requestAiGeneration({
        mode: 'quiz',
        sourceKind: 'deck',
        count: Math.min(20, Math.max(1, quizCount)),
        title: deck.courseName,
        deckCards: cards.map((c) => ({ question: c.question, answer: c.answer }))
      });

      const createdQuiz = await createQuizWithQuestions(user.uid, {
        title: `${deck.courseName} Quiz`,
        sourceType: 'deck',
        sourceDeckId: deck.id,
        questions: res.questions ?? []
      });
      showToast(`Created ${createdQuiz.questionCount}-question quiz!`, 'success');
      onNavigate('/quiz', { quizId: createdQuiz.id });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not generate quiz.', 'warn');
    } finally {
      setGeneratingQuiz(false);
    }
  };

  if (loading) {
    return (
      <div className="loading-card">
        <Icon name="rotate" className="spin" />
        <span>Loading course flashcards...</span>
      </div>
    );
  }

  if (!deck) {
    return (
      <div className="empty-state">
        <Icon name="face-frown" />
        <h2>Course not found</h2>
        <p>It may have been deleted or the link is missing a course ID.</p>
        <button
          type="button"
          className="btn"
          onClick={() => onNavigate('/dashboard')}
        >
          <Icon name="arrow-left" />
          <span>Go to My Courses</span>
        </button>
      </div>
    );
  }

  return (
    <>
      <div className="header header--split">
        <div className="header-title-block">
          <h1>{deck.courseName}</h1>
          {deck.note.trim() && <p className="course-subtitle">{deck.note}</p>}
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => onNavigate('/dashboard')}
          >
            <Icon name="arrow-left" />
            <span>Back to Courses</span>
          </button>
          <button
            type="button"
            className="btn practice"
            disabled={cards.length === 0}
            onClick={() => onNavigate('/flashcards', { deckId: deck.id })}
          >
            <Icon name="bolt" />
            <span>Start Practicing ({cards.length})</span>
          </button>
        </div>
      </div>

      <div className="deck-detail-grid">
        <section>
          <div className="section-head">
            <h2>Flashcards in this course</h2>
            <span className="muted-meta tabular-nums">
              {cards.length} {cards.length === 1 ? 'question' : 'questions'}
            </span>
          </div>

          {cards.length === 0 ? (
            <div className="empty-state">
              <Icon name="face-frown" />
              <h3>You have no questions for this course yet</h3>
              <p>Use the form on the right to add your first flashcard.</p>
            </div>
          ) : (
            <div className="questions">
              {cards.map((card, index) => (
                <div key={card.id} className="question-container">
                  <a
                    className="question-link"
                    href={`/flashcards?deckId=${encodeURIComponent(deck.id)}&cardIndex=${index}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate('/flashcards', {
                        deckId: deck.id,
                        cardIndex: String(index)
                      });
                    }}
                    title="Preview flashcard"
                  >
                    <span className="question-num tabular-nums">Q{index + 1}</span>
                    <span className="question-text">{card.question}</span>
                    {card.sourcePage && (
                      <span className="muted-meta tabular-nums">· p.{card.sourcePage}</span>
                    )}
                  </a>
                  <button
                    type="button"
                    className="js-del2"
                    aria-label={`Delete question ${index + 1}`}
                    title="Delete question"
                    onClick={() => void handleDeleteCard(card)}
                  >
                    <Icon name="trash" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <aside className="deck-side-stack">
          <form className="add-questions" onSubmit={(e) => void handleAddCard(e)}>
            <h3>Add a new flashcard</h3>

            <div className="field-group">
              <label className="field-label" htmlFor="new-question">
                Question
              </label>
              <input
                id="new-question"
                type="text"
                value={questionText}
                maxLength={600}
                onChange={(e) => setQuestionText(e.target.value)}
                placeholder="Write your question here..."
                autoComplete="off"
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="new-answer">
                Answer
              </label>
              <textarea
                id="new-answer"
                rows={3}
                value={answerText}
                maxLength={2000}
                onChange={(e) => setAnswerText(e.target.value)}
                placeholder="Write the answer here..."
              />
            </div>

            <button type="submit" className="btn add-q btn-full" disabled={addingCard}>
              <Icon name="plus" />
              <span>{addingCard ? 'Adding Card...' : 'Add Card'}</span>
            </button>
          </form>

          <div className="add-questions">
            <h3>Test Yourself with AI Quiz</h3>
            <p className="helper-text">
              Turn this deck into a 4-option multiple-choice quiz with instant scoring and review.
            </p>
            <div className="field-group">
              <label className="field-label" htmlFor="deck-quiz-count">
                Questions
              </label>
              <select
                id="deck-quiz-count"
                className="select-input"
                value={quizCount}
                onChange={(e) => setQuizCount(Number(e.target.value))}
              >
                <option value={5}>5 questions</option>
                <option value={8}>8 questions</option>
                <option value={10}>10 questions</option>
                <option value={15}>15 questions</option>
              </select>
            </div>
            <button
              type="button"
              className="btn btn-full"
              disabled={cards.length === 0 || generatingQuiz}
              onClick={() => void handleGenerateQuiz()}
            >
              <Icon name={generatingQuiz ? 'rotate' : 'clipboard-check'} className={generatingQuiz ? 'spin' : ''} />
              <span>{generatingQuiz ? 'Building Quiz...' : 'Generate Quiz from Deck'}</span>
            </button>
          </div>
        </aside>
      </div>
    </>
  );
};
