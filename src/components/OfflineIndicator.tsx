import React from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) {
    return null;
  }

  return (
    <div className="offline-banner" role="status" aria-live="polite">
      Offline mode — cached study decks remain viewable; AI generation and Google Sign-In require a connection.
    </div>
  );
};
