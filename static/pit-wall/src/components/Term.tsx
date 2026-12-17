import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { GLOSSARY, type GlossaryTerm } from '@domain/glossary';

const TIP_W = 280;
const GAP = 8;

/**
 * A racing word with its plain-English meaning on hover and keyboard focus.
 * The word is a button described by a hidden copy of the meaning, so screen
 * readers get it without the visual tooltip (which is aria-hidden). Pass `inert`
 * inside aria-hidden markup: the meaning then shows on hover only.
 */
export function Term({ id, children, inert = false }: { id: GlossaryTerm; children?: ReactNode; inert?: boolean }) {
  const entry = GLOSSARY[id];
  const tipId = useId();
  const anchor = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; above: boolean } | null>(null);

  // Fixed position from the word's box, kept inside the viewport (the Forge iframe can be narrow).
  useLayoutEffect(() => {
    if (!open || !anchor.current) return;
    const r = anchor.current.getBoundingClientRect();
    const width = Math.min(TIP_W, window.innerWidth - 2 * GAP);
    const left = Math.max(GAP, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - GAP));
    const above = r.bottom + 120 > window.innerHeight && r.top > 140;
    setPos({ left, top: above ? r.top - GAP : r.bottom + GAP, above });
  }, [open]);

  const show = useCallback(() => setOpen(true), []);
  const hide = useCallback(() => {
    setOpen(false);
    setPos(null);
  }, []);

  const label = children ?? entry.term;
  // Portalled to the body: a transformed panel (entry animation) would otherwise trap position: fixed.
  const tip = open && pos && createPortal(
    <span
      aria-hidden="true"
      className={`term-tip${pos.above ? ' term-tip-above' : ''}`}
      style={{ left: pos.left, top: pos.top, maxWidth: Math.min(TIP_W, window.innerWidth - 2 * GAP) }}
    >
      <b>{entry.term}</b> {entry.meaning}
    </span>,
    document.body,
  );

  if (inert) {
    return (
      <span ref={anchor} className="term" onMouseEnter={show} onMouseLeave={hide}>
        {label}
        {tip}
      </span>
    );
  }
  return (
    <button
      ref={(el) => { anchor.current = el; }}
      type="button"
      className="term"
      aria-describedby={tipId}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onKeyDown={(e) => e.key === 'Escape' && open && (e.stopPropagation(), hide())}
    >
      {label}
      {tip}
      <span id={tipId} className="sr-only">{entry.meaning}</span>
    </button>
  );
}
