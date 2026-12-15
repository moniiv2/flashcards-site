import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function runChecks(): void {
  // 1. Verify zero legacy JS source files remain at project root
  const legacyFiles = [
    'general.js',
    'home02.js',
    'add-courses.js',
    'learn-courses.js',
    'flash!.js',
    'icons.js',
    'server.mjs'
  ];
  for (const file of legacyFiles) {
    assert.equal(
      fs.existsSync(path.join(rootDir, file)),
      false,
      `Legacy JS file should have been migrated/removed: ${file}`
    );
  }

  // 2. Verify Firebase config and security artifacts exist
  const configPath = path.join(rootDir, 'firebase-applet-config.json');
  assert.equal(fs.existsSync(configPath), true, 'firebase-applet-config.json must exist');
  const fbConfig = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
    projectId?: string;
    firestoreDatabaseId?: string;
  };
  assert.ok(fbConfig.projectId, 'projectId must be populated');
  assert.ok(fbConfig.firestoreDatabaseId, 'firestoreDatabaseId must be populated');

  // 3. Verify firestore.rules enforces email_verified, default deny, and zero blanket reads
  const rulesText = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
  assert.ok(rulesText.includes("rules_version = '2';"), 'rules_version 2 required');
  assert.ok(rulesText.includes('allow read, write: if false;'), 'Default deny catch-all required');
  assert.ok(
    rulesText.includes('request.auth.token.email_verified == true'),
    'Email verification check required'
  );
  assert.ok(
    rulesText.includes('resource.data.ownerId == request.auth.uid'),
    'allow list must scope resource.data.ownerId'
  );

  // 4. Verify PWA PNG assets exist
  for (const iconFile of [
    'public/pwa-192x192.png',
    'public/pwa-512x512.png',
    'public/pwa-maskable-512x512.png',
    'public/apple-touch-icon.png',
    'public/icon.svg',
    'public/pdf.worker.min.mjs'
  ]) {
    assert.equal(fs.existsSync(path.join(rootDir, iconFile)), true, `Missing asset: ${iconFile}`);
  }

  // 5. Verify Gemini model & metadata capability
  const geminiSource = fs.readFileSync(path.join(rootDir, 'lib/gemini.ts'), 'utf8');
  assert.ok(geminiSource.includes('gemini-4-hydrogen'), 'Must use gemini-4-hydrogen');
  assert.ok(geminiSource.includes("'User-Agent': 'aistudio-build'"), 'Must set User-Agent');

  const meta = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'metadata.json'), 'utf8')
  ) as { majorCapabilities?: string[] };
  assert.ok(
    meta.majorCapabilities?.includes('MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API'),
    'metadata.json must include MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API'
  );

  console.log('All FlashLearn structural & security invariant tests passed.');
}

runChecks();
