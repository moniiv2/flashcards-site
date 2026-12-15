import React, { useEffect, useState } from 'react';
import type { AppRoute, StudyDeck } from '../types.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { requestAiGeneration } from '../services/aiService.ts';
import { createDeckWithCards, fetchUserDecks } from '../services/firestoreService.ts';
import { Icon } from '../components/Icon.tsx';

export interface AddCoursePageProps {
  onNavigate: (route: AppRoute, params?: Record<string, string>) => void;
}

export const AddCoursePage: React.FC<AddCoursePageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [existingDecks, setExistingDecks] = useState<StudyDeck[]>([]);
  const [mode, setMode] = useState<'manual' | 'ai'>('manual');
  const [courseName, setCourseName] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [cardCount, setCardCount] = useState<number>(8);
  const [dupPromptOpen, setDupPromptOpen] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    void fetchUserDecks(user.uid).then(setExistingDecks).catch(() => {});
  }, [user]);

  const commitCreation = async (forceDuplicate: boolean) => {
    if (!user || busy) return;
    const trimmedName = courseName.trim();
    const trimmedNote = note.trim();

    if (!trimmedName) {
      showToast('Please enter a course name first.', 'warn');
      return;
    }

    if (!forceDuplicate) {
      const duplicate = existingDecks.some(
        (d) => d.courseName.trim().toLowerCase() === trimmedName.toLowerCase()
      );
      if (duplicate) {
        setDupPromptOpen(true);
        return;
      }
    }

    setBusy(true);
    setErrorMsg(null);
    setDupPromptOpen(false);

    try {
      if (mode === 'ai') {
        const aiResult = await requestAiGeneration({
          mode: 'flashcards',
          sourceKind: 'topic',
          count: cardCount,
          title: trimmedName,
          focusTopic: trimmedNote || trimmedName
        });

        const created = await createDeckWithCards(user.uid, {
          courseName: trimmedName,
          note: trimmedNote,
          sourceType: 'ai_topic',
          cards: aiResult.flashcards ?? []
        });
        showToast(
          `Created "${created.courseName}" with ${created.cardCount} AI cards!`,
          'success'
        );
        onNavigate('/deck', { deckId: created.id });
        return;
      }

      const created = await createDeckWithCards(user.uid, {
        courseName: trimmedName,
        note: trimmedNote,
        sourceType: 'manual',
        cards: []
      });
      setExistingDecks((prev) => [created, ...prev]);
      showToast(`Added "${created.courseName}"!`, 'success');
      onNavigate('/deck', { deckId: created.id });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create course.';
      setErrorMsg(msg);
      showToast(msg, 'warn');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="header header--split">
        <div className="header-title-block">
          <h1>Add Your Courses</h1>
          <p className="header-subtitle">
            Build a manual flashcard deck or let AI draft starter cards for a study topic.
          </p>
        </div>
        <span className="muted-meta tabular-nums">
          {existingDecks.length} {existingDecks.length === 1 ? 'course' : 'courses'} saved
        </span>
      </div>

      <div className="details">
        <div className="segmented-tabs" role="tablist" aria-label="Course creation method">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'manual'}
            className={`seg-tab${mode === 'manual' ? ' is-active' : ''}`}
            onClick={() => setMode('manual')}
          >
            <Icon name="pen" />
            <span>Manual Course</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'ai'}
            className={`seg-tab${mode === 'ai' ? ' is-active' : ''}`}
            onClick={() => setMode('ai')}
          >
            <Icon name="sparkles" />
            <span>Generate with AI</span>
          </button>
        </div>

        <form
          className="course-form-card"
          onSubmit={(e) => {
            e.preventDefault();
            void commitCreation(false);
          }}
        >
          <div className="field-group">
            <label className="field-label" htmlFor="course-name">
              1. Course Name
            </label>
            <input
              id="course-name"
              type="text"
              value={courseName}
              maxLength={140}
              onChange={(e) => {
                setCourseName(e.target.value);
                setDupPromptOpen(false);
              }}
              placeholder="e.g. Biology 101, French Vocab..."
              autoComplete="off"
            />
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="course-info">
              {mode === 'ai'
                ? '2. Focus / Chapters (optional)'
                : '2. Extra Info (optional)'}
            </label>
            <input
              id="course-info"
              type="text"
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                mode === 'ai'
                  ? 'e.g. Cell organelles, mitosis phases, enzymes'
                  : 'e.g. Midterm chapters 1-4'
              }
              autoComplete="off"
            />
          </div>

          {mode === 'ai' && (
            <div className="field-group field-group--last">
              <label className="field-label" htmlFor="ai-card-count">
                3. Starter Flashcards
              </label>
              <select
                id="ai-card-count"
                className="select-input"
                value={cardCount}
                onChange={(e) => setCardCount(Number(e.target.value))}
              >
                <option value={5}>5 flashcards</option>
                <option value={8}>8 flashcards</option>
                <option value={10}>10 flashcards</option>
                <option value={15}>15 flashcards</option>
              </select>
            </div>
          )}

          {dupPromptOpen && (
            <div className="dup-prompt is-open" role="alert">
              <span>
                &ldquo;{courseName.trim()}&rdquo; is already in your courses. Add another copy?
              </span>
              <div className="dup-prompt-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-compact"
                  onClick={() => setDupPromptOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-compact"
                  onClick={() => void commitCreation(true)}
                >
                  Add Anyway
                </button>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="inline-alert inline-alert--warn" role="alert">
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="actions-row">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onNavigate('/dashboard')}
            >
              <Icon name="arrow-left" />
              <span>Back to Courses</span>
            </button>

            <button type="submit" className="add" disabled={busy}>
              <Icon name={busy ? 'rotate' : mode === 'ai' ? 'sparkles' : 'plus'} className={busy ? 'spin' : ''} />
              <span>
                {busy
                  ? mode === 'ai'
                    ? 'Generating Cards...'
                    : 'Saving...'
                  : mode === 'ai'
                    ? 'Create & Generate Cards'
                    : 'Add Course'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </>
  );
};
