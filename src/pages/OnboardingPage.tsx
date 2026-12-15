import React, { useEffect } from 'react';
import type { AppRoute } from '../types.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { Icon } from '../components/Icon.tsx';

export interface OnboardingPageProps {
  onNavigate: (route: AppRoute) => void;
}

export const OnboardingPage: React.FC<OnboardingPageProps> = ({ onNavigate }) => {
  const { user, authReady, authLoading, authError, signInWithGoogle } = useAuth();

  useEffect(() => {
    if (authReady && user) {
      onNavigate('/dashboard');
    }
  }, [authReady, user, onNavigate]);

  return (
    <>
      <div className="header">
        <div className="brand-row">
          <img
            src="/flash-images/site-logo.jpg"
            alt="FlashLearn logo"
            className="brand-logo"
          />
          <h1>FlashLearn!</h1>
        </div>
        <p className="header-subtitle">
          Turn your PDFs and course notes into flashcards and practice quizzes.
        </p>
      </div>

      <div className="welcome-grid">
        <section className="welcome-copy">
          <h2>Hello and Welcome!</h2>
          <p>
            Welcome to FlashLearn, your all-in-one flashcard and quiz study hub.
            Create manual decks for any subject, upload lecture PDFs to generate
            strictly source-grounded flashcards and quizzes with AI, and study
            across devices.
          </p>

          <div className="auth-cta-card">
            <button
              type="button"
              className="btn btn-google"
              disabled={authLoading || !authReady}
              onClick={() => {
                void signInWithGoogle().then((ok) => {
                  if (ok) onNavigate('/dashboard');
                });
              }}
            >
              <Icon name="google" />
              <span>{authLoading ? 'Signing in with Google...' : 'Continue with Google'}</span>
            </button>
            <p className="helper-text">
              New and returning learners sign in with Google — no separate password needed.
            </p>
            {authError && (
              <div className="inline-alert inline-alert--warn" role="alert">
                {authError}
              </div>
            )}
          </div>
        </section>

        <aside className="instructions-section">
          <div className="instructions-title">
            <Icon name="lightbulb" />
            <span>How it works...</span>
          </div>
          <ol>
            <li>
              Sign in with Google to sync your courses, PDFs, and quiz progress.
            </li>
            <li>
              Upload any study PDF or add a course manually in your library.
            </li>
            <li>
              Generate source-grounded flashcards and 4-option quizzes from your material.
            </li>
            <li>
              Flip through 3D flashcards, review citations, and track quiz scores!
            </li>
          </ol>
        </aside>
      </div>
    </>
  );
};
