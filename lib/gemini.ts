import { GoogleGenAI, Type, type Schema } from '@google/genai';
import type {
  DifficultyLevel,
  GeneratedFlashcardItem,
  GeneratedQuizItem,
  GenerateStudyRequest,
  GenerateStudyResponse,
  PdfPageText,
  StudyMode
} from '../src/types.ts';

const DEFAULT_MODEL = 'gemini-4-hydrogen';
const LEGACY_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
  'gemini-2.5-flash'
]);
const MAX_EXCERPT_CHARS = 85000;

export interface GeminiClientLike {
  models: {
    generateContent(params: {
      model: string;
      contents: string;
      config: {
        systemInstruction: string;
        responseMimeType: string;
        responseSchema: Schema;
      };
    }): Promise<{ text?: string }>;
  };
}

export interface GenerateGeminiOptions {
  apiKey?: string;
  model?: string;
  aiClient?: GeminiClientLike;
  provider?: string;
}

export function resolveGeminiModel(requestedModel?: string): string {
  const candidate = String(requestedModel || process.env.GEMINI_MODEL || '').trim();
  if (!candidate || LEGACY_MODELS.has(candidate)) {
    return DEFAULT_MODEL;
  }
  return candidate;
}

export class AiServiceError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status = 500) {
    super(message);
    this.name = 'AiServiceError';
    this.code = code;
    this.status = status;
  }
}

export function createGeminiClient(apiKey: string): GeminiClientLike {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build'
      }
    }
  }) as unknown as GeminiClientLike;
}

export function buildGroundedExcerpts(
  pages: PdfPageText[],
  { startPage, endPage }: { startPage?: number; endPage?: number } = {}
): { combinedText: string; validPages: Set<number> } {
  if (!Array.isArray(pages) || pages.length === 0) {
    throw new AiServiceError('INVALID_REQUEST', 'No PDF page text was provided.', 400);
  }

  const filtered = pages
    .filter((p) => {
      const num = Number(p.pageNumber);
      if (!Number.isFinite(num) || num < 1) return false;
      if (startPage && num < Number(startPage)) return false;
      if (endPage && num > Number(endPage)) return false;
      return typeof p.text === 'string' && p.text.trim().length > 0;
    })
    .sort((a, b) => Number(a.pageNumber) - Number(b.pageNumber));

  if (filtered.length === 0) {
    throw new AiServiceError(
      'INSUFFICIENT_PDF_CONTENT',
      'No readable text was found in the selected PDF pages.',
      422
    );
  }

  const validPages = new Set<number>();
  let combined = '';
  let totalChars = 0;

  for (const page of filtered) {
    const num = Number(page.pageNumber);
    const cleaned = page.text.replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;
    const block = `[PAGE ${num}]\n${cleaned}\n\n`;
    if (totalChars + block.length > MAX_EXCERPT_CHARS) {
      const remaining = MAX_EXCERPT_CHARS - totalChars;
      if (remaining > 200) {
        combined += block.slice(0, remaining);
        validPages.add(num);
      }
      break;
    }
    combined += block;
    totalChars += block.length;
    validPages.add(num);
  }

  if (combined.trim().length < 40) {
    throw new AiServiceError(
      'INSUFFICIENT_PDF_CONTENT',
      'The selected PDF pages do not contain enough text to generate study materials.',
      422
    );
  }

  return { combinedText: combined, validPages };
}

function buildSchemas(mode: StudyMode): Schema {
  if (mode === 'quiz') {
    return {
      type: Type.OBJECT,
      properties: {
        insufficientContent: { type: Type.BOOLEAN },
        reason: { type: Type.STRING },
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              question: { type: Type.STRING },
              options: {
                type: Type.ARRAY,
                items: { type: Type.STRING }
              },
              correctIndex: { type: Type.INTEGER },
              explanation: { type: Type.STRING },
              sourcePage: { type: Type.INTEGER },
              sourceExcerpt: { type: Type.STRING }
            },
            required: ['question', 'options', 'correctIndex', 'explanation', 'sourcePage', 'sourceExcerpt']
          }
        }
      },
      required: ['insufficientContent', 'items']
    };
  }

  return {
    type: Type.OBJECT,
    properties: {
      insufficientContent: { type: Type.BOOLEAN },
      reason: { type: Type.STRING },
      items: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            question: { type: Type.STRING },
            answer: { type: Type.STRING },
            sourcePage: { type: Type.INTEGER },
            sourceExcerpt: { type: Type.STRING }
          },
          required: ['question', 'answer', 'sourcePage', 'sourceExcerpt']
        }
      }
    },
    required: ['insufficientContent', 'items']
  };
}

