import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { Schema } from '@google/genai';
import type {
  AiChunkPayload,
  AiGeneratedFlashcard,
  AiGeneratedQuizQuestion,
  AiGenerationRequest,
  AiGenerationResponse
} from '../src/types.ts';
import type { AiStudyProvider } from './aiProvider.ts';

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

let cachedClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiServiceError(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to generate AI study materials.',
      'MISSING_API_KEY',
      503
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });
  }
  return cachedClient;
}

export class GeminiServiceError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(message: string, code: string, statusCode: number) {
    super(message);
    this.name = 'GeminiServiceError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function stripJsonCodeFences(rawText: string): string {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fencedMatch ? fencedMatch[1].trim() : trimmed;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('503') ||
    msg.includes('unavailable') ||
    msg.includes('timeout') ||
    msg.includes('resource_exhausted')
  );
}

function buildPageRangeSet(chunks: AiChunkPayload[]): Set<number> {
  const pages = new Set<number>();
  for (const chunk of chunks) {
    for (let p = chunk.startPage; p <= chunk.endPage; p++) {
      pages.add(p);
    }
  }
  return pages;
}

function selectRelevantChunks(chunks: AiChunkPayload[], focusTopic?: string): AiChunkPayload[] {
  const MAX_CHUNKS = 8;
  const MAX_TOTAL_CHARS = 48000;

  if (chunks.length <= MAX_CHUNKS) {
    const totalChars = chunks.reduce((acc, c) => acc + c.text.length, 0);
    if (totalChars <= MAX_TOTAL_CHARS) {
      return chunks;
    }
  }

  const keywords = (focusTopic || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3);

  let ordered: AiChunkPayload[];
  if (keywords.length > 0) {
    const scored = chunks.map((chunk) => {
      const lower = chunk.text.toLowerCase();
      let score = 0;
      for (const kw of keywords) {
        if (lower.includes(kw)) score += 2;
      }
      return { chunk, score };
    });
    scored.sort((a, b) => b.score - a.score || a.chunk.chunkIndex - b.chunk.chunkIndex);
    ordered = scored.slice(0, MAX_CHUNKS).map((entry) => entry.chunk);
    ordered.sort((a, b) => a.chunkIndex - b.chunkIndex);
  } else {
    ordered = [];
    const step = chunks.length / MAX_CHUNKS;
    for (let i = 0; i < MAX_CHUNKS; i++) {
      const idx = Math.min(chunks.length - 1, Math.floor(i * step));
      const candidate = chunks[idx];
      if (!ordered.some((existing) => existing.chunkIndex === candidate.chunkIndex)) {
        ordered.push(candidate);
      }
    }
  }

  const selected: AiChunkPayload[] = [];
  let charBudget = MAX_TOTAL_CHARS;
  for (const chunk of ordered) {
    if (charBudget <= 0) break;
    if (chunk.text.length <= charBudget) {
      selected.push(chunk);
      charBudget -= chunk.text.length;
    } else if (charBudget > 1000) {
      selected.push({
        ...chunk,
        text: chunk.text.slice(0, charBudget)
      });
      charBudget = 0;
    }
  }
  return selected;
}

const FLASHCARD_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    flashcards: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question: { type: Type.STRING, description: 'Clear front-of-card question or concept prompt.' },
          answer: { type: Type.STRING, description: 'Accurate, concise back-of-card answer.' },
          sourcePage: { type: Type.INTEGER, description: '1-based PDF page number when sourced from PDF.' },
          sourceExcerpt: {
            type: Type.STRING,
            description: 'Short verbatim quote (1-2 sentences) from the source passage when sourced from PDF.'
          }
        },
        required: ['question', 'answer']
      }
    },
    skippedNote: {
      type: Type.STRING,
      description: 'Optional note if fewer items were produced because the source document lacked sufficient facts.'
    }
  },
  required: ['flashcards']
};

