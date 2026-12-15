import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch
} from 'firebase/firestore';
import type { FieldValue } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import type {
  AiGeneratedFlashcard,
  AiGeneratedQuizQuestion,
  DeckSourceType,
  DocumentChunk,
  ExtractedPdfResult,
  FlashcardItem,
  LegacyCourseRecord,
  QuizAttempt,
  QuizQuestionDoc,
  QuizSourceType,
  StudyDeck,
  StudyDocument,
  StudyQuiz
} from '../types.ts';
import { db, handleFirestoreError, OperationType } from './firebase.ts';

function generateSafeId(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '')
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${randomPart}`.slice(0, 120);
}

function toMillis(value: unknown): number | undefined {
  if (value instanceof Timestamp) {
    return value.toMillis();
  }
  return undefined;
}

function clampStr(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

export async function ensureUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    const displayName = clampStr(user.displayName || user.email?.split('@')[0] || 'Learner', 120);
    const email = clampStr(user.email || 'user@example.com', 200);
    const photoURL = user.photoURL ? clampStr(user.photoURL, 500) : undefined;

    if (!snap.exists()) {
      const payload: Record<string, unknown> = {
        uid: user.uid,
        email,
        displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      if (photoURL) payload.photoURL = photoURL;
      await setDoc(ref, payload);
    } else {
      const updatePayload: {
        displayName: string;
        updatedAt: FieldValue;
        photoURL?: string;
      } = {
        displayName,
        updatedAt: serverTimestamp()
      };
      if (photoURL) updatePayload.photoURL = photoURL;
      await updateDoc(ref, updatePayload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchUserDocuments(uid: string): Promise<StudyDocument[]> {
  const path = `users/${uid}/documents`;
  try {
    const q = query(
      collection(db, 'users', uid, 'documents'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id ?? d.id),
        ownerId: String(data.ownerId ?? uid),
        title: String(data.title ?? 'Untitled PDF'),
        fileName: String(data.fileName ?? 'document.pdf'),
        fileSize: Number(data.fileSize ?? 0),
        pageCount: Number(data.pageCount ?? 1),
        chunkCount: Number(data.chunkCount ?? 1),
        totalChars: Number(data.totalChars ?? 0),
        summaryExcerpt: String(data.summaryExcerpt ?? ''),
        status: data.status === 'error' ? 'error' : 'ready',
        createdAtMs: toMillis(data.createdAt),
        updatedAtMs: toMillis(data.updatedAt)
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchDocumentById(
  uid: string,
  docId: string
): Promise<StudyDocument | null> {
  const path = `users/${uid}/documents/${docId}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'documents', docId));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      id: String(data.id ?? snap.id),
      ownerId: String(data.ownerId ?? uid),
      title: String(data.title ?? 'Untitled PDF'),
      fileName: String(data.fileName ?? 'document.pdf'),
      fileSize: Number(data.fileSize ?? 0),
      pageCount: Number(data.pageCount ?? 1),
      chunkCount: Number(data.chunkCount ?? 1),
      totalChars: Number(data.totalChars ?? 0),
      summaryExcerpt: String(data.summaryExcerpt ?? ''),
      status: data.status === 'error' ? 'error' : 'ready',
      createdAtMs: toMillis(data.createdAt),
      updatedAtMs: toMillis(data.updatedAt)
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchDocumentChunks(
  uid: string,
  docId: string
): Promise<DocumentChunk[]> {
  const path = `users/${uid}/documents/${docId}/chunks`;
  try {
    const q = query(
      collection(db, 'users', uid, 'documents', docId, 'chunks'),
      where('ownerId', '==', uid),
      orderBy('chunkIndex', 'asc'),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id ?? d.id),
        ownerId: String(data.ownerId ?? uid),
        documentId: String(data.documentId ?? docId),
        chunkIndex: Number(data.chunkIndex ?? 0),
        startPage: Number(data.startPage ?? 1),
        endPage: Number(data.endPage ?? 1),
        text: String(data.text ?? '')
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveUploadedDocument(
  uid: string,
  extracted: ExtractedPdfResult
): Promise<StudyDocument> {
  const docId = generateSafeId('pdf');
  const path = `users/${uid}/documents/${docId}`;

  const boundedChunks = extracted.chunks.slice(0, 200);
  const title = clampStr(extracted.title || extracted.fileName || 'Uploaded PDF', 160);
  const fileName = clampStr(extracted.fileName || 'document.pdf', 200);
  const fileSize = Math.min(52428800, Math.max(1, Math.round(extracted.fileSize)));
  const pageCount = Math.min(1000, Math.max(1, Math.round(extracted.pageCount)));
  const chunkCount = Math.max(1, boundedChunks.length);
  const totalChars = Math.min(5000000, Math.max(0, Math.round(extracted.totalChars)));
  const summaryExcerpt = clampStr(extracted.summaryExcerpt || '', 1000);

  try {
    const batch = writeBatch(db);
    const docRef = doc(db, 'users', uid, 'documents', docId);

    batch.set(docRef, {
      id: docId,
      ownerId: uid,
      title,
      fileName,
      fileSize,
      pageCount,
      chunkCount,
      totalChars,
      summaryExcerpt,
      status: 'ready',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    for (const chunk of boundedChunks) {
      const chunkId = `chunk_${chunk.chunkIndex}`;
      const chunkRef = doc(db, 'users', uid, 'documents', docId, 'chunks', chunkId);
      batch.set(chunkRef, {
        id: chunkId,
        ownerId: uid,
        documentId: docId,
        chunkIndex: chunk.chunkIndex,
        startPage: Math.min(1000, Math.max(1, chunk.startPage)),
        endPage: Math.min(1000, Math.max(chunk.startPage, chunk.endPage)),
        text: clampStr(chunk.text, 30000) || '[Empty page]',
        createdAt: serverTimestamp()
      });
    }

    await batch.commit();

    return {
      id: docId,
      ownerId: uid,
      title,
      fileName,
      fileSize,
      pageCount,
      chunkCount,
      totalChars,
      summaryExcerpt,
      status: 'ready',
      createdAtMs: Date.now(),
      updatedAtMs: Date.now()
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteUserDocument(uid: string, docId: string): Promise<void> {
  const path = `users/${uid}/documents/${docId}`;
  try {
    const chunksSnap = await getDocs(
      query(
        collection(db, 'users', uid, 'documents', docId, 'chunks'),
        where('ownerId', '==', uid),
        limit(200)
      )
    );
    const batch = writeBatch(db);
    chunksSnap.docs.forEach((chunkDoc) => {
      batch.delete(chunkDoc.ref);
    });
    batch.delete(doc(db, 'users', uid, 'documents', docId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchUserDecks(uid: string): Promise<StudyDeck[]> {
  const path = `users/${uid}/decks`;
  try {
    const q = query(
      collection(db, 'users', uid, 'decks'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const sourceType: DeckSourceType =
        data.sourceType === 'pdf' || data.sourceType === 'ai_topic' ? data.sourceType : 'manual';
      return {
        id: String(data.id ?? d.id),
        ownerId: String(data.ownerId ?? uid),
        courseName: String(data.courseName ?? 'Untitled Deck'),
        note: String(data.note ?? ''),
        sourceType,
        sourceDocumentId: typeof data.sourceDocumentId === 'string' ? data.sourceDocumentId : undefined,
        sourceDocumentTitle:
          typeof data.sourceDocumentTitle === 'string' ? data.sourceDocumentTitle : undefined,
        cardCount: Number(data.cardCount ?? 0),
        createdAtMs: toMillis(data.createdAt),
        updatedAtMs: toMillis(data.updatedAt)
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchDeckById(uid: string, deckId: string): Promise<StudyDeck | null> {
  const path = `users/${uid}/decks/${deckId}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'decks', deckId));
    if (!snap.exists()) return null;
    const data = snap.data();
    const sourceType: DeckSourceType =
      data.sourceType === 'pdf' || data.sourceType === 'ai_topic' ? data.sourceType : 'manual';
    return {
      id: String(data.id ?? snap.id),
      ownerId: String(data.ownerId ?? uid),
      courseName: String(data.courseName ?? 'Untitled Deck'),
      note: String(data.note ?? ''),
      sourceType,
      sourceDocumentId: typeof data.sourceDocumentId === 'string' ? data.sourceDocumentId : undefined,
      sourceDocumentTitle:
        typeof data.sourceDocumentTitle === 'string' ? data.sourceDocumentTitle : undefined,
      cardCount: Number(data.cardCount ?? 0),
      createdAtMs: toMillis(data.createdAt),
      updatedAtMs: toMillis(data.updatedAt)
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchDeckCards(uid: string, deckId: string): Promise<FlashcardItem[]> {
  const path = `users/${uid}/decks/${deckId}/cards`;
  try {
    const q = query(
      collection(db, 'users', uid, 'decks', deckId, 'cards'),
      where('ownerId', '==', uid),
      orderBy('orderIndex', 'asc'),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id ?? d.id),
        ownerId: String(data.ownerId ?? uid),
        deckId: String(data.deckId ?? deckId),
        question: String(data.question ?? ''),
        answer: String(data.answer ?? ''),
        sourcePage: typeof data.sourcePage === 'number' ? data.sourcePage : undefined,
        sourceExcerpt: typeof data.sourceExcerpt === 'string' ? data.sourceExcerpt : undefined,
        orderIndex: Number(data.orderIndex ?? 0)
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createDeckWithCards(
  uid: string,
  params: {
    courseName: string;
    note: string;
    sourceType: DeckSourceType;
    sourceDocumentId?: string;
    sourceDocumentTitle?: string;
    cards: AiGeneratedFlashcard[];
  }
): Promise<StudyDeck> {
  const deckId = generateSafeId('deck');
  const path = `users/${uid}/decks/${deckId}`;
  const courseName = clampStr(params.courseName || 'Untitled Course', 140);
  const note = clampStr(params.note || '', 500);
  const boundedCards = params.cards.slice(0, 200);

  try {
    const batch = writeBatch(db);
    const deckRef = doc(db, 'users', uid, 'decks', deckId);

    const deckDoc: Record<string, unknown> = {
      id: deckId,
      ownerId: uid,
      courseName,
      note,
      sourceType: params.sourceType,
      cardCount: boundedCards.length,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };

    if (params.sourceDocumentId) {
      deckDoc.sourceDocumentId = clampStr(params.sourceDocumentId, 128);
    }
    if (params.sourceDocumentTitle) {
      deckDoc.sourceDocumentTitle = clampStr(params.sourceDocumentTitle, 160);
    }

    batch.set(deckRef, deckDoc);

    boundedCards.forEach((card, index) => {
      const cardId = generateSafeId(`c${index}`);
      const cardRef = doc(db, 'users', uid, 'decks', deckId, 'cards', cardId);
      const cardPayload: Record<string, unknown> = {
        id: cardId,
        ownerId: uid,
        deckId,
        question: clampStr(card.question, 600),
        answer: clampStr(card.answer, 2000),
        orderIndex: index,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      if (typeof card.sourcePage === 'number' && Number.isInteger(card.sourcePage) && card.sourcePage >= 1) {
        cardPayload.sourcePage = Math.min(1000, card.sourcePage);
      }
      if (card.sourceExcerpt && card.sourceExcerpt.trim()) {
        cardPayload.sourceExcerpt = clampStr(card.sourceExcerpt, 500);
      }
      batch.set(cardRef, cardPayload);
    });

    await batch.commit();

    return {
      id: deckId,
      ownerId: uid,
      courseName,
      note,
      sourceType: params.sourceType,
      sourceDocumentId: params.sourceDocumentId,
      sourceDocumentTitle: params.sourceDocumentTitle,
      cardCount: boundedCards.length,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now()
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateDeckInfo(
  uid: string,
  deckId: string,
  courseName: string,
  note: string
): Promise<void> {
  const path = `users/${uid}/decks/${deckId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'decks', deckId), {
      courseName: clampStr(courseName, 140),
      note: clampStr(note, 500),
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addCardToDeck(
  uid: string,
  deckId: string,
  card: AiGeneratedFlashcard,
  nextOrderIndex: number,
  currentCardCount: number
): Promise<FlashcardItem> {
  const cardId = generateSafeId('card');
  const path = `users/${uid}/decks/${deckId}/cards/${cardId}`;
  const question = clampStr(card.question, 600);
  const answer = clampStr(card.answer, 2000);

  try {
    const batch = writeBatch(db);
    const cardRef = doc(db, 'users', uid, 'decks', deckId, 'cards', cardId);
    const deckRef = doc(db, 'users', uid, 'decks', deckId);

    const cardPayload: Record<string, unknown> = {
      id: cardId,
      ownerId: uid,
      deckId,
      question,
      answer,
      orderIndex: Math.min(1000, Math.max(0, nextOrderIndex)),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };
    if (typeof card.sourcePage === 'number' && Number.isInteger(card.sourcePage) && card.sourcePage >= 1) {
      cardPayload.sourcePage = Math.min(1000, card.sourcePage);
    }
    if (card.sourceExcerpt && card.sourceExcerpt.trim()) {
      cardPayload.sourceExcerpt = clampStr(card.sourceExcerpt, 500);
    }

    batch.set(cardRef, cardPayload);
    batch.update(deckRef, {
      cardCount: Math.min(500, currentCardCount + 1),
      updatedAt: serverTimestamp()
    });
    await batch.commit();

    return {
      id: cardId,
      ownerId: uid,
      deckId,
      question,
      answer,
      sourcePage: card.sourcePage,
      sourceExcerpt: card.sourceExcerpt,
      orderIndex: nextOrderIndex
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCardFromDeck(
  uid: string,
  deckId: string,
  cardId: string,
  currentCardCount: number
): Promise<void> {
  const path = `users/${uid}/decks/${deckId}/cards/${cardId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', uid, 'decks', deckId, 'cards', cardId));
    batch.update(doc(db, 'users', uid, 'decks', deckId), {
      cardCount: Math.max(0, currentCardCount - 1),
      updatedAt: serverTimestamp()
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteDeckWithCards(uid: string, deckId: string): Promise<void> {
  const path = `users/${uid}/decks/${deckId}`;
  try {
    const cardsSnap = await getDocs(
      query(
        collection(db, 'users', uid, 'decks', deckId, 'cards'),
        where('ownerId', '==', uid),
        limit(200)
      )
    );
    const batch = writeBatch(db);
    cardsSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'users', uid, 'decks', deckId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchUserQuizzes(uid: string): Promise<StudyQuiz[]> {
  const path = `users/${uid}/quizzes`;
  try {
    const q = query(
      collection(db, 'users', uid, 'quizzes'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const sourceType: QuizSourceType =
        data.sourceType === 'pdf' || data.sourceType === 'deck' ? data.sourceType : 'ai_topic';
      return {
        id: String(data.id ?? d.id),
        ownerId: String(data.ownerId ?? uid),
        title: String(data.title ?? 'Study Quiz'),
        sourceType,
        sourceDeckId: typeof data.sourceDeckId === 'string' ? data.sourceDeckId : undefined,
        sourceDocumentId: typeof data.sourceDocumentId === 'string' ? data.sourceDocumentId : undefined,
        sourceDocumentTitle:
          typeof data.sourceDocumentTitle === 'string' ? data.sourceDocumentTitle : undefined,
        questionCount: Number(data.questionCount ?? 0),
        createdAtMs: toMillis(data.createdAt)
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchQuizById(uid: string, quizId: string): Promise<StudyQuiz | null> {
  const path = `users/${uid}/quizzes/${quizId}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'quizzes', quizId));
    if (!snap.exists()) return null;
    const data = snap.data();
    const sourceType: QuizSourceType =
      data.sourceType === 'pdf' || data.sourceType === 'deck' ? data.sourceType : 'ai_topic';
    return {
      id: String(data.id ?? snap.id),
      ownerId: String(data.ownerId ?? uid),
      title: String(data.title ?? 'Study Quiz'),
      sourceType,
      sourceDeckId: typeof data.sourceDeckId === 'string' ? data.sourceDeckId : undefined,
      sourceDocumentId: typeof data.sourceDocumentId === 'string' ? data.sourceDocumentId : undefined,
      sourceDocumentTitle:
        typeof data.sourceDocumentTitle === 'string' ? data.sourceDocumentTitle : undefined,
      questionCount: Number(data.questionCount ?? 0),
      createdAtMs: toMillis(data.createdAt)
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchQuizQuestions(uid: string, quizId: string): Promise<QuizQuestionDoc[]> {
  const path = `users/${uid}/quizzes/${quizId}/questions`;
  try {
    const q = query(
      collection(db, 'users', uid, 'quizzes', quizId, 'questions'),
      where('ownerId', '==', uid),
      orderBy('orderIndex', 'asc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id ?? d.id),
        ownerId: String(data.ownerId ?? uid),
        quizId: String(data.quizId ?? quizId),
        orderIndex: Number(data.orderIndex ?? 0),
        question: String(data.question ?? ''),
        optionA: String(data.optionA ?? ''),
        optionB: String(data.optionB ?? ''),
        optionC: String(data.optionC ?? ''),
        optionD: String(data.optionD ?? ''),
        correctIndex: Number(data.correctIndex ?? 0),
        explanation: String(data.explanation ?? ''),
        sourcePage: typeof data.sourcePage === 'number' ? data.sourcePage : undefined,
        sourceExcerpt: typeof data.sourceExcerpt === 'string' ? data.sourceExcerpt : undefined
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createQuizWithQuestions(
  uid: string,
  params: {
    title: string;
    sourceType: QuizSourceType;
    sourceDeckId?: string;
    sourceDocumentId?: string;
    sourceDocumentTitle?: string;
    questions: AiGeneratedQuizQuestion[];
  }
): Promise<StudyQuiz> {
  const quizId = generateSafeId('quiz');
  const path = `users/${uid}/quizzes/${quizId}`;
  const boundedQuestions = params.questions.slice(0, 30);
  const title = clampStr(params.title || 'Practice Quiz', 160);

  try {
    const batch = writeBatch(db);
    const quizRef = doc(db, 'users', uid, 'quizzes', quizId);

    const quizDoc: Record<string, unknown> = {
      id: quizId,
      ownerId: uid,
      title,
      sourceType: params.sourceType,
      questionCount: boundedQuestions.length,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };

    if (params.sourceDeckId) quizDoc.sourceDeckId = clampStr(params.sourceDeckId, 128);
    if (params.sourceDocumentId) quizDoc.sourceDocumentId = clampStr(params.sourceDocumentId, 128);
    if (params.sourceDocumentTitle) {
      quizDoc.sourceDocumentTitle = clampStr(params.sourceDocumentTitle, 160);
    }

    batch.set(quizRef, quizDoc);

    boundedQuestions.forEach((qItem, index) => {
      const questionId = generateSafeId(`q${index}`);
      const qRef = doc(db, 'users', uid, 'quizzes', quizId, 'questions', questionId);
      const qPayload: Record<string, unknown> = {
        id: questionId,
        ownerId: uid,
        quizId,
        orderIndex: index,
        question: clampStr(qItem.question, 600),
        optionA: clampStr(qItem.options[0], 300),
        optionB: clampStr(qItem.options[1], 300),
        optionC: clampStr(qItem.options[2], 300),
        optionD: clampStr(qItem.options[3], 300),
        correctIndex: Math.min(3, Math.max(0, Math.round(qItem.correctIndex))),
        explanation: clampStr(qItem.explanation, 800),
        createdAt: serverTimestamp()
      };
      if (
        typeof qItem.sourcePage === 'number' &&
        Number.isInteger(qItem.sourcePage) &&
        qItem.sourcePage >= 1
      ) {
        qPayload.sourcePage = Math.min(1000, qItem.sourcePage);
      }
      if (qItem.sourceExcerpt && qItem.sourceExcerpt.trim()) {
        qPayload.sourceExcerpt = clampStr(qItem.sourceExcerpt, 500);
      }
      batch.set(qRef, qPayload);
    });

    await batch.commit();

    return {
      id: quizId,
      ownerId: uid,
      title,
      sourceType: params.sourceType,
      sourceDeckId: params.sourceDeckId,
      sourceDocumentId: params.sourceDocumentId,
      sourceDocumentTitle: params.sourceDocumentTitle,
      questionCount: boundedQuestions.length,
      createdAtMs: Date.now()
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteQuizWithQuestions(uid: string, quizId: string): Promise<void> {
  const path = `users/${uid}/quizzes/${quizId}`;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'users', uid, 'quizzes', quizId, 'questions'),
        where('ownerId', '==', uid),
        limit(50)
      )
    );
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'users', uid, 'quizzes', quizId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchUserAttempts(uid: string): Promise<QuizAttempt[]> {
  const path = `users/${uid}/attempts`;
  try {
    const q = query(
      collection(db, 'users', uid, 'attempts'),
      where('ownerId', '==', uid),
      orderBy('completedAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const rawSelected = Array.isArray(data.selectedIndices) ? data.selectedIndices : [];
      return {
        id: String(data.id ?? d.id),
        ownerId: String(data.ownerId ?? uid),
        quizId: String(data.quizId ?? ''),
        quizTitle: String(data.quizTitle ?? 'Quiz'),
        totalQuestions: Number(data.totalQuestions ?? 0),
        correctCount: Number(data.correctCount ?? 0),
        scorePercent: Number(data.scorePercent ?? 0),
        selectedIndices: rawSelected.map((n) => Number(n)),
        completedAtMs: toMillis(data.completedAt)
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAttemptById(
  uid: string,
  attemptId: string
): Promise<QuizAttempt | null> {
  const path = `users/${uid}/attempts/${attemptId}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'attempts', attemptId));
    if (!snap.exists()) return null;
    const data = snap.data();
    const rawSelected = Array.isArray(data.selectedIndices) ? data.selectedIndices : [];
    return {
      id: String(data.id ?? snap.id),
      ownerId: String(data.ownerId ?? uid),
      quizId: String(data.quizId ?? ''),
      quizTitle: String(data.quizTitle ?? 'Quiz'),
      totalQuestions: Number(data.totalQuestions ?? 0),
      correctCount: Number(data.correctCount ?? 0),
      scorePercent: Number(data.scorePercent ?? 0),
      selectedIndices: rawSelected.map((n) => Number(n)),
      completedAtMs: toMillis(data.completedAt)
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveQuizAttempt(
  uid: string,
  params: {
    quizId: string;
    quizTitle: string;
    totalQuestions: number;
    correctCount: number;
    scorePercent: number;
    selectedIndices: number[];
  }
): Promise<QuizAttempt> {
  const attemptId = generateSafeId('att');
  const path = `users/${uid}/attempts/${attemptId}`;
  const totalQuestions = Math.min(30, Math.max(1, Math.round(params.totalQuestions)));
  const correctCount = Math.min(totalQuestions, Math.max(0, Math.round(params.correctCount)));
  const scorePercent = Math.min(100, Math.max(0, Math.round(params.scorePercent)));
  const selectedIndices = params.selectedIndices
    .slice(0, totalQuestions)
    .map((idx) => Math.min(3, Math.max(0, Math.round(idx))));

  try {
    await setDoc(doc(db, 'users', uid, 'attempts', attemptId), {
      id: attemptId,
      ownerId: uid,
      quizId: clampStr(params.quizId, 128),
      quizTitle: clampStr(params.quizTitle, 160),
      totalQuestions,
      correctCount,
      scorePercent,
      selectedIndices,
      completedAt: serverTimestamp()
    });

    return {
      id: attemptId,
      ownerId: uid,
      quizId: params.quizId,
      quizTitle: params.quizTitle,
      totalQuestions,
      correctCount,
      scorePercent,
      selectedIndices,
      completedAtMs: Date.now()
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function migrateLegacyLocalCourses(uid: string): Promise<number> {
  if (typeof window === 'undefined') return 0;
  const migrationFlag = `flashlearn_migrated_${uid}`;
  if (localStorage.getItem(migrationFlag) === 'done') return 0;

  let rawCourses: LegacyCourseRecord[] = [];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem('flash-courses') || '[]');
    if (Array.isArray(parsed)) {
      rawCourses = parsed.filter(
        (item): item is LegacyCourseRecord =>
          Boolean(item) && typeof item === 'object' && typeof (item as LegacyCourseRecord).courseName === 'string'
      );
    }
  } catch {
    rawCourses = [];
  }

  let importedCount = 0;
  for (const legacy of rawCourses.slice(0, 10)) {
    const courseName = legacy.courseName.trim();
    if (!courseName) continue;
    const cards: AiGeneratedFlashcard[] = Array.isArray(legacy.questions)
      ? legacy.questions
          .filter(
            (q) =>
              q &&
              typeof q.question === 'string' &&
              typeof q.answer === 'string' &&
              q.question.trim().length > 0 &&
              q.answer.trim().length > 0
          )
          .map((q) => ({
            question: q.question.trim(),
            answer: q.answer.trim()
          }))
      : [];

    await createDeckWithCards(uid, {
      courseName,
      note: legacy.note?.trim() || '',
      sourceType: 'manual',
      cards
    });
    importedCount += 1;
  }

  localStorage.setItem(migrationFlag, 'done');
  return importedCount;
}
