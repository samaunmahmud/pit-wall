import { useEffect, useState } from 'react';
import type { RaceState } from '@domain/types';

export function TopBar({ race, reliable, onOpenSetup, onOpenDebrief }: {
  race: RaceState;
  /** False when there's no history to forecast from: show dashes, not a fake 0%. */
  reliable: boolean;
  onOpenSetup: () => void;
  onOpenDebrief: () => void;
}) {
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const pct = Math.round((race.forecast.onTimeProbability ?? 0) * 100);
  const tone = !reliable ? undefined : pct >= 80 ? 'ok' : pct >= 50 ? 'warn' : 'alert';

  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark" aria-hidden>▮▮</span>
        <span className="brand-name">PIT WALL</span>
        <span className="brand-sub">{race.projectKey} · RELEASE STRATEGY</span>
      </div>
      <div className="topbar-stats">
        <Stat label="TARGET" value={race.forecast.targetDate ?? '—'} />
        <Stat label="P85 FINISH" value={reliable ? race.forecast.p85Date : '—'} />
        <Stat label="ON-TIME" value={reliable ? `${pct}%` : '—'} tone={tone} />
        <Stat label="SESSION" value={clock.toLocaleTimeString('en-GB')} />
        <button type="button" className="ghost-btn" onClick={onOpenDebrief} aria-haspopup="dialog">
          DEBRIEF
        </button>
        <button type="button" className="ghost-btn" onClick={onOpenSetup} aria-haspopup="dialog">
          RACE SETUP
        </button>
        <span className={`badge ${race.source === 'live' ? 'badge-live' : 'badge-mock'}`}>
          {race.source === 'live' ? '● LIVE' : '◌ MOCK'}
        </span>
      </div>
    </header>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className={`stat-value ${tone ? `tone-${tone}` : ''}`}>{value}</span>
    </div>
  );
}
