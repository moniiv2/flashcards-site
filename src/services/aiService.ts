import type { AiGenerationRequest, AiGenerationResponse } from '../types.ts';

export async function requestAiGeneration(
  payload: AiGenerationRequest
): Promise<AiGenerationResponse> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error(
      'You are currently offline. Connect to the internet to generate AI flashcards or quizzes.'
    );
  }

  const response = await fetch('/api/generate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  const rawText = await response.text();
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    throw new Error(
      response.ok
        ? 'The AI service returned an unreadable response. Please retry.'
        : `Server error (${response.status}). Please retry.`
    );
  }

  if (!response.ok) {
    const serverError =
      typeof parsed.error === 'string' && parsed.error.trim()
        ? parsed.error.trim()
        : `Request failed with status ${response.status}.`;
    throw new Error(serverError);
  }

  if (payload.mode === 'flashcards') {
    if (!Array.isArray(parsed.flashcards) || parsed.flashcards.length === 0) {
      throw new Error('No flashcards were returned by the AI service.');
    }
  } else {
    if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
      throw new Error('No quiz questions were returned by the AI service.');
    }
  }

  return parsed as unknown as AiGenerationResponse;
}
