import { makeClearSessionCookie } from '../../lib/auth.js';

export default function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  res.setHeader('Set-Cookie', makeClearSessionCookie());
  return res.status(200).json({ authenticated: false, user: null });
}
