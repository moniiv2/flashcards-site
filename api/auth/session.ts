import type { ApiRequest, ApiResponse } from '../../src/types.ts';
import {
  getSessionFromRequest,
  makeClearSessionCookie,
  logAuthEvent
} from '../../lib/auth.ts';

export default function handler(req: ApiRequest, res: ApiResponse): ApiResponse {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const session = getSessionFromRequest(req);
  if (session.sessionExpired) {
    res.setHeader('Set-Cookie', makeClearSessionCookie(req));
    logAuthEvent('session_expired_cleared');
  }
  return res.status(200).json(session);
}
