import type {
  FlashcardItem,
  LegacyCourse,
  PdfDocumentRecord,
  QuizAttemptRecord,
  StudyDeck,
  StudySessionRecord,
  UserPrefs
} from '../types.ts';

const DB_NAME = 'flashlearn_db';
const DB_VERSION = 1;
const DOC_STORE = 'documents';

const KEYS = {
  LEGACY_COURSES: 'flash-courses',
  DECKS: 'flashlearn_decks',
  QUIZ_ATTEMPTS: 'flashlearn_quiz_attempts',
  STUDY_SESSIONS: 'flashlearn_sessions',
  PREFS: 'flashlearn_prefs'
} as const;

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T | null;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  localStorage.setItem(key, JSON.stringify(value));
}

// === IndexedDB for Uploaded PDFs & Extracted Page Text ===
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not supported in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DOC_STORE)) {
        const store = db.createObjectStore(DOC_STORE, { keyPath: 'id' });
        store.createIndex('uploadedAt', 'uploadedAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open document database.'));
  });
}

export async function saveDocument(docRecord: PdfDocumentRecord): Promise<PdfDocumentRecord> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DOC_STORE, 'readwrite');
    tx.objectStore(DOC_STORE).put(docRecord);
    tx.oncomplete = () => resolve(docRecord);
    tx.onerror = () => reject(tx.error || new Error('Could not save PDF document.'));
  });
}

