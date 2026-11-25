import { useCallback, useEffect, useMemo, useState } from 'react';
import { tyreTrendRadioCalls } from '@domain/radio';
import { mostUrgentCall, radioFeed } from '@domain/raceStatus';
import { hasReliableForecast } from '@domain/readiness';
import { replayFrames } from '@domain/replay';
import { buildTrends } from '@domain/trends';
import type { RaceState, TelemetrySnapshot } from '@domain/types';
import { asPitWallError, fetchRaceState, fetchSnapshots, type PitWallError } from './api';
import { DebriefPanel } from './components/DebriefPanel';
import { FailureScreen } from './components/FailureScreen';
import { GarageDrawer } from './components/GarageDrawer';
import { HeroStrip } from './components/HeroStrip';
import { LoadingWall } from './components/LoadingWall';
import { EmptyGrid, NoticeStrip } from './components/Notices';
import { QualifyingPanel } from './components/QualifyingPanel';
import { RadioFeed } from './components/RadioFeed';
import { ReplayBar } from './components/ReplayBar';
import { SettingsPanel } from './components/SettingsPanel';
import { ShortcutsHelp, useShortcuts, type ShortcutAction } from './components/Shortcuts';
import { StrategyPanel, type CutRequest } from './components/StrategyPanel';
import { TelemetryTrace, TimingTower } from './components/TimingTower';
import { TopBar } from './components/TopBar';
import { Track } from './components/Track';

