import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ApiRequest, ApiResponse, PublicConfig } from '../src/types.ts';
import { isValidGoogleClientId } from '../lib/auth.ts';
import { resolveGeminiModel } from '../lib/gemini.ts';

interface FirebaseAppletConfig {
  apiKey?: string;
  projectId?: string;
  authDomain?: string;
  oAuthClientId?: string;
}

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadFirebaseAppletConfig(): FirebaseAppletConfig | null {
  try {
    const configPath = path.join(rootDir, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseAppletConfig;
    if (cfg?.apiKey && cfg?.projectId && cfg?.authDomain) {
      return cfg;
    }
    return null;
  } catch {
    return null;
  }
}

export function getPublicConfig(): PublicConfig {
  const firebaseCfg = loadFirebaseAppletConfig();
  const rawClientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const hasClientId = Boolean(rawClientId);
  const validClientId = isValidGoogleClientId(rawClientId);

  let googleAuthReason: string | null = null;
  if (firebaseCfg) {
    googleAuthReason = null;
  } else if (!hasClientId) {
    googleAuthReason = 'MISSING_CLIENT_ID';
  } else if (!validClientId) {
    googleAuthReason = 'INVALID_CLIENT_ID_FORMAT';
  }

  return {
    authProvider: firebaseCfg ? 'firebase' : 'google-gsi',
    firebaseConfigured: Boolean(firebaseCfg),
    googleClientId: firebaseCfg?.oAuthClientId || (validClientId ? rawClientId : ''),
    googleAuthConfigured: Boolean(firebaseCfg) || validClientId,
    googleAuthReason,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    geminiModel: resolveGeminiModel()
  };
}

export default function handler(req: ApiRequest, res: ApiResponse): ApiResponse {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  return res.status(200).json(getPublicConfig());
}
