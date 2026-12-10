import type { IncomingMessage, ServerResponse } from 'node:http';

export type AuthProviderType = 'firebase' | 'google-gsi';
export type StudyMode = 'flashcards' | 'quiz';
export type DifficultyLevel = 'easy' | 'medium' | 'hard';
export type DeckSourceType = 'ai-pdf' | 'ai-notes' | 'manual';

export type FirestoreOpType = 'create' | 'update' | 'delete' | 'list' | 'get' | 'write';

export interface PublicConfig {
  authProvider?: AuthProviderType;
  firebaseConfigured: boolean;
  googleClientId: string;
  googleAuthConfigured: boolean;
  googleAuthReason: string | null;
  geminiConfigured: boolean;
  geminiModel: string;
  backendOffline?: boolean;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  picture: string;
  provider: 'google';
  onboardingCompleted: boolean;
}

export interface StoredAuthUser extends AuthUser {
  createdAt: string;
  lastLoginAt: string;
  updatedAt?: string;
}

export interface SessionPayload {
  sub: string;
  name: string;
  email: string;
  picture?: string;
  provider: 'google';
  onboardingCompleted: boolean;
  iat: number;
  exp: number;
}

export interface AuthSession {
  mode?: 'firebase' | 'anonymous';
  authenticated: boolean;
  sessionExpired: boolean;
  user: AuthUser | null;
}

export interface GoogleSignInResult {
  user: AuthUser;
  isNewUser: boolean;
  accountStatus: 'created' | 'existing';
}

export interface MappedAuthError {
  code: string;
  title: string;
  message: string;
}

export interface AuthNotice extends MappedAuthError {
  type: 'info' | 'warning' | 'error' | 'success';
}

export interface PdfPageText {
  pageNumber: number;
  text: string;
}

export interface PdfSection {
  title: string;
  pageNumber: number | null;
}

export interface ExtractedPdfData {
  name: string;
  size: number;
  pageCount: number;
  totalChars: number;
  pages: PdfPageText[];
  sections: PdfSection[];
  fileData?: ArrayBuffer;
}

export interface PdfDocumentRecord extends ExtractedPdfData {
  id: string;
  uploadedAt: string;
  hasBinary?: boolean;
}

export interface PdfExtractionProgress {
  stage: 'reading' | 'extracting' | 'indexing' | 'complete';
  percent: number;
  message: string;
}

export interface GeneratedFlashcardItem {
  question: string;
  answer: string;
  sourcePage: number | null;
  sourceExcerpt: string;
}

export interface GeneratedQuizItem {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  sourcePage: number | null;
  sourceExcerpt: string;
}

export interface FlashcardItem extends GeneratedFlashcardItem {
  id: string;
}

export interface QuizQuestionItem extends GeneratedQuizItem {
  id: string;
}

export interface StudyDeck {
  id: string;
  title: string;
  description?: string;
  mode: StudyMode;
  difficulty?: DifficultyLevel;
  sourceType?: DeckSourceType;
  sourceDocId?: string | null;
  sourceDocName?: string;
  legacyCourseIndex?: number;
  legacySyncKey?: string;
  createdAt: string;
  updatedAt?: string;
  cards: FlashcardItem[];
  questions: QuizQuestionItem[];
}

export interface LegacyCourse {
  courseName: string;
  note?: string;
  questions: Array<{ question: string; answer: string }>;
}

export interface QuizAnswerRecord {
  questionId: string;
  question: string;
  options: string[];
  chosenIndex: number | null;
  correctIndex: number;
  isCorrect: boolean;
  explanation: string;
  sourcePage: number | null;
  sourceExcerpt: string;
}

export interface QuizAttemptRecord {
  id: string;
  deckId: string;
  deckTitle: string;
  sourceDocId?: string | null;
  sourceDocName?: string;
  difficulty?: DifficultyLevel;
  score: number;
  total: number;
  percentage: number;
  durationSec?: number;
  completedAt: string;
  answers: QuizAnswerRecord[];
}

export interface StudySessionRecord {
  id: string;
  deckId: string;
  deckTitle: string;
  mode: StudyMode;
  cardsReviewed: number;
  scorePercentage?: number;
  durationSec?: number;
  completedAt: string;
}

export interface UserPrefs {
  guestWorkspace: boolean;
  lastDeckId: string | null;
  lastDocId: string | null;
}

export interface GenerateStudyRequest {
  documentName?: string;
  pages: PdfPageText[];
  mode?: StudyMode;
  difficulty?: DifficultyLevel;
  count?: number;
  topic?: string;
  startPage?: number;
  endPage?: number;
}

export interface GenerateStudyResponse<
  T = GeneratedFlashcardItem | GeneratedQuizItem
> {
  provider: string;
  model: string;
  mode: StudyMode;
  difficulty: DifficultyLevel;
  insufficientContent: boolean;
  reason: string;
  items: T[];
}

export interface PwaState {
  canInstall: boolean;
  isStandalone: boolean;
  isOnline: boolean;
  swSupported: boolean;
}

export interface ApiRequest {
  method?: string;
  url?: string;
  headers: IncomingMessage['headers'];
  body?: unknown;
  socket?: IncomingMessage['socket'];
}

export interface ApiResponse {
  statusCode: number;
  setHeader(name: string, value: string | string[]): ApiResponse;
  status(code: number): ApiResponse;
  json(data: unknown): ApiResponse;
  send(text: string): ApiResponse;
}

export type ApiHandler = (req: ApiRequest, res: ApiResponse) => unknown | Promise<unknown>;

export type NodeHttpRequest = IncomingMessage & { body?: unknown };
export type NodeHttpResponse = ServerResponse;
