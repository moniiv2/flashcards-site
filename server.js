import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import configHandler from './api/config.js';
import healthHandler from './api/health.js';
import generateHandler from './api/generate.js';
import googleAuthHandler from './api/auth/google.js';
import sessionHandler from './api/auth/session.js';
import logoutHandler from './api/auth/logout.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAX_BODY_BYTES = 6 * 1024 * 1024;

function loadEnvFile() {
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

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

function createResponseAdapter(nodeRes) {
  const adapter = {
    statusCode: 200,
    setHeader(name, value) {
      nodeRes.setHeader(name, value);
      return adapter;
    },
    status(code) {
      adapter.statusCode = code;
      return adapter;
    },
    json(data) {
      if (!nodeRes.headersSent) {
        nodeRes.writeHead(adapter.statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      nodeRes.end(JSON.stringify(data));
      return adapter;
    },
    send(text) {
      if (!nodeRes.headersSent) {
        nodeRes.writeHead(adapter.statusCode, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      nodeRes.end(text);
      return adapter;
    }
  };
  return adapter;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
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

const API_ROUTES = {
  '/api/config': configHandler,
  '/api/health': healthHandler,
  '/api/generate': generateHandler,
  '/api/auth/google': googleAuthHandler,
  '/api/auth/session': sessionHandler,
  '/api/auth/logout': logoutHandler
};

export function createAppServer() {
  return http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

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
        res.writeHead(err.status || 500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: err.message || 'Server error' }));
      }
      return;
    }

    const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const safePath = path.resolve(__dirname, relPath);

    if (!safePath.startsWith(__dirname) || relPath.startsWith('lib') || relPath.startsWith('api') || relPath === '.env' || relPath === 'server.js') {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    if (!fs.existsSync(safePath) || fs.statSync(safePath).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h1>404 - Page Not Found</h1><p><a href="/index.html">Return to FlashLearn</a></p>');
      return;
    }

    const ext = path.extname(safePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    if (relPath === 'sw.js') {
      res.setHeader('Cache-Control', 'no-cache');
    }
    res.writeHead(200, { 'Content-Type': contentType });
    fs.createReadStream(safePath).pipe(res);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  const server = createAppServer();
  server.listen(port, () => {
    console.log(`FlashLearn AI running at http://localhost:${port}`);
    console.log(`- Gemini API: ${process.env.GEMINI_API_KEY ? 'Configured' : 'Not configured (set GEMINI_API_KEY in .env)'}`);
    console.log(`- Google OAuth: ${process.env.GOOGLE_CLIENT_ID ? 'Configured' : 'Not configured (set GOOGLE_CLIENT_ID in .env)'}`);
  });
}
