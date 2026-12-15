import React, { useEffect } from 'react';
import type { AppRoute } from '../types.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { Icon } from '../components/Icon.tsx';

export interface AuthPageProps {
  onNavigate: (route: AppRoute) => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({ onNavigate }) => {
  const { user, authReady, authLoading, authError, signInWithGoogle, clearAuthError } = useAuth();

  useEffect(() => {
    if (authReady && user) {
      onNavigate('/dashboard');
    }
  }, [authReady, user, onNavigate]);

  return (
    <div className="auth-page-wrap">
      <div className="header">
        <div className="brand-row">
          <img
            src="/flash-images/site-logo.jpg"
            alt="FlashLearn logo"
            className="brand-logo"
          />
          <h1>Sign in to FlashLearn!</h1>
        </div>
        <p className="header-subtitle">
          One Google account for both new registration and returning sign-in.
        </p>
      </div>

      <div className="course-form-card auth-card">
        <h2>Continue with Google</h2>
        <p>
          Access your saved flashcard decks, uploaded PDF documents, and quiz
          history securely from any device.
        </p>

        <button
          type="button"
          className="btn btn-google btn-full"
          disabled={authLoading || !authReady}
          onClick={() => void signInWithGoogle()}
        >
          <Icon name="google" />
          <span>{authLoading ? 'Opening Google Sign-In...' : 'Continue with Google'}</span>
        </button>

        {authError && (
          <div className="inline-alert inline-alert--warn" role="alert">
            <span>{authError}</span>
            <button
              type="button"
              className="link-btn"
              onClick={clearAuthError}
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="auth-footer-note">
          <Icon name="circle-check" />
          <span>Google OAuth only — no passwords to create or manage.</span>
        </div>
      </div>

      <div className="actions-row">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => onNavigate('/')}
        >
          <Icon name="arrow-left" />
          <span>Back to Welcome</span>
        </button>
      </div>
    </div>
  );
};