const QUIZ_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question: { type: Type.STRING, description: 'Multiple-choice question stem.' },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Exactly 4 distinct plausible answer choices.'
          },
          correctIndex: {
            type: Type.INTEGER,
            description: '0-based index (0, 1, 2, or 3) of the single correct option.'
          },
          explanation: {
            type: Type.STRING,
            description: 'Clear explanation of why the correct option is right.'
          },
          sourcePage: { type: Type.INTEGER, description: '1-based PDF page number when sourced from PDF.' },
          sourceExcerpt: {
            type: Type.STRING,
            description: 'Short verbatim quote (1-2 sentences) from the source passage when sourced from PDF.'
          }
        },
        required: ['question', 'options', 'correctIndex', 'explanation']
      }
    },
    skippedNote: {
      type: Type.STRING,
      description: 'Optional note if fewer questions were produced because the source document lacked sufficient facts.'
    }
  },
  required: ['questions']
};

function buildInstructionsAndPrompt(request: AiGenerationRequest): {
  systemInstruction: string;
  contents: string;
  validPages: Set<number>;
} {
  const count = Math.min(20, Math.max(1, Math.round(request.count)));
  const focus = request.focusTopic?.trim();

  if (request.sourceKind === 'pdf') {
    const chunks = selectRelevantChunks(request.chunks ?? [], focus);
    const validPages = buildPageRangeSet(chunks);
    const serializedChunks = chunks
      .map(
        (chunk) =>
          `=== SOURCE PASSAGE (Pages ${chunk.startPage}-${chunk.endPage}) ===\n${chunk.text}`
      )
      .join('\n\n');

    const systemInstruction = [
      'You are a strict, evidence-locked educational content generator.',
      'CRITICAL GROUNDING RULES:',
      '1. Use ONLY facts, definitions, numbers, names, and relationships explicitly written inside the provided PDF source passages.',
      '2. Do NOT introduce outside knowledge, general textbook knowledge, assumptions, or facts missing from the PDF.',
      '3. Do NOT invent answers or distractors that contradict or go beyond the PDF.',
      '4. If the provided PDF passages do not contain enough distinct verified facts for the requested item count, generate ONLY the items fully supported by the PDF and explain the shortfall in skippedNote.',
      '5. Every generated item MUST include sourcePage (the exact integer page number from [Page N] markers) and sourceExcerpt (a short verbatim quote <= 320 chars copied from that page).'
    ].join('\n');

    const contents =
      request.mode === 'flashcards'
        ? `Generate up to ${count} study flashcards exclusively from the PDF passages below.${
            focus ? ` Focus specifically on: "${focus}".` : ''
          }\nEach flashcard needs a crisp question/concept on the front, a direct answer on the back, sourcePage, and sourceExcerpt.\n\n${serializedChunks}`
        : `Generate up to ${count} 4-option multiple-choice quiz questions exclusively from the PDF passages below.${
            focus ? ` Focus specifically on: "${focus}".` : ''
          }\nEach question MUST have exactly 4 distinct options, correctIndex (0-3), a grounded explanation referencing only the PDF, sourcePage, and sourceExcerpt.\n\n${serializedChunks}`;

    return { systemInstruction, contents, validPages };
  }

  if (request.sourceKind === 'deck') {
    const cards = (request.deckCards ?? []).slice(0, 60);
    const serializedCards = cards
      .map((card, idx) => `Card ${idx + 1}: Q: ${card.question}\nA: ${card.answer}`)
      .join('\n\n');

    const systemInstruction = [
      'You are an educational assessment generator.',
      'Create questions based faithfully on the user flashcard deck provided below.',
      'Do not contradict the answers in the deck. Return clean, accurate JSON matching the schema.'
    ].join('\n');

    const contents =
      request.mode === 'flashcards'
        ? `Create ${count} complementary practice flashcards expanding on the concepts in the deck "${request.title || 'Study Deck'}".${
            focus ? ` Focus on: "${focus}".` : ''
          }\n\nExisting cards:\n${serializedCards}`
        : `Create ${count} 4-option multiple-choice quiz questions testing mastery of the flashcard deck "${
            request.title || 'Study Deck'
          }".${
            focus ? ` Focus on: "${focus}".` : ''
          }\nEnsure all 4 options are plausible and only one matches the correct concept.\n\nDeck cards:\n${serializedCards}`;

    return { systemInstruction, contents, validPages: new Set<number>() };
  }

  const topicLabel = request.title?.trim() || focus || 'General Study';
  const systemInstruction = [
    'You are an expert educator creating clear, accurate, concise study materials.',
    'Keep flashcards focused on one concept per card, and keep MCQ distractors plausible without trick wording.',
    'Follow the requested JSON schema strictly.'
  ].join('\n');

  const contents =
    request.mode === 'flashcards'
      ? `Generate ${count} high-quality study flashcards on the topic: "${topicLabel}".${
          focus && focus !== topicLabel ? ` Emphasis: "${focus}".` : ''
        }`
      : `Generate ${count} 4-option multiple-choice quiz questions on the topic: "${topicLabel}".${
          focus && focus !== topicLabel ? ` Emphasis: "${focus}".` : ''
        } Include a clear 1-2 sentence explanation for each correct answer.`;

  return { systemInstruction, contents, validPages: new Set<number>() };
}

