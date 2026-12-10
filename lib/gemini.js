const DEFAULT_MODEL = 'gemini-2.5-flash';
const MAX_EXCERPT_CHARS = 85000;

export class AiServiceError extends Error {
  constructor(code, message, status = 500) {
    super(message);
    this.name = 'AiServiceError';
    this.code = code;
    this.status = status;
  }
}

export function buildGroundedExcerpts(pages, { startPage, endPage } = {}) {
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

  const validPages = new Set();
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

function buildSchemas(mode) {
  if (mode === 'quiz') {
    return {
      type: 'OBJECT',
      properties: {
        insufficientContent: { type: 'BOOLEAN' },
        reason: { type: 'STRING' },
        items: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              question: { type: 'STRING' },
              options: {
                type: 'ARRAY',
                items: { type: 'STRING' }
              },
              correctIndex: { type: 'INTEGER' },
              explanation: { type: 'STRING' },
              sourcePage: { type: 'INTEGER' },
              sourceExcerpt: { type: 'STRING' }
            },
            required: ['question', 'options', 'correctIndex', 'explanation', 'sourcePage', 'sourceExcerpt']
          }
        }
      },
      required: ['insufficientContent', 'items']
    };
  }

  return {
    type: 'OBJECT',
    properties: {
      insufficientContent: { type: 'BOOLEAN' },
      reason: { type: 'STRING' },
      items: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            question: { type: 'STRING' },
            answer: { type: 'STRING' },
            sourcePage: { type: 'INTEGER' },
            sourceExcerpt: { type: 'STRING' }
          },
          required: ['question', 'answer', 'sourcePage', 'sourceExcerpt']
        }
      }
    },
    required: ['insufficientContent', 'items']
  };
}

function buildSystemInstruction(mode, difficulty, count, topic) {
  const difficultyGuide = {
    easy: 'Focus on foundational definitions, key terms, and explicit factual recall directly stated in the document.',
    medium: 'Focus on conceptual relationships, mechanisms, comparisons, and comprehension explicitly explained in the document.',
    hard: 'Focus on multi-step synthesis, edge conditions, or subtle distinctions strictly supported by the document.'
  }[difficulty] || 'Focus on clear comprehension strictly supported by the document.';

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

export function normalizeGeneratedPayload(rawJson, mode, validPages) {
  if (!rawJson || typeof rawJson !== 'object') {
    throw new AiServiceError('UPSTREAM_ERROR', 'Gemini returned an unreadable response structure.', 502);
  }

  const items = Array.isArray(rawJson.items) ? rawJson.items : [];
  const fallbackPage = [...validPages][0] || 1;

  const normalized = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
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
        rawJson.reason ||
        'The uploaded PDF excerpts did not contain enough explicit information to generate grounded questions.',
      items: []
    };
  }

  return {
    insufficientContent: Boolean(rawJson.insufficientContent),
    reason: rawJson.reason || '',
    items: normalized
  };
}

export async function generateFromPdfWithGemini(params, options = {}) {
  const apiKey = options.apiKey || process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new AiServiceError(
      'MISSING_API_KEY',
      'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY to your .env file to enable AI generation.',
      503
    );
  }

  const mode = params.mode === 'quiz' ? 'quiz' : 'flashcards';
  const difficulty = ['easy', 'medium', 'hard'].includes(params.difficulty)
    ? params.difficulty
    : 'medium';
  const count = Math.min(20, Math.max(1, Number(params.count) || 8));
  const topic = String(params.topic || '').trim().slice(0, 200);

  const { combinedText, validPages } = buildGroundedExcerpts(params.pages, {
    startPage: params.startPage,
    endPage: params.endPage
  });

  const model = options.model || process.env.GEMINI_MODEL || DEFAULT_MODEL;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const body = {
    systemInstruction: {
      parts: [{ text: buildSystemInstruction(mode, difficulty, count, topic) }]
    },
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: `DOCUMENT NAME: ${String(params.documentName || 'Uploaded PDF').slice(0, 160)}\n\nPDF EXCERPTS:\n${combinedText}`
          }
        ]
      }
    ],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json',
      responseSchema: buildSchemas(mode)
    }
  };

  let res;
  try {
    res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify(body)
    });
  } catch (err) {
    throw new AiServiceError('NETWORK_ERROR', `Could not reach Gemini API: ${err.message}`, 502);
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    if (res.status === 429) {
      throw new AiServiceError(
        'RATE_LIMITED',
        'Gemini API rate limit reached. Please wait a moment and try again.',
        429
      );
    }
    throw new AiServiceError(
      'UPSTREAM_ERROR',
      `Gemini API returned ${res.status}${errText ? `: ${errText.slice(0, 220)}` : ''}`,
      502
    );
  }

  const data = await res.json();
  const candidateText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!candidateText) {
    throw new AiServiceError('UPSTREAM_ERROR', 'Gemini returned an empty response.', 502);
  }

  let parsed;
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