export async function listDocuments({
  includeBinary = false
}: { includeBinary?: boolean } = {}): Promise<PdfDocumentRecord[]> {
  try {
    const db = await openDb();
    return await new Promise<PdfDocumentRecord[]>((resolve, reject) => {
      const tx = db.transaction(DOC_STORE, 'readonly');
      const req = tx.objectStore(DOC_STORE).getAll();
      req.onsuccess = () => {
        const docs = ((req.result || []) as PdfDocumentRecord[]).sort(
          (a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime()
        );
        if (includeBinary) {
          resolve(docs);
        } else {
          resolve(
            docs.map(({ fileData, ...meta }) => ({
              ...meta,
              hasBinary: Boolean(fileData)
            }))
          );
        }
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function getDocumentById(id: string | null | undefined): Promise<PdfDocumentRecord | null> {
  if (!id) return null;
  try {
    const db = await openDb();
    return await new Promise<PdfDocumentRecord | null>((resolve, reject) => {
      const tx = db.transaction(DOC_STORE, 'readonly');
      const req = tx.objectStore(DOC_STORE).get(id);
      req.onsuccess = () => resolve((req.result as PdfDocumentRecord | undefined) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteDocument(id: string): Promise<boolean> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DOC_STORE, 'readwrite');
    tx.objectStore(DOC_STORE).delete(id);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error('Could not delete document.'));
  });
}

// === Legacy 'flash-courses' Compatibility & Synchronization ===
export function getLegacyCourses(): LegacyCourse[] {
  const raw = readJson<unknown>(KEYS.LEGACY_COURSES, []);
  return Array.isArray(raw) ? (raw as LegacyCourse[]) : [];
}

export function saveLegacyCourses(courses: LegacyCourse[]): void {
  writeJson(KEYS.LEGACY_COURSES, Array.isArray(courses) ? courses : []);
}

export function migrateLegacyCoursesIfNeeded(): void {
  const legacy = getLegacyCourses();
  const decks = readJson<StudyDeck[]>(KEYS.DECKS, []);
  const migratedIds = new Set(
    decks.map((d) => d.legacyCourseIndex).filter((v): v is number => v !== undefined)
  );

  let changed = false;
  const nextDecks = [...decks];

  legacy.forEach((course, index) => {
    if (!course || !course.courseName) return;
    if (migratedIds.has(index)) return;
    const exists = nextDecks.some(
      (d) => d.sourceType === 'manual' && d.legacySyncKey === `${index}:${course.courseName}`
    );
    if (exists) return;

    const cards: FlashcardItem[] = Array.isArray(course.questions)
      ? course.questions.map((q) => ({
          id: createId('card'),
          question: q.question || '',
          answer: q.answer || '',
          sourcePage: null,
          sourceExcerpt: ''
        }))
      : [];

    nextDecks.unshift({
      id: createId('deck'),
      title: course.courseName,
      description: course.note || '',
      mode: 'flashcards',
      difficulty: 'medium',
      sourceType: 'manual',
      sourceDocId: null,
      sourceDocName: 'Manual Deck',
      legacyCourseIndex: index,
      legacySyncKey: `${index}:${course.courseName}`,
      createdAt: new Date().toISOString(),
      cards,
      questions: []
    });
    changed = true;
  });

  if (changed) {
    writeJson(KEYS.DECKS, nextDecks);
  }
}

// === Decks (AI Flashcards, AI Quizzes, Manual Flashcard Courses) ===
function normalizeDeckCards(deck: StudyDeck): StudyDeck {
  if (!deck || !Array.isArray(deck.cards)) return deck;
  let mutated = false;
  const cards: FlashcardItem[] = deck.cards.map((c) => {
    if (c && c.id) return c;
    mutated = true;
    return {
      id: createId('card'),
      question: c?.question || '',
      answer: c?.answer || '',
      sourcePage: c?.sourcePage ?? null,
      sourceExcerpt: c?.sourceExcerpt || ''
    };
  });
  return mutated ? { ...deck, cards } : deck;
}

export function listDecks(): StudyDeck[] {
  migrateLegacyCoursesIfNeeded();
  const raw = readJson<unknown>(KEYS.DECKS, []);
  if (!Array.isArray(raw)) return [];
  let changed = false;
  const decks = (raw as StudyDeck[]).map((d) => {
    const norm = normalizeDeckCards(d);
    if (norm !== d) changed = true;
    return norm;
  });
  if (changed) {
    writeJson(KEYS.DECKS, decks);
  }
  return [...decks].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function getDeckById(deckId: string | null | undefined): StudyDeck | null {
  if (!deckId) return null;
  return listDecks().find((d) => d.id === deckId) || null;
}

export function saveDeck(
  deck: Omit<StudyDeck, 'cards' | 'questions'> & {
    cards?: Array<Omit<FlashcardItem, 'id'> & { id?: string }>;
    questions?: StudyDeck['questions'];
  }
): StudyDeck {
  const decks = readJson<StudyDeck[]>(KEYS.DECKS, []);
  const idx = decks.findIndex((d) => d.id === deck.id);
  const record = normalizeDeckCards({
    ...deck,
    cards: (deck.cards || []) as FlashcardItem[],
    questions: deck.questions || [],
    updatedAt: new Date().toISOString()
  });
  if (idx >= 0) {
    decks[idx] = record;
  } else {
    decks.unshift(record);
  }
  writeJson(KEYS.DECKS, decks);

  if (record.sourceType === 'manual' && Number.isInteger(record.legacyCourseIndex)) {
    const legacy = getLegacyCourses();
    const legacyIdx = record.legacyCourseIndex as number;
    if (legacy[legacyIdx]) {
      legacy[legacyIdx] = {
        courseName: record.title,
        note: record.description || '',
        questions: (record.cards || []).map((c) => ({
          question: c.question,
          answer: c.answer
        }))
      };
      saveLegacyCourses(legacy);
    }
  }
  return record;
}

export function createManualDeck({
  title,
  description = ''
}: {
  title: string;
  description?: string;
}): StudyDeck {
  const legacy = getLegacyCourses();
  const legacyCourseIndex = legacy.length;
  legacy.push({
    courseName: title,
    note: description,
    questions: []
  });
  saveLegacyCourses(legacy);

  const deck: StudyDeck = {
    id: createId('deck'),
    title,
    description,
    mode: 'flashcards',
    difficulty: 'medium',
    sourceType: 'manual',
    sourceDocId: null,
    sourceDocName: 'Manual Deck',
    legacyCourseIndex,
    legacySyncKey: `${legacyCourseIndex}:${title}`,
    createdAt: new Date().toISOString(),
    cards: [],
    questions: []
  };

  const decks = readJson<StudyDeck[]>(KEYS.DECKS, []);
  decks.unshift(deck);
  writeJson(KEYS.DECKS, decks);
  return deck;
}

export function deleteDeck(deckId: string): void {
  const decks = readJson<StudyDeck[]>(KEYS.DECKS, []);
  const target = decks.find((d) => d.id === deckId);
  const next = decks.filter((d) => d.id !== deckId);
  writeJson(KEYS.DECKS, next);

  if (target?.sourceType === 'manual' && Number.isInteger(target.legacyCourseIndex)) {
    const legacy = getLegacyCourses();
    const targetIdx = target.legacyCourseIndex as number;
    if (legacy[targetIdx]) {
      legacy.splice(targetIdx, 1);
      saveLegacyCourses(legacy);
      const updated = readJson<StudyDeck[]>(KEYS.DECKS, []).map((d) => {
        if (
          d.sourceType === 'manual' &&
          Number.isInteger(d.legacyCourseIndex) &&
          (d.legacyCourseIndex as number) > targetIdx
        ) {
          return { ...d, legacyCourseIndex: (d.legacyCourseIndex as number) - 1 };
        }
        return d;
      });
      writeJson(KEYS.DECKS, updated);
    }
  }
}

// === Quiz Attempts ===
export function listQuizAttempts(): QuizAttemptRecord[] {
  const list = readJson<unknown>(KEYS.QUIZ_ATTEMPTS, []);
  return Array.isArray(list)
    ? [...(list as QuizAttemptRecord[])].sort(
        (a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime()
      )
    : [];
}

export function getQuizAttemptById(attemptId: string | null | undefined): QuizAttemptRecord | null {
  if (!attemptId) return null;
  return listQuizAttempts().find((a) => a.id === attemptId) || null;
}

export function saveQuizAttempt(
  attempt: Omit<QuizAttemptRecord, 'id' | 'completedAt'> & { id?: string; completedAt?: string }
): QuizAttemptRecord {
  const list = readJson<QuizAttemptRecord[]>(KEYS.QUIZ_ATTEMPTS, []);
  const record: QuizAttemptRecord = {
    id: attempt.id || createId('attempt'),
    completedAt: new Date().toISOString(),
    ...attempt
  };
  list.unshift(record);
  writeJson(KEYS.QUIZ_ATTEMPTS, list);

  logStudySession({
    deckId: record.deckId,
    deckTitle: record.deckTitle,
    mode: 'quiz',
    cardsReviewed: record.total,
    scorePercentage: record.percentage,
    durationSec: record.durationSec || 0
  });
  return record;
}

// === Study Sessions ===
export function listStudySessions(): StudySessionRecord[] {
  const list = readJson<unknown>(KEYS.STUDY_SESSIONS, []);
  return Array.isArray(list)
    ? [...(list as StudySessionRecord[])].sort(
        (a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime()
      )
    : [];
}

export function logStudySession(
  session: Omit<StudySessionRecord, 'id' | 'completedAt'>
): StudySessionRecord {
  const list = readJson<StudySessionRecord[]>(KEYS.STUDY_SESSIONS, []);
  const record: StudySessionRecord = {
    id: createId('sess'),
    completedAt: new Date().toISOString(),
    ...session
  };
  list.unshift(record);
  writeJson(KEYS.STUDY_SESSIONS, list.slice(0, 100));
  return record;
}

// === Preferences & Workspace State ===
export function getPrefs(): UserPrefs {
  return readJson<UserPrefs>(KEYS.PREFS, {
    guestWorkspace: false,
    lastDeckId: null,
    lastDocId: null
  });
}

export function updatePrefs(patch: Partial<UserPrefs>): UserPrefs {
  const next = { ...getPrefs(), ...patch };
  writeJson(KEYS.PREFS, next);
  return next;
}

// === Export / Import / Reset ===
export interface WorkspaceBackupPayload {
  exportedAt: string;
  app: string;
  version: number;
  decks: StudyDeck[];
  quizAttempts: QuizAttemptRecord[];
  studySessions: StudySessionRecord[];
  documentMetadata: PdfDocumentRecord[];
}

export async function exportWorkspaceData(): Promise<WorkspaceBackupPayload> {
  const docs = await listDocuments({ includeBinary: false });
  return {
    exportedAt: new Date().toISOString(),
    app: 'FlashLearn AI',
    version: 2,
    decks: listDecks(),
    quizAttempts: listQuizAttempts(),
    studySessions: listStudySessions(),
    documentMetadata: docs
  };
}

export function importWorkspaceData(payload: unknown): void {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid backup file.');
  }
  const data = payload as Partial<WorkspaceBackupPayload>;
  if (Array.isArray(data.decks)) {
    writeJson(KEYS.DECKS, data.decks);
  }
  if (Array.isArray(data.quizAttempts)) {
    writeJson(KEYS.QUIZ_ATTEMPTS, data.quizAttempts);
  }
  if (Array.isArray(data.studySessions)) {
    writeJson(KEYS.STUDY_SESSIONS, data.studySessions);
  }
}

export async function clearWorkspaceData(): Promise<void> {
  localStorage.removeItem(KEYS.DECKS);
  localStorage.removeItem(KEYS.LEGACY_COURSES);
  localStorage.removeItem(KEYS.QUIZ_ATTEMPTS);
  localStorage.removeItem(KEYS.STUDY_SESSIONS);
  localStorage.removeItem(KEYS.PREFS);

  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DOC_STORE, 'readwrite');
      tx.objectStore(DOC_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore if IndexedDB unavailable
  }
}
