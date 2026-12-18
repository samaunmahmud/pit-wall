import type { RaceNotice } from '@domain/types';
import { Term } from './Term';

const LABEL: Record<RaceNotice['severity'], string> = { blocking: 'Red flag', warning: 'Yellow flag', info: 'Note' };

/** Caveats shown above the grid: the race still renders, but read it with these in mind. */
export function NoticeStrip({ notices }: { notices: RaceNotice[] }) {
  if (notices.length === 0) return null;
  return (
    <ul className="notice-strip" aria-label="Race notices">
      {notices.map((n) => (
        <li key={n.code} className={`notice notice-${n.severity}`}>
          <span className="notice-flag">{n.severity === 'info' ? LABEL.info : <Term id="flags">{LABEL[n.severity]}</Term>}</span>
          <strong className="notice-title">{n.title}</strong>
          <span className="notice-detail">{n.detail}</span>
        </li>
      ))}
    </ul>
  );
}

/** Replaces the grid when there's nothing to put on track (no epics, or no work under them). */
export function EmptyGrid({ notice, onOpenSetup, onRefresh, refreshing, onLoadDemo, demoBusy }: {
  notice: RaceNotice;
  onOpenSetup: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  onLoadDemo: () => void;
  demoBusy: boolean;
}) {
  return (
    <main className="empty-grid">
      <section className="panel state-card empty-card" aria-labelledby="empty-title">
        <div className="grid-slots" aria-hidden>
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className="grid-slot">P{i + 1}</span>
          ))}
        </div>
        <p className="empty-pitch">
          Pit Wall tells you, in ten seconds, whether your release will land on time, why not, and what to change.
        </p>
        <h1 id="empty-title" className="state-title">{notice.title}</h1>
        <p className="state-detail">{notice.detail}</p>
        <div className="strategy-actions">
          <button type="button" className="primary-btn" onClick={onLoadDemo} disabled={demoBusy}>
            {demoBusy ? 'Loading demo…' : 'Load demo race'}
          </button>
          <button type="button" className="ghost-btn" onClick={onRefresh} disabled={refreshing}>
            {refreshing ? 'Checking…' : 'Check again'}
          </button>
        </div>
        <SetupGuide onOpenSetup={onOpenSetup} />
      </section>
    </main>
  );
}

/** "How to set up a real race": what Pit Wall reads from a Jira project, in four steps. */
export function SetupGuide({ onOpenSetup }: { onOpenSetup: () => void }) {
  return (
    <details className="setup-guide">
      <summary>How to set up a real race</summary>
      <ol>
        <li><b>Epics are cars.</b> Create one epic per big piece of the release.</li>
        <li><b>Work goes under epics.</b> Give stories, tasks and bugs an epic as their parent.</li>
        <li><b>Finished work is the history.</b> The forecast learns your pace from issues moved to Done; it unlocks after about three active weeks.</li>
        <li>
          <b>Set the finish line.</b> Pick the target date in{' '}
          <button type="button" className="link-btn" onClick={onOpenSetup} aria-haspopup="dialog">race setup</button>.
        </li>
      </ol>
    </details>
  );
}
