import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { tyreTrendRadioCalls } from '@domain/radio';
import { mostUrgentCall, radioFeed } from '@domain/raceStatus';
import { hasReliableForecast } from '@domain/readiness';
import { replayFrames, replayRadio } from '@domain/replay';
import { buildTrends } from '@domain/trends';
import type { RaceState, TelemetrySnapshot } from '@domain/types';
import { asPitWallError, fetchContext, fetchRaceState, fetchSnapshots, setDemo, undoBox, type BoxOutcome, type PitWallError } from './api';
import { contextRadioCalls, type RaceContext } from '@domain/context';
import { DemoBanner, PanelBoundary, Toast, type ToastMessage } from './components/Feedback';
import { FAILURE_COPY } from '@domain/failure';
import { FailureScreen } from './components/FailureScreen';
import { FirstRunTour, tourSeen } from './components/FirstRunTour';
import { HeroStrip } from './components/HeroStrip';
import { LoadingWall } from './components/LoadingWall';
import { EmptyGrid, NoticeStrip } from './components/Notices';
import { QualifyingPanel } from './components/QualifyingPanel';
import { RadioFeed } from './components/RadioFeed';
import { ReplayBar } from './components/ReplayBar';
import { ShortcutsHelp, useShortcuts, type ShortcutAction } from './components/Shortcuts';
import { StrategyPanel, type CutRequest } from './components/StrategyPanel';
import { TelemetryTrace, TimingTower } from './components/TimingTower';
import { TopBar } from './components/TopBar';
import { Track } from './components/Track';
import { plural } from '@domain/format';

// Dialogs load after the wall has painted (and are prefetched once it has), so the
// first paint inside Jira only waits for what is on screen.
const loadSettings = () => import('./components/SettingsPanel');
const loadDebrief = () => import('./components/DebriefPanel');
const loadGarage = () => import('./components/GarageDrawer');
const SettingsPanel = lazy(() => loadSettings().then((m) => ({ default: m.SettingsPanel })));
const DebriefPanel = lazy(() => loadDebrief().then((m) => ({ default: m.DebriefPanel })));
const GarageDrawer = lazy(() => loadGarage().then((m) => ({ default: m.GarageDrawer })));

