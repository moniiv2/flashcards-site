import { generateStudyMaterials } from '../lib/aiProvider.js';
import { AiServiceError } from '../lib/gemini.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const result = await generateStudyMaterials(body);
    return res.status(200).json(result);
  } catch (err) {
    if (err instanceof AiServiceError) {
      return res.status(err.status).json({
        error: err.message,
        code: err.code
      });
    }
    return res.status(500).json({
      error: err?.message || 'Unexpected error during AI generation.',
      code: 'INTERNAL_ERROR'
    });
  }
}
