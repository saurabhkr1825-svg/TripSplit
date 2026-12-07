import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from './Button';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage:
        error?.message || 'An unexpected error occurred while rendering TripSplit.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[TripSplit ErrorBoundary]', error, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
        <div
          role="alert"
          className="w-full max-w-md rounded-2xl border border-[#FFE4E6] bg-white p-6 sm:p-8 shadow-sm text-center space-y-4"
        >
          <div className="h-12 w-12 rounded-xl bg-[#FFF1F2] text-[#E11D48] flex items-center justify-center mx-auto">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-extrabold text-[#0F172A]">
              Something went wrong
            </h1>
            <p className="text-xs text-[#64748B] leading-relaxed">
              {this.state.errorMessage}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <Button
              variant="secondary"
              fullWidth
              onClick={this.handleReset}
            >
              Try Again
            </Button>
            <Button
              variant="primary"
              fullWidth
              onClick={() => {
                if (typeof window !== 'undefined') {
                  window.location.reload();
                }
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reload App
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
