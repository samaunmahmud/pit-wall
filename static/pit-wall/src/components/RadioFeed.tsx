import { useState } from 'react';
import type { RadioCall } from '@domain/types';

const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

function speak(text: string) {
  if (!canSpeak) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.05;
  u.pitch = 0.9;
  window.speechSynthesis.speak(u);
}

export function RadioFeed({ calls }: { calls: RadioCall[] }) {
  const [muted, setMuted] = useState(true);
  return (
    <section className="panel panel-live radio" aria-labelledby="radio-title">
      <div className="panel-head">
        <h2 id="radio-title" className="panel-title">Team radio</h2>
        <span className="panel-meta">{calls.length} {calls.length === 1 ? 'call' : 'calls'}</span>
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
              <span className="radio-prio">{c.priority === 'box' ? 'BOX BOX' : c.priority === 'warning' ? 'WATCH' : 'INFO'}</span>
              {c.epicKey && <span className="radio-epic">{c.epicKey}</span>}
              {!muted && (
                <button type="button" className="ghost-btn small play-btn" onClick={() => speak(c.message)} aria-label="Play radio call">
                  ▶
                </button>
              )}
            </div>
            <p className="radio-msg">{c.message}</p>
          </li>
        ))}
        {calls.length === 0 && <li className="radio-empty">Radio quiet. Clean air.</li>}
      </ul>
    </section>
  );
}
