import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildGroundedExcerpts,
  generateFromPdfWithGemini,
  AiServiceError,
  type GeminiClientLike
} from '../lib/gemini.ts';
import {
  signSessionToken,
  verifySessionToken,
  verifyGoogleCredential,
  isValidGoogleClientId,
  makeSessionCookie,
  upsertGoogleUser,
  markUserOnboardingComplete,
  validateRequestOrigin,
  _resetUserStoreForTests
} from '../lib/auth.ts';
import { getPublicConfig } from '../api/config.ts';
import {
  sanitizeRedirectUrl,
  getPostAuthDestination,
  mapAuthError
} from '../src/services/authService.ts';
import { createAppServer } from '../server.ts';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function testStaticAndPwaIntegrity(): Promise<void> {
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

  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.webmanifest'), 'utf8')) as {
    display: string;
    icons: Array<{ src: string }>;
  };
  assert.equal(manifest.display, 'standalone');
  for (const ic of manifest.icons) {
    assert.ok(fs.existsSync(path.join(rootDir, ic.src.replace(/^\//, ''))), `Missing manifest icon: ${ic.src}`);
  }
  console.log('✓ Static assets, HTML pages, and PWA manifest/SW paths verified');
}

async function testGeminiGroundingAndMockProxy(): Promise<void> {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  await assert.rejects(
    () =>
      generateFromPdfWithGemini({
        documentName: 'bio.pdf',
        pages: [{ pageNumber: 1, text: 'Mitochondria generate ATP through oxidative phosphorylation.' }],
        mode: 'flashcards'
      }),
    (err: unknown) => err instanceof AiServiceError && err.code === 'MISSING_API_KEY'
  );
  if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;

  assert.throws(
    () => buildGroundedExcerpts([{ pageNumber: 1, text: '   ' }]),
    (err: unknown) => err instanceof AiServiceError && err.code === 'INSUFFICIENT_PDF_CONTENT'
  );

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

  type CapturedGeminiCall = {
    model: string;
    contents: string;
    config: { responseMimeType: string; responseSchema: unknown };
  };
  let capturedParams: CapturedGeminiCall | null = null;

  const mockAiClient: GeminiClientLike = {
    models: {
      async generateContent(callParams) {
        capturedParams = callParams;
        return {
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
        };
      }
    }
  };

  const quizRes = await generateFromPdfWithGemini(
    {
      documentName: 'physics.pdf',
      pages: [{ pageNumber: 2, text: 'Page two explains Newton second law F equals m times a in detail.' }],
      mode: 'quiz',
      difficulty: 'medium',
      count: 5
    },
    { apiKey: 'test-secret-key', aiClient: mockAiClient }
  );

  const captured = capturedParams as CapturedGeminiCall | null;
  assert.ok(captured);
  assert.equal(captured.model, 'gemini-4-hydrogen');
  assert.equal(captured.config.responseMimeType, 'application/json');
  assert.ok(captured.config.responseSchema);
  assert.equal(quizRes.items.length, 1);
  const firstQuizItem = quizRes.items[0] as { correctIndex?: number; sourcePage: number | null };
  assert.equal(firstQuizItem.correctIndex, 0);
  assert.equal(firstQuizItem.sourcePage, 2);

  const { generateFromPdf, ClientAiError } = await import('../src/services/aiService.ts');
  const prevFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      ({
        ok: true,
        status: 200,
        async text() {
          return '<html>unexpected</html>';
        }
      }) as unknown as Response) as typeof fetch;

    await assert.rejects(
      () =>
        generateFromPdf({
          documentName: 'notes.txt',
          pages: [{ pageNumber: 1, text: 'Photosynthesis converts light energy into chemical energy.' }],
          mode: 'flashcards'
        }),
      (err: unknown) => err instanceof ClientAiError && err.code === 'INVALID_RESPONSE'
    );

    globalThis.fetch = (async () =>
      ({
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({ provider: 'gemini' });
        }
      }) as unknown as Response) as typeof fetch;

    await assert.rejects(
      () =>
        generateFromPdf({
          documentName: 'notes.txt',
          pages: [{ pageNumber: 1, text: 'Photosynthesis converts light energy into chemical energy.' }],
          mode: 'flashcards'
        }),
      (err: unknown) => err instanceof ClientAiError && err.code === 'INVALID_RESPONSE'
    );
  } finally {
    globalThis.fetch = prevFetch;
  }

  console.log('✓ Gemini PDF-grounding, schema normalization, and key security verified');
}

