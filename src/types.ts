export type AppRoute =
  | '/'
  | '/auth'
  | '/dashboard'
  | '/library'
  | '/document'
  | '/add-course'
  | '/deck'
  | '/flashcards'
  | '/quiz'
  | '/results'
  | '/settings';

export type DeckSourceType = 'manual' | 'ai_topic' | 'pdf';
export type QuizSourceType = 'deck' | 'pdf' | 'ai_topic';
export type AiGenerateMode = 'flashcards' | 'quiz';
export type AiSourceKind = 'pdf' | 'topic' | 'deck';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StudyDocument {
  id: string;
  ownerId: string;
  title: string;
  fileName: string;
  fileSize: number;
  pageCount: number;
  chunkCount: number;
  totalChars: number;
  summaryExcerpt: string;
  status: 'ready' | 'error';
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface DocumentChunk {
  id: string;
  ownerId: string;
  documentId: string;
  chunkIndex: number;
  startPage: number;
  endPage: number;
  text: string;
}

export interface ExtractedPdfPage {
  pageNumber: number;
  text: string;
}

export interface ExtractedPdfResult {
  title: string;
  fileName: string;
  fileSize: number;
  pageCount: number;
  totalChars: number;
  summaryExcerpt: string;
  pages: ExtractedPdfPage[];
  chunks: Array<{
    chunkIndex: number;
    startPage: number;
    endPage: number;
    text: string;
  }>;
}

export interface StudyDeck {
  id: string;
  ownerId: string;
  courseName: string;
  note: string;
  sourceType: DeckSourceType;
  sourceDocumentId?: string;
  sourceDocumentTitle?: string;
  cardCount: number;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface FlashcardItem {
  id: string;
  ownerId: string;
  deckId: string;
  question: string;
  answer: string;
  sourcePage?: number;
  sourceExcerpt?: string;
  orderIndex: number;
}

export interface StudyQuiz {
  id: string;
  ownerId: string;
  title: string;
  sourceType: QuizSourceType;
  sourceDeckId?: string;
  sourceDocumentId?: string;
  sourceDocumentTitle?: string;
  questionCount: number;
  createdAtMs?: number;
}

export interface QuizQuestionDoc {
  id: string;
  ownerId: string;
  quizId: string;
  orderIndex: number;
  question: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctIndex: number;
  explanation: string;
  sourcePage?: number;
  sourceExcerpt?: string;
}

export interface QuizAttempt {
  id: string;
  ownerId: string;
  quizId: string;
  quizTitle: string;
  totalQuestions: number;
  correctCount: number;
  scorePercent: number;
  selectedIndices: number[];
  completedAtMs?: number;
}

export interface AiChunkPayload {
  chunkIndex: number;
  startPage: number;
  endPage: number;
  text: string;
}

export interface AiCardSeedPayload {
  question: string;
  answer: string;
}

export interface AiGenerationRequest {
  mode: AiGenerateMode;
  sourceKind: AiSourceKind;
  count: number;
  title?: string;
  focusTopic?: string;
  chunks?: AiChunkPayload[];
  deckCards?: AiCardSeedPayload[];
}

export interface AiGeneratedFlashcard {
  question: string;
  answer: string;
  sourcePage?: number;
  sourceExcerpt?: string;
}

export interface AiGeneratedQuizQuestion {
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  sourcePage?: number;
  sourceExcerpt?: string;
}

export interface AiGenerationResponse {
  mode: AiGenerateMode;
  model: string;
  flashcards?: AiGeneratedFlashcard[];
  questions?: AiGeneratedQuizQuestion[];
  skippedNote?: string;
}

export interface LegacyCourseQuestion {
  question: string;
  answer: string;
}

export interface LegacyCourseRecord {
  courseName: string;
  note?: string;
  questions?: LegacyCourseQuestion[];
}
