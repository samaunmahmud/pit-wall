import { useState } from 'react';
import type { RadioCall } from '@domain/types';
import { shortDate } from '@domain/raceStatus';
import { Term } from './Term';

const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

function speak(text: string) {
  if (!canSpeak) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.05;
  u.pitch = 0.9;
  window.speechSynthesis.speak(u);
}

/** During replay the feed shows the calls up to the day on screen, newest first, each with its day. */
export function RadioFeed({ calls, replayDate }: { calls: RadioCall[]; replayDate?: string }) {
  const [muted, setMuted] = useState(true);
  return (
    <section className="panel panel-live radio" aria-labelledby="radio-title">
      <div className="panel-head">
        <h2 id="radio-title" className="panel-title"><Term id="radio" /></h2>
        <span className="panel-meta">
          {replayDate ? `Replay · up to ${shortDate(replayDate, replayDate)}` : `${calls.length} ${calls.length === 1 ? 'call' : 'calls'}`}
        </span>
        {canSpeak && (
          <button type="button" className="ghost-btn small" onClick={() => setMuted((m) => !m)} aria-pressed={!muted}>
            {muted ? 'Voice off' : 'Voice on'}
          </button>
        )}
      </div>
      <ul className="radio-list">
        {calls.map((c) => (
          <li key={c.id} className={`radio-call prio-${c.priority}`}>
            <div className="radio-meta">
              <span className="radio-prio">{c.id.startsWith('radio-qualifying') ? 'Qualifying' : c.priority === 'box' ? 'Box box' : c.priority === 'warning' ? 'Watch' : 'Radio'}</span>
              {c.epicKey && <span className="radio-epic">{c.epicKey}</span>}
              {replayDate && <span className="radio-day mono">{shortDate(c.createdAt.slice(0, 10), replayDate)}</span>}
              {!muted && (
                <button type="button" className="ghost-btn small play-btn" onClick={() => speak(c.message)} aria-label="Play radio call">
                  ▶
                </button>
              )}
            </div>
            <p className="radio-msg">{c.message}</p>
          </li>
        ))}
        {calls.length === 0 && <li className="radio-empty">Nothing else on the radio. The engineer's call is up top.</li>}
      </ul>
      {calls.length === 0 && <p className="form-hint">{replayDate ? 'Quiet on the radio so far.' : 'All quiet: nothing needs a call.'}</p>}
    </section>
  );
}
