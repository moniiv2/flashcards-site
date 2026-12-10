interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface Navigator {
  standalone?: boolean;
}

interface WindowEventMap {
  beforeinstallprompt: BeforeInstallPromptEvent;
}

declare module 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js' {
  export interface FirebaseApp {
    name: string;
    options: Record<string, unknown>;
  }
  export function initializeApp(options: Record<string, unknown>): FirebaseApp;
  export function getApps(): FirebaseApp[];
  export function getApp(name?: string): FirebaseApp;
}

declare module 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js' {
  export interface UserMetadata {
    creationTime?: string;
    lastSignInTime?: string;
  }
  export interface ProviderInfo {
    providerId: string;
    email: string | null;
  }
  export interface FirebaseUser {
    uid: string;
    displayName: string | null;
    email: string | null;
    photoURL: string | null;
    emailVerified: boolean;
    isAnonymous: boolean;
    tenantId: string | null;
    providerData: ProviderInfo[];
    metadata?: UserMetadata;
  }
  export interface Auth {
    currentUser: FirebaseUser | null;
  }
  export interface UserCredential {
    user: FirebaseUser;
  }
  export class GoogleAuthProvider {
    setCustomParameters(params: Record<string, string>): void;
  }
  export function getAuth(app?: unknown): Auth;
  export function onAuthStateChanged(
    auth: Auth,
    nextOrObserver: (user: FirebaseUser | null) => void,
    error?: (err: unknown) => void
  ): () => void;
  export function signInWithPopup(auth: Auth, provider: GoogleAuthProvider): Promise<UserCredential>;
  export function signOut(auth: Auth): Promise<void>;
  export function getAdditionalUserInfo(result: UserCredential): { isNewUser: boolean } | null;
}

declare module 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js' {
  export interface Firestore {
    type: string;
  }
  export interface DocumentReference {
    id: string;
    path: string;
  }
  export interface DocumentSnapshot {
    exists(): boolean;
    data(): Record<string, unknown> | undefined;
  }
  export function getFirestore(app: unknown, databaseId?: string): Firestore;
  export function initializeFirestore(
    app: unknown,
    settings: Record<string, unknown>,
    databaseId?: string
  ): Firestore;
  export function doc(firestore: Firestore, path: string, ...pathSegments: string[]): DocumentReference;
  export function getDoc(reference: DocumentReference): Promise<DocumentSnapshot>;
  export function getDocFromServer(reference: DocumentReference): Promise<DocumentSnapshot>;
  export function setDoc(reference: DocumentReference, data: Record<string, unknown>): Promise<void>;
  export function updateDoc(reference: DocumentReference, data: Record<string, unknown>): Promise<void>;
  export function serverTimestamp(): unknown;
}
