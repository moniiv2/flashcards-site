export default function handler(req, res) {
  return res.status(200).json({
    ok: true,
    service: 'flashlearn-ai',
    timestamp: new Date().toISOString()
  });
}
