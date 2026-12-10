import type { ApiRequest, ApiResponse, AuthUser } from '../../src/types.ts';
import {
  getSessionFromRequest,
  markUserOnboardingComplete,
  signSessionToken,
  makeSessionCookie,
  validateRequestOrigin,
  logAuthEvent
} from '../../lib/auth.ts';

export default function handler(req: ApiRequest, res: ApiResponse): ApiResponse {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const originCheck = validateRequestOrigin(req);
  if (!originCheck.ok) {
    return res.status(403).json({ error: 'Cross-origin request rejected.', code: originCheck.reason });
  }

  const session = getSessionFromRequest(req);
  if (!session.authenticated || !session.user) {
    return res.status(401).json({
      error: 'Authentication required.',
      code: session.sessionExpired ? 'SESSION_EXPIRED' : 'UNAUTHENTICATED'
    });
  }

  const updatedUser: AuthUser = markUserOnboardingComplete(session.user.id) || {
    ...session.user,
    onboardingCompleted: true
  };
  const nextToken = signSessionToken(updatedUser);
  res.setHeader('Set-Cookie', makeSessionCookie(nextToken, req));
  logAuthEvent('onboarding_completed', { email: updatedUser.email });

  return res.status(200).json({
    ok: true,
    user: updatedUser
  });
}
