import {
  COARSE_HEIGHT,
  COARSE_SCALE,
  COARSE_WIDTH,
  MAP_HEIGHT,
  MAP_WIDTH,
  TOTAL_CELLS,
  TerrainType,
  type TerrainId,
} from '../config/balance';
import type { Faction } from './types';

/**
 * Pure TypedArray storage for the 600x400 strategic grid.
 * Tracks dirty pixels incrementally so the Canvas renderer only repaints changed borders.
 */
export class MapGrid {
  readonly width = MAP_WIDTH;
  readonly height = MAP_HEIGHT;
  readonly size = TOTAL_CELLS;

  readonly coarseScale = COARSE_SCALE;
  readonly coarseWidth = COARSE_WIDTH;
  readonly coarseHeight = COARSE_HEIGHT;

  /** Terrain type per cell (TerrainType) */
  readonly terrain = new Uint8Array(TOTAL_CELLS);
  /** Normalized elevation [0..255] used for hillshading and visual bathymetry */
  readonly elevation = new Uint8Array(TOTAL_CELLS);
  /** Faction ID owning the cell (0 = neutral or water) */
  readonly owner = new Uint16Array(TOTAL_CELLS);
  /** Building reference (0 = none, reserved for Phase 2) */
  readonly building = new Uint16Array(TOTAL_CELLS);
  /** 1 if land cell has at least one water neighbor (4-connected) */
  readonly isCoastal = new Uint8Array(TOTAL_CELLS);
  /** 1 if land cell belongs to an encircled pocket cut off from core & sea */
  readonly encircled = new Uint8Array(TOTAL_CELLS);
  /** Coarse 60x40 navigability grid: 1 = navigable water cell */
  readonly waterGridCoarse = new Uint8Array(COARSE_WIDTH * COARSE_HEIGHT);

  /** Dirty pixel list for incremental Canvas ImageData updates */
  readonly dirtyPixels = new Int32Array(TOTAL_CELLS);
  private readonly dirtyMark = new Uint8Array(TOTAL_CELLS);
  dirtyCount = 0;
  fullDirty = true;

  totalLandTiles = 0;

  index(x: number, y: number): number {
    return y * this.width + x;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && x < this.width && y >= 0 && y < this.height;
  }

  getTerrain(idx: number): TerrainId {
    return this.terrain[idx] as TerrainId;
  }

  isLand(idx: number): boolean {
    return this.terrain[idx] !== TerrainType.WATER;
  }

  isWater(idx: number): boolean {
    return this.terrain[idx] === TerrainType.WATER;
  }

  markDirty(idx: number): void {
    if (this.dirtyMark[idx]) return;
    this.dirtyMark[idx] = 1;
    this.dirtyPixels[this.dirtyCount++] = idx;
  }

