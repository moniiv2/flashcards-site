import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { auth, googleProvider } from '../services/firebase.ts';
import { ensureUserProfile, migrateLegacyLocalCourses } from '../services/firestoreService.ts';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  authLoading: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<boolean>;
  logout: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function mapFirebaseAuthError(error: unknown): { message: string; cancelled: boolean } {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = String((error as { code: unknown }).code);
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return {
        message: 'Google sign-in was cancelled. Click "Continue with Google" whenever you are ready.',
        cancelled: true
      };
    }
    if (code === 'auth/popup-blocked') {
      return {
        message: 'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.',
        cancelled: false
      };
    }
    if (code === 'auth/network-request-failed') {
      return {
        message: 'Network error while contacting Google Sign-In. Check your internet connection and retry.',
        cancelled: false
      };
    }
    if (code === 'auth/unauthorized-domain') {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
      return {
        message: `The domain "${host}" is not authorized for Google Sign-In in Firebase Authentication yet. Add it in Firebase Console → Authentication → Settings → Authorized domains.`,
        cancelled: false
      };
    }
  }
  return {
    message: error instanceof Error ? error.message : 'Unable to complete Google sign-in.',
    cancelled: false
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        void ensureUserProfile(firebaseUser)
          .then(() => migrateLegacyLocalCourses(firebaseUser.uid))
          .catch((err) => {
            console.error('Profile setup notice:', err);
          });
      }
    });
    return unsubscribe;
  }, []);

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setAuthError('You appear to be offline. Google Sign-In requires an internet connection.');
      return false;
    }
    setAuthLoading(true);
    setAuthError(null);
    try {
      const credential = await signInWithPopup(auth, googleProvider);
      await ensureUserProfile(credential.user);
      await migrateLegacyLocalCourses(credential.user.uid);
      return true;
    } catch (error) {
      const mapped = mapFirebaseAuthError(error);
      setAuthError(mapped.message);
      return false;
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signOut(auth);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Failed to sign out.');
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        authLoading,
        authError,
        signInWithGoogle,
        logout,
        clearAuthError
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
