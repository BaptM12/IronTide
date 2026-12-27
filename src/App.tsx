import { useCallback, useEffect, useRef, useState } from 'react';
import { AI, COMBAT, type BuildingTypeId } from './config/balance';
import { GameEngine } from './engine/GameEngine';
import type {
  ActionFailureReason,
  ActionResult,
  GameSnapshot,
  ProductionLine,
  TileHoverInfo,
} from './engine/types';
import { BottomPanel } from './ui/BottomPanel';
import { EndScreen } from './ui/EndScreen';
import { GameCanvas } from './ui/GameCanvas';
import { Leaderboard } from './ui/Leaderboard';
import { TopBar } from './ui/TopBar';

const FAILURE_MESSAGES: Partial<Record<ActionFailureReason, string>> = {
  WATER_TILE: 'Zone maritime : cliquez sur un territoire terrestre.',
  INSUFFICIENT_TROOPS: 'Troupes insuffisantes pour lancer cette offensive.',
  NO_BORDER: 'Aucune frontière terrestre partagée (et cible non côtière).',
  NO_COAST: 'Aucun port côtier disponible pour lancer un débarquement.',
  NO_SEA_ROUTE: 'Aucune route maritime praticable vers cette côte.',
  INSUFFICIENT_GOLD: 'Or insuffisant pour construire cette usine.',
  NOT_OWNED: 'Vous devez construire sur un territoire vous appartenant.',
  TOO_CLOSE_BUILDING: 'Trop proche d’un autre bâtiment existant.',
  BUILDING_EXISTS: 'Un bâtiment occupe déjà cette tuile.',
};

export function App() {
  const engineRef = useRef<GameEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new GameEngine({
      botCount: AI.DEFAULT_BOT_COUNT,
      playerName: 'République',
      playerColorIndex: 0,
    });
  }
  const engine = engineRef.current;

  const [snapshot, setSnapshot] = useState<GameSnapshot>(() => engine.getSnapshot());
  const [attackRatio, setAttackRatio] = useState<number>(COMBAT.ATTACK_RATIO_DEFAULT);
  const [buildMode, setBuildMode] = useState<BuildingTypeId | null>(null);
  const [hoverTile, setHoverTile] = useState<TileHoverInfo | null>(null);
  const [fps, setFps] = useState<number>(60);
  const [toast, setToast] = useState<string | null>(null);
  const [resetSignal, setResetSignal] = useState<number>(0);

  const [playerName, setPlayerName] = useState(engine.playerName);
  const [playerColorIndex, setPlayerColorIndex] = useState(engine.playerColorIndex);
  const [botCount, setBotCount] = useState(engine.botCount);

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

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

  const handleChangeName = (name: string) => {
    setPlayerName(name);
    engine.setPlayerConfig(name, playerColorIndex, botCount);
  };

  const handleChangeColor = (idx: number) => {
    setPlayerColorIndex(idx);
    engine.setPlayerConfig(playerName, idx, botCount);
  };

  const handleChangeBotCount = (count: number) => {
    setBotCount(count);
    engine.setPlayerConfig(playerName, playerColorIndex, count);
  };

  const handleReset = useCallback(() => {
    engine.reset({
      playerName,
      playerColorIndex,
      botCount,
    });
    setBuildMode(null);
    setResetSignal((n) => n + 1);
    setHoverTile(null);
    setToast(null);
    syncSnapshot();
  }, [engine, playerName, playerColorIndex, botCount, syncSnapshot]);

  const handleCancelAttack = useCallback(
    (id: number) => {
      engine.cancelPlayerAttack(id);
      syncSnapshot();
    },
    [engine, syncSnapshot]
  );

  const handleCancelNaval = useCallback(
    (id: number) => {
      engine.cancelPlayerNaval(id);
      syncSnapshot();
    },
    [engine, syncSnapshot]
  );

  const handleSliderChange = useCallback(
    (line: ProductionLine, value: number) => {
      engine.setPlayerSlider(line, value);
      syncSnapshot();
    },
    [engine, syncSnapshot]
  );

  const handleToggleLock = useCallback(
    (line: ProductionLine) => {
      engine.togglePlayerSliderLock(line);
      syncSnapshot();
    },
    [engine, syncSnapshot]
  );

  const handleToggleStockUse = useCallback(
    (line: ProductionLine) => {
      engine.togglePlayerStockUse(line);
      syncSnapshot();
    },
    [engine, syncSnapshot]
  );

  const handleToggleBuildMode = useCallback((type: BuildingTypeId) => {
    setBuildMode((cur) => (cur === type ? null : type));
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#071526]">
      <GameCanvas
        engine={engine}
        attackRatio={attackRatio}
        buildMode={buildMode}
        resetSignal={resetSignal}
        onSnapshot={syncSnapshot}
        onHoverTile={setHoverTile}
        onActionResult={handleActionResult}
        onFps={setFps}
        onAttackRatioShortcut={setAttackRatio}
        onBuildModeShortcut={setBuildMode}
      />

      <TopBar
        snapshot={snapshot}
        fps={fps}
        playerName={playerName}
        playerColorIndex={playerColorIndex}
        botCount={botCount}
        onChangePlayerName={handleChangeName}
        onChangeColor={handleChangeColor}
        onChangeBotCount={handleChangeBotCount}
        onNewMap={handleReset}
        onRestart={handleReset}
        onToggleStockUse={handleToggleStockUse}
      />

      <Leaderboard snapshot={snapshot} />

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
      />

      <EndScreen snapshot={snapshot} onReplay={handleReset} />
    </main>
  );
}
