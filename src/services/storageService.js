const DB_NAME = 'flashlearn_db';
const DB_VERSION = 1;
const DOC_STORE = 'documents';

const KEYS = {
  LEGACY_COURSES: 'flash-courses',
  DECKS: 'flashlearn_decks',
  QUIZ_ATTEMPTS: 'flashlearn_quiz_attempts',
  STUDY_SESSIONS: 'flashlearn_sessions',
  PREFS: 'flashlearn_prefs'
};

export function createId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

// === IndexedDB for Uploaded PDFs & Extracted Page Text ===
function openDb() {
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

export async function saveDocument(docRecord) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DOC_STORE, 'readwrite');
    tx.objectStore(DOC_STORE).put(docRecord);
    tx.oncomplete = () => resolve(docRecord);
    tx.onerror = () => reject(tx.error || new Error('Could not save PDF document.'));
  });
}

export async function listDocuments({ includeBinary = false } = {}) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(DOC_STORE, 'readonly');
      const req = tx.objectStore(DOC_STORE).getAll();
      req.onsuccess = () => {
        const docs = (req.result || []).sort(
          (a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt)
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

export async function getDocumentById(id) {
  if (!id) return null;
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(DOC_STORE, 'readonly');
      const req = tx.objectStore(DOC_STORE).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteDocument(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DOC_STORE, 'readwrite');
    tx.objectStore(DOC_STORE).delete(id);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error('Could not delete document.'));
  });
}

// === Legacy 'flash-courses' Compatibility & Synchronization ===
export function getLegacyCourses() {
  const raw = readJson(KEYS.LEGACY_COURSES, []);
  return Array.isArray(raw) ? raw : [];
}

export function saveLegacyCourses(courses) {
  writeJson(KEYS.LEGACY_COURSES, Array.isArray(courses) ? courses : []);
}

export function migrateLegacyCoursesIfNeeded() {
  const legacy = getLegacyCourses();
  const decks = readJson(KEYS.DECKS, []);
  const migratedIds = new Set(decks.map((d) => d.legacyCourseIndex).filter((v) => v !== undefined));

  let changed = false;
  const nextDecks = [...decks];

  legacy.forEach((course, index) => {
    if (!course || !course.courseName) return;
    if (migratedIds.has(index)) return;
    // Check if already matched by title + manual source
    const exists = nextDecks.some(
      (d) => d.sourceType === 'manual' && d.legacySyncKey === `${index}:${course.courseName}`
    );
    if (exists) return;

    const cards = Array.isArray(course.questions)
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
export function listDecks() {
  migrateLegacyCoursesIfNeeded();
  const decks = readJson(KEYS.DECKS, []);
  return Array.isArray(decks)
    ? [...decks].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    : [];
}

export function getDeckById(deckId) {
  return listDecks().find((d) => d.id === deckId) || null;
}

export function saveDeck(deck) {
  const decks = readJson(KEYS.DECKS, []);
  const idx = decks.findIndex((d) => d.id === deck.id);
  const record = {
    ...deck,
    updatedAt: new Date().toISOString()
  };
  if (idx >= 0) {
    decks[idx] = record;
  } else {
    decks.unshift(record);
  }
  writeJson(KEYS.DECKS, decks);

  // Sync manual flashcard decks back to legacy 'flash-courses' if linked
  if (record.sourceType === 'manual' && Number.isInteger(record.legacyCourseIndex)) {
    const legacy = getLegacyCourses();
    if (legacy[record.legacyCourseIndex]) {
      legacy[record.legacyCourseIndex] = {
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

export function createManualDeck({ title, description = '' }) {
  const legacy = getLegacyCourses();
  const legacyCourseIndex = legacy.length;
  legacy.push({
    courseName: title,
    note: description,
    questions: []
  });
  saveLegacyCourses(legacy);

  const deck = {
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

  const decks = readJson(KEYS.DECKS, []);
  decks.unshift(deck);
  writeJson(KEYS.DECKS, decks);
  return deck;
}

export function deleteDeck(deckId) {
  const decks = readJson(KEYS.DECKS, []);
  const target = decks.find((d) => d.id === deckId);
  const next = decks.filter((d) => d.id !== deckId);
  writeJson(KEYS.DECKS, next);

  if (target?.sourceType === 'manual' && Number.isInteger(target.legacyCourseIndex)) {
    const legacy = getLegacyCourses();
    if (legacy[target.legacyCourseIndex]) {
      legacy.splice(target.legacyCourseIndex, 1);
      saveLegacyCourses(legacy);
      // Re-index remaining manual decks
      const updated = readJson(KEYS.DECKS, []).map((d) => {
        if (d.sourceType === 'manual' && Number.isInteger(d.legacyCourseIndex) && d.legacyCourseIndex > target.legacyCourseIndex) {
          return { ...d, legacyCourseIndex: d.legacyCourseIndex - 1 };
        }
        return d;
      });
      writeJson(KEYS.DECKS, updated);
    }
  }
}

// === Quiz Attempts ===
export function listQuizAttempts() {
  const list = readJson(KEYS.QUIZ_ATTEMPTS, []);
  return Array.isArray(list)
    ? [...list].sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt))
    : [];
}

export function getQuizAttemptById(attemptId) {
  return listQuizAttempts().find((a) => a.id === attemptId) || null;
}

export function saveQuizAttempt(attempt) {
  const list = readJson(KEYS.QUIZ_ATTEMPTS, []);
  const record = {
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
export function listStudySessions() {
  const list = readJson(KEYS.STUDY_SESSIONS, []);
  return Array.isArray(list)
    ? [...list].sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt))
    : [];
}

export function logStudySession(session) {
  const list = readJson(KEYS.STUDY_SESSIONS, []);
  const record = {
    id: createId('sess'),
    completedAt: new Date().toISOString(),
    ...session
  };
  list.unshift(record);
  writeJson(KEYS.STUDY_SESSIONS, list.slice(0, 100));
  return record;
}

// === Preferences & Workspace State ===
export function getPrefs() {
  return readJson(KEYS.PREFS, {
    guestWorkspace: false,
    lastDeckId: null,
    lastDocId: null
  });
}

export function updatePrefs(patch) {
  const next = { ...getPrefs(), ...patch };
  writeJson(KEYS.PREFS, next);
  return next;
}

// === Export / Import / Reset ===
export async function exportWorkspaceData() {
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

export function importWorkspaceData(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid backup file.');
  }
  if (Array.isArray(payload.decks)) {
    writeJson(KEYS.DECKS, payload.decks);
  }
  if (Array.isArray(payload.quizAttempts)) {
    writeJson(KEYS.QUIZ_ATTEMPTS, payload.quizAttempts);
  }
  if (Array.isArray(payload.studySessions)) {
    writeJson(KEYS.STUDY_SESSIONS, payload.studySessions);
  }
}

export async function clearWorkspaceData() {
  localStorage.removeItem(KEYS.DECKS);
  localStorage.removeItem(KEYS.LEGACY_COURSES);
  localStorage.removeItem(KEYS.QUIZ_ATTEMPTS);
  localStorage.removeItem(KEYS.STUDY_SESSIONS);
  localStorage.removeItem(KEYS.PREFS);

  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(DOC_STORE, 'readwrite');
      tx.objectStore(DOC_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore if IndexedDB unavailable
  }
}
