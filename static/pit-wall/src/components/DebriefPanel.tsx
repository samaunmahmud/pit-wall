import { useMemo, useRef, useState } from 'react';
import { STATUS_LABEL, buildStakeholderUpdate, renderStakeholderUpdate, type DeliveryStatus } from '@domain/stakeholderUpdate';
import type { RaceState } from '@domain/types';
import { FAILURE_COPY } from '@domain/failure';
import { asPitWallError, fetchRaceReport, type RaceReport } from '../api';
import { useDialog } from './useDialog';

type Tab = 'update' | 'report';

const STATUS_TONE: Record<DeliveryStatus, string> = {
  on_track: 'ok',
  at_risk: 'warn',
  off_track: 'alert',
  no_forecast: 'faint',
};

const SOURCE_LABEL: Record<RaceReport['source'], string> = {
  llm: 'WRITTEN BY AI FROM THE LIVE TELEMETRY',
  fallback: 'AI UNAVAILABLE · SHOWING THE RADIO CALLS INSTEAD',
  mock: 'MOCK MODE · THE AI REPORT IS WRITTEN INSIDE JIRA',
};

export function DebriefPanel({ race, onClose }: { race: RaceState; onClose: () => void }) {
  const dialog = useDialog<HTMLElement>(onClose);
  const [tab, setTab] = useState<Tab>('update');
  const update = useMemo(() => buildStakeholderUpdate(race), [race]);
  const text = useMemo(() => renderStakeholderUpdate(update), [update]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section ref={dialog} className="panel modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="debrief-title">
        <div className="panel-title-row">
          <h2 id="debrief-title" className="panel-title">DEBRIEF</h2>
          <button type="button" className="ghost-btn small" onClick={onClose} aria-label="Close debrief">ESC</button>
        </div>

        <div className="segmented" role="group" aria-label="Debrief view">
          <button type="button" className="ghost-btn" aria-pressed={tab === 'update'} onClick={() => setTab('update')}>
            STAKEHOLDER UPDATE
          </button>
          <button type="button" className="ghost-btn" aria-pressed={tab === 'report'} onClick={() => setTab('report')}>
            AI RACE REPORT
          </button>
        </div>

        {tab === 'update' ? (
          <div className="debrief-body">
            <p className="debrief-status">
              <span className={`badge tone-${STATUS_TONE[update.status]}`}>{STATUS_LABEL[update.status].toUpperCase()}</span>
              <span>{update.headline}</span>
            </p>
            <CopyableText text={text} label="Stakeholder update" />
            <p className="form-hint">Plain language, team-level only. Every number comes from the forecast engine.</p>
          </div>
        ) : (
          <RaceReportView race={race} />
        )}
      </section>
    </div>
  );
}

function CopyableText({ text, label }: { text: string; label: string }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState<'idle' | 'done' | 'manual'>('idle');

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('done');
    } catch {
      // The Jira iframe may not grant clipboard access; selecting lets the user press Ctrl/Cmd+C.
      box.current?.select();
      setCopied(document.execCommand?.('copy') ? 'done' : 'manual');
    }
  }

  return (
    <>
      <textarea ref={box} className="debrief-text" readOnly value={text} aria-label={label} rows={14} />
      <div className="strategy-actions">
        <button type="button" className="primary-btn" onClick={copy}>COPY TEXT</button>
        <span className="form-hint" role="status">
          {copied === 'done' ? 'Copied.' : copied === 'manual' ? 'Text selected: press Ctrl+C or Cmd+C to copy.' : ''}
        </span>
      </div>
    </>
  );
}

function RaceReportView({ race }: { race: RaceState }) {
  const [report, setReport] = useState<RaceReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      setReport(await fetchRaceReport(race));
    } catch (e) {
      setError(FAILURE_COPY[asPitWallError(e).code].hint);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="debrief-body">
      <p className="form-hint">
        The race engineer turns the current telemetry into a short report. It only rephrases the numbers; it never
        makes them up.
      </p>
      <div className="strategy-actions">
        <button type="button" className="primary-btn" onClick={generate} disabled={busy}>
          {busy ? 'WRITING…' : report ? 'REGENERATE' : 'GENERATE REPORT'}
        </button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {report && (
        <>
          <p className={`debrief-source ${report.source === 'llm' ? 'tone-telemetry' : 'tone-warn'}`}>{SOURCE_LABEL[report.source]}</p>
          <CopyableText text={report.text || 'Radio quiet. Nothing to report.'} label="Race report" />
        </>
      )}
    </div>
  );
}