function buildSystemInstruction(
  mode: StudyMode,
  difficulty: DifficultyLevel,
  count: number,
  topic: string
): string {
  const difficultyMap: Record<DifficultyLevel, string> = {
    easy: 'Focus on foundational definitions, key terms, and explicit factual recall directly stated in the document.',
    medium: 'Focus on conceptual relationships, mechanisms, comparisons, and comprehension explicitly explained in the document.',
    hard: 'Focus on multi-step synthesis, edge conditions, or subtle distinctions strictly supported by the document.'
  };
  const difficultyGuide =
    difficultyMap[difficulty] || 'Focus on clear comprehension strictly supported by the document.';

  const modeTask =
    mode === 'quiz'
      ? `Generate up to ${count} multiple-choice quiz questions with EXACTLY 4 distinct options each, the 0-based correctIndex (0-3), and a brief explanation.`
      : `Generate up to ${count} high-clarity study flashcards (question and concise, accurate answer).`;

  const topicLine = topic
    ? `Prioritize content related to this section or topic from the document: "${topic}". If that topic is absent from the excerpts, set insufficientContent=true and explain.`
    : 'Cover key concepts proportionally across the provided excerpts.';

  return [
    'You are a strict PDF-grounded study material generator.',
    'NON-NEGOTIABLE GROUNDING RULES:',
    '1. Use ONLY information explicitly stated in the provided [PAGE N] PDF excerpts.',
    '2. NEVER introduce outside knowledge, external facts, assumptions, or unstated examples.',
    '3. NEVER invent definitions, explanations, or distractors that contradict or go beyond what is inferable from the excerpts.',
    '4. Every item MUST reference the exact integer `sourcePage` from the [PAGE N] tags and include a short verbatim `sourceExcerpt` copied from that page.',
    '5. Preserve important terminology and exact wording/notation used in the document.',
    '6. If the document lacks enough information for all requested items, generate ONLY as many fully grounded items as supported rather than padding or inventing. If no valid items can be grounded, set `insufficientContent: true`, explain why in `reason`, and return `items: []`.',
    `Difficulty guidance (${difficulty}): ${difficultyGuide}`,
    topicLine,
    modeTask
  ].join('\n');
}

interface RawGeneratedResponse {
  insufficientContent?: unknown;
  reason?: unknown;
  items?: unknown[];
}

export function normalizeGeneratedPayload(
  rawJson: unknown,
  mode: StudyMode,
  validPages: Set<number>
): {
  insufficientContent: boolean;
  reason: string;
  items: Array<GeneratedFlashcardItem | GeneratedQuizItem>;
} {
  if (!rawJson || typeof rawJson !== 'object') {
    throw new AiServiceError('UPSTREAM_ERROR', 'Gemini returned an unreadable response structure.', 502);
  }

  const parsed = rawJson as RawGeneratedResponse;
  const items = Array.isArray(parsed.items) ? parsed.items : [];
  const fallbackPage = [...validPages][0] || 1;

  const normalized: Array<GeneratedFlashcardItem | GeneratedQuizItem> = [];
  for (const rawItem of items) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const item = rawItem as Record<string, unknown>;
    const question = String(item.question || '').trim();
    const sourceExcerpt = String(item.sourceExcerpt || '').trim();
    let sourcePage = Number(item.sourcePage);
    if (!validPages.has(sourcePage)) {
      sourcePage = fallbackPage;
    }
    if (!question) continue;

    if (mode === 'quiz') {
      const options = Array.isArray(item.options)
        ? item.options.map((o) => String(o || '').trim()).filter(Boolean).slice(0, 4)
        : [];
      const correctIndex = Number(item.correctIndex);
      const explanation = String(item.explanation || '').trim();
      if (options.length !== 4 || !Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) {
        continue;
      }
      normalized.push({
        question,
        options,
        correctIndex,
        explanation: explanation || `Supported on page ${sourcePage} of the uploaded PDF.`,
        sourcePage,
        sourceExcerpt
      });
    } else {
      const answer = String(item.answer || '').trim();
      if (!answer) continue;
      normalized.push({
        question,
        answer,
        sourcePage,
        sourceExcerpt
      });
    }
  }

  if (normalized.length === 0) {
    return {
      insufficientContent: true,
      reason:
        typeof parsed.reason === 'string' && parsed.reason
          ? parsed.reason
          : 'The uploaded PDF excerpts did not contain enough explicit information to generate grounded questions.',
      items: []
    };
  }

  return {
    insufficientContent: Boolean(parsed.insufficientContent),
    reason: typeof parsed.reason === 'string' ? parsed.reason : '',
    items: normalized
  };
}

