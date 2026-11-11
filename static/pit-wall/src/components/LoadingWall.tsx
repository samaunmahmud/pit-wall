/** Placeholder pit wall in the real layout, so the first paint doesn't jump. */
export function LoadingWall() {
  return (
    <div className="wall" aria-busy="true">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden>▮▮</span>
          <span className="brand-name">PIT WALL</span>
        </div>
        <span className="loading-label" role="status">ACQUIRING TELEMETRY…</span>
      </header>
      <main className="grid" aria-hidden="true">
        <SkeletonPanel area="tower" title="TIMING TOWER" rows={6} />
        <SkeletonPanel area="track" title="CIRCUIT · PROGRESS TO RELEASE" rows={0} tall />
        <SkeletonPanel area="radio" title="TEAM RADIO" rows={3} />
        <SkeletonPanel area="forecast" title="FINISH FORECAST" rows={2} />
        <SkeletonPanel area="strategy" title="STRATEGY CALL · WHAT IF" rows={3} />
      </main>
    </div>
  );
}

function SkeletonPanel({ area, title, rows, tall }: { area: string; title: string; rows: number; tall?: boolean }) {
  return (
    <section className={`panel ${area} skeleton`}>
      <h2 className="panel-title">{title}</h2>
      {tall && <div className="skeleton-block" />}
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton-line" style={{ width: `${92 - ((i * 17) % 35)}%` }} />
      ))}
    </section>
  );
}
