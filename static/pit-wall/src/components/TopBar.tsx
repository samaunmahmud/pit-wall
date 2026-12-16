import { useEffect, useState } from 'react';
import type { RaceState } from '@domain/types';

/** Brand, session clock and the two dialogs. The race numbers live in the hero strip below. */
export function TopBar({ race, onOpenSetup, onOpenDebrief, onOpenKeys, onLoadDemo }: {
  race: RaceState;
  onOpenSetup: () => void;
  onOpenDebrief: () => void;
  onOpenKeys?: () => void;
  /** Offered on live data, so anyone can try the full experience on the demo race. */
  onLoadDemo?: () => void;
}) {
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const live = race.source === 'live';
  const demo = race.source === 'demo';
  return (
    <header className="topbar">
      <div className="brand">
        <BrandMark />
        <span className="brand-name">Pit Wall</span>
        <span className="brand-sub"><span className="brand-project">{race.projectKey}</span> Release strategy</span>
      </div>
      <div className="topbar-actions">
        <span className="session" title="Session clock">
          <span className="micro">Session</span>
          <span className="mono">{clock.toLocaleTimeString('en-GB')}</span>
        </span>
        {live && onLoadDemo && (
          <button type="button" className="ghost-btn" onClick={onLoadDemo} title="Try every feature on a built-in example release">Demo race</button>
        )}
        <button type="button" className="ghost-btn" onClick={onOpenDebrief} aria-haspopup="dialog">Debrief</button>
        {!demo && <button type="button" className="ghost-btn" onClick={onOpenSetup} aria-haspopup="dialog">Race setup</button>}
        {onOpenKeys && (
          <button type="button" className="ghost-btn keys-btn" onClick={onOpenKeys} aria-haspopup="dialog" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)">?</button>
        )}
        <span className={`badge ${live ? 'badge-live' : 'badge-mock'}`}>
          <span className="badge-dot" aria-hidden="true" />
          {live ? 'Live' : demo ? 'Demo' : 'Mock data'}
        </span>
      </div>
    </header>
  );
}

/** A generic chevron-and-bar mark: no real team or series branding. */
export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 5h9l5 7-5 7H3l5-7z" className="brand-mark-a" />
      <path d="M13 5h4l5 7-5 7h-4l5-7z" className="brand-mark-b" />
    </svg>
  );
}
