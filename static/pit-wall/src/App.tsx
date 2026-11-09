import { useCallback, useEffect, useState } from 'react';
import { hasReliableForecast } from '@domain/readiness';
import type { RaceState, StrategyResult } from '@domain/types';
import { asPitWallError, fetchRaceState, type PitWallError } from './api';
import { FailureScreen } from './components/FailureScreen';
import { ForecastPanel } from './components/ForecastPanel';
import { EmptyGrid, NoticeStrip } from './components/Notices';
import { RadioFeed } from './components/RadioFeed';
import { SettingsPanel } from './components/SettingsPanel';
import { StrategyPanel } from './components/StrategyPanel';
import { TimingTower } from './components/TimingTower';
import { TopBar } from './components/TopBar';
import { Track } from './components/Track';

export default function App() {
  const [race, setRace] = useState<RaceState | null>(null);
  const [error, setError] = useState<PitWallError | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [strategy, setStrategy] = useState<StrategyResult | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    fetchRaceState()
      .then((r) => {
        setRace(r);
        setError(null);
      })
      .catch((e) => setError(asPitWallError(e)))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  const closeSetup = useCallback(() => setSetupOpen(false), []);
  const onSetupSaved = useCallback(() => {
    // New dates change every forecast, so any open what-if result is stale.
    setStrategy(null);
    setSetupOpen(false);
    load();
  }, [load]);

  if (error) return <FailureScreen error={error} retrying={loading} onRetry={load} />;
  if (!race) return <div className="splash" role="status">ACQUIRING TELEMETRY…</div>;

  const blocking = race.notices.find((n) => n.severity === 'blocking');
  const reliable = hasReliableForecast(race.notices);

  return (
    <div className="wall">
      <TopBar race={race} reliable={reliable} onOpenSetup={() => setSetupOpen(true)} />
      {blocking ? (
        <EmptyGrid notice={blocking} onOpenSetup={() => setSetupOpen(true)} onRefresh={load} refreshing={loading} />
      ) : (
        <>
          <NoticeStrip notices={race.notices} />
          <main className="grid">
            <TimingTower cars={race.cars} selected={selected} onSelect={setSelected} />
            <Track cars={race.cars} selected={selected} onSelect={setSelected} />
            <RadioFeed calls={race.radio} />
            <ForecastPanel
              forecast={strategy?.scenario ?? race.forecast}
              compare={strategy ? strategy.baseline : undefined}
              reliable={reliable}
            />
            <StrategyPanel key={race.generatedAt} cars={race.cars} enabled={reliable} onResult={setStrategy} />
          </main>
        </>
      )}
      {setupOpen && <SettingsPanel onClose={closeSetup} onSaved={onSetupSaved} />}
    </div>
  );
}
