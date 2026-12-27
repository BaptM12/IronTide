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
 * Vibrant Cartoon / Cel-Shaded Canvas renderer backed by an offscreen 600×400 ImageData.
 * Advance Wars × Polytopia × OpenFront aesthetic:
 * - Azure oceans with drifting white wave crests & sandy shorelines
 * - Comic ink borders & bright pastel territory washes
 * - Thick-outlined vector cartoon buildings (City, Civ, Mil, Fort, AA Battery, Radar)
 * - Clean single targeted AirStrikeMission squadrons with shadows & comic explosions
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
    showOverlays = true,
    airStrikeMode = false
  ): void {
    this.syncTexture(engine);

    const vw = camera.viewportW;
    const vh = camera.viewportH;

    // Bright playful ocean backdrop surrounding the map sheet
    ctx.fillStyle = '#1b629c';
    ctx.fillRect(0, 0, vw, vh);

    ctx.save();
    ctx.translate(vw * 0.5, vh * 0.5);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);

    // Crisp comic drop shadow under the map board
    ctx.fillStyle = 'rgba(10, 32, 62, 0.45)';
    ctx.fillRect(2, 3, MAP_WIDTH, MAP_HEIGHT);

    ctx.imageSmoothingEnabled = camera.zoom < 2.2;
    ctx.drawImage(this.offscreen, 0, 0);

    // Subtle animated white wave crests on open ocean
    this.renderOceanWaves(ctx, engine.grid, nowMs);

    // Crisp dark ink frame around the board
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = Math.max(1, 2 / camera.zoom);
    ctx.strokeRect(0, 0, MAP_WIDTH, MAP_HEIGHT);

    if (showOverlays && hoverCell && engine.grid.inBounds(hoverCell.x, hoverCell.y)) {
      const idx = engine.grid.index(hoverCell.x, hoverCell.y);
      const isWater = engine.grid.isWater(idx);

      if (engine.phase === 'SPAWN') {
        const pulse = 0.9 + Math.sin(nowMs * 0.008) * 0.1;
        ctx.beginPath();
        ctx.arc(hoverCell.x + 0.5, hoverCell.y + 0.5, TROOPS.SPAWN_RADIUS * pulse, 0, Math.PI * 2);
        ctx.fillStyle = isWater ? 'rgba(239, 68, 68, 0.32)' : 'rgba(34, 197, 94, 0.32)';
        ctx.fill();
        ctx.lineWidth = Math.max(0.8, 1.8 / camera.zoom);
        ctx.strokeStyle = isWater ? '#991b1b' : '#14532d';
        ctx.stroke();
      } else if (engine.phase === 'PLAYING' && airStrikeMode) {
        const ownerId = engine.grid.owner[idx];
        const valid = !isWater && ownerId !== 0 && ownerId !== engine.playerFactionId;
        const r = 10 + Math.sin(nowMs * 0.01) * 1.8;
        ctx.beginPath();
        ctx.arc(hoverCell.x + 0.5, hoverCell.y + 0.5, r, 0, Math.PI * 2);
        ctx.fillStyle = valid ? 'rgba(239, 68, 68, 0.25)' : 'rgba(148, 163, 184, 0.2)';
        ctx.fill();
        ctx.strokeStyle = valid ? '#ef4444' : '#475569';
        ctx.lineWidth = Math.max(1, 2 / camera.zoom);
        ctx.stroke();
        // Crosshair ticks
        ctx.beginPath();
        ctx.moveTo(hoverCell.x - 14, hoverCell.y + 0.5);
        ctx.lineTo(hoverCell.x + 15, hoverCell.y + 0.5);
        ctx.moveTo(hoverCell.x + 0.5, hoverCell.y - 14);
        ctx.lineTo(hoverCell.x + 0.5, hoverCell.y + 15);
        ctx.stroke();
      } else if (engine.phase === 'PLAYING' && buildMode !== null) {
        const check = engine.canPlacePlayerBuilding(buildMode, hoverCell.x, hoverCell.y);
        const valid = check.ok;
        const previewRadius =
          buildMode === BuildingType.FORT
            ? ECONOMY.FORT.defenseRadius
            : buildMode === BuildingType.RADAR
              ? ECONOMY.RADAR.revealRadius
              : buildMode === BuildingType.AA_BATTERY
                ? ECONOMY.AA_BATTERY.radius
                : ECONOMY.MIN_BUILDING_SPACING;

        ctx.beginPath();
        ctx.arc(hoverCell.x + 0.5, hoverCell.y + 0.5, previewRadius, 0, Math.PI * 2);
        ctx.fillStyle = valid ? 'rgba(34, 197, 94, 0.2)' : 'rgba(239, 68, 68, 0.22)';
        ctx.fill();
        ctx.strokeStyle = valid ? '#15803d' : '#b91c1c';
        ctx.lineWidth = Math.max(0.8, 1.8 / camera.zoom);
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (engine.phase === 'PLAYING' && !isWater) {
        const ownerId = engine.grid.owner[idx];
        ctx.strokeStyle = ownerId === engine.playerFactionId ? '#ffffff' : '#0f172a';
        ctx.lineWidth = Math.max(0.7, 1.6 / camera.zoom);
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
        this.drawCartoonBuilding(ctx, pt.x, pt.y, buildMode, 11, check.ok ? 0.95 : 0.65);
      }
      this.renderFrontSparks(ctx, camera, engine);
      this.renderActiveAttackIndicators(ctx, camera, engine, nowMs);
      this.renderNavalTransports(ctx, camera, engine, nowMs);
      this.renderAirStrikes(ctx, camera, engine);
      this.renderStrikeExplosions(ctx, camera, engine);
      this.renderAAFlak(ctx, camera, engine);
      this.renderNationLabels(ctx, camera, engine);
    }
  }

  private renderOceanWaves(
    ctx: CanvasRenderingContext2D,
    grid: MapGrid,
    nowMs: number
  ): void {
    const drift = Math.sin(nowMs * 0.0014) * 3.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 0.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let y = 22; y < MAP_HEIGHT - 16; y += 34) {
      for (let x = 24 + ((y * 7) % 28); x < MAP_WIDTH - 24; x += 56) {
        const wx = Math.round(x + drift);
        if (wx < 4 || wx > MAP_WIDTH - 12) continue;
        const idx = y * MAP_WIDTH + wx;
        if (
          grid.terrain[idx] === TerrainType.WATER &&
          grid.terrain[idx + 6] === TerrainType.WATER &&
          grid.elevation[idx] < 105
        ) {
          ctx.moveTo(wx, y);
          ctx.quadraticCurveTo(wx + 3, y - 1.6, wx + 6, y);
        }
      }
    }
    ctx.stroke();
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
        const cx = p0.x + (p1.x - p0.x) * t;
        const cy = p0.y + (p1.y - p0.y) * t - Math.sin(t * Math.PI) * 6;
        ctx.beginPath();
        ctx.arc(cx, cy, 2.8 * alpha + 1, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 224, 66, ${alpha})`;
        ctx.fill();
        ctx.strokeStyle = `rgba(15, 23, 42, ${alpha * 0.7})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(p0.x, p0.y - t * 5, 2.6 + t * 4.5, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha * 0.55})`;
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private renderAirStrikes(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    engine: GameEngine
  ): void {
    const strikes = engine.combat.airStrikes;
    if (strikes.length === 0) return;

    const drawPlane = (sx: number, sy: number, angle: number, color: string, outline: boolean) => {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(1, -2.6);
      ctx.lineTo(-3, -10);
      ctx.lineTo(-6.5, -10);
      ctx.lineTo(-4.5, -2.2);
      ctx.lineTo(-10, -4.8);
      ctx.lineTo(-10, 4.8);
      ctx.lineTo(-4.5, 2.2);
      ctx.lineTo(-6.5, 10);
      ctx.lineTo(-3, 10);
      ctx.lineTo(1, 2.6);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      if (outline) {
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#0f172a';
        ctx.stroke();
      }
      ctx.restore();
    };

    for (let i = 0; i < strikes.length; i++) {
      const m = strikes[i];
      const cur = camera.worldToScreen(m.x, m.y);
      const tgt = camera.worldToScreen(m.targetX, m.targetY);

      // Clean dashed flight path while outbound
      if (m.phase === 'outbound') {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cur.x, cur.y);
        ctx.lineTo(tgt.x, tgt.y);
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.72)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();

        // Target bullseye
        ctx.save();
        ctx.beginPath();
        ctx.arc(tgt.x, tgt.y, 7, 0, Math.PI * 2);
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      // White contrail behind aircraft
      const tx = cur.x - Math.cos(m.angle) * 28;
      const ty = cur.y - Math.sin(m.angle) * 28;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(cur.x, cur.y);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();

      // Ground drop shadow
      ctx.save();
      ctx.globalAlpha = 0.28;
      drawPlane(cur.x + 8, cur.y + 10, m.angle, '#0f172a', false);
      ctx.restore();

      // Crisp cartoon bomber plane
      drawPlane(cur.x, cur.y, m.angle, m.colorHex, true);
    }
  }

  private renderStrikeExplosions(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    engine: GameEngine
  ): void {
    const list = engine.combat.strikeExplosions;
    if (list.length === 0) return;

    for (let i = 0; i < list.length; i++) {
      const ex = list[i];
      const t = (engine.tickCount - ex.createdTick) / Math.max(1, ex.durationTicks);
      if (t < 0 || t > 1) continue;
      const p = camera.worldToScreen(ex.x, ex.y);
      const r = 6 + t * (ex.kind === 'shootdown' ? 18 : 22);
      const alpha = 1 - t;

      ctx.save();
      ctx.globalAlpha = alpha;
      // Cartoon starburst spike ring
      ctx.beginPath();
      const spikes = 8;
      for (let s = 0; s < spikes * 2; s++) {
        const rad = s % 2 === 0 ? r : r * 0.55;
        const a = (s * Math.PI) / spikes + t * 0.5;
        const px = p.x + Math.cos(a) * rad;
        const py = p.y + Math.sin(a) * rad;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = ex.kind === 'shootdown' ? '#22c55e' : '#f97316';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#0f172a';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 0.4, 0, Math.PI * 2);
      ctx.fillStyle = '#fef08a';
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
      const r = 4 + t * 10;

      ctx.save();
      ctx.globalAlpha = 1 - t;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
      ctx.fillStyle = '#334155';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#0f172a';
      ctx.stroke();

      if (t < 0.5) {
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, r * 0.55, 0, Math.PI * 2);
        ctx.fillStyle = '#fde047';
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
    const sweepAngle = (nowMs * 0.0014) % (Math.PI * 2);

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.ownerId !== engine.playerFactionId) continue;

      if (b.type === BuildingType.RADAR) {
        const pos = camera.worldToScreen(b.x + 0.5, b.y + 0.5);
        const rPx = ECONOMY.RADAR.revealRadius * camera.zoom;

        ctx.save();
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, rPx, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(14, 165, 233, 0.08)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(14, 165, 233, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 5]);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.beginPath();
        ctx.moveTo(pos.x, pos.y);
        ctx.arc(pos.x, pos.y, rPx, sweepAngle - 0.32, sweepAngle);
        ctx.closePath();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
        ctx.fill();
        ctx.restore();
      } else if (b.type === BuildingType.AA_BATTERY) {
        const pos = camera.worldToScreen(b.x + 0.5, b.y + 0.5);
        const rPx = ECONOMY.AA_BATTERY.radius * camera.zoom;
        ctx.save();
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, rPx, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(34, 197, 94, 0.42)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 4]);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  private drawCartoonBuilding(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    type: BuildingTypeId,
    size: number,
    alpha = 1
  ): void {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(sx, sy);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const s = size;
    const stroke = Math.max(1.4, s * 0.18);

    // Round white-cream sticker pill backing for crisp cartoon contrast on any territory color
    ctx.beginPath();
    ctx.arc(0, 0, s * 1.02, 0, Math.PI * 2);
    ctx.fillStyle = '#fffdf7';
    ctx.fill();
    ctx.lineWidth = stroke;
    ctx.strokeStyle = '#0f172a';
    ctx.stroke();

    const p = s * 0.62;
    if (type === BuildingType.CITY) {
      // 3 cute cartoon mini-buildings with colored roofs
      ctx.fillStyle = '#fde68a';
      ctx.fillRect(-p, -p * 0.15, p * 0.72, p * 0.95);
      ctx.strokeRect(-p, -p * 0.15, p * 0.72, p * 0.95);

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-p * 0.3, -p * 0.65, p * 0.72, p * 1.45);
      ctx.strokeRect(-p * 0.3, -p * 0.65, p * 0.72, p * 1.45);

      ctx.fillStyle = '#bae6fd';
      ctx.fillRect(p * 0.35, -p * 0.05, p * 0.6, p * 0.85);
      ctx.strokeRect(p * 0.35, -p * 0.05, p * 0.6, p * 0.85);

      // Red roof accent
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.moveTo(-p * 0.42, -p * 0.62);
      ctx.lineTo(p * 0.06, -p * 1.05);
      ctx.lineTo(p * 0.54, -p * 0.62);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (type === BuildingType.CIV_FACTORY) {
      // Golden sawtooth workshop
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(-p, p * 0.85);
      ctx.lineTo(-p, -p * 0.1);
      ctx.lineTo(-p * 0.05, -p * 0.75);
      ctx.lineTo(-p * 0.05, -p * 0.1);
      ctx.lineTo(p * 0.9, -p * 0.75);
      ctx.lineTo(p * 0.9, p * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (type === BuildingType.MIL_FACTORY) {
      // Red/steel dual-stack foundry
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(-p, -p * 0.1, p * 1.9, p * 0.95);
      ctx.strokeRect(-p, -p * 0.1, p * 1.9, p * 0.95);
      ctx.fillStyle = '#64748b';
      ctx.fillRect(-p * 0.65, -p * 0.95, p * 0.42, p * 0.85);
      ctx.strokeRect(-p * 0.65, -p * 0.95, p * 0.42, p * 0.85);
      ctx.fillRect(p * 0.15, -p * 0.95, p * 0.42, p * 0.85);
      ctx.strokeRect(p * 0.15, -p * 0.95, p * 0.42, p * 0.85);
    } else if (type === BuildingType.FORT) {
      // Crenellated cartoon castle tower/shield
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.moveTo(-p * 0.75, p * 0.85);
      ctx.lineTo(-p * 0.75, -p * 0.4);
      ctx.lineTo(-p * 0.9, -p * 0.4);
      ctx.lineTo(-p * 0.9, -p * 0.85);
      ctx.lineTo(-p * 0.3, -p * 0.85);
      ctx.lineTo(-p * 0.3, -p * 0.45);
      ctx.lineTo(p * 0.3, -p * 0.45);
      ctx.lineTo(p * 0.3, -p * 0.85);
      ctx.lineTo(p * 0.9, -p * 0.85);
      ctx.lineTo(p * 0.9, -p * 0.4);
      ctx.lineTo(p * 0.75, -p * 0.4);
      ctx.lineTo(p * 0.75, p * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (type === BuildingType.AA_BATTERY) {
      // Green & yellow dual-barrel AA turret
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(0, p * 0.25, p * 0.65, Math.PI, 0);
      ctx.lineTo(p * 0.65, p * 0.75);
      ctx.lineTo(-p * 0.65, p * 0.75);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = Math.max(2, s * 0.25);
      ctx.beginPath();
      ctx.moveTo(-p * 0.2, p * 0.1);
      ctx.lineTo(-p * 0.65, -p * 0.85);
      ctx.moveTo(p * 0.2, p * 0.1);
      ctx.lineTo(p * 0.65, -p * 0.85);
      ctx.stroke();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = Math.max(1, s * 0.1);
      ctx.beginPath();
      ctx.moveTo(-p * 0.2, p * 0.1);
      ctx.lineTo(-p * 0.65, -p * 0.85);
      ctx.moveTo(p * 0.2, p * 0.1);
      ctx.lineTo(p * 0.65, -p * 0.85);
      ctx.stroke();
    } else if (type === BuildingType.RADAR) {
      // Bright cyan radar dish
      ctx.fillStyle = '#06b6d4';
      ctx.beginPath();
      ctx.arc(0, -p * 0.05, p * 0.7, Math.PI * 0.9, Math.PI * 2.1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p * 0.2);
      ctx.lineTo(0, p * 0.85);
      ctx.moveTo(-p * 0.45, p * 0.85);
      ctx.lineTo(p * 0.45, p * 0.85);
      ctx.stroke();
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

    const size = Math.min(9.5, Math.max(5.5, camera.zoom * 2.7));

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
      this.drawCartoonBuilding(ctx, pos.x, pos.y, b.type, size, 1);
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
      const radius = 7 + age * 20;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
      ctx.strokeStyle = ef.kind === 'destroyed' ? '#ef4444' : '#facc15';
      ctx.globalAlpha = 1 - age;
      ctx.lineWidth = 3;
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
        a.attackerId === engine.playerFactionId ? '#facc15' : '#ef4444';
      ctx.globalAlpha = 0.9 - pulse * 0.35;
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.globalAlpha = 1;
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
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.restore();

      const landPt = camera.worldToScreen(tr.targetLandX + 0.5, tr.targetLandY + 0.5);
      ctx.beginPath();
      ctx.arc(landPt.x, landPt.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = attacker.color.hex;
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Chunky cartoon transport boat
      ctx.save();
      ctx.translate(start.x, start.y);
      ctx.rotate(tr.angle);
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(-7, -5.5);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-7, 5.5);
      ctx.closePath();
      ctx.fillStyle = attacker.color.hex;
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();

      const label = formatTroops(tr.troops);
      ctx.font = 'bold 10px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#0f172a';
      ctx.strokeText(label, start.x, start.y - 8);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, start.x, start.y - 8);
    }
  }

  private drawCapitalStar(ctx: CanvasRenderingContext2D, sx: number, sy: number, r: number, color: string): void {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? r : r * 0.48;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6;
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
      if (!f.isPlayer && approxScreenRadius < 13) continue;

      const fontSize = Math.round(Math.min(18, Math.max(9.5, approxScreenRadius * 0.28)));
      const showName = f.isPlayer || approxScreenRadius >= 24;
      const isAlly = Boolean(viewer && viewer.allies.includes(f.id));
      const isTraitor = engine.tickCount < f.traitorUntilTick;

      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#0f172a';

      if (showName) {
        const nameY = screenPos.y - fontSize * 0.52;
        ctx.font = `800 ${fontSize}px "Chakra Petch", ui-sans-serif, system-ui, sans-serif`;
        ctx.lineWidth = Math.max(3, fontSize * 0.28);
        ctx.strokeText(f.name, screenPos.x, nameY);
        ctx.fillStyle = f.isPlayer ? '#fef08a' : '#ffffff';
        ctx.fillText(f.name, screenPos.x, nameY);

        // Anchor the capital star neatly to the left of the player's name (never floating over water!)
        if (f.isPlayer) {
          const tw = ctx.measureText(f.name).width;
          this.drawCapitalStar(ctx, screenPos.x - tw * 0.5 - 8, nameY, 5, '#fde047');
        }

        const troopSize = Math.max(9.5, fontSize - 1);
        const troopText = formatTroops(f.troops);
        ctx.font = `700 ${troopSize}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.lineWidth = Math.max(2.6, troopSize * 0.25);
        ctx.strokeText(troopText, screenPos.x, screenPos.y + fontSize * 0.55);
        ctx.fillStyle = '#fffbeb';
        ctx.fillText(troopText, screenPos.x, screenPos.y + fontSize * 0.55);

        // Crisp Alliance / Traitor pill badges
        if (isAlly || isTraitor) {
          const badgeText = isTraitor ? 'TRAÎTRE' : 'ALLIÉ';
          const badgeColor = isTraitor ? '#ef4444' : '#22c55e';
          const by = screenPos.y + fontSize * 1.48;
          ctx.font = '800 8.5px "Inter", ui-sans-serif, sans-serif';
          const bw = ctx.measureText(badgeText).width + 10;
          ctx.fillStyle = badgeColor;
          ctx.beginPath();
          ctx.roundRect(screenPos.x - bw * 0.5, by - 6, bw, 12, 6);
          ctx.fill();
          ctx.lineWidth = 1.4;
          ctx.strokeStyle = '#0f172a';
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.fillText(badgeText, screenPos.x, by + 0.5);
        }
      } else {
        const troopText = formatTroops(f.troops);
        ctx.font = `800 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.lineWidth = 2.8;
        ctx.strokeText(troopText, screenPos.x, screenPos.y);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(troopText, screenPos.x, screenPos.y);
      }
    }
  }
}
