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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "22 Jan 2027": the one date format for sentences (radio, debrief, agent text). Unparseable input comes back as is. */
export function longDate(iso: string): string {
  const d = new Date(iso.slice(0, 10) + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "1 item", "3 items": every count in a sentence goes through this. */
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
