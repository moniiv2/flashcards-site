/**
 * Provider-agnostic AI generation contract.
 * Swap out the underlying provider (e.g. Gemini) without modifying API routes or UI services.
 */
import type { GenerateStudyRequest, GenerateStudyResponse } from '../src/types.ts';
import { generateFromPdfWithGemini, type GenerateGeminiOptions } from './gemini.ts';

export async function generateStudyMaterials(
  params: GenerateStudyRequest,
  options: GenerateGeminiOptions = {}
): Promise<GenerateStudyResponse> {
  const provider = options.provider || process.env.AI_PROVIDER || 'gemini';

  switch (provider) {
    case 'gemini':
    default:
      return generateFromPdfWithGemini(params, options);
  }
}