  markDirtyWithNeighbors(idx: number): void {
    const w = this.width;
    const h = this.height;
    const x = idx % w;
    const y = (idx - x) / w;
    // Radius-2 neighborhood so HOI4-style double-layer borders stay seamless
    for (let dy = -2; dy <= 2; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= h) continue;
      const row = ny * w;
      for (let dx = -2; dx <= 2; dx++) {
        if (Math.abs(dx) + Math.abs(dy) > 2) continue;
        const nx = x + dx;
        if (nx < 0 || nx >= w) continue;
        this.markDirty(row + nx);
      }
    }
  }

  clearDirty(): void {
    for (let i = 0; i < this.dirtyCount; i++) {
      this.dirtyMark[this.dirtyPixels[i]] = 0;
    }
    this.dirtyCount = 0;
    this.fullDirty = false;
  }

  /** Optional hook called right after ownership of a land cell changes (used by EconomySystem). */
  onOwnerChanged?: (idx: number, oldOwnerId: number, newOwnerId: number) => void;

  /**
   * Assigns ownership of a land cell and keeps faction counters + dirty pixels in sync.
   */
  setOwner(idx: number, newOwnerId: number, factionsById: readonly (Faction | undefined)[]): boolean {
    if (this.terrain[idx] === TerrainType.WATER) return false;
    const oldOwnerId = this.owner[idx];
    if (oldOwnerId === newOwnerId) return false;

    const w = this.width;
    const x = idx % w;
    const y = (idx - x) / w;
    const coastal = this.isCoastal[idx] === 1;

    if (oldOwnerId !== 0) {
      const oldF = factionsById[oldOwnerId];
      if (oldF) {
        oldF.tileCount--;
        if (coastal) oldF.coastalCount--;
        oldF.sumX -= x;
        oldF.sumY -= y;
      }
    }

    this.owner[idx] = newOwnerId;

    if (newOwnerId !== 0) {
      const newF = factionsById[newOwnerId];
      if (newF) {
        newF.tileCount++;
        if (coastal) newF.coastalCount++;
        newF.sumX += x;
        newF.sumY += y;
        if (x < newF.minX) newF.minX = x;
        if (x > newF.maxX) newF.maxX = x;
        if (y < newF.minY) newF.minY = y;
        if (y > newF.maxY) newF.maxY = y;
        if (newF.tileCount > newF.peakTileCount) {
          newF.peakTileCount = newF.tileCount;
        }
      }
    }

    this.markDirtyWithNeighbors(idx);
    if (this.onOwnerChanged) {
      this.onOwnerChanged(idx, oldOwnerId, newOwnerId);
    }
    return true;
  }

  /**
   * Checks whether a cell belongs to `ownerId` and borders a cell owned by `targetId`.
   */
  hasNeighborOwner(idx: number, targetOwnerId: number): boolean {
    const w = this.width;
    const h = this.height;
    const x = idx % w;
    const y = (idx - x) / w;
    const owner = this.owner;
    const terrain = this.terrain;

    if (x > 0) {
      const n = idx - 1;
      if (terrain[n] !== TerrainType.WATER && owner[n] === targetOwnerId) return true;
    }
    if (x < w - 1) {
      const n = idx + 1;
      if (terrain[n] !== TerrainType.WATER && owner[n] === targetOwnerId) return true;
    }
    if (y > 0) {
      const n = idx - w;
      if (terrain[n] !== TerrainType.WATER && owner[n] === targetOwnerId) return true;
    }
    if (y < h - 1) {
      const n = idx + w;
      if (terrain[n] !== TerrainType.WATER && owner[n] === targetOwnerId) return true;
    }
    return false;
  }

  /** Counts how many orthogonal neighbors belong to `ownerId`. */
  countNeighborOwner(idx: number, ownerId: number): number {
    const w = this.width;
    const h = this.height;
    const x = idx % w;
    const y = (idx - x) / w;
    const owner = this.owner;
    let count = 0;

    if (x > 0 && owner[idx - 1] === ownerId) count++;
    if (x < w - 1 && owner[idx + 1] === ownerId) count++;
    if (y > 0 && owner[idx - w] === ownerId) count++;
    if (y < h - 1 && owner[idx + w] === ownerId) count++;
    return count;
  }

  /** Checks if a cell is on the border (at least one orthogonal neighbor has a different owner or is water). */
  isBorderPixel(idx: number): boolean {
    return this.getBorderDepth(idx) === 1;
  }

  /**
   * Returns 1 for outer border pixel, 2 for inner glowing rim pixel, 0 for deep interior.
   */
  getBorderDepth(idx: number): 0 | 1 | 2 {
    const o = this.owner[idx];
    if (o === 0) return 0;
    const w = this.width;
    const h = this.height;
    const x = idx % w;
    const y = (idx - x) / w;
    const owner = this.owner;

    if (x === 0 || x === w - 1 || y === 0 || y === h - 1) return 1;
    if (
      owner[idx - 1] !== o ||
      owner[idx + 1] !== o ||
      owner[idx - w] !== o ||
      owner[idx + w] !== o
    ) {
      return 1;
    }

    if (x === 1 || x === w - 2 || y === 1 || y === h - 2) return 2;
    if (
      owner[idx - 2] !== o ||
      owner[idx + 2] !== o ||
      owner[idx - w * 2] !== o ||
      owner[idx + w * 2] !== o ||
      owner[idx - w - 1] !== o ||
      owner[idx - w + 1] !== o ||
      owner[idx + w - 1] !== o ||
      owner[idx + w + 1] !== o
    ) {
      return 2;
    }

    return 0;
  }

  /** Recomputes derived coastal and coarse naval navigability arrays after terrain generation. */
  computeDerived(): void {
    const w = this.width;
    const h = this.height;
    const terrain = this.terrain;
    const isCoastal = this.isCoastal;
    let landCount = 0;

    isCoastal.fill(0);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const idx = row + x;
        if (terrain[idx] === TerrainType.WATER) continue;
        landCount++;
        if (
          (x > 0 && terrain[idx - 1] === TerrainType.WATER) ||
          (x < w - 1 && terrain[idx + 1] === TerrainType.WATER) ||
          (y > 0 && terrain[idx - w] === TerrainType.WATER) ||
          (y < h - 1 && terrain[idx + w] === TerrainType.WATER)
        ) {
          isCoastal[idx] = 1;
        }
      }
    }
    this.totalLandTiles = landCount;

    const cs = this.coarseScale;
    const cw = this.coarseWidth;
    const ch = this.coarseHeight;
    this.waterGridCoarse.fill(0);

    for (let cy = 0; cy < ch; cy++) {
      const y0 = cy * cs;
      const y1 = Math.min(h, y0 + cs);
      for (let cx = 0; cx < cw; cx++) {
        const x0 = cx * cs;
        const x1 = Math.min(w, x0 + cs);
        let waterCells = 0;
        let total = 0;
        for (let y = y0; y < y1; y++) {
          const row = y * w;
          for (let x = x0; x < x1; x++) {
            total++;
            if (terrain[row + x] === TerrainType.WATER) waterCells++;
          }
        }
        // Navigable if at least 20% of the coarse block is water
        if (waterCells >= total * 0.2) {
          this.waterGridCoarse[cy * cw + cx] = 1;
        }
      }
    }

    this.fullDirty = true;
  }

  /** Resets ownership and buildings without regenerating terrain. */
  resetOwnership(): void {
    this.owner.fill(0);
    this.building.fill(0);
    this.encircled.fill(0);
    this.clearDirty();
    this.fullDirty = true;
  }
}
