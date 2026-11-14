import { useEffect, useRef, useState } from 'react';

/** True when the viewer asked the OS for less motion. Hooks then jump straight to the end. */
export function usePrefersReducedMotion(): boolean {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduced;
}

const easeOutCubic = (u: number) => 1 - (1 - u) ** 3;

/**
 * Animates a list of numbers from their previous values to new ones. The first
 * render starts from `from` (e.g. 0, so cars launch from the line and numbers
 * count up). Lists that change length jump, because there's nothing to tween from.
 */
export function useTweenList(target: readonly number[], { duration = 700, from = 0 }: { duration?: number; from?: number } = {}): number[] {
  const reduced = usePrefersReducedMotion();
  const [shown, setShown] = useState<number[]>(() => (reduced ? [...target] : target.map(() => from)));
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const key = target.join('|');

  useEffect(() => {
    const start = shownRef.current;
    if (reduced || start.length !== target.length) {
      setShown([...target]);
      return;
    }
    if (start.every((v, i) => v === target[i])) return;
    let frame = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const u = Math.min(1, (now - t0) / duration);
      const e = easeOutCubic(u);
      setShown(target.map((v, i) => start[i]! + (v - start[i]!) * e));
      if (u < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // `key` stands in for the array's contents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reduced, duration]);

  return shown;
}

/** A number that ticks to its new value. Screen readers get the final value only. */
export function TickNumber({ value, decimals = 0, duration }: { value: number; decimals?: number; duration?: number }) {
  const [shown] = useTweenList([value], { duration });
  const text = (shown ?? value).toFixed(decimals);
  return (
    <>
      <span aria-hidden="true">{text}</span>
      <span className="sr-only">{value.toFixed(decimals)}</span>
    </>
  );
}
