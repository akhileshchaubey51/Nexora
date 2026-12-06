import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from './Button';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected rendering error occurred.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-[60vh] flex-col items-center justify-center p-6 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger-soft)] text-[var(--danger)]">
            <AlertTriangle className="h-7 w-7" />
          </div>
          <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
            Something went wrong in this view
          </h2>
          <p className="mt-2 max-w-md text-sm text-[var(--text-secondary)]">{this.state.message}</p>
          <Button
            className="mt-5"
            leftIcon={<RefreshCw className="h-4 w-4" />}
            onClick={() => this.setState({ hasError: false, message: '' })}
          >
            Recover View
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}