function validateFlashcards(
  rawList: unknown,
  isPdf: boolean,
  validPages: Set<number>
): AiGeneratedFlashcard[] {
  if (!Array.isArray(rawList)) return [];
  const results: AiGeneratedFlashcard[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const question = typeof rec.question === 'string' ? rec.question.trim().slice(0, 600) : '';
    const answer = typeof rec.answer === 'string' ? rec.answer.trim().slice(0, 2000) : '';
    if (!question || !answer) continue;

    const card: AiGeneratedFlashcard = { question, answer };
    if (isPdf) {
      const pageNum = typeof rec.sourcePage === 'number' && Number.isInteger(rec.sourcePage) ? rec.sourcePage : undefined;
      const excerpt = typeof rec.sourceExcerpt === 'string' ? rec.sourceExcerpt.trim().slice(0, 500) : '';
      if (!pageNum || !validPages.has(pageNum) || !excerpt) {
        continue;
      }
      card.sourcePage = pageNum;
      card.sourceExcerpt = excerpt;
    }
    results.push(card);
  }
  return results;
}

function validateQuizQuestions(
  rawList: unknown,
  isPdf: boolean,
  validPages: Set<number>
): AiGeneratedQuizQuestion[] {
  if (!Array.isArray(rawList)) return [];
  const results: AiGeneratedQuizQuestion[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const question = typeof rec.question === 'string' ? rec.question.trim().slice(0, 600) : '';
    const explanation = typeof rec.explanation === 'string' ? rec.explanation.trim().slice(0, 800) : '';
    const rawOptions = Array.isArray(rec.options) ? rec.options : [];
    const options = rawOptions
      .filter((opt): opt is string => typeof opt === 'string')
      .map((opt) => opt.trim().slice(0, 300))
      .filter((opt) => opt.length > 0);
    const correctIndex =
      typeof rec.correctIndex === 'number' && Number.isInteger(rec.correctIndex)
        ? rec.correctIndex
        : -1;

    if (!question || !explanation || options.length !== 4 || correctIndex < 0 || correctIndex > 3) {
      continue;
    }

    const qItem: AiGeneratedQuizQuestion = {
      question,
      options: [options[0], options[1], options[2], options[3]],
      correctIndex,
      explanation
    };

    if (isPdf) {
      const pageNum = typeof rec.sourcePage === 'number' && Number.isInteger(rec.sourcePage) ? rec.sourcePage : undefined;
      const excerpt = typeof rec.sourceExcerpt === 'string' ? rec.sourceExcerpt.trim().slice(0, 500) : '';
      if (!pageNum || !validPages.has(pageNum) || !excerpt) {
        continue;
      }
      qItem.sourcePage = pageNum;
      qItem.sourceExcerpt = excerpt;
    }
    results.push(qItem);
  }
  return results;
}