export default function App() {
  const [race, setRace] = useState<RaceState | null>(null);
  const [error, setError] = useState<PitWallError | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [cutRequest, setCutRequest] = useState<CutRequest | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [debriefOpen, setDebriefOpen] = useState(false);
  const [garageKey, setGarageKey] = useState<string | null>(null);
  const [keysOpen, setKeysOpen] = useState(false);
  const [replayAt, setReplayAt] = useState<number | null>(null);
  const [replaying, setReplaying] = useState(false);
  const [snapshots, setSnapshots] = useState<TelemetrySnapshot[] | null>(null);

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

  // History is a nice-to-have: load it after the race, and if it fails show no trends
  // rather than an error screen.
  useEffect(() => {
    if (!race) return;
    let live = true;
    setSnapshots(null);
    fetchSnapshots(race.cars)
      .then((s) => live && setSnapshots(s))
      .catch((e) => {
        console.warn('Trend history unavailable', e);
        if (live) setSnapshots([]);
      });
    return () => {
      live = false;
    };
  }, [race]);

  const trends = useMemo(
    () => (race && snapshots ? buildTrends(snapshots, race.cars, new Date(race.generatedAt)) : undefined),
    [race, snapshots],
  );

  const frames = useMemo(
    () => (race && snapshots ? replayFrames(snapshots, race.cars, new Date(race.generatedAt), race.plan) : []),
    [race, snapshots],
  );
  // A fresh race (refresh, new setup) starts live again.
  useEffect(() => {
    setReplayAt(null);
    setReplaying(false);
  }, [race]);
  const exitReplay = useCallback(() => {
    setReplaying(false);
    setReplayAt(null);
  }, []);

  // Trend calls arrive with the history, after the live calls they follow.
  const radio = useMemo(
    () => (race && trends ? [...race.radio, ...tyreTrendRadioCalls(race.cars, trends, new Date(race.generatedAt))] : race?.radio ?? []),
    [race, trends],
  );

  // Start on the car the radio is most worried about, so the circuit panel's
  // telemetry trace shows the biggest problem without a click.
  useEffect(() => {
    if (!race || race.cars.length === 0) return;
    setSelected((s) => (s && race.cars.some((c) => c.epicKey === s) ? s : mostUrgentCall(race.radio)?.epicKey ?? race.cars[0]!.epicKey));
  }, [race]);

  const closeSetup = useCallback(() => setSetupOpen(false), []);
  const closeDebrief = useCallback(() => setDebriefOpen(false), []);
  const closeGarage = useCallback(() => setGarageKey(null), []);
  const openGarage = useCallback((key: string) => {
    setSelected(key);
    setGarageKey(key);
  }, []);
  const simulateCut = useCallback((epicKey: string) => setCutRequest((r) => ({ epicKey, id: (r?.id ?? 0) + 1 })), []);
  const closeKeys = useCallback(() => setKeysOpen(false), []);

  const onShortcut = (a: ShortcutAction) => {
    if (a === 'help') return setKeysOpen(true);
    if (a === 'refresh') return load();
    if (!race) return;
    if (a === 'setup') return setSetupOpen(true);
    if (a === 'debrief') return setDebriefOpen(true);
    if (a === 'replay') {
      if (frames.length < 2) return;
      if (replayAt === null || replayAt >= frames.length - 1) setReplayAt(0);
      return setReplaying((p) => (replayAt === null ? true : !p));
    }
    const cars = race.cars;
    if (cars.length === 0 || race.notices.some((n) => n.severity === 'blocking')) return;
    const at = Math.max(0, cars.findIndex((c) => c.epicKey === selected));
    if (a === 'next' || a === 'prev') {
      setSelected(cars[(at + (a === 'next' ? 1 : cars.length - 1)) % cars.length]!.epicKey);
    } else if (a === 'garage' && selected) {
      openGarage(selected);
    } else if (a === 'cut' && selected && hasReliableForecast(race.notices)) {
      simulateCut(selected);
    }
  };
  const anyDialog = setupOpen || debriefOpen || garageKey !== null || keysOpen;
  useShortcuts(onShortcut, !anyDialog && !error);
  const onSetupSaved = useCallback(() => {
    // New dates change every forecast; the strategy panel remounts with the new race.
    setCutRequest(null);
    setSetupOpen(false);
    load();
  }, [load]);

  if (error) return <FailureScreen error={error} retrying={loading} onRetry={load} />;
  if (!race) return <LoadingWall />;

  const blocking = race.notices.find((n) => n.severity === 'blocking');
  const reliable = hasReliableForecast(race.notices);
  const selectedCar = race.cars.find((c) => c.epicKey === selected);
  const garageCar = race.cars.find((c) => c.epicKey === garageKey);
  const frame = replayAt !== null ? frames[Math.min(replayAt, frames.length - 1)] : undefined;

  return (
    <div className="wall">
      <TopBar race={race} onOpenSetup={() => setSetupOpen(true)} onOpenDebrief={() => setDebriefOpen(true)} onOpenKeys={() => setKeysOpen(true)} />
      {blocking ? (
        <EmptyGrid notice={blocking} onOpenSetup={() => setSetupOpen(true)} onRefresh={load} refreshing={loading} />
      ) : (
        <>
          <HeroStrip
            forecast={race.forecast}
            reliable={reliable}
            radio={radio}
            cars={race.cars}
            now={race.generatedAt}
            onSelectEpic={openGarage}
            onSimulateCut={simulateCut}
          />
          <NoticeStrip notices={race.notices} />
          <main className="grid">
            <TimingTower cars={race.cars} trends={trends} selected={selected} onSelect={setSelected} onOpen={openGarage} />
            <Track
              cars={frame ? frame.cars : race.cars}
              selected={selected}
              onSelect={setSelected}
              plan={frame ? frame.elapsed : race.plan?.elapsed}
              replayDate={frame && !frame.live ? frame.date : undefined}
              actions={
                frames.length > 1 && replayAt === null ? (
                  <button
                    type="button"
                    className="ghost-btn small"
                    onClick={() => {
                      setReplayAt(0);
                      setReplaying(true);
                    }}
                  >
                    ▶ Replay {frames.length - 1} days
                  </button>
                ) : undefined
              }
            >
              {frame && replayAt !== null && (
                <ReplayBar frames={frames} index={replayAt} playing={replaying} onIndex={setReplayAt} onPlaying={setReplaying} onExit={exitReplay} />
              )}
              {selectedCar && <TelemetryTrace car={selectedCar} trend={trends?.[selectedCar.epicKey]} onOpenGarage={openGarage} />}
            </Track>
            <RadioFeed calls={radioFeed(radio)} />
            <StrategyPanel
              key={race.generatedAt}
              cars={race.cars}
              gains={race.cutGains}
              forecast={race.forecast}
              enabled={reliable}
              request={cutRequest}
            />
            <QualifyingPanel qualifying={race.qualifying} onOpenSetup={() => setSetupOpen(true)} />
          </main>
        </>
      )}
      {setupOpen && <SettingsPanel onClose={closeSetup} onSaved={onSetupSaved} />}
      {debriefOpen && <DebriefPanel race={race} onClose={closeDebrief} />}
      {keysOpen && <ShortcutsHelp onClose={closeKeys} />}
      {garageCar && (
        <GarageDrawer
          car={garageCar}
          trend={trends?.[garageCar.epicKey]}
          gain={race.cutGains.find((g) => g.epicKey === garageCar.epicKey)}
          calls={radio.filter((c) => c.epicKey === garageCar.epicKey)}
          elapsed={race.plan?.elapsed}
          canSimulate={reliable && !blocking}
          onSimulateCut={simulateCut}
          onClose={closeGarage}
        />
      )}
    </div>
  );
}
