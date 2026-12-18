import { useEffect } from 'react';
import type { ReplayFrame } from '@domain/replay';
import { shortDate } from '@domain/raceStatus';

/** How long each day stays on screen while playing. */
const FRAME_MS = 900;

/**
 * Race replay controls under the circuit: play/pause, a day slider and a way back
 * to live. Playback stops on the live frame.
 */
export function ReplayBar({ frames, index, playing, onIndex, onPlaying, onExit }: {
  frames: ReplayFrame[];
  index: number;
  playing: boolean;
  onIndex: (i: number) => void;
  onPlaying: (p: boolean) => void;
  onExit: () => void;
}) {
  const last = frames.length - 1;
  useEffect(() => {
    if (!playing) return;
    if (index >= last) {
      onPlaying(false);
      return;
    }
    const t = setTimeout(() => onIndex(index + 1), FRAME_MS);
    return () => clearTimeout(t);
  }, [playing, index, last, onIndex, onPlaying]);

  const frame = frames[index]!;
  const label = frame.live ? 'Today (live)' : shortDate(frame.date, frames[last]!.date);
  return (
    <div className="replay" role="group" aria-label="Race replay">
      <button
        type="button"
        className="ghost-btn small replay-play"
        onClick={() => {
          if (!playing && index >= last) onIndex(0);
          onPlaying(!playing);
        }}
        aria-label={playing ? 'Pause replay' : 'Play replay'}
      >
        {playing ? '❚❚' : '▶'}
      </button>
      <input
        type="range"
        className="replay-range"
        min={0}
        max={last}
        step={1}
        value={index}
        onChange={(e) => {
          onPlaying(false);
          onIndex(Number(e.target.value));
        }}
        aria-label="Replay day"
        aria-valuetext={label}
      />
      <span className={`replay-date mono${frame.live ? ' is-live' : ''}`} aria-live={playing ? 'off' : 'polite'}>{label}</span>
      <button type="button" className="ghost-btn small" onClick={onExit}>Back to live</button>
    </div>
  );
}
