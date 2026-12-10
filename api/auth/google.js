import {
  verifyGoogleCredential,
  signSessionToken,
  makeSessionCookie
} from '../../lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const user = await verifyGoogleCredential(body.credential);
    const token = signSessionToken(user);
    res.setHeader('Set-Cookie', makeSessionCookie(token));
    return res.status(200).json({
      authenticated: true,
      user
    });
  } catch (err) {
    return res.status(err.status || 401).json({
      authenticated: false,
      error: err.message || 'Google sign-in verification failed.',
      code: err.code || 'AUTH_FAILED'
    });
  }
}
