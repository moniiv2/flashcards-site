export function getPublicConfig() {
  return {
    googleClientId: process.env.GOOGLE_CLIENT_ID || '',
    googleAuthConfigured: Boolean(process.env.GOOGLE_CLIENT_ID),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash'
  };
}

export default function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  return res.status(200).json(getPublicConfig());
}
