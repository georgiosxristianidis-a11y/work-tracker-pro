import React, { Component, ErrorInfo, FC, ReactNode } from 'react';
import { WifiOff, RefreshCw } from 'lucide-react';

type LazyTarget = Parameters<typeof React.lazy>[0] extends () => Promise<{ default: infer C }> ? C : never;
const failedLazyResetters = new Set<() => void>();

export function lazyWithRetry<T extends LazyTarget>(
  factory: () => Promise<{ default: T }>
): FC<React.ComponentProps<T>> {
  let LazyComp = React.lazy(factory);
  let failed = false;
  const load = (): Promise<{ default: T }> =>
    factory().catch((err: unknown) => { failed = true; throw err; });
  LazyComp = React.lazy(load);
  failedLazyResetters.add(() => { if (failed) { failed = false; LazyComp = React.lazy(load); } });
  return (props: React.ComponentProps<T>) => React.createElement(LazyComp, props);
}

interface OfflineFallbackBoundaryProps {
  children: ReactNode; title?: string; description?: string; retryText?: string; onBack?: () => void; backText?: string;
}
interface State { hasError: boolean }

export class OfflineFallbackBoundary extends Component<OfflineFallbackBoundaryProps, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.warn('[OfflineFallback] Caught lazy chunk error:', error, errorInfo);
  }

  handleRetry = () => {
    failedLazyResetters.forEach((reset) => reset());
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center min-h-[340px] w-full max-w-sm mx-auto p-6 text-center bg-[var(--bg-1)] border border-[var(--b)] rounded-shell shadow-sm my-4 space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[var(--b)] text-[var(--t2)] flex items-center justify-center">
            <WifiOff size={26} strokeWidth={1.75} />
          </div>
          <div className="space-y-1.5 max-w-xs">
            <h3 className="text-base font-black text-[var(--t1)] uppercase tracking-wide">
              {this.props.title || 'Offline Content'}
            </h3>
            <p className="text-xs font-semibold text-[var(--t3)] leading-relaxed">
              {this.props.description || 'This section requires an initial internet connection to download offline assets.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={this.handleRetry} className="py-2.5 px-5 rounded-xl bg-[var(--t1)] text-[var(--bg)] text-xs font-black uppercase tracking-wider flex items-center gap-2 active:scale-95 transition-all shadow-sm">
              <RefreshCw size={14} /><span>{this.props.retryText || 'Try Again'}</span>
            </button>
            {this.props.onBack && (
              <button type="button" onClick={this.props.onBack} className="py-2.5 px-4 rounded-xl bg-transparent border border-[var(--b)] text-[var(--t2)] text-xs font-black uppercase tracking-wider active:scale-95 transition-all">
                {this.props.backText || 'Back'}
              </button>
            )}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
