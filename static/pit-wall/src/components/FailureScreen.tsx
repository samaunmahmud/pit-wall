import { useEffect, useRef } from 'react';
import { FAILURE_COPY } from '@domain/failure';
import type { PitWallError } from '../api';

/** Full-screen state when the race can't load at all (no access, Jira down, ...). */
export function FailureScreen({ error, retrying, onRetry }: {
  error: PitWallError;
  retrying: boolean;
  onRetry: () => void;
}) {
  const copy = FAILURE_COPY[error.code];
  const heading = useRef<HTMLHeadingElement>(null);

  // Move focus here so screen readers announce the failure instead of silence.
  useEffect(() => heading.current?.focus(), []);

  return (
    <div className="splash">
      <section className="panel state-card state-alert" role="alert" aria-labelledby="failure-title">
        <span className="state-flag" aria-hidden>■</span>
        <h1 id="failure-title" className="state-title" tabIndex={-1} ref={heading}>{copy.title}</h1>
        <p className="state-detail">{copy.hint}</p>
        <details className="state-tech">
          <summary>TECHNICAL DETAIL</summary>
          <code>{error.code} · {error.message}</code>
        </details>
        {copy.retry && (
          <div className="strategy-actions">
            <button type="button" className="primary-btn" onClick={onRetry} disabled={retrying}>
              {retrying ? 'RECONNECTING…' : 'RETRY'}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