export class GeminiStudyProvider implements AiStudyProvider {
  readonly modelName: string;

  constructor(modelName: string = DEFAULT_GEMINI_MODEL) {
    this.modelName = modelName;
  }

  async generateStudyContent(request: AiGenerationRequest): Promise<AiGenerationResponse> {
    const ai = getGeminiClient();
    const { systemInstruction, contents, validPages } = buildInstructionsAndPrompt(request);
    const schema = request.mode === 'flashcards' ? FLASHCARD_SCHEMA : QUIZ_SCHEMA;

    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model: this.modelName,
          contents,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: schema,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW }
          }
        });

        const rawText = response.text;
        if (!rawText) {
          throw new GeminiServiceError('Gemini returned an empty response.', 'EMPTY_RESPONSE', 502);
        }

        const cleaned = stripJsonCodeFences(rawText);
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(cleaned) as Record<string, unknown>;
        } catch {
          throw new GeminiServiceError(
            'AI returned malformed JSON. Please try generating again.',
            'MALFORMED_JSON',
            502
          );
        }

        const isPdf = request.sourceKind === 'pdf';
        const skippedNote =
          typeof parsed.skippedNote === 'string' && parsed.skippedNote.trim()
            ? parsed.skippedNote.trim().slice(0, 500)
            : undefined;

        if (request.mode === 'flashcards') {
          const flashcards = validateFlashcards(parsed.flashcards, isPdf, validPages);
          if (flashcards.length === 0) {
            throw new GeminiServiceError(
              isPdf
                ? skippedNote ||
                  'Not enough verifiable facts were found in the uploaded PDF to generate flashcards.'
                : 'No valid flashcards could be generated from that request.',
              'INSUFFICIENT_SOURCE_CONTENT',
              422
            );
          }
          return {
            mode: 'flashcards',
            model: this.modelName,
            flashcards,
            skippedNote
          };
        }

        const questions = validateQuizQuestions(parsed.questions, isPdf, validPages);
        if (questions.length === 0) {
          throw new GeminiServiceError(
            isPdf
              ? skippedNote ||
                'Not enough verifiable facts were found in the uploaded PDF to build a multiple-choice quiz.'
              : 'No valid quiz questions could be generated from that request.',
            'INSUFFICIENT_SOURCE_CONTENT',
            422
          );
        }
        return {
          mode: 'quiz',
          model: this.modelName,
          questions,
          skippedNote
        };
      } catch (err) {
        lastError = err;
        if (err instanceof GeminiServiceError && err.statusCode < 500 && err.statusCode !== 429) {
          throw err;
        }
        if (attempt < 2 && isRetryableError(err)) {
          await sleep(500 * Math.pow(2, attempt));
          continue;
        }
        break;
      }
    }

    if (lastError instanceof GeminiServiceError) {
      throw lastError;
    }

    const msg = lastError instanceof Error ? lastError.message : 'Unexpected Gemini API failure.';
    if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
      throw new GeminiServiceError(
        'Gemini API key was rejected. Please verify GEMINI_API_KEY in Settings > Secrets.',
        'INVALID_API_KEY',
        502
      );
    }
    if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
      throw new GeminiServiceError(
        'Gemini API rate limit or quota reached. Please wait a moment and retry.',
        'RATE_LIMITED',
        429
      );
    }
    throw new GeminiServiceError(msg, 'UPSTREAM_AI_ERROR', 502);
  }
}

export const defaultAiProvider: AiStudyProvider = new GeminiStudyProvider();
