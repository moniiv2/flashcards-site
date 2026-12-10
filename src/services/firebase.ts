import { initializeApp, getApps, getApp, type FirebaseApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  getAdditionalUserInfo,
  type Auth
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';
import {
  getFirestore,
  initializeFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  serverTimestamp,
  type Firestore
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';
import type { FirestoreOpType } from '../types.ts';

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write'
} as const satisfies Record<string, FirestoreOpType>;

interface FirebaseClientConfig {
  apiKey: string;
  projectId: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  oAuthClientId?: string;
  [key: string]: unknown;
}

export interface FirebaseClientBundle {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  googleProvider: GoogleAuthProvider;
  config: FirebaseClientConfig;
  sdk: {
    onAuthStateChanged: typeof onAuthStateChanged;
    signInWithPopup: typeof signInWithPopup;
    firebaseSignOut: typeof firebaseSignOut;
    getAdditionalUserInfo: typeof getAdditionalUserInfo;
    doc: typeof doc;
    getDoc: typeof getDoc;
    setDoc: typeof setDoc;
    updateDoc: typeof updateDoc;
    serverTimestamp: typeof serverTimestamp;
  };
}

let firebaseReadyPromise: Promise<FirebaseClientBundle> | null = null;

function createTaggedError(message: string, code: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}

async function loadFirebaseConfig(): Promise<FirebaseClientConfig> {
  const res = await fetch('/firebase-applet-config.json', { cache: 'no-store' });
  if (!res.ok) {
    throw createTaggedError(
      'Firebase configuration file (/firebase-applet-config.json) is missing.',
      'MISSING_CLIENT_ID'
    );
  }
  const cfg = (await res.json()) as Partial<FirebaseClientConfig>;
  if (!cfg?.apiKey || !cfg?.projectId || !cfg?.authDomain) {
    throw createTaggedError('Firebase configuration is incomplete.', 'MISSING_CLIENT_ID');
  }
  return cfg as FirebaseClientConfig;
}

export interface FirestoreErrorInfo {
  error: string;
  authInfo: {
    userId: string | null;
    email: string | null;
    emailVerified: boolean | null;
    isAnonymous: boolean | null;
    tenantId: string | null;
    providerInfo: Array<{ providerId: string; email: string | null }>;
  };
  operationType: FirestoreOpType;
  path: string;
}

export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: FirestoreOpType,
  path: string,
  auth?: Auth | null
): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid || null,
      email: auth?.currentUser?.email || null,
      emailVerified: auth?.currentUser?.emailVerified ?? null,
      isAnonymous: auth?.currentUser?.isAnonymous ?? null,
      tenantId: auth?.currentUser?.tenantId || null,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email
        })) || []
    },
    operationType,
    path
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: FirestoreOpType,
  path: string,
  auth?: Auth | null
): never {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path, auth);
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(db: Firestore): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

function createFirestoreInstance(app: FirebaseApp, databaseId?: string): Firestore {
  const settings = { experimentalForceLongPolling: true };
  try {
    return databaseId
      ? initializeFirestore(app, settings, databaseId)
      : initializeFirestore(app, settings);
  } catch {
    return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
  }
}

export async function getFirebaseClient(): Promise<FirebaseClientBundle> {
  if (firebaseReadyPromise) return firebaseReadyPromise;

  firebaseReadyPromise = (async () => {
    const cfg = await loadFirebaseConfig();
    const app = getApps().length ? getApp() : initializeApp(cfg);
    const auth = getAuth(app);
    const db = createFirestoreInstance(app, cfg.firestoreDatabaseId);

    const googleProvider = new GoogleAuthProvider();
    googleProvider.setCustomParameters({ prompt: 'select_account' });

    if (typeof window !== 'undefined' && navigator.onLine !== false) {
      testConnection(db);
    }

    return {
      app,
      auth,
      db,
      googleProvider,
      config: cfg,
      sdk: {
        onAuthStateChanged,
        signInWithPopup,
        firebaseSignOut,
        getAdditionalUserInfo,
        doc,
        getDoc,
        setDoc,
        updateDoc,
        serverTimestamp
      }
    };
  })().catch((err) => {
    firebaseReadyPromise = null;
    throw err;
  });

  return firebaseReadyPromise;
}
