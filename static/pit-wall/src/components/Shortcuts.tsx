import { useEffect, useRef } from 'react';
import { useDialog } from './useDialog';

export type ShortcutAction = 'replay' | 'help' | 'next' | 'prev' | 'garage' | 'cut' | 'setup' | 'debrief' | 'refresh' | 'tour';

/** One list drives both the key handling and the help sheet, so they can't drift apart. */
export const SHORTCUTS: { keys: string[]; label: string; action: ShortcutAction }[] = [
  { keys: ['j', 'ArrowDown'], label: 'Next epic', action: 'next' },
  { keys: ['k', 'ArrowUp'], label: 'Previous epic', action: 'prev' },
  { keys: ['g'], label: 'Open the selected epic’s garage', action: 'garage' },
  { keys: ['c'], label: 'Simulate cutting the selected epic', action: 'cut' },
  { keys: ['p'], label: 'Play or pause the race replay', action: 'replay' },
  { keys: ['d'], label: 'Debrief', action: 'debrief' },
  { keys: ['s'], label: 'Race setup', action: 'setup' },
  { keys: ['r'], label: 'Refresh the race', action: 'refresh' },
  { keys: ['t'], label: 'Take the quick tour', action: 'tour' },
  { keys: ['?'], label: 'Show these shortcuts', action: 'help' },
];

const KEY_LABEL: Record<string, string> = { ArrowDown: '↓', ArrowUp: '↑' };

/**
 * Single-key shortcuts for the whole wall. Ignored while typing, with a modifier
 * held, inside an open dialog (it has its own keys), and for arrow keys whenever a
 * control has focus (the tower and the finish window use them themselves).
 */
export function useShortcuts(onAction: (a: ShortcutAction) => void, enabled: boolean) {
  const handler = useRef(onAction);
  handler.current = onAction;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
      // Arrow keys only move the selection when nothing has focus; on a control they belong to it.
      if (e.key.startsWith('Arrow') && t && t !== document.body) return;
      const s = SHORTCUTS.find((x) => x.keys.includes(e.key));
      if (!s) return;
      e.preventDefault();
      handler.current(s.action);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}

export function ShortcutsHelp({ onClose, onTour }: { onClose: () => void; onTour?: () => void }) {
  const dialog = useDialog<HTMLElement>(onClose);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section ref={dialog} className="panel modal" role="dialog" aria-modal="true" aria-labelledby="keys-title">
        <div className="panel-title-row">
          <h2 id="keys-title" className="panel-title">Keyboard shortcuts</h2>
          <button type="button" className="ghost-btn small" onClick={onClose} aria-label="Close shortcuts" autoFocus>ESC</button>
        </div>
        <dl className="keys">
          {SHORTCUTS.map((s) => (
            <div key={s.action} className="keys-row">
              <dt>{s.keys.map((k) => <kbd key={k}>{KEY_LABEL[k] ?? k}</kbd>)}</dt>
              <dd>{s.label}</dd>
            </div>
          ))}
          <div className="keys-row">
            <dt><kbd>←</kbd><kbd>→</kbd></dt>
            <dd>On the finish window: odds of finishing by each week</dd>
          </div>
          <div className="keys-row">
            <dt><kbd>Esc</kbd></dt>
            <dd>Close any panel</dd>
          </div>
        </dl>
        {onTour && (
          <div className="keys-foot">
            <button type="button" className="ghost-btn" onClick={onTour}>Take the quick tour</button>
          </div>
        )}
      </section>
    </div>
  );
}
