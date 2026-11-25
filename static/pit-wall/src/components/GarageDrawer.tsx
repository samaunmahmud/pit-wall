import { useMemo, useState } from 'react';
import { buildGarage } from '@domain/garage';
import type { CarTelemetry, CutGain, RadioCall } from '@domain/types';
import type { CarTrend } from '@domain/trends';
import { inForge, openInJira } from '../api';
import { CarAvatar } from './RaceCar';
import { TelemetryTrace } from './TimingTower';
import { useDialog } from './useDialog';

const TONE = { green: 'ok', amber: 'warn', red: 'alert' } as const;
const STATE_WORD = { green: 'On track', amber: 'Watch', red: 'Box' } as const;
const CALL_TONE = { box: 'alert', warning: 'warn', info: 'accent' } as const;
const CALL_WORD = { box: 'Box', warning: 'Watch', info: 'Radio' } as const;

/**
 * The garage: one epic opened up beside the wall. What colour it is and why,
 * where the tyre wear comes from, what to do, and a way into the work in Jira.
 */
export function GarageDrawer({ car, trend, gain, calls, elapsed, canSimulate, onSimulateCut, onClose }: {
  car: CarTelemetry;
  trend?: CarTrend;
  gain?: CutGain;
  /** Radio calls about this epic. */
  calls: RadioCall[];
  /** Share of the race gone, for "N items behind the plan line". */
  elapsed?: number;
  canSimulate: boolean;
  onSimulateCut: (epicKey: string) => void;
  onClose: () => void;
}) {
  const dialog = useDialog<HTMLElement>(onClose);
  const g = useMemo(() => buildGarage(car, gain, elapsed), [car, gain, elapsed]);
  const [linkError, setLinkError] = useState(false);
  const tyreMax = Math.max(car.tyreWear, ...g.tyre.map((p) => p.points), 1);
  const todo = Math.max(0, car.total - car.done - car.inProgress);

  const open = (path: string) => {
    setLinkError(false);
    openInJira(path).catch(() => setLinkError(true));
  };

  return (
    <div className="drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section ref={dialog} className={`panel drawer state-${car.state}`} role="dialog" aria-modal="true" aria-labelledby="garage-title">
        <div className="panel-title-row">
          <span className="micro">Garage</span>
          <button type="button" className="ghost-btn small" onClick={onClose} aria-label="Close garage">ESC</button>
        </div>
        <div className="garage-head">
          <CarAvatar state={car.state} size={48} />
          <h2 id="garage-title" className="garage-title">
            <span className="trace-key">{car.epicKey}</span> {car.name}
          </h2>
        </div>
        <p className="garage-summary">
          <span className={`tag tag-${TONE[car.state]}`}>{STATE_WORD[car.state]}</span>
          <span>{g.summary}</span>
        </p>

        <div className="garage-progress" role="img" aria-label={`${car.done} done, ${car.inProgress} in progress, ${todo} to do, of ${car.total}`}>
          <div className="garage-bar" aria-hidden="true">
            <span className="seg-done" style={{ flexGrow: car.done }} />
            <span className="seg-wip" style={{ flexGrow: car.inProgress }} />
            <span className="seg-todo" style={{ flexGrow: todo }} />
          </div>
          <div className="garage-legend" aria-hidden="true">
            <span><i className="seg-done" />{car.done} done</span>
            <span><i className="seg-wip" />{car.inProgress} in progress</span>
            <span><i className="seg-todo" />{todo} to do</span>
          </div>
        </div>

        <h3 className="garage-h">Signals</h3>
        <ul className="garage-factors">
          {g.factors.map((f) => (
            <li key={f.key} className={`garage-factor lvl-${f.level}`}>
              <span className={`garage-dot tone-${TONE[f.level]}`} aria-hidden="true">●</span>
              <span className="garage-factor-body">
                <span className="garage-factor-title">{f.title} <span className="sr-only">({STATE_WORD[f.level]})</span></span>
                <span className="garage-factor-detail">{f.detail}</span>
              </span>
              <span className={`garage-factor-value mono tone-${TONE[f.level]}`}>{f.value}</span>
            </li>
          ))}
        </ul>

        {g.tyre.length > 0 && (
          <>
            <h3 className="garage-h">Where the tyre wear comes from</h3>
            <dl className="garage-tyre">
              {g.tyre.map((p) => (
                <div key={p.key} className="garage-tyre-row">
                  <dt>{p.label}</dt>
                  <dd className="garage-tyre-bar" aria-hidden="true"><span style={{ width: `${(p.points / tyreMax) * 100}%` }} /></dd>
                  <dd className="mono">+{p.points}</dd>
                </div>
              ))}
            </dl>
          </>
        )}

        <h3 className="garage-h">Next steps</h3>
        <ol className="garage-actions">
          {g.actions.map((a) => <li key={a}>{a}</li>)}
        </ol>

        <div className="garage-buttons">
          {canSimulate && car.state !== 'green' && (
            <button type="button" className="primary-btn" onClick={() => { onSimulateCut(car.epicKey); onClose(); }}>
              Simulate the cut
            </button>
          )}
          {g.links && (
            <>
              <button type="button" className="ghost-btn" disabled={!inForge} onClick={() => open(g.links!.openWork)}
                title={inForge ? undefined : 'Opens in Jira when the app runs inside Jira'}>
                Open work in Jira ↗
              </button>
              <button type="button" className="ghost-btn" disabled={!inForge} onClick={() => open(g.links!.epic)}
                title={inForge ? undefined : 'Opens in Jira when the app runs inside Jira'}>
                {car.epicKey} ↗
              </button>
            </>
          )}
        </div>
        {!inForge && <p className="form-hint">Mock mode: the Jira links work inside Jira.</p>}
        {linkError && <p className="form-hint tone-warn" role="alert">Jira didn’t open the link. Try again from the epic.</p>}

        {calls.length > 0 && (
          <>
            <h3 className="garage-h">Radio about {car.epicKey}</h3>
            <ul className="garage-calls">
              {calls.map((c) => (
                <li key={c.id}>
                  <span className={`tag tag-sm tag-${CALL_TONE[c.priority]}`}>{CALL_WORD[c.priority]}</span>
                  <span>{c.message}</span>
                </li>
              ))}
            </ul>
          </>
        )}

        <div className="garage-trace"><TelemetryTrace car={car} trend={trend} /></div>
      </section>
    </div>
  );
}
