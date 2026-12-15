'use client';

import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

interface State {
  hasError: boolean;
  message: string;
}

export class FirebaseErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let message = error.message || 'An unexpected workspace error occurred.';
    try {
      const parsed = JSON.parse(message) as { error?: string; path?: string };
      if (parsed.error) {
        message = parsed.path
          ? `Firestore permission/sync error on "${parsed.path}": ${parsed.error}`
          : parsed.error;
      }
    } catch {
      // keep raw message
    }
    return { hasError: true, message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-6 max-w-xl mx-auto">
          <Card className="border-red-200 bg-red-50/70">
            <CardContent className="p-6 space-y-3">
              <div className="flex items-center gap-2.5 text-red-800">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h2 className="text-sm font-semibold">Workspace Sync Error</h2>
              </div>
              <p className="text-xs text-red-700 leading-relaxed">{this.state.message}</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  this.setState({ hasError: false, message: '' });
                  window.location.reload();
                }}
              >
                Reload Workspace
              </Button>
            </CardContent>
          </Card>
        </div>
      );
    }

    return this.props.children;
  }
}
