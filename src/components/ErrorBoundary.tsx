import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from './ui/Button';
import { Card } from './ui/Card';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected application error occurred.',
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('Uncaught application error:', error, errorInfo);
  }

  private handleReload = (): void => {
    window.location.assign('/');
  };

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <Card as="div" padding="lg" className="max-w-md w-full">
            <div className="w-11 h-11 rounded-lg bg-red-50 border border-red-100 flex items-center justify-center text-red-600 mb-5">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </div>
            <h1 className="text-xl font-semibold text-slate-900 mb-2">
              Something went wrong
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed mb-6">
              Something unexpected happened. Reload the page to continue.
            </p>
            <Button variant="primary" onClick={this.handleReload}>
              <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Reload page</span>
            </Button>
          </Card>
        </div>
      );
    }

    return this.props.children;
  }
}
