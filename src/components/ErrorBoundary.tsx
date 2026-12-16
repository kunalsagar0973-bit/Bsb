import React from 'react';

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

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message = error instanceof Error ? error.message : 'An unexpected rendering error occurred.';
    return { hasError: true, message };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('VARKYRO UI error boundary caught:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#050505] text-[#FAFAFA] flex items-center justify-center px-6">
          <div className="max-w-md w-full p-6 bg-[#0B0B0C] border border-[#242429] rounded-lg space-y-4 text-center">
            <div className="font-mono text-xs text-red-400">Render Error</div>
            <h1 className="font-display text-xl font-semibold text-white">
              Something went wrong displaying this page
            </h1>
            <p className="text-xs text-[#A1A1AA] break-words leading-relaxed">
              {this.state.message}
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 text-xs font-semibold bg-white text-[#050505] rounded-md hover:bg-[#E4E4E7] cursor-pointer"
              >
                Reload page
              </button>
              <a
                href="/"
                className="px-4 py-2 text-xs text-[#D4D4D8] border border-[#2A2A30] hover:border-[#3F3F46] rounded-md"
              >
                Back to Home
              </a>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
