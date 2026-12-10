/**
 * Provider-agnostic AI generation contract.
 * Swap out the underlying provider (e.g. Gemini) without modifying API routes or UI services.
 */
import { generateFromPdfWithGemini } from './gemini.js';

export async function generateStudyMaterials(params, options = {}) {
  const provider = options.provider || process.env.AI_PROVIDER || 'gemini';

  switch (provider) {
    case 'gemini':
    default:
      return generateFromPdfWithGemini(params, options);
  }
}