async function testAuthAndSession(): Promise<void> {
  _resetUserStoreForTests();

  assert.equal(isValidGoogleClientId('gemini_api'), false);
  assert.equal(isValidGoogleClientId(''), false);
  assert.equal(isValidGoogleClientId('1234567890-abc123def.apps.googleusercontent.com'), true);

  const cfg = getPublicConfig();
  assert.equal(cfg.authProvider, 'firebase');
  assert.equal(cfg.firebaseConfigured, true);
  assert.equal(cfg.googleAuthConfigured, true);
  assert.equal(cfg.googleAuthReason, null);

  const firebaseModuleText = fs.readFileSync(path.join(rootDir, 'src/services/firebase.ts'), 'utf8');
  assert.ok(firebaseModuleText.includes('initializeFirestore'));
  assert.ok(firebaseModuleText.includes('experimentalForceLongPolling: true'));

  const httpsCookie = makeSessionCookie('tok', { headers: { 'x-forwarded-proto': 'https' } });
  assert.ok(httpsCookie.includes('SameSite=None'));
  assert.ok(httpsCookie.includes('Secure'));
  assert.ok(httpsCookie.includes('Partitioned'));
  assert.ok(httpsCookie.includes('HttpOnly'));

  const httpCookie = makeSessionCookie('tok', { headers: { 'x-forwarded-proto': 'http' } });
  assert.ok(httpCookie.includes('SameSite=Lax'));
  assert.ok(httpCookie.includes('HttpOnly'));

  const token = signSessionToken({
    id: 'google-123',
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    picture: 'https://example.com/ada.png',
    onboardingCompleted: false
  });

  const verified = verifySessionToken(token);
  assert.ok(verified);
  assert.equal(verified.sub, 'google-123');
  assert.equal(verified.email, 'ada@example.com');
  assert.equal(verified.onboardingCompleted, false);

  const tampered = `${token.slice(0, -3)}xxx`;
  assert.equal(verifySessionToken(tampered), null);

  const firstLogin = upsertGoogleUser({
    id: 'sub-999',
    name: 'Student User',
    email: 'student@school.edu',
    picture: 'https://example.com/p.png'
  });
  assert.equal(firstLogin.isNewUser, true);
  assert.equal(firstLogin.accountStatus, 'created');
  assert.equal(firstLogin.user.onboardingCompleted, false);

  const secondLogin = upsertGoogleUser({
    id: 'sub-999',
    name: 'Student User Updated',
    email: 'student@school.edu',
    picture: 'https://example.com/p.png'
  });
  assert.equal(secondLogin.isNewUser, false);
  assert.equal(secondLogin.accountStatus, 'existing');
  assert.equal(secondLogin.user.name, 'Student User Updated');

  const onboarded = markUserOnboardingComplete('sub-999');
  assert.ok(onboarded);
  assert.equal(onboarded.onboardingCompleted, true);

  assert.throws(
    () =>
      upsertGoogleUser({
        id: 'sub-different',
        name: 'Conflict User',
        email: 'student@school.edu'
      }),
    (err: unknown) => (err as { code?: string }).code === 'ACCOUNT_CONFLICT'
  );

  assert.equal(
    validateRequestOrigin({
      headers: { host: 'app.example.com', origin: 'https://evil.example.com' }
    }).ok,
    false
  );
  assert.equal(
    validateRequestOrigin({
      headers: { 'x-forwarded-host': 'app.example.com', origin: 'https://app.example.com' }
    }).ok,
    true
  );

  const user = await verifyGoogleCredential('mock-id-token', {
    clientId: 'my-client-id',
    fetchImpl: async () => ({
      ok: true,
      async json() {
        return {
          aud: 'my-client-id',
          iss: 'https://accounts.google.com',
          sub: 'sub-999',
          email: 'student@school.edu',
          email_verified: 'true',
          name: 'Student User',
          picture: 'https://example.com/avatar.png',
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
    (err: unknown) => (err as { code?: string }).code === 'AUDIENCE_MISMATCH'
  );

  await assert.rejects(
    () =>
      verifyGoogleCredential('net-fail-token', {
        clientId: 'my-client-id',
        fetchImpl: async () => {
          throw new Error('ECONNREFUSED');
        }
      }),
    (err: unknown) => (err as { code?: string }).code === 'NETWORK_ERROR'
  );

  assert.equal(sanitizeRedirectUrl('https://evil.com/phish'), null);
  assert.equal(sanitizeRedirectUrl('//evil.com'), null);
  assert.equal(sanitizeRedirectUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeRedirectUrl('library.html?tab=decks'), 'library.html?tab=decks');

  assert.equal(
    getPostAuthDestination({ user: { onboardingCompleted: false }, isNewUser: true, redirectParam: 'library.html' }),
    'upload.html?onboarding=1'
  );
  assert.equal(
    getPostAuthDestination({ user: { onboardingCompleted: true }, isNewUser: false, redirectParam: 'library.html?tab=decks' }),
    'library.html?tab=decks'
  );
  assert.equal(
    getPostAuthDestination({ user: { onboardingCompleted: true }, isNewUser: false, redirectParam: 'https://evil.com' }),
    'dashboard.html'
  );

  assert.equal(mapAuthError({ code: 'auth/popup-blocked' }).code, 'POPUP_BLOCKED');
  assert.equal(mapAuthError({ code: 'auth/popup-closed-by-user' }).code, 'POPUP_CLOSED');
  assert.equal(mapAuthError({ code: 'auth/unauthorized-domain' }).code, 'UNAUTHORIZED_DOMAIN');
  assert.equal(mapAuthError({ code: 'auth/network-request-failed' }).code, 'NETWORK_ERROR');
  assert.equal(mapAuthError({ code: 'auth/account-exists-with-different-credential' }).code, 'ACCOUNT_CONFLICT');
  assert.equal(mapAuthError({ code: 'auth/user-token-expired' }).code, 'SESSION_EXPIRED');
  assert.equal(mapAuthError({ code: 'auth/operation-not-allowed' }).code, 'MISSING_CLIENT_ID');
  assert.equal(mapAuthError({ code: 'auth/web-storage-unsupported' }).code, 'COOKIES_BLOCKED');
  assert.equal(mapAuthError({ code: 'redirect_uri_mismatch' }).code, 'REDIRECT_URI_MISMATCH');

  _resetUserStoreForTests();
  console.log('✓ Google OAuth validation, iframe cookies, account lifecycle, and error mapping verified');
}

async function testStorageAndLegacyMigration(): Promise<void> {
  const store = new Map<string, string>();
  const globalObj = globalThis as unknown as {
    localStorage: {
      getItem(k: string): string | null;
      setItem(k: string, v: string): void;
      removeItem(k: string): void;
    };
  };
  globalObj.localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k) ?? null : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    }
  };

  globalObj.localStorage.setItem(
    'flash-courses',
    JSON.stringify([
      {
        courseName: 'World History',
        note: 'Chapter 1',
        questions: [{ question: 'Year of printing press?', answer: 'c. 1440' }]
      }
    ])
  );

  const storage = await import('../src/services/storageService.ts');
  const decks = storage.listDecks();
  assert.equal(decks.length, 1);
  assert.equal(decks[0].title, 'World History');
  assert.equal(decks[0].cards.length, 1);

  const manual = storage.createManualDeck({ title: 'Calculus', description: 'Limits' });
  assert.equal(storage.listDecks().length, 2);
  assert.equal(storage.getLegacyCourses().length, 2);

  storage.saveDeck({
    id: 'deck_no_card_ids',
    title: 'No IDs Deck',
    mode: 'flashcards',
    createdAt: new Date().toISOString(),
    cards: [{ question: 'Q1', answer: 'A1', sourcePage: null, sourceExcerpt: '' }]
  });
  const normalizedDeck = storage.getDeckById('deck_no_card_ids');
  assert.ok(normalizedDeck?.cards[0]?.id, 'Missing card ID should be auto-generated');
  const flashcardsPageText = fs.readFileSync(path.join(rootDir, 'src/pages/flashcards.ts'), 'utf8');
  assert.equal(flashcardsPageText.includes('window.prompt'), false);

  const attempt = storage.saveQuizAttempt({
    deckId: manual.id,
    deckTitle: 'Calculus Quiz',
    score: 4,
    total: 5,
    percentage: 80,
    answers: []
  });
  assert.equal(storage.getQuizAttemptById(attempt.id)?.percentage, 80);
  assert.equal(storage.listStudySessions().length, 1);
  console.log('✓ Legacy flash-courses migration, deck CRUD, and quiz analytics verified');
}

async function testHttpServer(): Promise<void> {
  const prevGemini = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  const server = createAppServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;

  try {
    const health = await fetch(`${base}/api/health`);
    assert.equal(health.status, 200);
    assert.equal(((await health.json()) as { ok: boolean }).ok, true);

    const cfg = (await (await fetch(`${base}/api/config`)).json()) as Record<string, unknown>;
    assert.equal(cfg.geminiConfigured, false);
    assert.equal('GEMINI_API_KEY' in cfg, false);

    const sess = (await (await fetch(`${base}/api/auth/session`)).json()) as {
      authenticated: boolean;
      sessionExpired: boolean;
    };
    assert.equal(sess.authenticated, false);
    assert.equal(sess.sessionExpired, false);

    const expiredSess = await fetch(`${base}/api/auth/session`, {
      headers: { Cookie: 'fl_session=invalid.tampered' }
    });
    const expiredBody = (await expiredSess.json()) as {
      authenticated: boolean;
      sessionExpired: boolean;
    };
    assert.equal(expiredBody.authenticated, false);
    assert.equal(expiredBody.sessionExpired, true);
    assert.ok((expiredSess.headers.get('set-cookie') || '').includes('Max-Age=0'));

    const onboardUnauth = await fetch(`${base}/api/auth/onboarding`, { method: 'POST' });
    assert.equal(onboardUnauth.status, 401);

    const crossOriginLogout = await fetch(`${base}/api/auth/logout`, {
      method: 'POST',
      headers: { Origin: 'https://evil.example.com' }
    });
    assert.equal(crossOriginLogout.status, 403);

    const genErr = await fetch(`${base}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pages: [{ pageNumber: 1, text: 'Some content' }] })
    });
    assert.equal(genErr.status, 503);

    const forbiddenServerTs = await fetch(`${base}/server.ts`);
    assert.equal(forbiddenServerTs.status, 403);

    const forbiddenTsConfig = await fetch(`${base}/tsconfig.json`);
    assert.equal(forbiddenTsConfig.status, 403);

    const forbiddenRules = await fetch(`${base}/firestore.rules`);
    assert.equal(forbiddenRules.status, 403);

    const forbiddenMeta = await fetch(`${base}/metadata.json`);
    assert.equal(forbiddenMeta.status, 403);

    const forbiddenLib = await fetch(`${base}/lib/auth.ts`);
    assert.equal(forbiddenLib.status, 403);

    const fbConfig = await fetch(`${base}/firebase-applet-config.json`);
    assert.equal(fbConfig.status, 200);

    const home = await fetch(`${base}/index.html`);
    assert.equal(home.status, 200);

    const libraryPage = await fetch(`${base}/library.html`);
    assert.equal(libraryPage.status, 200);

    const iconsRes = await fetch(`${base}/icons.ts`);
    assert.equal(iconsRes.status, 200);
    assert.ok((iconsRes.headers.get('content-type') || '').includes('application/javascript'));
    const iconsJs = await iconsRes.text();
    assert.ok(!iconsJs.includes('export type IconName'));

    const flashcardsModuleRes = await fetch(`${base}/src/pages/flashcards.ts`);
    assert.equal(flashcardsModuleRes.status, 200);
    assert.ok((flashcardsModuleRes.headers.get('content-type') || '').includes('application/javascript'));

    const pdfjs = await fetch(`${base}/vendor/pdfjs/pdf.min.mjs`);
    assert.equal(pdfjs.status, 200);
  } finally {
    server.close();
    if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
  }
  console.log('✓ HTTP server routes, TS module transpilation, security blocks, and API proxy verified');
}

await testStaticAndPwaIntegrity();
await testGeminiGroundingAndMockProxy();
await testAuthAndSession();
await testStorageAndLegacyMigration();
await testHttpServer();
console.log('\nALL TESTS PASSED!');
