import { useEffect, useState } from 'react';
import type { RaceState, StrategyResult } from '@domain/types';
import { fetchRaceState } from './api';
import { ForecastPanel } from './components/ForecastPanel';
import { RadioFeed } from './components/RadioFeed';
import { StrategyPanel } from './components/StrategyPanel';
import { TimingTower } from './components/TimingTower';
import { TopBar } from './components/TopBar';
import { Track } from './components/Track';

export default function App() {
  const [race, setRace] = useState<RaceState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [strategy, setStrategy] = useState<StrategyResult | null>(null);

  useEffect(() => {
    fetchRaceState().then(setRace).catch((e) => setError(String(e?.message ?? e)));
  }, []);

  if (error) return <div className="splash tone-alert">TELEMETRY LOST · {error}</div>;
  if (!race) return <div className="splash">ACQUIRING TELEMETRY…</div>;

  return (
    <div className="wall">
      <TopBar race={race} />
      <main className="grid">
        <TimingTower cars={race.cars} selected={selected} onSelect={setSelected} />
        <Track cars={race.cars} selected={selected} onSelect={setSelected} />
        <RadioFeed calls={race.radio} />
        <ForecastPanel forecast={strategy?.scenario ?? race.forecast} compare={strategy ? strategy.baseline : undefined} />
        <StrategyPanel cars={race.cars} onResult={setStrategy} />
      </main>
    </div>
  );
}
