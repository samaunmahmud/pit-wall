import { useEffect, useRef, useState } from 'react';

/** Three stops, each pointing at one part of the wall by its panel class. */
const STEPS = [
  {
    target: '.hero',
    title: 'Will we make the date?',
    body: 'The big number is the chance of finishing by your target, from 10,000 simulated races on your real Jira pace. The engineer’s call on the right is the one thing to do first.',
  },
  {
    target: '.tower',
    title: 'Every epic is a car',
    body: 'The timing tower and the circuit rank epics by progress. Pace, tyre wear and engine temp say which ones need help; the ghost car is where the plan says you should be. Click an epic to open its garage.',
  },
  {
    target: '.strategy',
    title: 'Make a strategy call',
    body: 'Box an epic or change capacity and the forecast reruns. “Find a way to make the date” picks the cheapest move. From the garage you can box an epic for real, with a preview, a confirm and an undo.',
  },
] as const;

const SEEN_KEY = 'pit-wall.tour.v1';

/**
 * Whether this browser has finished or skipped the tour. Storage can be blocked
 * inside the Jira iframe: then we treat it as seen, so the tour never nags on
 * every open (it's still one click away in the shortcuts sheet).
 */
export function tourSeen(): boolean {
  try {
    return window.localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return true;
  }
}

function markSeen() {
  try {
    window.localStorage.setItem(SEEN_KEY, '1');
  } catch {
    // Nothing to do: see tourSeen.
  }
}

/**
 * A three-step first-run tour. Not modal: the wall stays usable, the panel being
 * explained is outlined and scrolled into view, and Escape or Skip ends it.
 */
export function FirstRunTour({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0);
  const next = useRef<HTMLButtonElement>(null);
  const s = STEPS[step]!;
  const last = step === STEPS.length - 1;

  const finish = () => {
    markSeen();
    onClose();
  };

  useEffect(() => {
    const el = document.querySelector<HTMLElement>(s.target);
    if (!el) return;
    el.classList.add('tour-focus');
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView?.({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
    next.current?.focus();
    return () => el.classList.remove('tour-focus');
  }, [s.target]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <section className="tour panel" role="dialog" aria-modal="false" aria-labelledby="tour-title" aria-describedby="tour-body">
      <span className="micro tour-count">Quick tour · {step + 1} of {STEPS.length}</span>
      <h2 id="tour-title" className="tour-title">{s.title}</h2>
      <p id="tour-body" className="tour-body">{s.body}</p>
      <div className="tour-actions">
        <button type="button" className="ghost-btn small" onClick={finish}>Skip</button>
        <span className="tour-spacer" />
        {step > 0 && <button type="button" className="ghost-btn" onClick={() => setStep(step - 1)}>Back</button>}
        <button ref={next} type="button" className="primary-btn" onClick={() => (last ? finish() : setStep(step + 1))}>
          {last ? 'Start racing' : 'Next'}
        </button>
      </div>
    </section>
  );
}
