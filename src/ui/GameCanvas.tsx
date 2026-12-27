import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import {
  BuildingType,
  MAP_HEIGHT,
  MAP_WIDTH,
  TICK_MS,
  type BuildingTypeId,
  type TechCategory,
} from '../config/balance';
import type { GameEngine } from '../engine/GameEngine';
import type { ActionResult, EngineSoundEvent, TileHoverInfo } from '../engine/types';
import { Camera } from '../renderer/Camera';
import { MapRenderer } from '../renderer/MapRenderer';

export interface GameCanvasHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  resetView: () => void;
}

interface GameCanvasProps {
  engine: GameEngine;
  attackRatio: number;
  buildMode: BuildingTypeId | null;
  airStrikeMode: boolean;
  resetSignal: number;
  showOverlays?: boolean;
  onSnapshot: () => void;
  onHoverTile: (info: TileHoverInfo | null) => void;
  onActionResult: (result: ActionResult) => void;
  onFps: (fps: number) => void;
  onAttackRatioShortcut: (ratio: number) => void;
  onBuildModeShortcut: (mode: BuildingTypeId | null) => void;
  onAirStrikeModeShortcut: (active: boolean) => void;
  onOpenTechShortcut: (tab: TechCategory) => void;
  onMapAttack: (worldX: number, worldY: number, ratio: number) => ActionResult;
  onMapAirStrike: (worldX: number, worldY: number) => ActionResult;
  onPlaceBuilding: (type: BuildingTypeId, worldX: number, worldY: number) => ActionResult;
  onNationContextMenu: (factionId: number, clientX: number, clientY: number) => void;
  onSoundEvents: (events: EngineSoundEvent[], inCombat: boolean) => void;
}

const DRAG_THRESHOLD_PX = 6;
const MAX_TICKS_PER_FRAME = 3;

