import type { GenerateStudyRequest, GenerateStudyResponse } from '../types.ts';

export class ClientAiError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ClientAiError';
    this.code = code;
  }
}

export async function generateFromPdf(
  {
    documentName,
    pages,
    mode,
    difficulty,
    count,
    topic,
    startPage,
    endPage
  }: GenerateStudyRequest,
  { signal }: { signal?: AbortSignal } = {}
): Promise<GenerateStudyResponse> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ClientAiError(
      'OFFLINE',
      'You are currently offline. An internet connection is required for Gemini AI generation.'
    );
  }

  let res: Response;
  try {
    res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        documentName,
        pages,
        mode,
        difficulty,
        count,
        topic,
        startPage,
        endPage
      })
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ClientAiError('CANCELLED', 'Generation was cancelled.');
    }
    throw new ClientAiError(
      'NETWORK_ERROR',
      'Could not reach the FlashLearn AI server. Make sure the server is running ("npm start").'
    );
  }

  const rawText = await res.text();
  let parsed: unknown = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
  }

  const data = (parsed && typeof parsed === 'object' ? parsed : {}) as {
    code?: string;
    error?: string;
  } & Partial<GenerateStudyResponse>;

  if (!res.ok) {
    throw new ClientAiError(data.code || 'API_ERROR', data.error || 'AI generation failed.');
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray(data.items)) {
    throw new ClientAiError(
      'INVALID_RESPONSE',
      'Received an unexpected response from the AI service. Please try again.'
    );
  }

  return {
    provider: typeof data.provider === 'string' ? data.provider : 'gemini',
    model: typeof data.model === 'string' ? data.model : 'gemini-4-hydrogen',
    mode: data.mode === 'quiz' ? 'quiz' : 'flashcards',
    difficulty: data.difficulty === 'easy' || data.difficulty === 'hard' ? data.difficulty : 'medium',
    insufficientContent: Boolean(data.insufficientContent),
    reason: typeof data.reason === 'string' ? data.reason : '',
    items: data.items
  };
}
