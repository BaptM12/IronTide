import { useCallback, useEffect, useRef, useState } from 'react';
import { SoundEngine, type AudioSettings } from './audio/SoundEngine';
import {
  AI,
  COMBAT,
  type BuildingTypeId,
  type MapPresetId,
  type TechCategory,
  type TechId,
  type UnitTypeId,
} from './config/balance';
import { GameEngine } from './engine/GameEngine';
import type {
  ActionFailureReason,
  ActionResult,
  EngineSoundEvent,
  FactionSummary,
  GameSnapshot,
  MultiplayerCommand,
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
import { NationContextMenu } from './ui/NationContextMenu';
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
  TECH_LOCKED: 'Technologie requise dans l’arbre de recherche.',
  TECH_BUSY: 'Un emplacement de recherche est déjà occupé.',
  TECH_PREREQ: 'Prérequis technologique manquant.',
  TECH_EXCLUSIVE: 'Exclu par votre choix de doctrine.',
  ALLY_BLOCKED: 'Impossible d’attaquer un allié ! Rompez l’alliance d’abord.',
  UNIT_CAP: 'Limite d’unités atteinte : construisez des Usines Militaires.',
  QUEUE_FULL: 'File de production pleine (max 5).',
  NO_AIRCRAFT: 'Construisez une Escadrille dans l’onglet Unités.',
  AIR_COOLDOWN: 'Escadrille en recharge (12s).',
  MAX_ALLIES: 'Nombre maximum d’alliés atteint (3).',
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
  const [airStrikeMode, setAirStrikeMode] = useState<boolean>(false);
  const [contextTarget, setContextTarget] = useState<{
    factionId: number;
    x: number;
    y: number;
  } | null>(null);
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

  const handleMapAirStrike = useCallback(
    (worldX: number, worldY: number): ActionResult => {
      return dispatchCommand({
        type: 'LAUNCH_AIR_STRIKE',
        x: Math.floor(worldX),
        y: Math.floor(worldY),
      });
    },
    [dispatchCommand]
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

  const handleQueueUnit = useCallback(
    (unitType: UnitTypeId) => {
      sound.play('click');
      const res = dispatchCommand({ type: 'QUEUE_UNIT', unitType });
      handleActionResult(res);
      syncSnapshot();
    },
    [dispatchCommand, handleActionResult, sound, syncSnapshot]
  );

  const handleCancelQueueItem = useCallback(
    (itemId: number) => {
      dispatchCommand({ type: 'CANCEL_QUEUE', itemId });
      syncSnapshot();
    },
    [dispatchCommand, syncSnapshot]
  );

  const handleToggleAutoProduce = useCallback(
    (unitType: UnitTypeId) => {
      sound.play('click');
      const res = dispatchCommand({ type: 'SET_AUTO_PRODUCE', unitType });
      handleActionResult(res);
      syncSnapshot();
    },
    [dispatchCommand, handleActionResult, sound, syncSnapshot]
  );

  const handleProposeAlliance = useCallback(
    (targetId: number) => {
      sound.play('click');
      const res = dispatchCommand({ type: 'PROPOSE_ALLIANCE', targetId });
      handleActionResult(res);
      syncSnapshot();
    },
    [dispatchCommand, handleActionResult, sound, syncSnapshot]
  );

  const handleRespondOffer = useCallback(
    (offerId: number, accept: boolean) => {
      sound.play('click');
      const res = dispatchCommand({ type: 'RESPOND_ALLIANCE', offerId, accept });
      handleActionResult(res);
      syncSnapshot();
    },
    [dispatchCommand, handleActionResult, sound, syncSnapshot]
  );

  const handleBreakAlliance = useCallback(
    (targetId: number) => {
      sound.play('click');
      const res = dispatchCommand({ type: 'BREAK_ALLIANCE', targetId });
      handleActionResult(res);
      syncSnapshot();
    },
    [dispatchCommand, handleActionResult, sound, syncSnapshot]
  );

  const handleSendAid = useCallback(
    (targetId: number) => {
      sound.play('click');
      const res = dispatchCommand({ type: 'SEND_AID', targetId });
      handleActionResult(res);
      syncSnapshot();
    },
    [dispatchCommand, handleActionResult, sound, syncSnapshot]
  );

  const handleNationContextMenu = useCallback(
    (factionId: number, clientX: number, clientY: number) => {
      setContextTarget({ factionId, x: clientX, y: clientY });
    },
    []
  );

  const handleSelectNationFromBoard = useCallback(
    (faction: FactionSummary, clientX: number, clientY: number) => {
      setContextTarget({ factionId: faction.id, x: clientX - 210, y: clientY });
    },
    []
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
    setAirStrikeMode(false);
    setContextTarget(null);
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
    setAirStrikeMode(false);
    setContextTarget(null);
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
    setAirStrikeMode(false);
    setContextTarget(null);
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

  const handleToggleBuildMode = useCallback(
    (type: BuildingTypeId) => {
      sound.play('click');
      setAirStrikeMode(false);
      setBuildMode((cur) => (cur === type ? null : type));
    },
    [sound]
  );

  const handleToggleAirStrikeMode = useCallback(() => {
    sound.play('click');
    setBuildMode(null);
    setAirStrikeMode((v) => !v);
  }, [sound]);

  const contextFaction = contextTarget
    ? snapshot.factions.find((f) => f.id === contextTarget.factionId) ?? null
    : null;

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#1b629c]">
      <GameCanvas
        ref={canvasHandleRef}
        engine={engine}
        attackRatio={attackRatio}
        buildMode={buildMode}
        airStrikeMode={airStrikeMode}
        resetSignal={resetSignal}
        showOverlays={screen === 'GAME'}
        onSnapshot={syncSnapshot}
        onHoverTile={setHoverTile}
        onActionResult={handleActionResult}
        onFps={setFps}
        onAttackRatioShortcut={setAttackRatio}
        onBuildModeShortcut={setBuildMode}
        onAirStrikeModeShortcut={setAirStrikeMode}
        onOpenTechShortcut={handleOpenTech}
        onMapAttack={handleMapAttack}
        onMapAirStrike={handleMapAirStrike}
        onPlaceBuilding={handlePlaceBuilding}
        onNationContextMenu={handleNationContextMenu}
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
          />

          <Leaderboard
            snapshot={snapshot}
            fps={fps}
            audioSettings={audioSettings}
            onAudioChange={handleAudioChange}
            onGoHome={handleGoHome}
            onRestart={handleNewRandomMap}
            onSelectNation={handleSelectNationFromBoard}
            onRespondOffer={handleRespondOffer}
          />

          <BottomPanel
            snapshot={snapshot}
            attackRatio={attackRatio}
            buildMode={buildMode}
            airStrikeMode={airStrikeMode}
            hoverTile={hoverTile}
            toast={toast}
            onChangeAttackRatio={setAttackRatio}
            onCancelAttack={handleCancelAttack}
            onCancelNaval={handleCancelNaval}
            onToggleBuildMode={handleToggleBuildMode}
            onToggleAirStrikeMode={handleToggleAirStrikeMode}
            onQueueUnit={handleQueueUnit}
            onCancelQueueItem={handleCancelQueueItem}
            onToggleAutoProduce={handleToggleAutoProduce}
            onOpenTech={handleOpenTech}
            onProposeAlliance={handleProposeAlliance}
            onRespondOffer={handleRespondOffer}
            onBreakAlliance={handleBreakAlliance}
            onSendAid={handleSendAid}
            onZoomIn={() => canvasHandleRef.current?.zoomIn()}
            onZoomOut={() => canvasHandleRef.current?.zoomOut()}
            onResetView={() => canvasHandleRef.current?.resetView()}
          />

          {contextTarget && contextFaction && (
            <NationContextMenu
              faction={contextFaction}
              x={contextTarget.x}
              y={contextTarget.y}
              canAirStrike={(snapshot.playerEconomy?.units.aircraft ?? 0) > 0}
              airStrikeCooldownSec={snapshot.playerEconomy?.airStrikeCooldownSec ?? 0}
              isPendingOutgoing={
                snapshot.playerDiplomacy?.outgoingTargetIds.includes(contextFaction.id) ?? false
              }
              onAttack={() => {
                const fObj = engine.factionsById[contextFaction.id];
                if (fObj) {
                  const res = handleMapAttack(fObj.labelX, fObj.labelY, attackRatio);
                  handleActionResult(res);
                  syncSnapshot();
                }
              }}
              onAirStrike={() => {
                const fObj = engine.factionsById[contextFaction.id];
                if (fObj) {
                  const res = handleMapAirStrike(fObj.capitalX, fObj.capitalY);
                  handleActionResult(res);
                  syncSnapshot();
                }
              }}
              onProposeAlliance={() => handleProposeAlliance(contextFaction.id)}
              onSendAid={() => handleSendAid(contextFaction.id)}
              onBreakAlliance={() => handleBreakAlliance(contextFaction.id)}
              onClose={() => setContextTarget(null)}
            />
          )}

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
