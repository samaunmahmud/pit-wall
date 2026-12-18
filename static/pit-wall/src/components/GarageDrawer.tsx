import { useEffect, useMemo, useRef, useState } from 'react';
import { buildGarage } from '@domain/garage';
import type { CarTelemetry, CutGain, RadioCall } from '@domain/types';
import type { CarTrend } from '@domain/trends';
import { asPitWallError, boxEpic, inForge, openInJira, type BoxOutcome } from '../api';
import { FAILURE_COPY } from '@domain/failure';
import { CarAvatar } from './RaceCar';
import { TelemetryTrace } from './TimingTower';
import { useDialog } from './useDialog';
import { Term } from './Term';
import type { EpicContext } from '@domain/context';
import { plural } from '@domain/format';

const TONE = { green: 'ok', amber: 'warn', red: 'alert' } as const;
const STATE_WORD = { green: 'On track', amber: 'Watch', red: 'Box' } as const;
const CALL_TONE = { box: 'alert', warning: 'warn', info: 'accent' } as const;
const CALL_WORD = { box: 'Box', warning: 'Watch', info: 'Radio' } as const;

/**
 * The garage: one epic opened up beside the wall. What colour it is and why,
 * where the tyre wear comes from, what to do, and a way into the work in Jira.
 */
export function GarageDrawer({ car, trend, gain, calls, elapsed, canSimulate, onSimulateCut, onClose, demo = false, onBoxed, context }: {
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
  /** Demo race: no Jira links (the DEMO keys don't exist), and boxing only previews. */
  demo?: boolean;
  /** After a confirmed box: the wall shows a toast (with undo) and reloads. */
  onBoxed?: (outcome: BoxOutcome) => void;
  /** Teamwork Graph links for this epic, when there are any. */
  context?: EpicContext;
}) {
  const dialog = useDialog<HTMLElement>(onClose);
  const external = useMemo(() => context?.openBlockers.map((w) => w.key) ?? [], [context]);
  const g = useMemo(() => buildGarage(car, gain, elapsed, external), [car, gain, elapsed, external]);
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
          <span className="micro"><Term id="garage" /></span>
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
        {context && (
          <p className={`garage-context${context.openBlockers.length ? ' is-blocked' : ''}`}>
            <span className="micro">Teamwork Graph</span> {context.line}
          </p>
        )}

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

        <BoxEpic epicKey={car.epicKey} primary={car.state === 'red'} onBoxed={(o) => { onBoxed?.(o); onClose(); }} />

        <div className="garage-buttons">
          {canSimulate && car.state !== 'green' && (
            <button type="button" className="ghost-btn" onClick={() => { onSimulateCut(car.epicKey); onClose(); }}>
              Simulate the cut
            </button>
          )}
          {g.links && !demo && (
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
        {!inForge && !demo && <p className="form-hint">Mock mode: the Jira links work inside Jira.</p>}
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

type BoxStep =
  | { step: 'idle' }
  | { step: 'loading' }
  | { step: 'confirm'; preview: Extract<BoxOutcome, { status: 'needs_confirmation' }> }
  | { step: 'working'; preview: Extract<BoxOutcome, { status: 'needs_confirmation' }> }
  | { step: 'message'; text: string };

/**
 * "Box this epic": move its open work in the current sprint to the next sprint.
 * Two clicks on purpose: the first only previews what will move, the second
 * (Confirm) makes the change, as the user, with Jira's own permissions.
 */
function BoxEpic({ epicKey, primary, onBoxed }: { epicKey: string; primary: boolean; onBoxed: (o: BoxOutcome) => void }) {
  const [s, set] = useState<BoxStep>({ step: 'idle' });
  // Cancel unmounts the confirm buttons: put focus back on "Box this epic", not on the page.
  const boxButton = useRef<HTMLButtonElement>(null);
  const [refocus, setRefocus] = useState(false);
  useEffect(() => {
    if (refocus && s.step === 'idle') {
      boxButton.current?.focus();
      setRefocus(false);
    }
  }, [refocus, s.step]);
  const fail = (e: unknown) => {
    const err = asPitWallError(e);
    set({ step: 'message', text: err.code === 'invalid_input' ? err.message : FAILURE_COPY[err.code].hint });
  };

  const preview = () => {
    if (s.step === 'loading') return;
    set({ step: 'loading' });
    boxEpic(epicKey)
      .then((o) => {
        if (o.status === 'needs_confirmation') set({ step: 'confirm', preview: o });
        else if (o.status === 'invalid') set({ step: 'message', text: o.reason });
        else onBoxed(o);
      })
      .catch(fail);
  };
  const confirm = (p: Extract<BoxOutcome, { status: 'needs_confirmation' }>) => {
    set({ step: 'working', preview: p });
    boxEpic(epicKey, p.confirmationCode)
      .then((o) => {
        if (o.status === 'needs_confirmation') set({ step: 'confirm', preview: o }); // something changed: confirm again
        else if (o.status === 'invalid') set({ step: 'message', text: o.reason });
        else onBoxed(o);
      })
      .catch(fail);
  };

  if (s.step === 'confirm' || s.step === 'working') {
    const p = s.preview;
    return (
      <div className="box-confirm" role="group" aria-labelledby="box-confirm-title">
        <span id="box-confirm-title" className="micro">Confirm the box</span>
        <p id="box-confirm-summary" className="box-summary">{p.summary}</p>
        {p.demo && <p className="form-hint">Demo race: you'll see the result, but nothing changes in Jira.</p>}
        <div className="garage-buttons">
          <button type="button" className="primary-btn alert-btn" onClick={() => confirm(p)} disabled={s.step === 'working'} aria-describedby="box-confirm-summary" autoFocus>
            {s.step === 'working' ? 'Boxing…' : p.items === undefined ? 'Box its open items' : `Box ${plural(p.items, 'item')}`}
          </button>
          <button type="button" className="ghost-btn" onClick={() => { set({ step: 'idle' }); setRefocus(true); }} disabled={s.step === 'working'}>Cancel</button>
        </div>
      </div>
    );
  }
  return (
    <div className="box-row">
      <button ref={boxButton} type="button" className={primary ? 'primary-btn alert-btn' : 'ghost-btn'} onClick={preview} aria-disabled={s.step === 'loading'}>
        {s.step === 'loading' ? 'Checking the sprint…' : 'Box this epic → next sprint'}
      </button>
      {s.step === 'message' && <p className="form-hint tone-warn" role="alert">{s.text}</p>}
      {s.step === 'idle' && <p className="form-hint">Moves its open work out of this sprint. You'll see exactly what moves before anything changes.</p>}
    </div>
  );
}
