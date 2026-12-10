import type { ApiRequest, ApiResponse } from '../../src/types.ts';
import {
  verifyGoogleCredential,
  upsertGoogleUser,
  signSessionToken,
  makeSessionCookie,
  validateRequestOrigin,
  logAuthEvent
} from '../../lib/auth.ts';

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<ApiResponse> {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const originCheck = validateRequestOrigin(req);
  if (!originCheck.ok) {
    logAuthEvent('sign_in_origin_rejected', { reason: originCheck.reason });
    return res.status(403).json({
      authenticated: false,
      error: 'Cross-origin request rejected.',
      code: originCheck.reason
    });
  }

  try {
    const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {}) as {
      credential?: unknown;
    };
    const profile = await verifyGoogleCredential(body.credential);
    const { user, isNewUser, accountStatus } = upsertGoogleUser(profile);
    const token = signSessionToken(user);

    res.setHeader('Set-Cookie', makeSessionCookie(token, req));
    logAuthEvent('sign_in_success', {
      email: user.email,
      isNewUser,
      accountStatus
    });

    return res.status(200).json({
      authenticated: true,
      user,
      isNewUser,
      accountStatus
    });
  } catch (err) {
    const authErr = err as { code?: string; status?: number; message?: string } | null;
    const code = authErr?.code || 'AUTH_FAILED';
    const status = authErr?.status || 401;
    logAuthEvent('sign_in_failed', { code, status });
    return res.status(status).json({
      authenticated: false,
      error: authErr?.message || 'Google sign-in verification failed.',
      code
    });
  }
}