/** Shown for the moment a dialog's code is still on its way: a calm card, never a blank screen. */
function DialogLoading({ name }: { name: string }) {
  return (
    <div className="modal-backdrop">
      <div className="modal dialog-loading" role="status">
        <span className="pulse-dot" aria-hidden="true" /> Opening {name}…
      </div>
    </div>
  );
}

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
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const [findRequest, setFindRequest] = useState(0);
  const [tourOpen, setTourOpen] = useState(false);
  const clearToast = useCallback(() => setToast(null), []);
  const say = useCallback((text: string, tone: ToastMessage['tone'] = 'ok', action?: ToastMessage['action']) => {
    setToast({ id: Date.now(), text, tone, action });
  }, []);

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

  // Once the wall is up, fetch the dialogs in the background so they open instantly.
  const ready = race !== null;
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => void Promise.all([loadGarage(), loadDebrief(), loadSettings()]).catch(() => undefined), 300);
    return () => clearTimeout(t);
  }, [ready]);

  /** Demo on or off: the server remembers it per project, so Rovo answers about the same race. */
  const switchDemo = useCallback((on: boolean) => {
    setDemoBusy(true);
    setDemo(on)
      .then((r) => {
        setGarageKey(null);
        setCutRequest(null);
        setRace(r);
        setError(null);
        say(on ? 'Demo race loaded. Everything works; nothing touches your Jira.' : 'Back to your live race.', 'accent');
      })
      .catch((e) => say(FAILURE_COPY[asPitWallError(e).code].hint, 'warn'))
      .finally(() => setDemoBusy(false));
  }, [say]);

  /** After a confirmed box: say what happened, offer undo, and reload so the wall shows the new sprint. */
  const onBoxed = useCallback((o: BoxOutcome) => {
    if (o.status === 'demo') return say(`Demo mode: nothing was changed in Jira. In a live race, ${o.items !== undefined ? plural(o.items, 'item') : 'its open items'} would now be in ${o.sprint ?? 'the next sprint'}.`, 'accent');
    if (o.status !== 'done') return;
    const moves = o.undo ?? [];
    say(`Boxed ${o.issueKey}: ${plural(o.items ?? moves.length, 'item')} moved to ${o.sprint ?? 'the next sprint'}.`, 'ok', moves.length ? {
      label: 'Undo',
      run: () => {
        undoBox(moves)
          .then((u) => say(`Undone: ${plural(u.items, 'item')} back in the current sprint.`, 'accent'))
          .then(load)
          .catch((e) => say(`Undo failed: ${FAILURE_COPY[asPitWallError(e).code].hint}`, 'warn'));
      },
    } : undefined);
    load();
  }, [say, load]);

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

  // Teamwork Graph context, also after the race and also optional: no context is never an error.
  const [raceContext, setRaceContext] = useState<RaceContext | null>(null);
  useEffect(() => {
    if (!race) return;
    let live = true;
    setRaceContext(null);
    fetchContext()
      .then((c) => live && setRaceContext(c))
      .catch((e) => console.warn('Teamwork Graph context unavailable', e));
    return () => {
      live = false;
    };
  }, [race]);
  const contextByEpic = useMemo(
    () => (raceContext?.available ? Object.fromEntries(raceContext.epics.map((e) => [e.epicKey, e])) : undefined),
    [raceContext],
  );

  const trends = useMemo(
    () => (race && snapshots ? buildTrends(snapshots, race.cars, new Date(race.generatedAt)) : undefined),
    [race, snapshots],
  );

  const frames = useMemo(
    () => (race && snapshots ? replayFrames(snapshots, race.cars, new Date(race.generatedAt), race.plan) : []),
    [race, snapshots],
  );
  const replayCalls = useMemo(() => replayRadio(frames), [frames]);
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
  const radio = useMemo(() => {
    if (!race) return [];
    const now = new Date(race.generatedAt);
    const names = Object.fromEntries(race.cars.map((c) => [c.epicKey, c.name]));
    return [
      ...race.radio,
      ...(raceContext ? contextRadioCalls(raceContext, names, now) : []),
      ...(trends ? tyreTrendRadioCalls(race.cars, trends, now) : []),
    ];
  }, [race, trends, raceContext]);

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
  const closeTour = useCallback(() => setTourOpen(false), []);
  const startTour = useCallback(() => {
    setKeysOpen(false);
    setTourOpen(true);
  }, []);

  // First open of a race with cars on track: offer the tour once per browser.
  const tourReady = !!race && !race.notices.some((n) => n.severity === 'blocking');
  useEffect(() => {
    if (tourReady && !tourSeen()) setTourOpen(true);
  }, [tourReady]);

  const onShortcut = (a: ShortcutAction) => {
    if (a === 'help') return setKeysOpen(true);
    if (a === 'refresh') return load();
    if (!race) return;
    if (a === 'tour') return tourReady ? setTourOpen(true) : undefined;
    if (a === 'setup') return race.source === 'demo' ? undefined : setSetupOpen(true);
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
  const anyModal = setupOpen || debriefOpen || garageKey !== null || keysOpen;
  const anyDialog = anyModal || tourOpen;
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
  const demo = race.source === 'demo';

  return (
    <div className="wall">
      <TopBar
        race={race}
        onOpenSetup={() => setSetupOpen(true)}
        onOpenDebrief={() => setDebriefOpen(true)}
        onOpenKeys={() => setKeysOpen(true)}
        onLoadDemo={() => switchDemo(true)}
      />
      {demo && <DemoBanner onExit={() => switchDemo(false)} busy={demoBusy} />}
      {blocking ? (
        <EmptyGrid
          notice={blocking}
          onOpenSetup={() => setSetupOpen(true)}
          onRefresh={load}
          refreshing={loading}
          onLoadDemo={() => switchDemo(true)}
          demoBusy={demoBusy}
        />
      ) : (
        <>
          <PanelBoundary name="Race status" className="hero-failed">
          <HeroStrip
            forecast={race.forecast}
            reliable={reliable}
            radio={radio}
            cars={race.cars}
            now={race.generatedAt}
            targetAuto={race.plan?.targetAuto}
            onOpenSetup={demo ? undefined : () => setSetupOpen(true)}
            onSelectEpic={openGarage}
            onSimulateCut={simulateCut}
          />
          </PanelBoundary>
          <NoticeStrip notices={race.notices} />
          <main className="grid">
            <PanelBoundary name="Timing tower">
              <TimingTower cars={race.cars} trends={trends} context={contextByEpic} selected={selected} onSelect={setSelected} onOpen={openGarage} />
            </PanelBoundary>
            <PanelBoundary name="Circuit">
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
            </PanelBoundary>
            <PanelBoundary name="Radio">
              <RadioFeed
                calls={frame && !frame.live ? replayCalls.filter((c) => c.frame <= replayAt!).reverse() : radioFeed(radio)}
                replayDate={frame && !frame.live ? frame.date : undefined}
              />
            </PanelBoundary>
            <PanelBoundary name="Strategy call">
              <StrategyPanel
                key={race.generatedAt}
                cars={race.cars}
                gains={race.cutGains}
                forecast={race.forecast}
                enabled={reliable}
                request={cutRequest}
                findRequest={findRequest}
              />
            </PanelBoundary>
            <PanelBoundary name="Qualifying">
              <QualifyingPanel qualifying={race.qualifying} onOpenSetup={() => setSetupOpen(true)} />
            </PanelBoundary>
          </main>
        </>
      )}
      {setupOpen && <PanelBoundary name="Race setup"><Suspense fallback={<DialogLoading name="race setup" />}><SettingsPanel onClose={closeSetup} onSaved={onSetupSaved} /></Suspense></PanelBoundary>}
      {debriefOpen && <PanelBoundary name="Debrief"><Suspense fallback={<DialogLoading name="the debrief" />}><DebriefPanel race={race} onClose={closeDebrief} /></Suspense></PanelBoundary>}
      {keysOpen && <ShortcutsHelp onClose={closeKeys} onTour={tourReady ? startTour : undefined} />}
      {tourOpen && tourReady && !anyModal && <FirstRunTour onClose={closeTour} />}
      <Toast toast={toast} onDone={clearToast} />
      {garageCar && (
        <PanelBoundary name="Garage">
        <Suspense fallback={<DialogLoading name="the garage" />}>
        <GarageDrawer
          car={garageCar}
          trend={trends?.[garageCar.epicKey]}
          gain={race.cutGains.find((g) => g.epicKey === garageCar.epicKey)}
          calls={radio.filter((c) => c.epicKey === garageCar.epicKey)}
          elapsed={race.plan?.elapsed}
          canSimulate={reliable && !blocking}
          onSimulateCut={simulateCut}
          onClose={closeGarage}
          demo={demo}
          onBoxed={onBoxed}
          context={contextByEpic?.[garageCar.epicKey]}
        />
        </Suspense>
        </PanelBoundary>
      )}
    </div>
  );
}
