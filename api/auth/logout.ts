import type { ApiRequest, ApiResponse } from '../../src/types.ts';
import {
  makeClearSessionCookie,
  validateRequestOrigin,
  logAuthEvent
} from '../../lib/auth.ts';

export default function handler(req: ApiRequest, res: ApiResponse): ApiResponse {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const originCheck = validateRequestOrigin(req);
  if (!originCheck.ok) {
    logAuthEvent('logout_origin_rejected', { reason: originCheck.reason });
    return res.status(403).json({ error: 'Cross-origin request rejected.', code: originCheck.reason });
  }
  res.setHeader('Set-Cookie', makeClearSessionCookie(req));
  logAuthEvent('sign_out_success');
  return res.status(200).json({ authenticated: false, user: null });
}
