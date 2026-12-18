import type { QualifyingVerdict, QualifyingView } from '@domain/qualifying';
import { shortDate } from '@domain/raceStatus';
import { Term } from './Term';
import { plural } from '@domain/format';

const VERDICT: Record<QualifyingVerdict, { label: string; tone: string }> = {
  safe: { label: 'Qualified', tone: 'ok' },
  tight: { label: 'On the bubble', tone: 'warn' },
  overcommitted: { label: 'Over-committed', tone: 'alert' },
  no_history: { label: 'No lap times yet', tone: 'faint' },
};

/**
 * Is the short-term commitment realistic? The board's active sprint when there
 * is one, otherwise the number in race setup. Numbers come from domain/qualifying.
 */
export function QualifyingPanel({ qualifying, onOpenSetup }: {
  qualifying: QualifyingView | null;
  onOpenSetup: () => void;
}) {
  if (!qualifying) {
    return (
      <section className="panel qualifying" aria-labelledby="qualifying-title">
        <div className="panel-head"><h2 id="qualifying-title" className="panel-title"><Term id="qualifying" /></h2></div>
        <div className="qualifying-empty">
          <span className="forecast-empty-title tone-faint">No commitment to check</span>
          <span>No active sprint on the board. Set a commitment in race setup to check it against real throughput.</span>
          <button type="button" className="ghost-btn small" onClick={onOpenSetup} aria-haspopup="dialog">
            Set commitment
          </button>
        </div>
      </section>
    );
  }

  const q = qualifying;
  const finished = q.committed === 0;
  const v = finished ? { label: 'All done', tone: 'ok' } : VERDICT[q.verdict];
  const pct = Math.round(q.probability * 100);
  const showOdds = !finished && q.verdict !== 'no_history';
  const daysLeft = `${q.days} ${q.days === 1 ? 'day' : 'days'} left`;

  return (
    <section className="panel qualifying" aria-labelledby="qualifying-title">
      <div className="panel-head">
        <h2 id="qualifying-title" className="panel-title"><Term id="qualifying" /></h2>
        <span className="panel-meta">{q.label} · {daysLeft}</span>
        <span className="tag tag-accent qualifying-source" title={q.source === 'sprint' ? 'Read from the active sprint on the board' : 'Set in race setup'}>
          {q.source === 'sprint' ? 'Board sprint' : 'Race setup'}
        </span>
      </div>

      <div className="qualifying-head">
        {showOdds && (
          <span className={`qualifying-pct mono tone-${v.tone}`}>{pct}<span className="qualifying-pct-unit">%</span></span>
        )}
        <span className="qualifying-verdict">
          <span className={`tag tag-${v.tone}`}>{v.label}</span>
          {showOdds && <span className="qualifying-odds-label">chance to finish {plural(q.committed, 'item')} {q.source === 'sprint' ? 'this sprint' : `in ${plural(q.days, 'day')}`}</span>}
        </span>
      </div>

      {showOdds ? <CommitmentBar q={q} /> : (
        <dl className="qualifying-stats">
          <div><dt>To finish</dt><dd>{q.committed}</dd></div>
          <div><dt>{q.days === 1 ? 'Day left' : 'Days left'}</dt><dd className={q.days === 0 && !finished ? 'tone-alert' : ''}>{q.days}</dd></div>
        </dl>
      )}

      <div className="qualifying-note">
        <p className="qualifying-summary">{q.summary}</p>
        {q.sprintTotal !== undefined && (
          <p className="qualifying-meta mono">{q.sprintDone}/{q.sprintTotal} done · ends {shortDate(q.endDate, q.endDate)}</p>
        )}
      </div>
    </section>
  );
}

/**
 * The commitment on a 0..committed scale in three zones: green up to the safe
 * (85%) number, amber up to the likely (50%) number, red beyond. Each zone edge
 * is labelled with its count, so the colour is never the only cue.
 */
/** Share of the bar two edge labels need between them to sit on one line. */
const LABEL_GAP = 0.3;

function CommitmentBar({ q }: { q: QualifyingView }) {
  const max = Math.max(q.committed, q.likelyItems, q.confidentItems, 1);
  const at = (n: number) => `${(Math.min(n, max) / max) * 100}%`;
  const safe = Math.min(q.confidentItems, q.committed);
  const likely = Math.min(Math.max(q.likelyItems, safe), q.committed);
  const label = `Committed ${q.committed}. Safe ${q.confidentItems}, likely ${q.likelyItems}.`;
  // Both labels end at their mark, so close marks would print on top of each other:
  // then the likely label drops to a second line.
  const stacked = q.likelyItems !== q.confidentItems
    && Math.abs(Math.min(q.likelyItems, max) - Math.min(q.confidentItems, max)) / max < LABEL_GAP;
  return (
    <div className="commit" role="img" aria-label={label}>
      <div className="commit-scale mono" aria-hidden="true">
        <span>0</span>
        <span className="commit-scale-mark" style={{ left: at(q.committed) }}>Committed {q.committed}</span>
      </div>
      <div className="commit-bar" aria-hidden="true">
        <span className="commit-zone zone-ok" style={{ left: 0, width: at(safe) }} />
        {likely > safe && <span className="commit-zone zone-warn" style={{ left: at(safe), width: `calc(${at(likely)} - ${at(safe)})` }} />}
        {q.committed > likely && <span className="commit-zone zone-alert" style={{ left: at(likely), width: `calc(${at(q.committed)} - ${at(likely)})` }} />}
        <span className="commit-end" style={{ left: at(q.committed) }} />
      </div>
      <div className={`commit-labels mono${stacked ? ' stacked' : ''}`} aria-hidden="true">
        <span className="tone-ok" style={{ left: at(q.confidentItems) }}>Safe {q.confidentItems}</span>
        {q.likelyItems !== q.confidentItems && <span className="tone-warn" style={{ left: at(q.likelyItems) }}>Likely {q.likelyItems}</span>}
      </div>
    </div>
  );
}
