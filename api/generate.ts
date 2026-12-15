import type { Request, Response } from 'express';
import type { AiChunkPayload, AiCardSeedPayload, AiGenerationRequest } from '../src/types.ts';
import { defaultAiProvider, GeminiServiceError } from '../lib/gemini.ts';

function isValidRequest(body: unknown): body is AiGenerationRequest {
  if (!body || typeof body !== 'object') return false;
  const rec = body as Record<string, unknown>;
  if (rec.mode !== 'flashcards' && rec.mode !== 'quiz') return false;
  if (rec.sourceKind !== 'pdf' && rec.sourceKind !== 'topic' && rec.sourceKind !== 'deck') return false;
  if (typeof rec.count !== 'number' || !Number.isFinite(rec.count) || rec.count < 1 || rec.count > 20) {
    return false;
  }
  if (rec.sourceKind === 'pdf') {
    if (!Array.isArray(rec.chunks) || rec.chunks.length === 0) return false;
    for (const chunk of rec.chunks as AiChunkPayload[]) {
      if (
        !chunk ||
        typeof chunk.text !== 'string' ||
        chunk.text.trim().length === 0 ||
        typeof chunk.startPage !== 'number' ||
        typeof chunk.endPage !== 'number'
      ) {
        return false;
      }
    }
  }
  if (rec.sourceKind === 'deck') {
    if (!Array.isArray(rec.deckCards) || rec.deckCards.length === 0) return false;
    for (const card of rec.deckCards as AiCardSeedPayload[]) {
      if (!card || typeof card.question !== 'string' || typeof card.answer !== 'string') {
        return false;
      }
    }
  }
  if (rec.sourceKind === 'topic') {
    const titleOk = typeof rec.title === 'string' && rec.title.trim().length > 0;
    const focusOk = typeof rec.focusTopic === 'string' && rec.focusTopic.trim().length > 0;
    if (!titleOk && !focusOk) return false;
  }
  return true;
}

export async function handleGenerateRequest(req: Request, res: Response): Promise<void> {
  if (!isValidRequest(req.body)) {
    res.status(400).json({
      error: 'Invalid generation request. Provide mode, sourceKind, count (1-20), and source content.',
      code: 'BAD_REQUEST'
    });
    return;
  }

  try {
    const result = await defaultAiProvider.generateStudyContent(req.body);
    res.status(200).json(result);
  } catch (err) {
    if (err instanceof GeminiServiceError) {
      res.status(err.statusCode).json({
        error: err.message,
        code: err.code
      });
      return;
    }
    const message = err instanceof Error ? err.message : 'Failed to generate study content.';
    res.status(500).json({
      error: message,
      code: 'INTERNAL_ERROR'
    });
  }
}
