import http from 'node:http';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ApiHandler, ApiResponse, NodeHttpRequest, NodeHttpResponse } from './src/types.ts';

import configHandler from './api/config.ts';
import healthHandler from './api/health.ts';
import generateHandler from './api/generate.ts';
import googleAuthHandler from './api/auth/google.ts';
import sessionHandler from './api/auth/session.ts';
import logoutHandler from './api/auth/logout.ts';
import onboardingHandler from './api/auth/onboarding.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAX_BODY_BYTES = 6 * 1024 * 1024;

function loadEnvFile(): void {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadEnvFile();

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.ts': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

interface TranspileCacheEntry {
  mtimeMs: number;
  js: string;
}

const tsTranspileCache = new Map<string, TranspileCacheEntry>();

function compileBrowserTypeScript(filePath: string, mtimeMs: number): string {
  const cached = tsTranspileCache.get(filePath);
  if (cached && cached.mtimeMs === mtimeMs) {
    return cached.js;
  }
  const source = fs.readFileSync(filePath, 'utf8');
  const js = stripTypeScriptTypes(source, { mode: 'strip' });
  tsTranspileCache.set(filePath, { mtimeMs, js });
  return js;
}

function createResponseAdapter(nodeRes: NodeHttpResponse): ApiResponse {
  const adapter: ApiResponse = {
    statusCode: 200,
    setHeader(name: string, value: string | string[]) {
      nodeRes.setHeader(name, value);
      return adapter;
    },
    status(code: number) {
      adapter.statusCode = code;
      return adapter;
    },
    json(data: unknown) {
      if (!nodeRes.headersSent) {
        nodeRes.writeHead(adapter.statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      nodeRes.end(JSON.stringify(data));
      return adapter;
    },
    send(text: string) {
      if (!nodeRes.headersSent) {
        nodeRes.writeHead(adapter.statusCode, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      nodeRes.end(text);
      return adapter;
    }
  };
  return adapter;
}

function readJsonBody(req: NodeHttpRequest): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

const API_ROUTES: Record<string, ApiHandler> = {
  '/api/config': configHandler,
  '/api/health': healthHandler,
  '/api/generate': generateHandler,
  '/api/auth/google': googleAuthHandler,
  '/api/auth/session': sessionHandler,
  '/api/auth/logout': logoutHandler,
  '/api/auth/onboarding': onboardingHandler
};

export function createAppServer(): http.Server {
  return http.createServer(async (rawReq, res) => {
    const req = rawReq as NodeHttpRequest;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');

    const urlObj = new URL(req.url || '/', 'http://localhost');
    const pathname = decodeURIComponent(urlObj.pathname);

    if (pathname.startsWith('/api/')) {
      const handler = API_ROUTES[pathname];
      if (!handler) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'API route not found' }));
        return;
      }
      try {
        if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
          req.body = await readJsonBody(req);
        }
        await handler(req, createResponseAdapter(res));
      } catch (err) {
        const httpErr = err as { status?: number; message?: string } | null;
        res.writeHead(httpErr?.status || 500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: httpErr?.message || 'Server error' }));
      }
      return;
    }

    const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const safePath = path.resolve(__dirname, relPath);

    const blockedFiles = new Set([
      '.env',
      '.env.example',
      'server.ts',
      'server.js',
      'tsconfig.json',
      'package.json',
      'package-lock.json',
      'metadata.json',
      'firebase-blueprint.json',
      'firestore.rules',
      'security_spec.md',
      'eslint.config.mjs'
    ]);

    if (
      !safePath.startsWith(__dirname + path.sep) ||
      relPath === 'lib' ||
      relPath.startsWith('lib/') ||
      relPath === 'api' ||
      relPath.startsWith('api/') ||
      relPath === 'tests' ||
      relPath.startsWith('tests/') ||
      relPath.endsWith('.d.ts') ||
      blockedFiles.has(relPath)
    ) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    if (!fs.existsSync(safePath)) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h1>404 - Page Not Found</h1><p><a href="/index.html">Return to FlashLearn</a></p>');
      return;
    }

    const stat = fs.statSync(safePath);
    if (stat.isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h1>404 - Page Not Found</h1><p><a href="/index.html">Return to FlashLearn</a></p>');
      return;
    }

    const ext = path.extname(safePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    if (relPath === 'sw.js') {
      res.setHeader('Cache-Control', 'no-cache');
    }

    if (ext === '.ts') {
      try {
        const compiledJs = compileBrowserTypeScript(safePath, stat.mtimeMs);
        res.writeHead(200, { 'Content-Type': contentType });
        res.end(compiledJs);
      } catch (err) {
        const compileErr = err as { message?: string } | null;
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`TypeScript compilation error: ${compileErr?.message || 'Unknown error'}`);
      }
      return;
    }

    res.writeHead(200, { 'Content-Type': contentType });
    fs.createReadStream(safePath).pipe(res);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  const server = createAppServer();
  server.listen(port, '0.0.0.0', () => {
    console.log(`FlashLearn AI running at http://0.0.0.0:${port}`);
    console.log(`- Gemini API: ${process.env.GEMINI_API_KEY ? 'Configured' : 'Not configured (set GEMINI_API_KEY in .env)'}`);
    console.log(`- Google OAuth: ${process.env.GOOGLE_CLIENT_ID ? 'Configured' : 'Not configured (set GOOGLE_CLIENT_ID in .env)'}`);
  });
}
