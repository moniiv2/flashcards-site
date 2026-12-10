import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildGroundedExcerpts,
  generateFromPdfWithGemini,
  AiServiceError
} from '../lib/gemini.js';
import {
  signSessionToken,
  verifySessionToken,
  verifyGoogleCredential
} from '../lib/auth.js';
import { createAppServer } from '../server.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function testStaticAndPwaIntegrity() {
  const htmlPages = [
    'index.html',
    'auth.html',
    'dashboard.html',
    'library.html',
    'upload.html',
    'flashcards.html',
    'quiz.html',
    'results.html',
    'settings.html',
    'offline.html'
  ];

  for (const page of htmlPages) {
    const full = path.join(rootDir, page);
    assert.ok(fs.existsSync(full), `Missing HTML page: ${page}`);
    const html = fs.readFileSync(full, 'utf8');
    assert.ok(!html.includes('type="password"'), `${page} must not contain password inputs`);
    for (const m of html.matchAll(/(?:href|src)=["']([^"'#?]+)["']/g)) {
      const ref = m[1];
      if (ref.startsWith('http')) continue;
      const resolved = path.join(rootDir, ref.replace(/^\//, ''));
      assert.ok(fs.existsSync(resolved), `${page} references missing asset: ${ref}`);
    }
  }

  const swText = fs.readFileSync(path.join(rootDir, 'sw.js'), 'utf8');
  for (const m of swText.matchAll(/'(\/[^']+)'/g)) {
    const asset = m[1];
    if (asset === '/' || asset === '/api/') continue;
    const resolved = path.join(rootDir, asset.slice(1));
    assert.ok(fs.existsSync(resolved), `sw.js pre-caches missing file: ${asset}`);
  }

  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  for (const ic of manifest.icons) {
    assert.ok(fs.existsSync(path.join(rootDir, ic.src.replace(/^\//, ''))), `Missing manifest icon: ${ic.src}`);
  }
  console.log('✓ Static assets, HTML pages, and PWA manifest/SW paths verified');
}

async function testGeminiGroundingAndMockProxy() {
  // Missing API key throws MISSING_API_KEY
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  await assert.rejects(
    () =>
      generateFromPdfWithGemini({
        documentName: 'bio.pdf',
        pages: [{ pageNumber: 1, text: 'Mitochondria generate ATP through oxidative phosphorylation.' }],
        mode: 'flashcards'
      }),
    (err) => err instanceof AiServiceError && err.code === 'MISSING_API_KEY'
  );
  if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;

  // Empty/scanned PDF rejects cleanly
  assert.throws(
    () => buildGroundedExcerpts([{ pageNumber: 1, text: '   ' }]),
    (err) => err instanceof AiServiceError && err.code === 'INSUFFICIENT_PDF_CONTENT'
  );

  // Page range filtering works
  const { combinedText, validPages } = buildGroundedExcerpts(
    [
      { pageNumber: 1, text: 'Page one introduction about physics and motion laws.' },
      { pageNumber: 2, text: 'Page two explains Newton second law F equals m times a in detail.' },
      { pageNumber: 3, text: 'Page three covers thermodynamics and entropy conservation.' }
    ],
    { startPage: 2, endPage: 2 }
  );
  assert.equal(validPages.has(2), true);
  assert.equal(validPages.has(1), false);
  assert.ok(combinedText.includes('[PAGE 2]'));

  // Mocked Gemini API response for quiz
  let capturedRequest = null;
  const mockFetch = async (url, init) => {
    capturedRequest = { url, init };
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      insufficientContent: false,
                      items: [
                        {
                          question: 'According to page 2, what does F equal in Newton’s second law?',
                          options: ['m × a', 'm / a', 'v × t', 'm + a'],
                          correctIndex: 0,
                          explanation: 'Page 2 states F equals m times a.',
                          sourcePage: 2,
                          sourceExcerpt: 'Newton second law F equals m times a'
                        }
                      ]
                    })
                  }
                ]
              }
            }
          ]
        };
      }
    };
  };

  const quizRes = await generateFromPdfWithGemini(
    {
      documentName: 'physics.pdf',
      pages: [{ pageNumber: 2, text: 'Page two explains Newton second law F equals m times a in detail.' }],
      mode: 'quiz',
      difficulty: 'medium',
      count: 5
    },
    { apiKey: 'test-secret-key', fetchImpl: mockFetch }
  );

  assert.equal(capturedRequest.init.headers['x-goog-api-key'], 'test-secret-key');
  assert.ok(!capturedRequest.url.includes('test-secret-key'), 'API key must not be in URL');
  assert.equal(quizRes.items.length, 1);
  assert.equal(quizRes.items[0].correctIndex, 0);
  assert.equal(quizRes.items[0].sourcePage, 2);
  console.log('✓ Gemini PDF-grounding, schema normalization, and key security verified');
}

