import { useCallback, useEffect, useRef, useState } from 'react';
import { SoundEngine, type AudioSettings } from './audio/SoundEngine';
import {
  AI,
  COMBAT,
  type BuildingTypeId,
  type MapPresetId,
  type TechCategory,
  type TechId,
} from './config/balance';
import { GameEngine } from './engine/GameEngine';
import type {
  ActionFailureReason,
  ActionResult,
  EngineSoundEvent,
  GameSnapshot,
  MultiplayerCommand,
  ProductionLine,
  TileHoverInfo,
} from './engine/types';
import {
  LobbyService,
  type LobbyRow,
  type MatchStartPayload,
} from './net/LobbyService';
import { getClientId } from './net/supabaseClient';
import { BottomPanel } from './ui/BottomPanel';
import { EndScreen } from './ui/EndScreen';
import { GameCanvas, type GameCanvasHandle } from './ui/GameCanvas';
import { HomeScreen } from './ui/HomeScreen';
import { Leaderboard } from './ui/Leaderboard';
import { LobbyScreen } from './ui/LobbyScreen';
import { TechModal } from './ui/TechModal';
import { TopBar } from './ui/TopBar';

type AppScreen = 'HOME' | 'LOBBY' | 'GAME';

const FAILURE_MESSAGES: Partial<Record<ActionFailureReason, string>> = {
  WATER_TILE: 'Zone maritime : cliquez sur un territoire terrestre.',
  INSUFFICIENT_TROOPS: 'Troupes insuffisantes pour cette action.',
  NO_BORDER: 'Aucune frontière terrestre partagée (et cible non côtière).',
  NO_COAST: 'Aucun port côtier disponible pour lancer un débarquement.',
  NO_SEA_ROUTE: 'Aucune route maritime praticable vers cette côte.',
  INSUFFICIENT_GOLD: 'Or insuffisant.',
  NOT_OWNED: 'Vous devez construire sur votre territoire.',
  TOO_CLOSE_BUILDING: 'Trop proche d’un autre bâtiment existant.',
  BUILDING_EXISTS: 'Un bâtiment occupe déjà cette tuile.',
  TECH_LOCKED: 'Recherchez « Tours Radar » dans l’arbre Civil.',
  TECH_BUSY: 'Un emplacement de recherche est déjà occupé.',
  TECH_PREREQ: 'Prérequis technologique manquant.',
  TECH_EXCLUSIVE: 'Exclu par votre choix de doctrine.',
};

