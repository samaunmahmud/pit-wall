import type { QualifyingVerdict, QualifyingView } from '@domain/qualifying';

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
        <div className="panel-head"><h2 id="qualifying-title" className="panel-title">Qualifying</h2></div>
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

  return (
    <section className="panel qualifying" aria-labelledby="qualifying-title">
      <div className="panel-head">
        <h2 id="qualifying-title" className="panel-title">Qualifying</h2>
        <span className="panel-meta">{q.label}</span>
        <span className="source-tag" title={q.source === 'sprint' ? 'Read from the active sprint on the board' : 'Set in race setup'}>
          {q.source === 'sprint' ? 'Board sprint' : 'Race setup'}
        </span>
      </div>

      <div className="qualifying-head">
        <strong className={`qualifying-verdict tone-${v.tone}`}>{v.label}</strong>
        {showOdds && (
          <span className="qualifying-odds">
            <span className={`mono tone-${v.tone}`}>{pct}%</span>
            <span className="qualifying-odds-label">chance to finish</span>
          </span>
        )}
      </div>

      {showOdds && <CommitmentBar q={q} tone={v.tone} />}

      <dl className="qualifying-stats">
        <div><dt>To finish</dt><dd>{q.committed}</dd></div>
        <div><dt>Safe</dt><dd>{q.verdict === 'no_history' ? '—' : q.confidentItems}</dd></div>
        <div><dt>Likely</dt><dd>{q.verdict === 'no_history' ? '—' : q.likelyItems}</dd></div>
        <div><dt>{q.days === 1 ? 'Day left' : 'Days left'}</dt><dd className={q.days === 0 && !finished ? 'tone-alert' : ''}>{q.days}</dd></div>
      </dl>
      {q.sprintTotal !== undefined && (
        <p className="qualifying-meta mono">
          {q.sprintDone}/{q.sprintTotal} done · ends {q.endDate}
        </p>
      )}
      <p className="qualifying-summary">{q.summary}</p>
    </section>
  );
}

/**
 * The commitment as a bar, with ticks for the safe (85%) and likely (50%)
 * numbers. Past the safe tick the bar turns the verdict's colour.
 */
function CommitmentBar({ q, tone }: { q: QualifyingView; tone: string }) {
  const max = Math.max(q.committed, q.likelyItems, q.confidentItems, 1) * 1.15;
  const share = (n: number) => Math.min(100, (n / max) * 100);
  const at = (n: number) => `${share(n)}%`;
  // Labels near either end anchor inwards so they never spill out of the panel.
  const anchor = (n: number) => (share(n) < 8 ? ' tick-start' : share(n) > 92 ? ' tick-end' : '');
  const safeShare = Math.min(q.committed, q.confidentItems);
  return (
    <div className="commit-bar" aria-hidden>
      <span className="commit-fill commit-fill-safe" style={{ width: at(safeShare) }} />
      {q.committed > safeShare && (
        <span className={`commit-fill commit-fill-${tone}`} style={{ left: at(safeShare), width: `calc(${at(q.committed)} - ${at(safeShare)})` }} />
      )}
      <span className={`commit-tick${anchor(q.confidentItems)}`} style={{ left: at(q.confidentItems) }} data-label="Safe" />
      <span className={`commit-tick commit-tick-likely${anchor(q.likelyItems)}`} style={{ left: at(q.likelyItems) }} data-label="Likely" />
    </div>
  );
}
