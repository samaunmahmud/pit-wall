import type { RaceNotice } from '@domain/types';

const LABEL: Record<RaceNotice['severity'], string> = { blocking: 'Red flag', warning: 'Yellow flag', info: 'Note' };

/** Caveats shown above the grid: the race still renders, but read it with these in mind. */
export function NoticeStrip({ notices }: { notices: RaceNotice[] }) {
  if (notices.length === 0) return null;
  return (
    <ul className="notice-strip" aria-label="Race notices">
      {notices.map((n) => (
        <li key={n.code} className={`notice notice-${n.severity}`}>
          <span className="notice-flag">{LABEL[n.severity]}</span>
          <strong className="notice-title">{n.title}</strong>
          <span className="notice-detail">{n.detail}</span>
        </li>
      ))}
    </ul>
  );
}

/** Replaces the grid when there's nothing to put on track (no epics, or no work under them). */
export function EmptyGrid({ notice, onOpenSetup, onRefresh, refreshing }: {
  notice: RaceNotice;
  onOpenSetup: () => void;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  return (
    <main className="empty-grid">
      <section className="panel state-card" aria-labelledby="empty-title">
        <div className="grid-slots" aria-hidden>
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className="grid-slot">P{i + 1}</span>
          ))}
        </div>
        <h1 id="empty-title" className="state-title">{notice.title}</h1>
        <p className="state-detail">{notice.detail}</p>
        <div className="strategy-actions">
          <button type="button" className="primary-btn" onClick={onRefresh} disabled={refreshing}>
            {refreshing ? 'Checking…' : 'Check again'}
          </button>
          <button type="button" className="ghost-btn" onClick={onOpenSetup} aria-haspopup="dialog">Race setup</button>
        </div>
      </section>
    </main>
  );
}