function mapGeminiSdkError(err: unknown, model: string): AiServiceError {
  if (err instanceof AiServiceError) return err;
  const errObj = err as { status?: unknown; code?: unknown; message?: unknown } | null;
  const status = Number(errObj?.status || errObj?.code || 0);
  const rawMsg = String(errObj?.message || '');

  if (status === 429 || /RESOURCE_EXHAUSTED|rate limit|quota/i.test(rawMsg)) {
    return new AiServiceError(
      'RATE_LIMITED',
      'Gemini API rate limit reached. Please wait a moment and try again.',
      429
    );
  }
  if (status === 400 || status === 403 || /API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(rawMsg)) {
    return new AiServiceError(
      'INVALID_API_KEY',
      'Gemini API key is missing or invalid. Please check your GEMINI_API_KEY in Settings > Secrets.',
      400
    );
  }
  if (status === 404 || /NOT_FOUND/i.test(rawMsg)) {
    return new AiServiceError(
      'MODEL_NOT_FOUND',
      `Gemini model "${model}" is currently unavailable.`,
      502
    );
  }
  if (/ECONN|ENOTFOUND|ETIMEDOUT|fetch failed|network/i.test(rawMsg)) {
    return new AiServiceError('NETWORK_ERROR', `Could not reach Gemini API: ${rawMsg}`, 502);
  }
  return new AiServiceError(
    'UPSTREAM_ERROR',
    rawMsg ? `Gemini API error: ${rawMsg.slice(0, 240)}` : 'Unexpected error calling Gemini API.',
    502
  );
}

export async function generateFromPdfWithGemini(
  params: GenerateStudyRequest,
  options: GenerateGeminiOptions = {}
): Promise<GenerateStudyResponse> {
  const apiKey = options.apiKey || process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new AiServiceError(
      'MISSING_API_KEY',
      'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to enable AI generation.',
      503
    );
  }

  const mode: StudyMode = params.mode === 'quiz' ? 'quiz' : 'flashcards';
  const difficulty: DifficultyLevel =
    params.difficulty && (['easy', 'medium', 'hard'] as const).includes(params.difficulty)
      ? params.difficulty
      : 'medium';
  const count = Math.min(20, Math.max(1, Number(params.count) || 8));
  const topic = String(params.topic || '').trim().slice(0, 200);

  const { combinedText, validPages } = buildGroundedExcerpts(params.pages, {
    startPage: params.startPage,
    endPage: params.endPage
  });

  const model = resolveGeminiModel(options.model);
  const ai = options.aiClient || createGeminiClient(apiKey);
  const docName = String(params.documentName || 'Uploaded PDF').slice(0, 160);

  const requestPayload = {
    model,
    contents: `DOCUMENT NAME: ${docName}\n\nPDF EXCERPTS:\n${combinedText}`,
    config: {
      systemInstruction: buildSystemInstruction(mode, difficulty, count, topic),
      responseMimeType: 'application/json',
      responseSchema: buildSchemas(mode)
    }
  };

  let response: { text?: string } | undefined;
  let lastErr: unknown = null;
  const maxAttempts = options.aiClient ? 1 : 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      response = await ai.models.generateContent(requestPayload);
      lastErr = null;
      break;
    } catch (err) {
      lastErr = err;
      const mapped = mapGeminiSdkError(err, model);
      if (attempt < maxAttempts && (mapped.code === 'NETWORK_ERROR' || mapped.code === 'UPSTREAM_ERROR')) {
        await new Promise((r) => setTimeout(r, 400 * attempt));
        continue;
      }
      throw mapped;
    }
  }
  if (lastErr) {
    throw mapGeminiSdkError(lastErr, model);
  }

  const rawCandidateText = (response?.text ?? '').trim();
  const candidateText = rawCandidateText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!candidateText) {
    throw new AiServiceError('UPSTREAM_ERROR', 'Gemini returned an empty response.', 502);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidateText);
  } catch {
    throw new AiServiceError('UPSTREAM_ERROR', 'Gemini returned invalid JSON output.', 502);
  }

  const result = normalizeGeneratedPayload(parsed, mode, validPages);
  return {
    provider: 'gemini',
    model,
    mode,
    difficulty,
    ...result
  };
}
