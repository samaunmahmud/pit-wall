import { BrandMark } from './TopBar';

/** Placeholder pit wall in the real layout, so the first paint doesn't jump. */
export function LoadingWall() {
  return (
    <div className="wall" aria-busy="true">
      <header className="topbar">
        <div className="brand">
          <BrandMark />
          <span className="brand-name">Pit Wall</span>
        </div>
        <span className="loading-label" role="status">Acquiring telemetry…</span>
      </header>
      <section className="hero skeleton" aria-hidden="true">
        <div className="skeleton-block skeleton-hero" />
        <div className="skeleton-block skeleton-hero" />
        <div className="skeleton-block skeleton-hero" />
      </section>
      <main className="grid" aria-hidden="true">
        <SkeletonPanel area="tower" title="Timing tower" rows={6} />
        <SkeletonPanel area="track" title="Circuit" rows={0} tall />
        <SkeletonPanel area="radio" title="Team radio" rows={3} />
        <SkeletonPanel area="forecast" title="Finish forecast" rows={2} />
        <SkeletonPanel area="strategy" title="Strategy call" rows={3} />
      </main>
    </div>
  );
}

function SkeletonPanel({ area, title, rows, tall }: { area: string; title: string; rows: number; tall?: boolean }) {
  return (
    <section className={`panel ${area} skeleton`}>
      <div className="panel-head"><h2 className="panel-title">{title}</h2></div>
      {tall && <div className="skeleton-block" />}
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton-line" style={{ width: `${92 - ((i * 17) % 35)}%` }} />
      ))}
    </section>
  );
}
