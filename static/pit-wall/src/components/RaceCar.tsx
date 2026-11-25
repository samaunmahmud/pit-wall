/**
 * Generic open-wheel race cars, drawn for this app. No real team, series or
 * livery: one body colour (the car's state), dark tyres, a halo over the cockpit.
 */

/**
 * Top-down car pointing along +x, centred on the origin, about 30 × 16 units.
 * Used on the circuit (rotated to the track) and as an epic's avatar.
 */
export function TopCar({ className }: { className?: string }) {
  return (
    <g className={`topcar${className ? ` ${className}` : ''}`}>
      {/* Tyres */}
      <rect x={-11.5} y={-8} width={6} height={3.4} rx={1.1} className="topcar-tyre" />
      <rect x={-11.5} y={4.6} width={6} height={3.4} rx={1.1} className="topcar-tyre" />
      <rect x={4.6} y={-7.6} width={5} height={3} rx={1} className="topcar-tyre" />
      <rect x={4.6} y={4.6} width={5} height={3} rx={1} className="topcar-tyre" />
      {/* Suspension arms */}
      <path d="M-8.5 -4.6 L-6 -2 M-8.5 4.6 L-6 2 M7 -4.6 L4.5 -1.2 M7 4.6 L4.5 1.2" className="topcar-arm" />
      {/* Rear wing, body with sidepods, nose, front wing */}
      <rect x={-15} y={-6.2} width={3} height={12.4} rx={0.8} className="topcar-body" />
      <path
        d="M-12 -2.2 L-9 -3.6 L-3 -4.2 L1.5 -3.4 L4 -1.4 L13 -0.8 L13 0.8 L4 1.4 L1.5 3.4 L-3 4.2 L-9 3.6 L-12 2.2 Z"
        className="topcar-body"
      />
      <path d="M11.6 -6.6 L14.4 -6.2 L14.4 6.2 L11.6 6.6 Z" className="topcar-body" />
      {/* Cockpit and halo */}
      <ellipse cx={-1.2} cy={0} rx={2.6} ry={1.6} className="topcar-cockpit" />
      <path d="M-3.6 -1.9 Q1.8 -2.4 2.4 0 Q1.8 2.4 -3.6 1.9" className="topcar-halo" />
    </g>
  );
}

/** A small square avatar for an epic: its car, in its state colour. */
export function CarAvatar({ state, size = 28, label }: { state: 'green' | 'amber' | 'red'; size?: number; label?: string }) {
  return (
    <svg
      className={`car-avatar car-${state}`}
      width={size}
      height={size}
      viewBox="-16 -16 32 32"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <rect x={-15.5} y={-15.5} width={31} height={31} rx={7} className="car-avatar-bg" />
      <g transform="rotate(-90)">
        <TopCar />
      </g>
    </svg>
  );
}

/**
 * Side-on silhouette for the background: line art only, very faint, so it reads
 * as atmosphere and never competes with the numbers.
 */
export function BackdropCar({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 640 180" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="backdrop-car" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.15" />
          <stop offset="0.55" stopColor="currentColor" stopOpacity="1" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0.6" />
        </linearGradient>
      </defs>
      <g fill="none" stroke="url(#backdrop-car)" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
        {/* Speed lines trailing the car */}
        <path d="M-40 70 H70 M-80 96 H40 M-20 124 H90 M-60 150 H60" strokeOpacity="0.5" strokeDasharray="30 14" />
        {/* Rear wing: endplate and two elements */}
        <path d="M44 30 L44 110 M30 30 H112 M34 44 H108 M44 110 L70 116" />
        {/* Body: engine cover up to the airbox, cockpit, long nose */}
        <path d="M60 116 L74 92 L118 74 L188 46 L226 40 L250 56 L292 62 L352 64 L420 84 L520 100 L590 110 L590 118 L500 122 L430 124 L190 128 L96 126 Z" />
        {/* Sidepod line and floor edge */}
        <path d="M170 98 C 230 84, 320 86, 392 98 M110 134 H470" strokeOpacity="0.6" />
        {/* Halo and helmet */}
        <path d="M262 58 C 280 36, 318 34, 352 62" />
        <circle cx={296} cy={54} r={11} />
        {/* Front wing */}
        <path d="M540 132 H630 M556 122 L630 126 M620 112 L630 140" />
        {/* Wheels: rear bigger, both with a rim */}
        <circle cx={128} cy={122} r={40} />
        <circle cx={128} cy={122} r={24} strokeOpacity="0.5" />
        <circle cx={476} cy={126} r={34} />
        <circle cx={476} cy={126} r={20} strokeOpacity="0.5" />
      </g>
    </svg>
  );
}
