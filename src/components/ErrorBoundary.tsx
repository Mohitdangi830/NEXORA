import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let readable = error.message || 'An unexpected application error occurred.';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed?.error) {
        readable = `${parsed.operationType?.toUpperCase() || 'DB'} on ${parsed.path || 'workspace'}: ${parsed.error}`;
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error) {
    console.error('NEXORA ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F6F7F9] dark:bg-[#0B0D11] p-6">
          <div className="max-w-lg w-full border border-neutral-200 dark:border-[#232836] bg-white dark:bg-[#12151C] rounded-lg p-8">
            <div className="flex items-center gap-3 text-red-600 dark:text-red-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h2 className="text-lg font-semibold">Workspace error intercepted</h2>
            </div>
            <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed break-words">
              {this.state.message}
            </p>
            <div className="mt-6 flex items-center gap-3">
              <button
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-md text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] transition-colors cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                Retry view
              </button>
              <button
                onClick={() => window.location.reload()}
                className="px-4 py-2 text-sm font-medium rounded-md border border-neutral-300 dark:border-[#2B3140] text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-[#1A1F2B] transition-colors cursor-pointer"
              >
                Reload NEXORA
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