export function App() {
  const engineRef = useRef<GameEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new GameEngine({
      botCount: AI.DEFAULT_BOT_COUNT,
      playerName: 'République',
      playerColorIndex: 0,
      mapPreset: 'continents',
    });
  }
  const engine = engineRef.current;

  const soundRef = useRef<SoundEngine | null>(null);
  if (!soundRef.current) soundRef.current = new SoundEngine();
  const sound = soundRef.current;

  const lobbyServiceRef = useRef<LobbyService | null>(null);
  if (!lobbyServiceRef.current) lobbyServiceRef.current = new LobbyService();
  const lobbyService = lobbyServiceRef.current;

  const canvasHandleRef = useRef<GameCanvasHandle | null>(null);

  const initialLobbyParam =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('lobby')
      : null;

  const [screen, setScreen] = useState<AppScreen>(initialLobbyParam ? 'LOBBY' : 'HOME');
  const [snapshot, setSnapshot] = useState<GameSnapshot>(() => engine.getSnapshot());
  const [attackRatio, setAttackRatio] = useState<number>(COMBAT.ATTACK_RATIO_DEFAULT);
  const [buildMode, setBuildMode] = useState<BuildingTypeId | null>(null);
  const [techOpen, setTechOpen] = useState(false);
  const [techTab, setTechTab] = useState<TechCategory>('military');
  const [hoverTile, setHoverTile] = useState<TileHoverInfo | null>(null);
  const [fps, setFps] = useState<number>(60);
  const [toast, setToast] = useState<string | null>(null);
  const [resetSignal, setResetSignal] = useState<number>(0);
  const [audioSettings, setAudioSettings] = useState<AudioSettings>(() => sound.getSettings());

  const [playerName, setPlayerName] = useState(engine.playerName);
  const [playerColorIndex, setPlayerColorIndex] = useState(engine.playerColorIndex);
  const [botCount, setBotCount] = useState(engine.botCount);
  const [mapPreset, setMapPreset] = useState<MapPresetId>(engine.mapPreset);
  const [seed, setSeed] = useState<number>(engine.seed);

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    const onFirstGesture = () => sound.unlock();
    window.addEventListener('pointerdown', onFirstGesture, { once: true });
    window.addEventListener('keydown', onFirstGesture, { once: true });
    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, [sound]);

  const handleAudioChange = useCallback(
    (patch: Partial<AudioSettings>) => {
      sound.unlock();
      setAudioSettings(sound.updateSettings(patch));
    },
    [sound]
  );

  const handleSoundEvents = useCallback(
    (events: EngineSoundEvent[], inCombat: boolean) => {
      sound.setCombatIntensity(inCombat);
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        sound.play(ev === 'tech_done' ? 'factory_captured' : ev);
      }
    },
    [sound]
  );

  const syncSnapshot = useCallback(() => {
    setSnapshot(engine.getSnapshot());
  }, [engine]);

  const handleActionResult = useCallback(
    (result: ActionResult) => {
      if (result.ok || !result.reason) return;
      const msg = FAILURE_MESSAGES[result.reason];
      if (msg) showToast(msg);
    },
    [showToast]
  );

  const dispatchCommand = useCallback(
    (cmd: MultiplayerCommand): ActionResult => {
      const res = engine.applyCommand(engine.playerFactionId, cmd);
      if (res.ok && engine.isMultiplayer) {
        lobbyService.broadcastCommand(engine.playerFactionId, cmd);
      }
      return res;
    },
    [engine, lobbyService]
  );

  const handleMapAttack = useCallback(
    (worldX: number, worldY: number, ratio: number): ActionResult => {
      if (engine.phase === 'SPAWN') {
        const res = engine.spawnPlayer(worldX, worldY);
        syncSnapshot();
        return res;
      }
      return dispatchCommand({
        type: 'ATTACK',
        x: Math.floor(worldX),
        y: Math.floor(worldY),
        ratio,
      });
    },
    [engine, dispatchCommand, syncSnapshot]
  );

  const handlePlaceBuilding = useCallback(
    (type: BuildingTypeId, worldX: number, worldY: number): ActionResult => {
      return dispatchCommand({
        type: 'BUILD',
        buildingType: type,
        x: Math.floor(worldX),
        y: Math.floor(worldY),
      });
    },
    [dispatchCommand]
  );

  const handleStartTech = useCallback(
    (techId: TechId) => {
      const res = dispatchCommand({ type: 'START_TECH', techId });
      handleActionResult(res);
      syncSnapshot();
    },
    [dispatchCommand, handleActionResult, syncSnapshot]
  );

  const handleOpenTech = useCallback(
    (tab: TechCategory) => {
      sound.play('click');
      setTechTab(tab);
      setTechOpen(true);
    },
    [sound]
  );

  const handleChangeMapPreset = (preset: MapPresetId) => {
    sound.play('click');
    setMapPreset(preset);
    engine.setPlayerConfig(playerName, playerColorIndex, botCount, preset);
    syncSnapshot();
  };

  const handleChangeSeed = (nextSeed: number) => {
    setSeed(nextSeed);
    engine.reset({
      seed: nextSeed,
      mapPreset,
      playerName,
      playerColorIndex,
      botCount,
    });
    syncSnapshot();
  };

  const handlePlaySolo = useCallback(() => {
    sound.unlock();
    sound.play('click');
    engine.reset({
      seed,
      mapPreset,
      playerName,
      playerColorIndex,
      botCount,
    });
    setBuildMode(null);
    setTechOpen(false);
    setHoverTile(null);
    setToast(null);
    setResetSignal((n) => n + 1);
    setScreen('GAME');
    syncSnapshot();
  }, [engine, sound, seed, mapPreset, playerName, playerColorIndex, botCount, syncSnapshot]);

  const handleNewRandomMap = useCallback(() => {
    const nextSeed = Math.floor(Math.random() * 999999) + 1;
    setSeed(nextSeed);
    engine.reset({
      seed: nextSeed,
      mapPreset,
      playerName,
      playerColorIndex,
      botCount,
    });
    setBuildMode(null);
    setTechOpen(false);
    setResetSignal((n) => n + 1);
    setHoverTile(null);
    setToast(null);
    syncSnapshot();
  }, [engine, mapPreset, playerName, playerColorIndex, botCount, syncSnapshot]);

  const handleGoHome = useCallback(() => {
    sound.play('click');
    void lobbyService.unsubscribe();
    sound.setCombatIntensity(false);
    setBuildMode(null);
    setTechOpen(false);
    setHoverTile(null);
    setToast(null);
    engine.reset({
      seed,
      mapPreset,
      playerName,
      playerColorIndex,
      botCount,
    });
    setScreen('HOME');
    syncSnapshot();
  }, [engine, lobbyService, sound, seed, mapPreset, playerName, playerColorIndex, botCount, syncSnapshot]);

  const handleMatchStart = useCallback(
    (lobby: LobbyRow, payload: MatchStartPayload) => {
      sound.unlock();
      sound.play('spawn');
      const localClientId = getClientId();

      lobbyService.subscribeToLobby(lobby.id, {
        onLobbyUpdated: () => {},
        onPlayersChanged: () => {},
        onMatchStart: () => {},
        onCommand: (msg) => {
          if (msg.clientId === localClientId) return;
          engine.applyCommand(msg.factionId, msg.cmd);
        },
      });

      engine.startMultiplayerMatch(payload.players, localClientId, {
        seed: payload.seed,
        mapPreset: payload.mapPreset,
        botCount: payload.botCount,
      });

      setMapPreset(payload.mapPreset);
      setSeed(payload.seed);
      setBuildMode(null);
      setTechOpen(false);
      setHoverTile(null);
      setToast(null);
      setResetSignal((n) => n + 1);
      setScreen('GAME');
      syncSnapshot();
    },
    [engine, lobbyService, sound, syncSnapshot]
  );

  const handleCancelAttack = useCallback(
    (id: number) => {
      dispatchCommand({ type: 'CANCEL_ATTACK', attackId: id });
      syncSnapshot();
    },
    [dispatchCommand, syncSnapshot]
  );

  const handleCancelNaval = useCallback(
    (id: number) => {
      dispatchCommand({ type: 'CANCEL_NAVAL', navalId: id });
      syncSnapshot();
    },
    [dispatchCommand, syncSnapshot]
  );

  const handleSliderChange = useCallback(
    (line: ProductionLine, value: number) => {
      dispatchCommand({ type: 'SLIDER', line, value });
      syncSnapshot();
    },
    [dispatchCommand, syncSnapshot]
  );

  const handleToggleLock = useCallback(
    (line: ProductionLine) => {
      sound.play('click');
      dispatchCommand({ type: 'LOCK', line });
      syncSnapshot();
    },
    [dispatchCommand, sound, syncSnapshot]
  );

  const handleToggleStockUse = useCallback(
    (line: ProductionLine) => {
      sound.play('click');
      dispatchCommand({ type: 'TOGGLE_STOCK', line });
      syncSnapshot();
    },
    [dispatchCommand, sound, syncSnapshot]
  );

  const handleToggleBuildMode = useCallback(
    (type: BuildingTypeId) => {
      sound.play('click');
      setBuildMode((cur) => (cur === type ? null : type));
    },
    [sound]
  );

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#050c17]">
      <GameCanvas
        ref={canvasHandleRef}
        engine={engine}
        attackRatio={attackRatio}
        buildMode={buildMode}
        resetSignal={resetSignal}
        showOverlays={screen === 'GAME'}
        onSnapshot={syncSnapshot}
        onHoverTile={setHoverTile}
        onActionResult={handleActionResult}
        onFps={setFps}
        onAttackRatioShortcut={setAttackRatio}
        onBuildModeShortcut={setBuildMode}
        onOpenTechShortcut={handleOpenTech}
        onMapAttack={handleMapAttack}
        onPlaceBuilding={handlePlaceBuilding}
        onSoundEvents={handleSoundEvents}
      />

      {screen === 'HOME' && (
        <HomeScreen
          playerName={playerName}
          playerColorIndex={playerColorIndex}
          botCount={botCount}
          mapPreset={mapPreset}
          seed={seed}
          audioSettings={audioSettings}
          onChangePlayerName={setPlayerName}
          onChangeColor={setPlayerColorIndex}
          onChangeBotCount={setBotCount}
          onChangeMapPreset={handleChangeMapPreset}
          onChangeSeed={handleChangeSeed}
          onAudioChange={handleAudioChange}
          onPlaySolo={handlePlaySolo}
          onOpenLobbies={() => {
            sound.unlock();
            sound.play('click');
            setScreen('LOBBY');
          }}
        />
      )}

      {screen === 'LOBBY' && (
        <LobbyScreen
          lobbyService={lobbyService}
          playerName={playerName}
          playerColorIndex={playerColorIndex}
          defaultMapPreset={mapPreset}
          defaultSeed={seed}
          defaultBotCount={botCount}
          initialJoinCode={initialLobbyParam}
          audioSettings={audioSettings}
          onAudioChange={handleAudioChange}
          onBackHome={handleGoHome}
          onMatchStart={handleMatchStart}
        />
      )}

      {screen === 'GAME' && (
        <>
          <TopBar
            snapshot={snapshot}
            audioSettings={audioSettings}
            onAudioChange={handleAudioChange}
            onNewMap={handleNewRandomMap}
            onGoHome={handleGoHome}
            onToggleStockUse={handleToggleStockUse}
            onOpenTechMil={() => handleOpenTech('military')}
          />

          <Leaderboard
            snapshot={snapshot}
            fps={fps}
            audioSettings={audioSettings}
            onAudioChange={handleAudioChange}
            onGoHome={handleGoHome}
            onRestart={handleNewRandomMap}
          />

          <BottomPanel
            snapshot={snapshot}
            attackRatio={attackRatio}
            buildMode={buildMode}
            hoverTile={hoverTile}
            toast={toast}
            onChangeAttackRatio={setAttackRatio}
            onCancelAttack={handleCancelAttack}
            onCancelNaval={handleCancelNaval}
            onSliderChange={handleSliderChange}
            onToggleLock={handleToggleLock}
            onToggleBuildMode={handleToggleBuildMode}
            onOpenTech={handleOpenTech}
            onZoomIn={() => canvasHandleRef.current?.zoomIn()}
            onZoomOut={() => canvasHandleRef.current?.zoomOut()}
            onResetView={() => canvasHandleRef.current?.resetView()}
          />

          {snapshot.playerTech && (
            <TechModal
              open={techOpen}
              tab={techTab}
              techSnapshot={snapshot.playerTech}
              onChangeTab={setTechTab}
              onStartTech={handleStartTech}
              onClose={() => setTechOpen(false)}
            />
          )}

          <EndScreen
            snapshot={snapshot}
            onReplay={snapshot.isMultiplayer ? handleGoHome : handleNewRandomMap}
          />
        </>
      )}
    </main>
  );
}
