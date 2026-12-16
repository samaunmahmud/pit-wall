import { Component, useEffect, type ErrorInfo, type ReactNode } from 'react';

/**
 * A broken panel shows a calm inline message and a retry, never a white screen.
 * Error boundaries must be class components in React: only classes get
 * componentDidCatch.
 */
export class PanelBoundary extends Component<{ name: string; children: ReactNode; className?: string }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`Panel "${this.props.name}" failed`, error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section className={`panel panel-failed ${this.props.className ?? ''}`} role="status">
        <span className="micro">{this.props.name}</span>
        <p className="panel-failed-text">This panel hit a problem. The rest of the wall still works.</p>
        <button type="button" className="ghost-btn small" onClick={() => this.setState({ failed: false })}>Try again</button>
      </section>
    );
  }
}

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'ok' | 'warn' | 'accent';
  action?: { label: string; run: () => void };
}

/** One message at a time, bottom right, read out politely. Clears itself after a few seconds. */
export function Toast({ toast, onDone }: { toast: ToastMessage | null; onDone: () => void }) {
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(onDone, toast.action ? 9000 : 5000);
    return () => clearTimeout(t);
  }, [toast, onDone]);
  return (
    <div className="toast-zone" aria-live="polite" role="status">
      {toast && (
        <div key={toast.id} className={`toast tone-border-${toast.tone}`}>
          <span className="toast-text">{toast.text}</span>
          {toast.action && (
            <button
              type="button"
              className="ghost-btn small"
              onClick={() => {
                toast.action!.run();
                onDone();
              }}
            >
              {toast.action.label}
            </button>
          )}
          <button type="button" className="toast-close" onClick={onDone} aria-label="Dismiss">×</button>
        </div>
      )}
    </div>
  );
}

/** Always visible in demo mode: whose data this is, and the way out. */
export function DemoBanner({ onExit, busy }: { onExit: () => void; busy: boolean }) {
  return (
    <div className="demo-banner" role="note">
      <span className="tag tag-warn">Demo data</span>
      <span className="demo-banner-text">A built-in example release, so you can try every feature. Nothing here changes your Jira.</span>
      <button type="button" className="ghost-btn small" onClick={onExit} disabled={busy}>
        {busy ? 'Leaving…' : 'Exit demo'}
      </button>
    </div>
  );
}
