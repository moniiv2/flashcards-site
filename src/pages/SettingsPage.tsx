import React from 'react';
import type { AppRoute } from '../types.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { Icon } from '../components/Icon.tsx';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';

export interface SettingsPageProps {
  onNavigate: (route: AppRoute) => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ onNavigate }) => {
  const { user, logout, authLoading } = useAuth();
  const isOnline = useOnlineStatus();
  const { isInstalled } = usePWAInstall();

  return (
    <>
      <div className="header header--split">
        <div className="header-title-block">
          <h1>Profile &amp; App Settings</h1>
          <p className="header-subtitle">
            Manage your connected Google account and Progressive Web App installation.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => onNavigate('/dashboard')}
        >
          <Icon name="arrow-left" />
          <span>Dashboard</span>
        </button>
      </div>

      <div className="dashboard-grid">
        <section className="surface-panel">
          <h2>Google Account</h2>
          <div className="profile-row">
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'Profile'}
                className="profile-avatar"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="profile-avatar profile-avatar--fallback">
                {(user?.displayName || user?.email || 'F').charAt(0).toUpperCase()}
              </div>
            )}
            <div>
              <h3>{user?.displayName || 'FlashLearn Learner'}</h3>
              <p className="muted-meta">{user?.email}</p>
              <p className="helper-text">
                Authenticated via Google OAuth · All courses, PDFs, and quiz attempts are private to
                your account.
              </p>
            </div>
          </div>

          <div className="actions-row">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={authLoading}
              onClick={() => void logout()}
            >
              <Icon name="logout" />
              <span>Sign Out</span>
            </button>
          </div>
        </section>

        <section className="surface-panel">
          <h2>Offline &amp; Installable App (PWA)</h2>
          <p className="helper-text">
            Connection status: <strong>{isOnline ? 'Online' : 'Offline'}</strong>
            <br />
            Install status:{' '}
            <strong>{isInstalled ? 'Installed as standalone app' : 'Browser tab'}</strong>
          </p>
          <p className="helper-text">
            Previously visited pages and cached assets remain available offline. Generating new
            flashcards or quizzes with Gemini AI, uploading new PDFs across devices, and Google
            Sign-In require an active internet connection.
          </p>
          <div className="actions-row">
            <PWAInstallButton />
          </div>
        </section>
      </div>
    </>
  );
};
