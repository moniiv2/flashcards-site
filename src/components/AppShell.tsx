import React from 'react';
import type { AppRoute } from '../types.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { Icon } from './Icon.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';

export type ShellTheme = 'welcome' | 'dashboard' | 'coral' | 'rose' | 'flash';

export interface AppShellProps {
  currentRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  theme: ShellTheme;
  narrow?: boolean;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ route: AppRoute; label: string }> = [
  { route: '/dashboard', label: 'Dashboard' },
  { route: '/library', label: 'PDF Library' },
  { route: '/add-course', label: 'New Deck' },
  { route: '/quiz', label: 'Quizzes' },
  { route: '/settings', label: 'Settings' }
];

export const AppShell: React.FC<AppShellProps> = ({
  currentRoute,
  onNavigate,
  theme,
  narrow = false,
  children
}) => {
  const { user, logout } = useAuth();

  return (
    <div className={`page-stage page-theme--${theme}`}>
      <main className={`main shell-${theme}${narrow ? ' main--narrow' : ''}`}>
        {user ? (
          <header className="top-bar">
            <a
              href="/dashboard"
              className="brand-row brand-link"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/dashboard');
              }}
            >
              <img
                src="/flash-images/site-logo.jpg"
                alt="FlashLearn logo"
                className="brand-logo"
              />
              <span className="brand-wordmark">FlashLearn!</span>
            </a>

            <nav className="top-nav" aria-label="Main navigation">
              {NAV_ITEMS.map((item) => {
                const isActive =
                  currentRoute === item.route ||
                  (item.route === '/library' && currentRoute === '/document') ||
                  (item.route === '/quiz' && currentRoute === '/results') ||
                  (item.route === '/dashboard' &&
                    (currentRoute === '/deck' || currentRoute === '/flashcards'));
                return (
                  <a
                    key={item.route}
                    href={item.route}
                    className={`nav-link${isActive ? ' is-active' : ''}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(item.route);
                    }}
                  >
                    {item.label}
                  </a>
                );
              })}
            </nav>

            <div className="top-actions">
              <PWAInstallButton compact />
              <button
                type="button"
                className="nav-pill"
                onClick={() => void logout()}
                title={`Sign out (${user.email || 'Google account'})`}
              >
                <Icon name="logout" />
                <span>Sign Out</span>
              </button>
            </div>
          </header>
        ) : (
          <header className="top-bar top-bar--guest">
            <a
              href="/"
              className="brand-row brand-link"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/');
              }}
            >
              <img
                src="/flash-images/site-logo.jpg"
                alt="FlashLearn logo"
                className="brand-logo"
              />
              <span className="brand-wordmark">FlashLearn!</span>
            </a>
            <div className="top-actions">
              <PWAInstallButton compact />
              {currentRoute !== '/auth' && (
                <button
                  type="button"
                  className="btn btn-compact"
                  onClick={() => onNavigate('/auth')}
                >
                  <Icon name="google" />
                  <span>Sign In</span>
                </button>
              )}
            </div>
          </header>
        )}

        <div className="body-area">{children}</div>
      </main>
    </div>
  );
};
