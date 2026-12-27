import {
  BuildingType,
  ECONOMY,
  MAP_HEIGHT,
  MAP_WIDTH,
  TOTAL_CELLS,
  TROOPS,
  TerrainType,
  type BuildingTypeId,
} from '../config/balance';
import type { GameEngine } from '../engine/GameEngine';
import type { MapGrid } from '../engine/MapGrid';
import type { Faction } from '../engine/types';
import type { Camera } from './Camera';
import { blendOwnedPixel, computeBaseTerrainRGB, formatTroops, packRGBA } from './colors';

/**
 * High-performance Canvas renderer backed by an offscreen 600x400 ImageData (Uint32Array).
 * Only modified frontier pixels are recomputed each frame via dirty-pixel tracking.
 */
export class MapRenderer {
  private readonly offscreen: HTMLCanvasElement;
  private readonly offCtx: CanvasRenderingContext2D;
  private readonly imageData: ImageData;
  private readonly pixels32: Uint32Array;

  /** Precomputed shaded base terrain RGBA bytes for zero-cost redraws */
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

  private writePixel(grid: MapGrid, factionsById: readonly (Faction | undefined)[], idx: number): void {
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
    const isBorder = grid.isBorderPixel(idx);
    this.pixels32[idx] = blendOwnedPixel(
      this.baseR[idx],
      this.baseG[idx],
      this.baseB[idx],
      faction,
      isBorder,
      faction.isPlayer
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
    nowMs: number
  ): void {
    this.syncTexture(engine);

    const vw = camera.viewportW;
    const vh = camera.viewportH;

    // Deep ocean backdrop outside map bounds
    ctx.fillStyle = '#061222';
    ctx.fillRect(0, 0, vw, vh);

    // Draw the 600x400 map bitmap with camera transform
    ctx.save();
    ctx.translate(vw * 0.5, vh * 0.5);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);

    // Subtle map frame shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(-2, -2, MAP_WIDTH + 4, MAP_HEIGHT + 4);

    ctx.imageSmoothingEnabled = camera.zoom < 2.2;
    ctx.drawImage(this.offscreen, 0, 0);

    // Crisp outer border frame
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = Math.max(0.5, 1 / camera.zoom);
    ctx.strokeRect(0, 0, MAP_WIDTH, MAP_HEIGHT);

    // Hover overlays in world space
    if (hoverCell && engine.grid.inBounds(hoverCell.x, hoverCell.y)) {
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
        ctx.beginPath();
        ctx.arc(
          hoverCell.x + 0.5,
          hoverCell.y + 0.5,
          ECONOMY.MIN_BUILDING_SPACING,
          0,
          Math.PI * 2
        );
        ctx.fillStyle = valid ? 'rgba(52, 211, 153, 0.18)' : 'rgba(248, 113, 113, 0.20)';
        ctx.fill();
        ctx.strokeStyle = valid ? 'rgba(52, 211, 153, 0.85)' : 'rgba(248, 113, 113, 0.85)';
        ctx.lineWidth = Math.max(0.6, 1.5 / camera.zoom);
        ctx.setLineDash([2, 2]);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (engine.phase === 'PLAYING' && !isWater) {
        const ownerId = engine.grid.owner[idx];
        ctx.strokeStyle =
          ownerId === engine.playerFactionId
            ? 'rgba(255, 255, 255, 0.5)'
            : 'rgba(251, 191, 36, 0.9)';
        ctx.lineWidth = Math.max(0.6, 1.5 / camera.zoom);
        ctx.strokeRect(hoverCell.x, hoverCell.y, 1, 1);
      }
    }

    ctx.restore();

    // Screen-space crisp overlays
    if (engine.phase !== 'SPAWN') {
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
      this.renderActiveAttackIndicators(ctx, camera, engine, nowMs);
      this.renderNavalTransports(ctx, camera, engine, nowMs);
      this.renderNationLabels(ctx, camera, engine);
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

    // Rounded dark badge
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

    ctx.fillStyle = type === BuildingType.CIV_FACTORY ? 'rgba(28, 25, 16, 0.92)' : 'rgba(28, 16, 20, 0.92)';
    ctx.fill();
    ctx.lineWidth = Math.max(1.2, halfSize * 0.22);
    ctx.strokeStyle = borderColor;
    ctx.stroke();

    const p = halfSize * 0.56;
    if (type === BuildingType.CIV_FACTORY) {
      // Sawtooth roof civilian factory silhouette (amber/gold)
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
      // Smokestack + armored block silhouette (coral/red)
      ctx.fillStyle = '#f87171';
      ctx.fillRect(-p, -p * 0.1, p * 2, p * 1.1);
      ctx.fillRect(p * 0.2, -p * 0.95, p * 0.45, p * 0.9);
      ctx.fillStyle = '#fee2e2';
      ctx.fillRect(-p * 0.65, p * 0.2, p * 0.4, p * 0.4);
      ctx.fillRect(-p * 0.1, p * 0.2, p * 0.4, p * 0.4);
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
          : owner && owner.isPlayer
            ? '#f87171'
            : '#fb7185';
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
      const radius = 6 + age * 18;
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
      const isPlayerOp = a.attackerId === engine.playerFactionId || a.targetId === engine.playerFactionId;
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
          ? `rgba(250, 204, 21, ${0.75 - pulse * 0.35})`
          : `rgba(248, 113, 113, ${0.85 - pulse * 0.35})`;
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
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();

      const landPt = camera.worldToScreen(tr.targetLandX + 0.5, tr.targetLandY + 0.5);
      ctx.beginPath();
      ctx.arc(landPt.x, landPt.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = attacker.color.hex;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.save();
      ctx.translate(start.x, start.y);
      ctx.rotate(tr.angle);
      ctx.beginPath();
      ctx.moveTo(8, 0);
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
      ctx.font = 'bold 10px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.strokeText(label, start.x, start.y - 8);
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(label, start.x, start.y - 8);
    }
  }

  private renderNationLabels(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    engine: GameEngine
  ): void {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const factions = engine.factions;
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

      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(9, 14, 26, 0.88)';

      if (showName) {
        ctx.font = `${f.isPlayer ? 800 : 700} ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
        ctx.lineWidth = Math.max(2.5, fontSize * 0.24);
        ctx.strokeText(f.name, screenPos.x, screenPos.y - fontSize * 0.55);
        ctx.fillStyle = f.isPlayer ? '#fef08a' : '#f8fafc';
        ctx.fillText(f.name, screenPos.x, screenPos.y - fontSize * 0.55);

        const troopSize = Math.max(9, fontSize - 1);
        const troopText = formatTroops(f.troops);
        ctx.font = `600 ${troopSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.lineWidth = Math.max(2.2, troopSize * 0.22);
        ctx.strokeText(troopText, screenPos.x, screenPos.y + fontSize * 0.52);
        ctx.fillStyle = '#e2e8f0';
        ctx.fillText(troopText, screenPos.x, screenPos.y + fontSize * 0.52);
      } else {
        const troopText = formatTroops(f.troops);
        ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.lineWidth = 2.4;
        ctx.strokeText(troopText, screenPos.x, screenPos.y);
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(troopText, screenPos.x, screenPos.y);
      }
    }
  }
}
