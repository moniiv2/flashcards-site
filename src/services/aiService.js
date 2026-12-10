export class ClientAiError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ClientAiError';
    this.code = code;
  }
}

export async function generateFromPdf(
  { documentName, pages, mode, difficulty, count, topic, startPage, endPage },
  { signal } = {}
) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new ClientAiError(
      'OFFLINE',
      'You are currently offline. An internet connection is required for Gemini AI generation.'
    );
  }

  let res;
  try {
    res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        documentName,
        pages,
        mode,
        difficulty,
        count,
        topic,
        startPage,
        endPage
      })
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new ClientAiError('CANCELLED', 'Generation was cancelled.');
    }
    throw new ClientAiError(
      'NETWORK_ERROR',
      'Could not reach the FlashLearn AI server. Make sure the server is running ("npm start").'
    );
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ClientAiError(data.code || 'API_ERROR', data.error || 'AI generation failed.');
  }

  return data;
}
