/**
 * Display formatting shared by the UI and the agent. Pure, so it's tested.
 */

/**
 * Share of simulated races that never finished, for display. Null means "don't show
 * the row": a rate of exactly 0 isn't news. Anything above 0 but under 1% shows as
 * "<1%" so a real (if small) risk never reads as "0%".
 */
export function formatDnfRate(rate: number): string | null {
  if (!Number.isFinite(rate) || rate <= 0) return null;
  if (rate < 0.01) return '<1%';
  return `${Math.round(Math.min(rate, 1) * 100)}%`;
}
