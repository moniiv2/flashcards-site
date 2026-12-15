import React, { useCallback, useEffect, useState } from 'react';
import type { AppRoute } from './types.ts';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { ToastProvider } from './context/ToastContext.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { AppShell } from './components/AppShell.tsx';
import type { ShellTheme } from './components/AppShell.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { OnboardingPage } from './pages/OnboardingPage.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { LibraryPage } from './pages/LibraryPage.tsx';
import { DocumentPage } from './pages/DocumentPage.tsx';
import { AddCoursePage } from './pages/AddCoursePage.tsx';
import { DeckDetailPage } from './pages/DeckDetailPage.tsx';
import { FlashcardsPage } from './pages/FlashcardsPage.tsx';
import { QuizHubPage } from './pages/QuizHubPage.tsx';
import { ResultsPage } from './pages/ResultsPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { Icon } from './components/Icon.tsx';

interface RouteLocation {
  route: AppRoute;
  params: URLSearchParams;
}

const PUBLIC_ROUTES = new Set<AppRoute>(['/', '/auth']);

function parseBrowserLocation(): RouteLocation {
  const pathname = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);

  if (pathname === '/' || pathname === '/index.html') return { route: '/', params };
  if (pathname === '/auth') return { route: '/auth', params };
  if (pathname === '/dashboard' || pathname === '/home02.html') {
    return { route: '/dashboard', params };
  }
  if (pathname === '/library') return { route: '/library', params };
  if (pathname === '/document') return { route: '/document', params };
  if (pathname === '/add-course' || pathname === '/add-courses.html') {
    return { route: '/add-course', params };
  }
  if (pathname === '/deck' || pathname === '/learn-courses.html') {
    return { route: '/deck', params };
  }
  if (pathname === '/flashcards' || pathname === '/flash!.html') {
    return { route: '/flashcards', params };
  }
  if (pathname === '/quiz') return { route: '/quiz', params };
  if (pathname === '/results') return { route: '/results', params };
  if (pathname === '/settings') return { route: '/settings', params };

  return { route: '/', params };
}

function getShellTheme(route: AppRoute): ShellTheme {
  switch (route) {
    case '/':
    case '/auth':
      return 'welcome';
    case '/add-course':
    case '/library':
      return 'coral';
    case '/deck':
      return 'rose';
    case '/flashcards':
      return 'flash';
    default:
      return 'dashboard';
  }
}

const RouterView: React.FC = () => {
  const { user, authReady } = useAuth();
  const [loc, setLoc] = useState<RouteLocation>(() => parseBrowserLocation());

  const navigate = useCallback((route: AppRoute, params?: Record<string, string>) => {
    const search = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== '') search.set(k, v);
      });
    }
    const queryStr = search.toString();
    const targetUrl = queryStr ? `${route}?${queryStr}` : route;
    window.history.pushState({}, '', targetUrl);
    setLoc({ route, params: search });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setLoc(parseBrowserLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Route protection for private routes
  useEffect(() => {
    if (!authReady) return;
    const isPublic = PUBLIC_ROUTES.has(loc.route);
    if (!user && !isPublic) {
      navigate('/auth');
    } else if (user && isPublic) {
      navigate('/dashboard');
    }
  }, [authReady, user, loc.route, navigate]);

  const theme = getShellTheme(loc.route);
  const narrow = loc.route === '/auth';

  if (!authReady) {
    return (
      <AppShell currentRoute={loc.route} onNavigate={navigate} theme={theme} narrow>
        <div className="loading-card">
          <Icon name="rotate" className="spin" />
          <span>Checking your Google session...</span>
        </div>
      </AppShell>
    );
  }

  // Prevent flashing private content before redirect fires
  if (!user && !PUBLIC_ROUTES.has(loc.route)) {
    return (
      <AppShell currentRoute="/auth" onNavigate={navigate} theme="welcome" narrow>
        <AuthPage onNavigate={navigate} />
      </AppShell>
    );
  }

  const docId = loc.params.get('docId') || '';
  const deckId = loc.params.get('deckId') || '';
  const rawCardIdx = loc.params.get('cardIndex');
  const cardIndex = rawCardIdx !== null && rawCardIdx !== '' ? Number(rawCardIdx) : undefined;
  const quizId = loc.params.get('quizId') || undefined;
  const attemptId = loc.params.get('attemptId') || '';

  return (
    <AppShell currentRoute={loc.route} onNavigate={navigate} theme={theme} narrow={narrow}>
      {loc.route === '/' && <OnboardingPage onNavigate={navigate} />}
      {loc.route === '/auth' && <AuthPage onNavigate={navigate} />}
      {loc.route === '/dashboard' && <DashboardPage onNavigate={navigate} />}
      {loc.route === '/library' && <LibraryPage onNavigate={navigate} />}
      {loc.route === '/document' && <DocumentPage docId={docId} onNavigate={navigate} />}
      {loc.route === '/add-course' && <AddCoursePage onNavigate={navigate} />}
      {loc.route === '/deck' && <DeckDetailPage deckId={deckId} onNavigate={navigate} />}
      {loc.route === '/flashcards' && (
        <FlashcardsPage
          deckId={deckId}
          initialCardIndex={cardIndex}
          onNavigate={navigate}
        />
      )}
      {loc.route === '/quiz' && <QuizHubPage quizId={quizId} onNavigate={navigate} />}
      {loc.route === '/results' && <ResultsPage attemptId={attemptId} onNavigate={navigate} />}
      {loc.route === '/settings' && <SettingsPage onNavigate={navigate} />}
    </AppShell>
  );
};

export const App: React.FC = () => {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <RouterView />
          <OfflineIndicator />
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
};

export default App;