async function testAuthAndSession() {
  const token = signSessionToken({
    id: 'google-123',
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    picture: 'https://example.com/ada.png'
  });

  const verified = verifySessionToken(token);
  assert.equal(verified.sub, 'google-123');
  assert.equal(verified.email, 'ada@example.com');

  const tampered = `${token.slice(0, -3)}xxx`;
  assert.equal(verifySessionToken(tampered), null);

  // Mock Google tokeninfo verification
  const user = await verifyGoogleCredential('mock-id-token', {
    clientId: 'my-client-id',
    fetchImpl: async () => ({
      ok: true,
      async json() {
        return {
          aud: 'my-client-id',
          sub: 'sub-999',
          email: 'student@school.edu',
          email_verified: 'true',
          name: 'Student User',
          exp: String(Math.floor(Date.now() / 1000) + 3600)
        };
      }
    })
  });
  assert.equal(user.email, 'student@school.edu');

  await assert.rejects(
    () =>
      verifyGoogleCredential('bad-aud-token', {
        clientId: 'my-client-id',
        fetchImpl: async () => ({
          ok: true,
          async json() {
            return { aud: 'other-client', email_verified: 'true' };
          }
        })
      }),
    (err) => err.code === 'AUDIENCE_MISMATCH'
  );
  console.log('✓ Google OAuth token verification & HMAC session cookies verified');
}

async function testStorageAndLegacyMigration() {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };

  localStorage.setItem(
    'flash-courses',
    JSON.stringify([
      {
        courseName: 'World History',
        note: 'Chapter 1',
        questions: [{ question: 'Year of printing press?', answer: 'c. 1440' }]
      }
    ])
  );

  const storage = await import('../src/services/storageService.js');
  const decks = storage.listDecks();
  assert.equal(decks.length, 1);
  assert.equal(decks[0].title, 'World History');
  assert.equal(decks[0].cards.length, 1);

  const manual = storage.createManualDeck({ title: 'Calculus', description: 'Limits' });
  assert.equal(storage.listDecks().length, 2);
  assert.equal(storage.getLegacyCourses().length, 2);

  const attempt = storage.saveQuizAttempt({
    deckId: manual.id,
    deckTitle: 'Calculus Quiz',
    score: 4,
    total: 5,
    percentage: 80,
    answers: []
  });
  assert.equal(storage.getQuizAttemptById(attempt.id).percentage, 80);
  assert.equal(storage.listStudySessions().length, 1);
  console.log('✓ Legacy flash-courses migration, deck CRUD, and quiz analytics verified');
}

async function testHttpServer() {
  const prevGemini = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const health = await fetch(`${base}/api/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).ok, true);

    const cfg = await (await fetch(`${base}/api/config`)).json();
    assert.equal(cfg.geminiConfigured, false);
    assert.equal('GEMINI_API_KEY' in cfg, false);

    const sess = await (await fetch(`${base}/api/auth/session`)).json();
    assert.equal(sess.authenticated, false);

    const genErr = await fetch(`${base}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pages: [{ pageNumber: 1, text: 'Some content' }] })
    });
    assert.equal(genErr.status, 503);

    const forbidden = await fetch(`${base}/server.js`);
    assert.equal(forbidden.status, 403);

    const home = await fetch(`${base}/index.html`);
    assert.equal(home.status, 200);

    const pdfjs = await fetch(`${base}/vendor/pdfjs/pdf.min.mjs`);
    assert.equal(pdfjs.status, 200);
  } finally {
    server.close();
    if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
  }
  console.log('✓ HTTP server routes, static serving, security blocks, and API proxy verified');
}

await testStaticAndPwaIntegrity();
await testGeminiGroundingAndMockProxy();
await testAuthAndSession();
await testStorageAndLegacyMigration();
await testHttpServer();
console.log('\nALL TESTS PASSED!');
