import { useCallback, useEffect, useState } from 'react';
import type { RaceState, StrategyResult } from '@domain/types';
import { fetchRaceState } from './api';
import { ForecastPanel } from './components/ForecastPanel';
import { RadioFeed } from './components/RadioFeed';
import { SettingsPanel } from './components/SettingsPanel';
import { StrategyPanel } from './components/StrategyPanel';
import { TimingTower } from './components/TimingTower';
import { TopBar } from './components/TopBar';
import { Track } from './components/Track';

export default function App() {
  const [race, setRace] = useState<RaceState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [strategy, setStrategy] = useState<StrategyResult | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);

  const load = useCallback(() => {
    fetchRaceState()
      .then((r) => {
        setRace(r);
        setError(null);
      })
      .catch((e) => setError(String(e?.message ?? e)));
  }, []);

  useEffect(load, [load]);

  const closeSetup = useCallback(() => setSetupOpen(false), []);
  const onSetupSaved = useCallback(() => {
    // New dates change every forecast, so any open what-if result is stale.
    setStrategy(null);
    setSetupOpen(false);
    load();
  }, [load]);

  if (error) return <div className="splash tone-alert">TELEMETRY LOST · {error}</div>;
  if (!race) return <div className="splash">ACQUIRING TELEMETRY…</div>;

  return (
    <div className="wall">
      <TopBar race={race} onOpenSetup={() => setSetupOpen(true)} />
      <main className="grid">
        <TimingTower cars={race.cars} selected={selected} onSelect={setSelected} />
        <Track cars={race.cars} selected={selected} onSelect={setSelected} />
        <RadioFeed calls={race.radio} />
        <ForecastPanel forecast={strategy?.scenario ?? race.forecast} compare={strategy ? strategy.baseline : undefined} />
        <StrategyPanel key={race.generatedAt} cars={race.cars} onResult={setStrategy} />
      </main>
      {setupOpen && <SettingsPanel onClose={closeSetup} onSaved={onSetupSaved} />}
    </div>
  );
}
