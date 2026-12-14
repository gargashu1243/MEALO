'use client';

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected interface error occurred.',
    };
  }

  override componentDidCatch(_error: Error, _errorInfo: React.ErrorInfo): void {
    // Handled by fallback UI without exposing internals in production UI
  }

  handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="flex min-h-[60vh] items-center justify-center px-4 py-12"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-6 text-center mealo-card-shadow">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EF4444]/12 text-[#B91C1C] dark:text-[#F87171]">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h2 className="mt-4 font-heading text-xl font-bold text-[var(--mealo-charcoal)]">
              Something went wrong
            </h2>
            <p className="mt-2 text-sm text-[var(--mealo-muted)]">
              {this.state.message}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <Button type="button" onClick={this.handleReset}>
                <RotateCcw className="h-4 w-4" />
                <span>Try Again</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => window.location.reload()}
              >
                Reload Page
              </Button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
