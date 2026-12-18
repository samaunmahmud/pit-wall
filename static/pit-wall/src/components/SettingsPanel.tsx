import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  AUTO_RACE_START_MAX_WEEKS,
  COMMITMENT_DAYS_MAX,
  COMMITMENT_DAYS_MIN,
  COMMITMENT_ITEMS_MAX,
  THROUGHPUT_WEEKS_MAX,
  THROUGHPUT_WEEKS_MIN,
  hasErrors,
  isIsoDate,
  validateRaceConfig,
} from '@domain/config';
import { formatTerms, parseTerms } from '@domain/blocked';
import { shortDate } from '@domain/raceStatus';
import type { RaceConfig } from '@domain/types';
import { FAILURE_COPY } from '@domain/failure';
import { asPitWallError, fetchConfig, saveConfig } from '../api';
import { useDialog } from './useDialog';

const DAY_MS = 86_400_000;
/** Validation errors are already human-readable; everything else gets the standard copy. */
const message = (e: unknown) => {
  const err = asPitWallError(e);
  return err.code === 'invalid_input' ? err.message : FAILURE_COPY[err.code].hint;
};

export function SettingsPanel({ onClose, onSaved }: {
  onClose: () => void;
  onSaved: (config: RaceConfig) => void;
}) {
  const [draft, setDraft] = useState<RaceConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Raw text of the comma lists, so a half-typed "On hold, " isn't tidied away mid-keystroke.
  const [terms, setTerms] = useState({ statuses: '', labels: '' });
  const firstField = useRef<HTMLInputElement>(null);
  const firstButton = useRef<HTMLButtonElement>(null);
  // The worked-out start, known once the server has resolved it; a manual start switched to auto shows it after saving.
  const [autoDate, setAutoDate] = useState<string | null>(null);
  const dialog = useDialog<HTMLElement>(onClose, busy);
  const loaded = draft !== null;

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setLoadError(null);
    fetchConfig()
      .then((c) => {
        setDraft(c);
        if (c.raceStartAuto) setAutoDate(c.raceStart);
        setTerms({ statuses: formatTerms(c.blockedStatuses), labels: formatTerms(c.blockedLabels) });
      })
      .catch((e) => setLoadError(message(e)));
  }, [attempt]);

  useEffect(() => {
    if (loaded) (firstField.current ?? firstButton.current)?.focus();
  }, [loaded]);

  const errors = draft ? validateRaceConfig(draft) : {};
  const update = (patch: Partial<RaceConfig>) => {
    setSaveError(null);
    setDraft((d) => (d ? { ...d, ...patch } : d));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!draft || hasErrors(errors)) return;
    setBusy(true);
    setSaveError(null);
    try {
      const { projectKey: _projectKey, ...setup } = draft;
      onSaved(await saveConfig(setup));
    } catch (err) {
      setSaveError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <section ref={dialog} className="panel modal" role="dialog" aria-modal="true" aria-labelledby="setup-title">
        <div className="panel-title-row">
          <h2 id="setup-title" className="panel-title">Race setup</h2>
          <button type="button" className="ghost-btn small" onClick={onClose} disabled={busy} aria-label="Close race setup">
            ESC
          </button>
        </div>

        {loadError && (
          <div className="dialog-state">
            <p className="form-error" role="alert">Couldn't load the race setup. {loadError}</p>
            <button ref={firstButton} type="button" className="ghost-btn" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
          </div>
        )}
        {!draft && !loadError && <p className="form-hint mono">Loading setup…</p>}

        {draft && (
          <form className="setup-form" onSubmit={submit} noValidate>
            <Field
              label="Race started"
              hint={
                draft.raceStartAuto
                  ? `Worked out from the project's first issue, never more than ${AUTO_RACE_START_MAX_WEEKS} weeks back. Work created after this day counts as scope added mid-race.`
                  : 'When this release started. Work created after this day counts as scope added mid-race.'
              }
              error={draft.raceStartAuto ? undefined : errors.raceStart}
            >
              {(id, describedBy) =>
                draft.raceStartAuto ? (
                  <div className="field-auto">
                    <output id={id} aria-describedby={describedBy} className="field-auto-value">
                      {autoDate ? <span className="mono">{shortDate(autoDate)}</span> : <span>The first issue's day</span>}
                      <span className="tag tag-sm">auto</span>
                    </output>
                    <button
                      ref={firstButton}
                      type="button"
                      className="ghost-btn small"
                      onClick={() => update({ raceStartAuto: false })}
                    >
                      Pick a date
                    </button>
                  </div>
                ) : (
                  <div className="field-auto">
                    <input
                      ref={firstField}
                      id={id}
                      type="date"
                      value={draft.raceStart}
                      onChange={(e) => update({ raceStart: e.target.value })}
                      aria-describedby={describedBy}
                      aria-invalid={!!errors.raceStart}
                    />
                    <button type="button" className="ghost-btn small" onClick={() => update({ raceStartAuto: true })}>
                      Use auto
                    </button>
                  </div>
                )
              }
            </Field>

            <Field label="Target finish" hint="The release date you're racing to." error={errors.targetDate}>
              {(id, describedBy) => (
                <input
                  id={id}
                  type="date"
                  value={draft.targetDate}
                  min={isIsoDate(draft.raceStart) ? draft.raceStart : undefined}
                  onChange={(e) => update({ targetDate: e.target.value })}
                  aria-describedby={describedBy}
                  aria-invalid={!!errors.targetDate}
                />
              )}
            </Field>

            <Field
              label="Throughput window · weeks"
              hint="How many recent weeks of completed work the forecast learns from. Shorter reacts faster; longer is steadier."
              error={errors.throughputWeeks}
            >
              {(id, describedBy) => (
                <input
                  id={id}
                  type="number"
                  inputMode="numeric"
                  min={THROUGHPUT_WEEKS_MIN}
                  max={THROUGHPUT_WEEKS_MAX}
                  step={1}
                  value={Number.isNaN(draft.throughputWeeks) ? '' : draft.throughputWeeks}
                  onChange={(e) => update({ throughputWeeks: e.target.value === '' ? Number.NaN : Number(e.target.value) })}
                  aria-describedby={describedBy}
                  aria-invalid={!!errors.throughputWeeks}
                />
              )}
            </Field>

            <Field
              label="Blocked statuses"
              hint="Comma-separated. A status counts as blocked if its name contains any of these, e.g. Blocked, On hold."
              error={errors.blockedStatuses}
            >
              {(id, describedBy) => (
                <input
                  id={id}
                  type="text"
                  value={terms.statuses}
                  placeholder="Blocked, On hold"
                  onChange={(e) => {
                    setTerms((t) => ({ ...t, statuses: e.target.value }));
                    update({ blockedStatuses: parseTerms(e.target.value) });
                  }}
                  aria-describedby={describedBy}
                  aria-invalid={!!errors.blockedStatuses}
                />
              )}
            </Field>

            <Field
              label="Blocked labels"
              hint={
                draft.blockedStatuses.length === 0 && draft.blockedLabels.length === 0
                  ? 'Both lists are empty, so nothing will count as blocked and tyre wear ignores blockers.'
                  : 'Comma-separated Jira labels, matched exactly, e.g. blocked, waiting-on-vendor.'
              }
              error={errors.blockedLabels}
            >
              {(id, describedBy) => (
                <input
                  id={id}
                  type="text"
                  value={terms.labels}
                  placeholder="blocked"
                  onChange={(e) => {
                    setTerms((t) => ({ ...t, labels: e.target.value }));
                    update({ blockedLabels: parseTerms(e.target.value) });
                  }}
                  aria-describedby={describedBy}
                  aria-invalid={!!errors.blockedLabels}
                />
              )}
            </Field>

            <div className="field-pair">
              <Field
                label="Qualifying · items"
                hint="Used when the board has no active sprint. Leave empty to switch off."
                error={errors.commitmentItems}
              >
                {(id, describedBy) => (
                  <input
                    id={id}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={COMMITMENT_ITEMS_MAX}
                    step={1}
                    placeholder="Off"
                    value={draft.commitmentItems === null || Number.isNaN(draft.commitmentItems) ? '' : draft.commitmentItems}
                    onChange={(e) => update({ commitmentItems: e.target.value === '' ? null : Number(e.target.value) })}
                    aria-describedby={describedBy}
                    aria-invalid={!!errors.commitmentItems}
                  />
                )}
              </Field>
              <Field label="Over · days" hint="Counted from today." error={errors.commitmentDays}>
                {(id, describedBy) => (
                  <input
                    id={id}
                    type="number"
                    inputMode="numeric"
                    min={COMMITMENT_DAYS_MIN}
                    max={COMMITMENT_DAYS_MAX}
                    step={1}
                    value={Number.isNaN(draft.commitmentDays) ? '' : draft.commitmentDays}
                    onChange={(e) => update({ commitmentDays: e.target.value === '' ? Number.NaN : Number(e.target.value) })}
                    aria-describedby={describedBy}
                    aria-invalid={!!errors.commitmentDays}
                  />
                )}
              </Field>
            </div>

            <RaceSummary
              config={draft.raceStartAuto && autoDate ? { ...draft, raceStart: autoDate } : draft}
              valid={!errors.raceStart && !errors.targetDate && !(draft.raceStartAuto && !autoDate)}
            />

            {saveError && <p className="form-error" role="alert">{saveError}</p>}

            <div className="strategy-actions">
              <button type="submit" className="primary-btn" disabled={busy || hasErrors(errors)}>
                {busy ? 'Saving…' : 'Save setup'}
              </button>
              <button type="button" className="ghost-btn" onClick={onClose} disabled={busy}>Cancel</button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}

function Field({ label, hint, error, children }: {
  label: string;
  hint: string;
  error?: string;
  children: (id: string, describedBy: string) => ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className={`field ${error ? 'field-invalid' : ''}`}>
      <label htmlFor={id} className="field-label">{label}</label>
      {children(id, hintId)}
      <p id={hintId} className={error ? 'form-error' : 'form-hint'}>{error ?? hint}</p>
    </div>
  );
}

function RaceSummary({ config, valid }: { config: RaceConfig; valid: boolean }) {
  if (!valid) return null;
  const start = Date.parse(config.raceStart);
  const target = Date.parse(config.targetDate);
  const now = Date.now();
  const lengthWeeks = Math.round((target - start) / (7 * DAY_MS));
  const elapsed = Math.min(100, Math.max(0, Math.round(((now - start) / (target - start)) * 100)));
  const daysLeft = Math.ceil((target - now) / DAY_MS);
  return (
    <dl className="setup-summary">
      <div><dt>Race length</dt><dd>{lengthWeeks} wk</dd></div>
      <div><dt>Elapsed</dt><dd>{elapsed}%</dd></div>
      <div>
        <dt>{daysLeft >= 0 ? 'Days to target' : 'Past target'}</dt>
        <dd className={daysLeft < 0 ? 'tone-alert' : ''}>{Math.abs(daysLeft)}</dd>
      </div>
    </dl>
  );
}
