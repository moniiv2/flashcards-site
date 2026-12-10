import { getSessionFromRequest } from '../../lib/auth.js';

export default function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const session = getSessionFromRequest(req);
  return res.status(200).json(session);
}
