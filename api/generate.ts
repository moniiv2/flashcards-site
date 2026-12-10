import type { ApiRequest, ApiResponse, GenerateStudyRequest } from '../src/types.ts';
import { generateStudyMaterials } from '../lib/aiProvider.ts';
import { AiServiceError } from '../lib/gemini.ts';

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<ApiResponse> {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = (typeof req.body === 'string'
      ? JSON.parse(req.body)
      : req.body || {}) as GenerateStudyRequest;
    const result = await generateStudyMaterials(body);
    return res.status(200).json(result);
  } catch (err) {
    if (err instanceof AiServiceError) {
      return res.status(err.status).json({
        error: err.message,
        code: err.code
      });
    }
    const message = err instanceof Error ? err.message : 'Unexpected error during AI generation.';
    return res.status(500).json({
      error: message,
      code: 'INTERNAL_ERROR'
    });
  }
}
