import type { ApiRequest, ApiResponse } from '../src/types.ts';

export default function handler(_req: ApiRequest, res: ApiResponse): ApiResponse {
  return res.status(200).json({
    ok: true,
    service: 'flashlearn-ai',
    timestamp: new Date().toISOString()
  });
}