export const GameCanvas = forwardRef<GameCanvasHandle, GameCanvasProps>(function GameCanvas(
  {
    engine,
    attackRatio,
    buildMode,
    airStrikeMode,
    resetSignal,
    showOverlays = true,
    onSnapshot,
    onHoverTile,
    onActionResult,
    onFps,
    onAttackRatioShortcut,
    onBuildModeShortcut,
    onAirStrikeModeShortcut,
    onOpenTechShortcut,
    onMapAttack,
    onMapAirStrike,
    onPlaceBuilding,
    onNationContextMenu,
    onSoundEvents,
  },
  ref
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraRef = useRef<Camera>(new Camera());
  const rendererRef = useRef<MapRenderer | null>(null);
  const hoverCellRef = useRef<{ x: number; y: number } | null>(null);

  useImperativeHandle(ref, () => ({
    zoomIn: () => {
      const cam = cameraRef.current;
      cam.zoomAt(cam.viewportW * 0.5, cam.viewportH * 0.5, 1.25, MAP_WIDTH, MAP_HEIGHT);
    },
    zoomOut: () => {
      const cam = cameraRef.current;
      cam.zoomAt(cam.viewportW * 0.5, cam.viewportH * 0.5, 0.8, MAP_WIDTH, MAP_HEIGHT);
    },
    resetView: () => {
      cameraRef.current.fitToMap(MAP_WIDTH, MAP_HEIGHT);
    },
  }));

  const attackRatioRef = useRef(attackRatio);
  attackRatioRef.current = attackRatio;
  const buildModeRef = useRef(buildMode);
  buildModeRef.current = buildMode;
  const airStrikeModeRef = useRef(airStrikeMode);
  airStrikeModeRef.current = airStrikeMode;
  const showOverlaysRef = useRef(showOverlays);
  showOverlaysRef.current = showOverlays;
  const onSnapshotRef = useRef(onSnapshot);
  onSnapshotRef.current = onSnapshot;
  const onHoverTileRef = useRef(onHoverTile);
  onHoverTileRef.current = onHoverTile;
  const onActionResultRef = useRef(onActionResult);
  onActionResultRef.current = onActionResult;
  const onFpsRef = useRef(onFps);
  onFpsRef.current = onFps;
  const onShortcutRef = useRef(onAttackRatioShortcut);
  onShortcutRef.current = onAttackRatioShortcut;
  const onBuildShortcutRef = useRef(onBuildModeShortcut);
  onBuildShortcutRef.current = onBuildModeShortcut;
  const onAirStrikeShortcutRef = useRef(onAirStrikeModeShortcut);
  onAirStrikeShortcutRef.current = onAirStrikeModeShortcut;
  const onTechShortcutRef = useRef(onOpenTechShortcut);
  onTechShortcutRef.current = onOpenTechShortcut;
  const onMapAttackRef = useRef(onMapAttack);
  onMapAttackRef.current = onMapAttack;
  const onMapAirStrikeRef = useRef(onMapAirStrike);
  onMapAirStrikeRef.current = onMapAirStrike;
  const onPlaceBuildingRef = useRef(onPlaceBuilding);
  onPlaceBuildingRef.current = onPlaceBuilding;
  const onNationContextMenuRef = useRef(onNationContextMenu);
  onNationContextMenuRef.current = onNationContextMenu;
  const onSoundEventsRef = useRef(onSoundEvents);
  onSoundEventsRef.current = onSoundEvents;

  useEffect(() => {
    cameraRef.current.fitToMap(MAP_WIDTH, MAP_HEIGHT);
  }, [resetSignal]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const renderer = new MapRenderer();
    rendererRef.current = renderer;
    const camera = cameraRef.current;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      camera.setViewport(rect.width, rect.height);
    };

    resize();
    camera.fitToMap(MAP_WIDTH, MAP_HEIGHT);

    const observer = new ResizeObserver(() => resize());
    observer.observe(canvas);

    const keysDown = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      if (!showOverlaysRef.current) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const k = e.key.toLowerCase();
      keysDown.add(k);

      if (k === '1') onShortcutRef.current(0.25);
      else if (k === '2') onShortcutRef.current(0.5);
      else if (k === '3') onShortcutRef.current(0.75);
      else if (k === '4') onShortcutRef.current(0.8);
      else if (k === 'h') {
        onAirStrikeShortcutRef.current(false);
        onBuildShortcutRef.current(
          buildModeRef.current === BuildingType.CITY ? null : BuildingType.CITY
        );
      } else if (k === 'c') {
        onAirStrikeShortcutRef.current(false);
        onBuildShortcutRef.current(
          buildModeRef.current === BuildingType.CIV_FACTORY ? null : BuildingType.CIV_FACTORY
        );
      } else if (k === 'm') {
        onAirStrikeShortcutRef.current(false);
        onBuildShortcutRef.current(
          buildModeRef.current === BuildingType.MIL_FACTORY ? null : BuildingType.MIL_FACTORY
        );
      } else if (k === 'f') {
        onAirStrikeShortcutRef.current(false);
        onBuildShortcutRef.current(
          buildModeRef.current === BuildingType.FORT ? null : BuildingType.FORT
        );
      } else if (k === 'g') {
        onAirStrikeShortcutRef.current(false);
        onBuildShortcutRef.current(
          buildModeRef.current === BuildingType.AA_BATTERY ? null : BuildingType.AA_BATTERY
        );
      } else if (k === 'v') {
        onAirStrikeShortcutRef.current(false);
        onBuildShortcutRef.current(
          buildModeRef.current === BuildingType.RADAR ? null : BuildingType.RADAR
        );
      } else if (k === 'e') {
        onBuildShortcutRef.current(null);
        onAirStrikeShortcutRef.current(!airStrikeModeRef.current);
      } else if (k === 't') {
        onTechShortcutRef.current('military');
      } else if (k === 'y') {
        onTechShortcutRef.current('civilian');
      } else if (k === 'escape') {
        onBuildShortcutRef.current(null);
        onAirStrikeShortcutRef.current(false);
      } else if (k === 'r') {
        camera.fitToMap(MAP_WIDTH, MAP_HEIGHT);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysDown.delete(e.key.toLowerCase());
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    let pointerDown = false;
    let pointerButton = 0;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastY = 0;
    let dragged = false;

    const getLocalPos = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      return { sx: clientX - rect.left, sy: clientY - rect.top };
    };

    const updateHover = (sx: number, sy: number) => {
      const world = camera.screenToWorld(sx, sy);
      const wx = Math.floor(world.x);
      const wy = Math.floor(world.y);
      if (engine.grid.inBounds(wx, wy)) {
        hoverCellRef.current = { x: wx, y: wy };
        onHoverTileRef.current(engine.getTileInfo(wx, wy));
      } else {
        hoverCellRef.current = null;
        onHoverTileRef.current(null);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!showOverlaysRef.current) return;
      if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
      canvas.setPointerCapture(e.pointerId);
      pointerDown = true;
      pointerButton = e.button;
      const { sx, sy } = getLocalPos(e.clientX, e.clientY);
      startX = sx;
      startY = sy;
      lastX = sx;
      lastY = sy;
      dragged = false;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!showOverlaysRef.current) return;
      const { sx, sy } = getLocalPos(e.clientX, e.clientY);

      if (pointerDown) {
        const dx = sx - lastX;
        const dy = sy - lastY;
        lastX = sx;
        lastY = sy;

        const totalDist = Math.hypot(sx - startX, sy - startY);
        if (totalDist > DRAG_THRESHOLD_PX || pointerButton !== 0) {
          dragged = true;
          camera.panByScreenDelta(dx, dy, MAP_WIDTH, MAP_HEIGHT);
          canvas.style.cursor = 'grabbing';
          return;
        }
      }

      canvas.style.cursor =
        engine.phase === 'SPAWN' ||
        buildModeRef.current !== null ||
        airStrikeModeRef.current
          ? 'crosshair'
          : 'pointer';
      updateHover(sx, sy);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!pointerDown) return;
      pointerDown = false;
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
      canvas.style.cursor =
        engine.phase === 'SPAWN' ||
        buildModeRef.current !== null ||
        airStrikeModeRef.current
          ? 'crosshair'
          : 'pointer';

      if (pointerButton === 2 && !dragged) {
        if (buildModeRef.current !== null) {
          onBuildShortcutRef.current(null);
          return;
        }
        if (airStrikeModeRef.current) {
          onAirStrikeShortcutRef.current(false);
          return;
        }
        if (engine.phase === 'PLAYING') {
          const { sx, sy } = getLocalPos(e.clientX, e.clientY);
          const world = camera.screenToWorld(sx, sy);
          const wx = Math.floor(world.x);
          const wy = Math.floor(world.y);
          if (engine.grid.inBounds(wx, wy)) {
            const ownerId = engine.grid.owner[engine.grid.index(wx, wy)];
            if (ownerId !== 0 && ownerId !== engine.playerFactionId) {
              onNationContextMenuRef.current(ownerId, e.clientX, e.clientY);
            }
          }
        }
        return;
      }

      if (pointerButton === 0 && !dragged) {
        const { sx, sy } = getLocalPos(e.clientX, e.clientY);
        const world = camera.screenToWorld(sx, sy);

        if (engine.phase === 'PLAYING' && airStrikeModeRef.current) {
          const res = onMapAirStrikeRef.current(world.x, world.y);
          onActionResultRef.current(res);
          onSnapshotRef.current();
          if (res.ok) onAirStrikeShortcutRef.current(false);
          return;
        }

        if (engine.phase === 'PLAYING' && buildModeRef.current !== null) {
          const res = onPlaceBuildingRef.current(buildModeRef.current, world.x, world.y);
          onActionResultRef.current(res);
          onSnapshotRef.current();
          if (res.ok) onBuildShortcutRef.current(null);
          return;
        }

        const res = onMapAttackRef.current(world.x, world.y, attackRatioRef.current);
        onActionResultRef.current(res);
        onSnapshotRef.current();
      }
    };

    const onPointerLeave = () => {
      if (!pointerDown) {
        hoverCellRef.current = null;
        onHoverTileRef.current(null);
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (!showOverlaysRef.current) return;
      e.preventDefault();
      const { sx, sy } = getLocalPos(e.clientX, e.clientY);
      const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
      camera.zoomAt(sx, sy, factor, MAP_WIDTH, MAP_HEIGHT);
      updateHover(sx, sy);
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onContextMenu);

    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    let snapshotTimer = 0;
    let fpsTimer = 0;
    let fpsFrames = 0;

    const frame = (now: number) => {
      const dtMs = Math.min(250, now - lastTime);
      lastTime = now;

      if (showOverlaysRef.current) {
        const panSpeed = 420 * (dtMs / 1000);
        let kdx = 0;
        let kdy = 0;
        if (keysDown.has('w') || keysDown.has('z') || keysDown.has('arrowup')) kdy += panSpeed;
        if (keysDown.has('s') || keysDown.has('arrowdown')) kdy -= panSpeed;
        if (keysDown.has('a') || keysDown.has('q') || keysDown.has('arrowleft')) kdx += panSpeed;
        if (keysDown.has('d') || keysDown.has('arrowright')) kdx -= panSpeed;
        if (kdx !== 0 || kdy !== 0) {
          camera.panByScreenDelta(kdx, kdy, MAP_WIDTH, MAP_HEIGHT);
        }
      }

      let ticksRun = 0;
      if (showOverlaysRef.current) {
        accumulator += dtMs;
        while (accumulator >= TICK_MS && ticksRun < MAX_TICKS_PER_FRAME) {
          engine.stepTick();
          accumulator -= TICK_MS;
          ticksRun++;
        }
        if (ticksRun === MAX_TICKS_PER_FRAME) accumulator = 0;

        const events = engine.drainSoundEvents();
        if (events.length > 0 || ticksRun > 0) {
          onSoundEventsRef.current(events, engine.isPlayerInActiveCombat());
        }
      }

      renderer.render(
        ctx,
        camera,
        engine,
        hoverCellRef.current,
        buildModeRef.current,
        now,
        showOverlaysRef.current,
        airStrikeModeRef.current
      );

      if (showOverlaysRef.current) {
        snapshotTimer += dtMs;
        if (snapshotTimer >= 100 || ticksRun > 0) {
          snapshotTimer = 0;
          onSnapshotRef.current();
        }
      }

      fpsFrames++;
      fpsTimer += dtMs;
      if (fpsTimer >= 500) {
        onFpsRef.current(Math.round((fpsFrames * 1000) / fpsTimer));
        fpsFrames = 0;
        fpsTimer = 0;
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onContextMenu);
    };
  }, [engine]);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 h-full w-full block touch-none"
    />
  );
});
