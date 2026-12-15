import React, { useEffect, useRef, useState } from 'react';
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
  const { user, logout, authLoading } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const headerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [currentRoute, user]);

  useEffect(() => {
    if (!mobileMenuOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setMobileMenuOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [mobileMenuOpen]);

  const isNavItemActive = (itemRoute: AppRoute): boolean =>
    currentRoute === itemRoute ||
    (itemRoute === '/library' && currentRoute === '/document') ||
    (itemRoute === '/quiz' && currentRoute === '/results') ||
    (itemRoute === '/dashboard' &&
      (currentRoute === '/deck' || currentRoute === '/flashcards'));

  return (
    <div className={`page-stage page-theme--${theme}`}>
      <main className={`main shell-${theme}${narrow ? ' main--narrow' : ''}`}>
        {user ? (
          <div className="top-bar-shell" ref={headerRef}>
            <header className="top-bar">
              <a
                href="/dashboard"
                className="brand-row brand-link"
                onClick={(e) => {
                  e.preventDefault();
                  setMobileMenuOpen(false);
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
                  const isActive = isNavItemActive(item.route);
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
                  className="mobile-menu-btn"
                  aria-expanded={mobileMenuOpen}
                  aria-controls="mobile-nav-drawer"
                  aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                  onClick={() => setMobileMenuOpen((prev) => !prev)}
                >
                  <Icon name={mobileMenuOpen ? 'close' : 'menu'} />
                </button>
                <button
                  type="button"
                  className="btn-signout-subtle"
                  disabled={authLoading}
                  onClick={() => void logout()}
                  title={`Sign out (${user.email || 'Google account'})`}
                >
                  <Icon name="logout" />
                  <span>Sign Out</span>
                </button>
              </div>
            </header>

            <nav
              id="mobile-nav-drawer"
              className={`mobile-nav-drawer${mobileMenuOpen ? ' is-open' : ''}`}
              aria-label="Mobile navigation"
              aria-hidden={!mobileMenuOpen}
            >
              <div className="mobile-nav-inner">
                {NAV_ITEMS.map((item) => {
                  const isActive = isNavItemActive(item.route);
                  return (
                    <a
                      key={item.route}
                      href={item.route}
                      tabIndex={mobileMenuOpen ? 0 : -1}
                      className={`mobile-nav-link${isActive ? ' is-active' : ''}`}
                      onClick={(e) => {
                        e.preventDefault();
                        setMobileMenuOpen(false);
                        onNavigate(item.route);
                      }}
                    >
                      {item.label}
                    </a>
                  );
                })}
              </div>
            </nav>
          </div>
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
