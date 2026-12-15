import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { AppRoute, FlashcardItem, StudyDeck } from '../types.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { fetchDeckById, fetchDeckCards } from '../services/firestoreService.ts';
import { Icon } from '../components/Icon.tsx';

export interface FlashcardsPageProps {
  deckId: string;
  initialCardIndex?: number;
  onNavigate: (route: AppRoute, params?: Record<string, string>) => void;
}

function shuffleList<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const FlashcardsPage: React.FC<FlashcardsPageProps> = ({
  deckId,
  initialCardIndex,
  onNavigate
}) => {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [deck, setDeck] = useState<StudyDeck | null>(null);
  const [studyCards, setStudyCards] = useState<FlashcardItem[]>([]);
  const [position, setPosition] = useState<number>(0);
  const [flipped, setFlipped] = useState<boolean>(false);
  const [completed, setCompleted] = useState<boolean>(false);
  const [shuffled, setShuffled] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const navTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (navTimerRef.current !== null) {
        window.clearTimeout(navTimerRef.current);
      }
    };
  }, []);

  const loadStudyDeck = useCallback(async () => {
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
      setStudyCards(loadedCards);

      if (
        typeof initialCardIndex === 'number' &&
        Number.isInteger(initialCardIndex) &&
        initialCardIndex >= 0 &&
        initialCardIndex < loadedCards.length
      ) {
        setPosition(initialCardIndex);
      } else {
        setPosition(0);
      }
      setFlipped(false);
      setCompleted(false);
      setShuffled(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load flashcards.', 'warn');
    } finally {
      setLoading(false);
    }
  }, [user, deckId, initialCardIndex, showToast]);

  useEffect(() => {
    void loadStudyDeck();
  }, [loadStudyDeck]);

  const handleNext = useCallback(() => {
    if (studyCards.length === 0) return;
    if (navTimerRef.current !== null) {
      window.clearTimeout(navTimerRef.current);
    }
    if (position + 1 >= studyCards.length) {
      setCompleted(true);
      setFlipped(false);
      return;
    }
    setFlipped(false);
    navTimerRef.current = window.setTimeout(() => {
      navTimerRef.current = null;
      setPosition((prev) => Math.min(studyCards.length - 1, prev + 1));
    }, 140);
  }, [position, studyCards.length]);

  const handlePrev = useCallback(() => {
    if (position <= 0) return;
    if (navTimerRef.current !== null) {
      window.clearTimeout(navTimerRef.current);
    }
    setCompleted(false);
    setFlipped(false);
    navTimerRef.current = window.setTimeout(() => {
      navTimerRef.current = null;
      setPosition((prev) => Math.max(0, prev - 1));
    }, 140);
  }, [position]);

  const handleShuffle = () => {
    if (studyCards.length < 2) return;
    setStudyCards((prev) => shuffleList(prev));
    setPosition(0);
    setFlipped(false);
    setCompleted(false);
    setShuffled(true);
    showToast('Shuffled flashcards!', 'success');
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (completed || studyCards.length === 0) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (event.code === 'Space') {
        event.preventDefault();
        setFlipped((f) => !f);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        handleNext();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        handlePrev();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [completed, studyCards.length, handleNext, handlePrev]);

  if (loading) {
    return (
      <div className="loading-card">
        <Icon name="rotate" className="spin" />
        <span>Preparing your flashcard deck...</span>
      </div>
    );
  }

  if (!deck) {
    return (
      <div className="done-card">
        <Icon name="face-frown" />
        <h2>Course not found</h2>
        <p>We could not find that course in your saved decks.</p>
        <button type="button" className="btn" onClick={() => onNavigate('/dashboard')}>
          <Icon name="arrow-left" />
          <span>Back to Courses</span>
        </button>
      </div>
    );
  }

  if (studyCards.length === 0) {
    return (
      <div className="done-card">
        <Icon name="face-frown" />
        <h2>No flashcards yet</h2>
        <p>Add at least one question to start practicing &ldquo;{deck.courseName}&rdquo;.</p>
        <button
          type="button"
          className="btn"
          onClick={() => onNavigate('/deck', { deckId: deck.id })}
        >
          <Icon name="plus" />
          <span>Add Questions</span>
        </button>
      </div>
    );
  }

  const currentCard = studyCards[position];

  return (
    <div className="flash-workspace">
      <div className="flash-toolbar">
        <button
          type="button"
          className="nav-pill"
          onClick={() => onNavigate('/deck', { deckId: deck.id })}
        >
          <Icon name="arrow-left" />
          <span>Back to Course</span>
        </button>

        <div className="flash-course-title">
          {deck.courseName}
        </div>

        <div className="flash-toolbar-right">
          <span className="muted-meta tabular-nums">
            {completed
              ? `Completed ${studyCards.length}/${studyCards.length}`
              : `Card ${position + 1} of ${studyCards.length}`}
          </span>
          <button
            type="button"
            className={`nav-pill${shuffled ? ' is-active-pill' : ''}`}
            onClick={handleShuffle}
            title="Shuffle deck order"
          >
            <Icon name="shuffle" />
            <span>Shuffle</span>
          </button>
        </div>
      </div>

      {completed ? (
        <div className="done-card">
          <Icon name="face-smile" />
          <h2>
            You practiced all {studyCards.length}{' '}
            {studyCards.length === 1 ? 'card' : 'cards'}!
          </h2>
          <p>Nice work! Ready for another round or want to take a multiple-choice quiz?</p>
          <div className="card-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onNavigate('/deck', { deckId: deck.id })}
            >
              <Icon name="plus" />
              <span>Manage Questions</span>
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setPosition(0);
                setFlipped(false);
                setCompleted(false);
              }}
            >
              <Icon name="rotate" />
              <span>Practice Again</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="card-scene">
            <div className={`flashcard${flipped ? ' is-flipped' : ''}`}>
              <div className="card-face card-face--front">
                <div className="card-face-head">
                  <span className="side-badge">Question</span>
                  <span className="flip-hint">Click card or press Space to flip</span>
                </div>

                <button
                  type="button"
                  className="card-content card-flip-surface"
                  onClick={() => setFlipped(true)}
                  aria-label="Show flashcard answer"
                >
                  <h1 className="flash-q">{currentCard.question}</h1>
                </button>

                <div className="card-actions card-actions--split">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={position === 0}
                    onClick={handlePrev}
                  >
                    <Icon name="arrow-left" />
                    <span>Previous</span>
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setFlipped(true)}
                  >
                    <Icon name="eye" />
                    <span>Show Answer</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleNext}
                  >
                    <span>{position + 1 === studyCards.length ? 'Finish' : 'Next'}</span>
                    <Icon name="arrow-right" />
                  </button>
                </div>
              </div>

              <div className="card-face card-face--back">
                <div className="card-face-head">
                  <span className="side-badge">Answer</span>
                  <span className="flip-hint">Click card or press Space to flip back</span>
                </div>

                <button
                  type="button"
                  className="card-content card-flip-surface"
                  onClick={() => setFlipped(false)}
                  aria-label="Show flashcard question"
                >
                  <p className="answer">{currentCard.answer}</p>
                </button>

                {currentCard.sourcePage && (
                  <div className="source-citation">
                    <strong>Source: Page {currentCard.sourcePage}</strong>
                    {currentCard.sourceExcerpt && (
                      <span> &mdash; &ldquo;{currentCard.sourceExcerpt}&rdquo;</span>
                    )}
                  </div>
                )}

                <div className="card-actions card-actions--split">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={position === 0}
                    onClick={handlePrev}
                  >
                    <Icon name="arrow-left" />
                    <span>Previous</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setFlipped(false)}
                  >
                    <Icon name="rotate" />
                    <span>Flip Back</span>
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={handleNext}
                  >
                    <span>{position + 1 === studyCards.length ? 'Finish' : 'Next Card'}</span>
                    <Icon name="arrow-right" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
