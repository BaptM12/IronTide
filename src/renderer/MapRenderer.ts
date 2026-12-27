import {
  BuildingType,
  ECONOMY,
  MAP_HEIGHT,
  MAP_WIDTH,
  TOTAL_CELLS,
  TROOPS,
  TerrainType,
  type BuildingTypeId,
  type MapPresetId,
} from '../config/balance';
import type { GameEngine } from '../engine/GameEngine';
import { generateMap } from '../engine/MapGenerator';
import type { MapGrid } from '../engine/MapGrid';
import type { Faction } from '../engine/types';
import type { Camera } from './Camera';
import { blendOwnedPixel, computeBaseTerrainRGB, formatTroops, packRGBA } from './colors';

export function renderMapThumbnail(
  canvas: HTMLCanvasElement,
  preset: MapPresetId,
  seed: number
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const grid = generateMap(seed, preset);
  const tw = canvas.width;
  const th = canvas.height;
  const img = ctx.createImageData(tw, th);
  const px32 = new Uint32Array(img.data.buffer);

  for (let y = 0; y < th; y++) {
    const sy = Math.min(MAP_HEIGHT - 1, Math.floor((y / th) * MAP_HEIGHT));
    for (let x = 0; x < tw; x++) {
      const sx = Math.min(MAP_WIDTH - 1, Math.floor((x / tw) * MAP_WIDTH));
      const idx = sy * MAP_WIDTH + sx;
      const [r, g, b] = computeBaseTerrainRGB(grid, idx, sx, sy);
      px32[y * tw + x] = packRGBA(r, g, b, 255);
    }
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * High-performance HOI4 × OpenFront Canvas renderer backed by an offscreen 600x400 ImageData.
 * Features double-layer political borders, encircled pocket hatching, 3D air formations
 * with drop shadows, AA tracers, artillery sparks, ship wakes, capital stars & vignette.
 */
export class MapRenderer {
  private readonly offscreen: HTMLCanvasElement;
  private readonly offCtx: CanvasRenderingContext2D;
  private readonly imageData: ImageData;
  private readonly pixels32: Uint32Array;

  private readonly baseR = new Uint8Array(TOTAL_CELLS);
  private readonly baseG = new Uint8Array(TOTAL_CELLS);
  private readonly baseB = new Uint8Array(TOTAL_CELLS);
  private readonly baseRGBA = new Uint32Array(TOTAL_CELLS);

  private cachedMapVersion = -1;

  constructor() {
    this.offscreen = document.createElement('canvas');
    this.offscreen.width = MAP_WIDTH;
    this.offscreen.height = MAP_HEIGHT;
    const ctx = this.offscreen.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Impossible de créer le contexte Canvas 2D offscreen.');
    }
    this.offCtx = ctx;
    this.imageData = ctx.createImageData(MAP_WIDTH, MAP_HEIGHT);
    this.pixels32 = new Uint32Array(this.imageData.data.buffer);
  }

  private precomputeBaseTerrain(grid: MapGrid): void {
    const w = grid.width;
    const h = grid.height;
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const idx = row + x;
        const [r, g, b] = computeBaseTerrainRGB(grid, idx, x, y);
        this.baseR[idx] = r;
        this.baseG[idx] = g;
        this.baseB[idx] = b;
        this.baseRGBA[idx] = packRGBA(r, g, b, 255);
      }
    }
  }

  private writePixel(
    grid: MapGrid,
    factionsById: readonly (Faction | undefined)[],
    idx: number
  ): void {
    const ownerId = grid.owner[idx];
    if (ownerId === 0 || grid.terrain[idx] === TerrainType.WATER) {
      this.pixels32[idx] = this.baseRGBA[idx];
      return;
    }
    const faction = factionsById[ownerId];
    if (!faction) {
      this.pixels32[idx] = this.baseRGBA[idx];
      return;
    }
    const w = grid.width;
    const x = idx % w;
    const y = (idx - x) / w;
    const depth = grid.getBorderDepth(idx);
    const encircled = grid.encircled[idx] === 1;
    this.pixels32[idx] = blendOwnedPixel(
      this.baseR[idx],
      this.baseG[idx],
      this.baseB[idx],
      faction,
      depth,
      faction.isPlayer,
      encircled,
      x,
      y
    );
  }

  private syncTexture(engine: GameEngine): void {
    const grid = engine.grid;

    if (this.cachedMapVersion !== engine.mapVersion) {
      this.precomputeBaseTerrain(grid);
      this.cachedMapVersion = engine.mapVersion;
      grid.fullDirty = true;
    }

    if (grid.fullDirty) {
      this.pixels32.set(this.baseRGBA);
      for (let i = 0; i < grid.size; i++) {
        if (grid.owner[i] !== 0) {
          this.writePixel(grid, engine.factionsById, i);
        }
      }
      this.offCtx.putImageData(this.imageData, 0, 0);
      grid.clearDirty();
      return;
    }

    if (grid.dirtyCount === 0) return;

    const w = grid.width;
    let minX = w;
    let maxX = 0;
    let minY = grid.height;
    let maxY = 0;

    for (let i = 0; i < grid.dirtyCount; i++) {
      const idx = grid.dirtyPixels[i];
      this.writePixel(grid, engine.factionsById, idx);
      const x = idx % w;
      const y = (idx - x) / w;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }

    this.offCtx.putImageData(
      this.imageData,
      0,
      0,
      minX,
      minY,
      maxX - minX + 1,
      maxY - minY + 1
    );
    grid.clearDirty();
  }

  render(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    engine: GameEngine,
    hoverCell: { x: number; y: number } | null,
    buildMode: BuildingTypeId | null,
    nowMs: number,
    showOverlays = true
  ): void {
    this.syncTexture(engine);

    const vw = camera.viewportW;
    const vh = camera.viewportH;

    // Deep war-room backdrop
    ctx.fillStyle = '#040a14';
    ctx.fillRect(0, 0, vw, vh);

    ctx.save();
    ctx.translate(vw * 0.5, vh * 0.5);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);

    // Subtle table shadow under map sheet
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(-3, -3, MAP_WIDTH + 6, MAP_HEIGHT + 6);

    ctx.imageSmoothingEnabled = camera.zoom < 2.2;
    ctx.drawImage(this.offscreen, 0, 0);

    // Cartographic graticule lines
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.065)';
    ctx.lineWidth = Math.max(0.25, 0.6 / camera.zoom);
    for (let gx = 60; gx < MAP_WIDTH; gx += 60) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, MAP_HEIGHT);
      ctx.stroke();
    }
    for (let gy = 50; gy < MAP_HEIGHT; gy += 50) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(MAP_WIDTH, gy);
      ctx.stroke();
    }

    // Brass chart frame
    ctx.strokeStyle = 'rgba(212, 166, 74, 0.42)';
    ctx.lineWidth = Math.max(0.6, 1.3 / camera.zoom);
    ctx.strokeRect(0, 0, MAP_WIDTH, MAP_HEIGHT);

    if (showOverlays && hoverCell && engine.grid.inBounds(hoverCell.x, hoverCell.y)) {
      const idx = engine.grid.index(hoverCell.x, hoverCell.y);
      const isWater = engine.grid.isWater(idx);

      if (engine.phase === 'SPAWN') {
        const pulse = 0.85 + Math.sin(nowMs * 0.008) * 0.15;
        ctx.beginPath();
        ctx.arc(hoverCell.x + 0.5, hoverCell.y + 0.5, TROOPS.SPAWN_RADIUS * pulse, 0, Math.PI * 2);
        ctx.fillStyle = isWater ? 'rgba(239, 68, 68, 0.28)' : 'rgba(52, 211, 153, 0.28)';
        ctx.fill();
        ctx.lineWidth = Math.max(0.6, 1.5 / camera.zoom);
        ctx.strokeStyle = isWater ? '#f87171' : '#34d399';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(hoverCell.x + 0.5, hoverCell.y + 0.5, 1.2, 0, Math.PI * 2);
        ctx.fillStyle = isWater ? '#fecaca' : '#d1fae5';
        ctx.fill();
      } else if (engine.phase === 'PLAYING' && buildMode !== null) {
        const check = engine.canPlacePlayerBuilding(buildMode, hoverCell.x, hoverCell.y);
        const valid = check.ok;
        const previewRadius =
          buildMode === BuildingType.FORT
            ? ECONOMY.FORT.defenseRadius
            : buildMode === BuildingType.RADAR
              ? ECONOMY.RADAR.revealRadius
              : ECONOMY.MIN_BUILDING_SPACING;

        ctx.beginPath();
        ctx.arc(hoverCell.x + 0.5, hoverCell.y + 0.5, previewRadius, 0, Math.PI * 2);
        ctx.fillStyle = valid ? 'rgba(52, 211, 153, 0.14)' : 'rgba(248, 113, 113, 0.16)';
        ctx.fill();
        ctx.strokeStyle = valid ? 'rgba(52, 211, 153, 0.85)' : 'rgba(248, 113, 113, 0.85)';
        ctx.lineWidth = Math.max(0.6, 1.4 / camera.zoom);
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (engine.phase === 'PLAYING' && !isWater) {
        const ownerId = engine.grid.owner[idx];
        ctx.strokeStyle =
          ownerId === engine.playerFactionId
            ? 'rgba(255, 255, 255, 0.55)'
            : 'rgba(245, 193, 76, 0.9)';
        ctx.lineWidth = Math.max(0.6, 1.5 / camera.zoom);
        ctx.strokeRect(hoverCell.x, hoverCell.y, 1, 1);
      }
    }

    ctx.restore();

    if (showOverlays && engine.phase !== 'SPAWN') {
      this.renderRadarSweeps(ctx, camera, engine, nowMs);
      this.renderBuildings(ctx, camera, engine);
      this.renderBuildingEffects(ctx, camera, engine);
      if (engine.phase === 'PLAYING' && buildMode !== null && hoverCell) {
        const check = engine.canPlacePlayerBuilding(buildMode, hoverCell.x, hoverCell.y);
        const pt = camera.worldToScreen(hoverCell.x + 0.5, hoverCell.y + 0.5);
        this.drawFactoryIcon(
          ctx,
          pt.x,
          pt.y,
          buildMode,
          check.ok ? '#10b981' : '#ef4444',
          10,
          0.9
        );
      }
      this.renderFrontSparks(ctx, camera, engine);
      this.renderActiveAttackIndicators(ctx, camera, engine, nowMs);
      this.renderNavalTransports(ctx, camera, engine, nowMs);
      this.renderAirSorties(ctx, camera, engine);
      this.renderAAFlak(ctx, camera, engine);
      this.renderNationLabels(ctx, camera, engine);
    }

    // Subtle cinematic vignette around viewport edges
    const vig = ctx.createRadialGradient(
      vw * 0.5,
      vh * 0.5,
      Math.min(vw, vh) * 0.36,
      vw * 0.5,
      vh * 0.5,
      Math.max(vw, vh) * 0.78
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(2,6,14,0.42)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, vw, vh);
  }

  private renderFrontSparks(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    engine: GameEngine
  ): void {
    const sparks = engine.combat.frontSparks;
    if (sparks.length === 0) return;

    for (let i = 0; i < sparks.length; i++) {
      const s = sparks[i];
      const t = (engine.tickCount - s.createdTick) / Math.max(1, s.durationTicks);
      if (t < 0 || t > 1) continue;

      const p0 = camera.worldToScreen(s.x, s.y);
      const p1 = camera.worldToScreen(s.tx, s.ty);
      const alpha = 1 - t;

      ctx.save();
      if (s.kind === 'artillery') {
        // Tracer arc + impact flash
        const cx = p0.x + (p1.x - p0.x) * t;
        const cy = p0.y + (p1.y - p0.y) * t - Math.sin(t * Math.PI) * 8;
        ctx.beginPath();
        ctx.moveTo(cx - (p1.x - p0.x) * 0.16, cy - (p1.y - p0.y) * 0.16);
        ctx.lineTo(cx, cy);
        ctx.strokeStyle = `rgba(253, 224, 71, ${alpha * 0.9})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, 2.2 * alpha + 0.8, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(251, 146, 60, ${alpha})`;
        ctx.fill();
      } else {
        // Rising battlefield smoke puff
        ctx.beginPath();
        ctx.arc(p0.x, p0.y - t * 5, 2.5 + t * 5.5, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(30, 41, 59, ${alpha * 0.35})`;
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private renderAirSorties(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    engine: GameEngine
  ): void {
    const sorties = engine.combat.airSorties;
    if (sorties.length === 0) return;

    const drawPlane = (sx: number, sy: number, angle: number, color: string, scale: number) => {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(angle);
      ctx.scale(scale, scale);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(7.5, 0);
      ctx.lineTo(-1.5, -1.6);
      ctx.lineTo(-3.8, -6.4);
      ctx.lineTo(-5.2, -6.4);
      ctx.lineTo(-4, -1.2);
      ctx.lineTo(-7.2, -2.8);
      ctx.lineTo(-7.2, 2.8);
      ctx.lineTo(-4, 1.2);
      ctx.lineTo(-5.2, 6.4);
      ctx.lineTo(-3.8, 6.4);
      ctx.lineTo(-1.5, 1.6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    for (let i = 0; i < sorties.length; i++) {
      const s = sorties[i];
      const t = (engine.tickCount - s.createdTick) / Math.max(1, s.durationTicks);
      if (t < 0 || t > 1) continue;

      const x = s.fromX + (s.toX - s.fromX) * t;
      const y = s.fromY + (s.toY - s.fromY) * t;
      const tailT = Math.max(0, t - 0.3);
      const tx = s.fromX + (s.toX - s.fromX) * tailT;
      const ty = s.fromY + (s.toY - s.fromY) * tailT;

      const pHead = camera.worldToScreen(x, y);
      const pTail = camera.worldToScreen(tx, ty);
      const angle = Math.atan2(pHead.y - pTail.y, pHead.x - pTail.x);
      const alpha = t < 0.14 ? t / 0.14 : t > 0.85 ? (1 - t) / 0.15 : 1;

      const nx = -Math.sin(angle);
      const ny = Math.cos(angle);
      const wingOff = 7;

      // Ground drop shadow (3D altitude illusion)
      ctx.save();
      ctx.globalAlpha = alpha * 0.28;
      drawPlane(pHead.x + 8, pHead.y + 10, angle, '#020617', 0.85);
      ctx.restore();

      // Double contrails
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pTail.x, pTail.y);
      ctx.lineTo(pHead.x, pHead.y);
      ctx.strokeStyle = `rgba(241, 245, 249, ${alpha * 0.5})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Leader + wingman V-formation
      ctx.globalAlpha = alpha;
      drawPlane(pHead.x, pHead.y, angle, s.colorHex, 1.0);
      drawPlane(
        pHead.x - Math.cos(angle) * 6 + nx * wingOff,
        pHead.y - Math.sin(angle) * 6 + ny * wingOff,
        angle,
        s.colorHex,
        0.78
      );
      // Warm engine glow on leader
      ctx.fillStyle = `rgba(254, 240, 138, ${alpha * 0.9})`;
      ctx.beginPath();
      ctx.arc(pHead.x - Math.cos(angle) * 7, pHead.y - Math.sin(angle) * 7, 1.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private renderAAFlak(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    engine: GameEngine
  ): void {
    const bursts = engine.combat.aaFlakBursts;
    if (bursts.length === 0) return;

    for (let i = 0; i < bursts.length; i++) {
      const b = bursts[i];
      const t = (engine.tickCount - b.createdTick) / Math.max(1, b.durationTicks);
      if (t < 0 || t > 1) continue;

      const pos = camera.worldToScreen(b.x, b.y);
      const r = 3 + t * 9.5;

      ctx.save();
      // Rising AA tracer line in early frames
      if (t < 0.35) {
        const ta = 1 - t / 0.35;
        ctx.beginPath();
        ctx.moveTo(pos.x + (b.seed - 0.5) * 14, pos.y + 18);
        ctx.lineTo(pos.x, pos.y);
        ctx.strokeStyle = `rgba(251, 191, 36, ${ta * 0.7})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      // Flak smoke ring
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(15, 23, 42, ${(1 - t) * 0.56})`;
      ctx.fill();

      // White-hot core burst
      if (t < 0.45) {
        const flashAlpha = 1 - t / 0.45;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 2.2 + t * 6.5, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(253, 186, 116, ${flashAlpha * 0.95})`;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 1.5, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${flashAlpha})`;
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private renderRadarSweeps(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    engine: GameEngine,
    nowMs: number
  ): void {
    const buildings = engine.economy.buildings;
    const sweepAngle = (nowMs * 0.0012) % (Math.PI * 2);

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.type !== BuildingType.RADAR || b.ownerId !== engine.playerFactionId) continue;

      const pos = camera.worldToScreen(b.x + 0.5, b.y + 0.5);
      const rPx = ECONOMY.RADAR.revealRadius * camera.zoom;

      ctx.save();
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, rPx, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(34, 211, 238, 0.045)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([6, 6]);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y);
      ctx.arc(pos.x, pos.y, rPx, sweepAngle - 0.35, sweepAngle);
      ctx.closePath();
      ctx.fillStyle = 'rgba(34, 211, 238, 0.14)';
      ctx.fill();
      ctx.restore();
    }
  }

  private drawFactoryIcon(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    type: BuildingTypeId,
    borderColor: string,
    halfSize: number,
    alpha = 1
  ): void {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(sx, sy);

    const r = Math.max(2, halfSize * 0.35);
    const s = halfSize;
    ctx.beginPath();
    ctx.moveTo(-s + r, -s);
    ctx.lineTo(s - r, -s);
    ctx.quadraticCurveTo(s, -s, s, -s + r);
    ctx.lineTo(s, s - r);
    ctx.quadraticCurveTo(s, s, s - r, s);
    ctx.lineTo(-s + r, s);
    ctx.quadraticCurveTo(-s, s, -s, s - r);
    ctx.lineTo(-s, -s + r);
    ctx.quadraticCurveTo(-s, -s, -s + r, -s);
    ctx.closePath();

    ctx.fillStyle =
      type === BuildingType.CIV_FACTORY
        ? 'rgba(28, 25, 16, 0.94)'
        : type === BuildingType.MIL_FACTORY
          ? 'rgba(28, 16, 20, 0.94)'
          : type === BuildingType.FORT
            ? 'rgba(22, 28, 38, 0.95)'
            : 'rgba(12, 28, 36, 0.95)';
    ctx.fill();
    ctx.lineWidth = Math.max(1.2, halfSize * 0.22);
    ctx.strokeStyle = borderColor;
    ctx.stroke();

    const p = halfSize * 0.56;
    if (type === BuildingType.CIV_FACTORY) {
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(-p, p);
      ctx.lineTo(-p, -p * 0.15);
      ctx.lineTo(-p * 0.1, -p * 0.72);
      ctx.lineTo(-p * 0.1, -p * 0.15);
      ctx.lineTo(p * 0.8, -p * 0.72);
      ctx.lineTo(p * 0.8, p);
      ctx.closePath();
      ctx.fill();
    } else if (type === BuildingType.MIL_FACTORY) {
      ctx.fillStyle = '#f87171';
      ctx.fillRect(-p, -p * 0.1, p * 2, p * 1.1);
      ctx.fillRect(p * 0.2, -p * 0.95, p * 0.45, p * 0.9);
      ctx.fillStyle = '#fee2e2';
      ctx.fillRect(-p * 0.65, p * 0.2, p * 0.4, p * 0.4);
      ctx.fillRect(-p * 0.1, p * 0.2, p * 0.4, p * 0.4);
    } else if (type === BuildingType.FORT) {
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(0, -p * 0.95);
      ctx.lineTo(p * 0.9, -p * 0.45);
      ctx.lineTo(p * 0.7, p * 0.45);
      ctx.lineTo(0, p * 0.98);
      ctx.lineTo(-p * 0.7, p * 0.45);
      ctx.lineTo(-p * 0.9, -p * 0.45);
      ctx.closePath();
      ctx.fill();
    } else if (type === BuildingType.RADAR) {
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = Math.max(1.2, halfSize * 0.18);
      ctx.beginPath();
      ctx.arc(0, p * 0.15, p * 0.7, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p * 0.2);
      ctx.lineTo(0, p * 0.92);
      ctx.stroke();
      ctx.fillStyle = '#a5f3fc';
      ctx.beginPath();
      ctx.arc(0, -p * 0.18, p * 0.22, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private renderBuildings(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    engine: GameEngine
  ): void {
    const buildings = engine.economy.buildings;
    if (buildings.length === 0) return;

    const halfSize = Math.min(9.5, Math.max(4.5, camera.zoom * 2.4));

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      const pos = camera.worldToScreen(b.x + 0.5, b.y + 0.5);
      if (
        pos.x < -20 ||
        pos.x > camera.viewportW + 20 ||
        pos.y < -20 ||
        pos.y > camera.viewportH + 20
      ) {
        continue;
      }

      const owner = engine.factionsById[b.ownerId];
      const borderColor =
        b.type === BuildingType.CIV_FACTORY
          ? '#fbbf24'
          : b.type === BuildingType.MIL_FACTORY
            ? owner && owner.isPlayer
              ? '#f87171'
              : '#fb7185'
            : b.type === BuildingType.FORT
              ? '#cbd5e1'
              : '#22d3ee';
      this.drawFactoryIcon(ctx, pos.x, pos.y, b.type, borderColor, halfSize, 0.96);
    }
  }

  private renderBuildingEffects(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    engine: GameEngine
  ): void {
    const effects = engine.economy.recentEffects;
    if (effects.length === 0) return;

    for (let i = 0; i < effects.length; i++) {
      const ef = effects[i];
      const age = (engine.tickCount - ef.createdTick) / ECONOMY.EFFECT_DURATION_TICKS;
      if (age < 0 || age > 1) continue;
      const pos = camera.worldToScreen(ef.x + 0.5, ef.y + 0.5);
      const radius = 6 + age * 20;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
      ctx.strokeStyle = ef.kind === 'destroyed' ? '#fb923c' : '#fde047';
      ctx.globalAlpha = 1 - age;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  private renderActiveAttackIndicators(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    engine: GameEngine,
    nowMs: number
  ): void {
    const attacks = engine.combat.activeAttacks;
    const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.01);

    for (let i = 0; i < attacks.length; i++) {
      const a = attacks[i];
      const isPlayerOp =
        a.attackerId === engine.playerFactionId || a.targetId === engine.playerFactionId;
      if (!isPlayerOp) continue;

      const pos = camera.worldToScreen(a.lastFrontX + 0.5, a.lastFrontY + 0.5);
      if (pos.x < -30 || pos.x > camera.viewportW + 30 || pos.y < -30 || pos.y > camera.viewportH + 30) {
        continue;
      }

      const radius = 5 + pulse * 5;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
      ctx.strokeStyle =
        a.attackerId === engine.playerFactionId
          ? `rgba(250, 204, 21, ${0.78 - pulse * 0.35})`
          : `rgba(248, 113, 113, ${0.88 - pulse * 0.35})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  private renderNavalTransports(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    engine: GameEngine,
    nowMs: number
  ): void {
    const transports = engine.combat.navalTransports;
    if (transports.length === 0) return;

    const dashOffset = -(nowMs * 0.03) % 16;
    const sonar = (nowMs * 0.002) % 1;

    for (let i = 0; i < transports.length; i++) {
      const tr = transports[i];
      const attacker = engine.factionsById[tr.attackerId];
      if (!attacker) continue;

      ctx.save();
      ctx.beginPath();
      const start = camera.worldToScreen(tr.x, tr.y);
      ctx.moveTo(start.x, start.y);
      for (let w = tr.segmentIndex + 1; w < tr.waypoints.length; w++) {
        const pt = camera.worldToScreen(tr.waypoints[w].x, tr.waypoints[w].y);
        ctx.lineTo(pt.x, pt.y);
      }
      ctx.setLineDash([5, 5]);
      ctx.lineDashOffset = dashOffset;
      ctx.strokeStyle = attacker.color.hex;
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();

      // Sonar target ring
      const landPt = camera.worldToScreen(tr.targetLandX + 0.5, tr.targetLandY + 0.5);
      ctx.beginPath();
      ctx.arc(landPt.x, landPt.y, 4 + sonar * 8, 0, Math.PI * 2);
      ctx.strokeStyle = attacker.color.hex;
      ctx.globalAlpha = (1 - sonar) * 0.7;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.beginPath();
      ctx.arc(landPt.x, landPt.y, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = attacker.color.hex;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // V-shaped white water wake behind vessel
      ctx.save();
      ctx.translate(start.x, start.y);
      ctx.rotate(tr.angle);
      ctx.beginPath();
      ctx.moveTo(-4, 0);
      ctx.lineTo(-16, -7);
      ctx.moveTo(-4, 0);
      ctx.lineTo(-16, 7);
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.55)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Armored assault hull
      ctx.beginPath();
      ctx.moveTo(9, 0);
      ctx.lineTo(-6, -5);
      ctx.lineTo(-3, 0);
      ctx.lineTo(-6, 5);
      ctx.closePath();
      ctx.fillStyle = attacker.color.hex;
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();

      const label = formatTroops(tr.troops);
      ctx.font = 'bold 10px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.strokeText(label, start.x, start.y - 8);
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(label, start.x, start.y - 8);
    }
  }

  private drawCapitalStar(ctx: CanvasRenderingContext2D, sx: number, sy: number, r: number, color: string): void {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? r : r * 0.45;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = '#090e1a';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  private renderNationLabels(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    engine: GameEngine
  ): void {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const factions = engine.factions;
    const viewer = engine.factionsById[engine.playerFactionId];
    const showIntelBadge = Boolean(viewer && viewer.intelProductionUnlocked);

    for (let i = 0; i < factions.length; i++) {
      const f = factions[i];
      if (!f.alive || f.tileCount < 20) continue;

      const screenPos = camera.worldToScreen(f.labelX, f.labelY);
      if (
        screenPos.x < -80 ||
        screenPos.x > camera.viewportW + 80 ||
        screenPos.y < -40 ||
        screenPos.y > camera.viewportH + 40
      ) {
        continue;
      }

      const approxScreenRadius = Math.sqrt(f.tileCount / Math.PI) * camera.zoom;
      if (!f.isPlayer && approxScreenRadius < 12) continue;

      const fontSize = Math.round(Math.min(18, Math.max(9, approxScreenRadius * 0.28)));
      const showName = f.isPlayer || approxScreenRadius >= 24;

      // Subtle capital star above the player/major nations
      if (showName) {
        const capPt = camera.worldToScreen(f.capitalX + 0.5, f.capitalY + 0.5);
        this.drawCapitalStar(
          ctx,
          capPt.x,
          capPt.y - fontSize * 1.45,
          f.isPlayer ? 4.8 : 3.6,
          f.isPlayer ? '#fde047' : '#e2e8f0'
        );
      }

      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(6, 10, 20, 0.9)';

      if (showName) {
        ctx.font = `${f.isPlayer ? 800 : 700} ${fontSize}px "Chakra Petch", ui-sans-serif, system-ui, sans-serif`;
        ctx.lineWidth = Math.max(2.6, fontSize * 0.25);
        ctx.strokeText(f.name, screenPos.x, screenPos.y - fontSize * 0.55);
        ctx.fillStyle = f.isPlayer ? '#fef08a' : '#f8fafc';
        ctx.fillText(f.name, screenPos.x, screenPos.y - fontSize * 0.55);

        const troopSize = Math.max(9, fontSize - 1);
        const troopText = formatTroops(f.troops);
        ctx.font = `600 ${troopSize}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.lineWidth = Math.max(2.2, troopSize * 0.22);
        ctx.strokeText(troopText, screenPos.x, screenPos.y + fontSize * 0.52);
        ctx.fillStyle = '#e2e8f0';
        ctx.fillText(troopText, screenPos.x, screenPos.y + fontSize * 0.52);

        if (showIntelBadge && !f.isPlayer) {
          const dom =
            f.sliders.air >= f.sliders.ground && f.sliders.air >= f.sliders.aa
              ? { tag: 'AIR', col: '#38bdf8' }
              : f.sliders.aa >= f.sliders.ground && f.sliders.aa >= f.sliders.air
                ? { tag: 'AA', col: '#34d399' }
                : { tag: 'TER', col: '#fbbf24' };
          ctx.font = '700 8px "JetBrains Mono", ui-monospace, monospace';
          ctx.lineWidth = 2.2;
          ctx.strokeStyle = 'rgba(9,14,26,0.9)';
          ctx.strokeText(dom.tag, screenPos.x, screenPos.y + fontSize * 1.38);
          ctx.fillStyle = dom.col;
          ctx.fillText(dom.tag, screenPos.x, screenPos.y + fontSize * 1.38);
          ctx.strokeStyle = 'rgba(9, 14, 26, 0.88)';
        }
      } else {
        const troopText = formatTroops(f.troops);
        ctx.font = `700 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.lineWidth = 2.4;
        ctx.strokeText(troopText, screenPos.x, screenPos.y);
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(troopText, screenPos.x, screenPos.y);
      }
    }
  }
}
