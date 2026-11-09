import { formatDnfRate } from '@domain/format';
import type { DatedForecast } from '@domain/types';

const W = 900;
const H = 220;
const PAD = 26;

export function ForecastPanel({ forecast, compare, reliable }: {
  forecast: DatedForecast;
  compare?: DatedForecast;
  /** False when there's no completed work to learn from. */
  reliable: boolean;
}) {
  if (!reliable) {
    return (
      <section className="panel forecast">
        <h2 className="panel-title">FINISH FORECAST</h2>
        <div className="forecast-body">
          <div className="forecast-empty" role="status">
            <span className="forecast-empty-title">NO LAP TIMES YET</span>
            <span>The forecast learns from completed work. It appears once items start closing.</span>
          </div>
          <dl className="pctl">
            <div><dt>P50</dt><dd>—</dd></div>
            <div><dt>P85</dt><dd>—</dd></div>
            <div><dt>P95</dt><dd>—</dd></div>
          </dl>
        </div>
      </section>
    );
  }

  const dnf = formatDnfRate(forecast.dnfRate);
  const weeks = Object.keys(forecast.histogram).map(Number);
  const cmpWeeks = compare ? Object.keys(compare.histogram).map(Number) : [];
  const maxWeek = Math.max(1, ...weeks, ...cmpWeeks);
  const maxCount = Math.max(1, ...Object.values(forecast.histogram), ...(compare ? Object.values(compare.histogram) : []));
  const bw = (W - PAD * 2) / (maxWeek + 1);
  const x = (w: number) => PAD + w * bw;
  const y = (c: number) => H - PAD - (c / maxCount) * (H - PAD * 2);

  const targetWeek = forecast.targetDate
    ? Math.floor((new Date(forecast.targetDate).getTime() - new Date(forecast.startDate).getTime()) / (7 * 86_400_000))
    : null;

  return (
    <section className="panel forecast">
      <h2 className="panel-title">FINISH FORECAST · {forecast.trials.toLocaleString()} SIMULATED RACES</h2>
      <div className="forecast-body">
        <svg viewBox={`0 0 ${W} ${H}`} className="forecast-svg" role="img" aria-label="Distribution of finish weeks">
          <line x1={PAD} y1={H - PAD} x2={W - PAD} y2={H - PAD} className="axis" />
          {compare &&
            Object.entries(compare.histogram).map(([w, c]) => (
              <rect key={`c${w}`} x={x(Number(w)) + 1} y={y(c)} width={bw - 2} height={H - PAD - y(c)} className="bar-compare" />
            ))}
          {Object.entries(forecast.histogram).map(([w, c]) => (
            <rect
              key={w}
              x={x(Number(w)) + bw * 0.15}
              y={y(c)}
              width={bw * 0.7}
              height={H - PAD - y(c)}
              className={targetWeek !== null && Number(w) > targetWeek ? 'bar-late' : 'bar-ontime'}
            />
          ))}
          {targetWeek !== null && targetWeek <= maxWeek && (
            <g>
              <line x1={x(targetWeek + 1)} y1={PAD - 6} x2={x(targetWeek + 1)} y2={H - PAD} className="target-line" />
              <text x={x(targetWeek + 1) + 4} y={PAD} className="chart-label">TARGET</text>
            </g>
          )}
          {Array.from({ length: maxWeek + 1 }, (_, w) =>
            w % Math.ceil((maxWeek + 1) / 10) === 0 ? (
              <text key={w} x={x(w) + bw / 2} y={H - 8} textAnchor="middle" className="chart-tick">W{w}</text>
            ) : null,
          )}
        </svg>
        <dl className="pctl">
          <div><dt>P50</dt><dd>{forecast.p50Date}</dd></div>
          <div><dt>P85</dt><dd>{forecast.p85Date}</dd></div>
          <div><dt>P95</dt><dd>{forecast.p95Date}</dd></div>
          {dnf && <div><dt>DNF</dt><dd className="tone-alert">{dnf}</dd></div>}
        </dl>
      </div>
    </section>
  );
}
