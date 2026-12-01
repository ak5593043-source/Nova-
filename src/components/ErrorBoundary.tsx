import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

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
    let displayMsg = error?.message || 'Something went wrong.';
    try {
      const parsed = JSON.parse(displayMsg);
      if (parsed && typeof parsed.error === 'string') {
        displayMsg = `Cloud sync permission error: ${parsed.error}`;
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, message: displayMsg };
  }

  componentDidCatch(error: Error) {
    console.error('NOVA ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen w-full items-center justify-center bg-[#FAFAF9] dark:bg-[#0D0F12] p-6 text-[#18181B] dark:text-[#F4F4F5]">
          <div className="max-w-md w-full rounded-3xl border border-[#E7E5E4] dark:border-[#252A32] bg-white dark:bg-[#15191E] p-6 text-center shadow-xl">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h2 className="text-lg font-semibold">NOVA encountered an issue</h2>
            <p className="mt-1.5 text-xs text-[#71717A] dark:text-[#9CA3AF] break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="mt-5 inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold cursor-pointer transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--nova-accent)',
                color: 'var(--nova-accent-on-solid)',
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reload NOVA</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
