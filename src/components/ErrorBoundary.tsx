import React from 'react';
import { Icon } from './Icon.tsx';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: ''
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let displayMsg = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string };
      if (parsed && typeof parsed.error === 'string') {
        displayMsg = `Data sync error (${parsed.operationType || 'operation'}): ${parsed.error}`;
      }
    } catch {
      // Plain error message
    }
    return {
      hasError: true,
      errorMessage: displayMsg
    };
  }

  override render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="main main--narrow shell-dashboard">
          <div className="empty-state">
            <Icon name="face-frown" />
            <h2>Something went wrong</h2>
            <p>{this.state.errorMessage}</p>
            <button
              type="button"
              className="btn"
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '' });
                window.location.assign('/dashboard');
              }}
            >
              <Icon name="rotate" />
              <span>Reload FlashLearn!</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
