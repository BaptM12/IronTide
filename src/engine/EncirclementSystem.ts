import { TOTAL_CELLS } from '../config/balance';
import type { MapGrid } from './MapGrid';
import type { Faction } from './types';

/**
 * Pure TypedArray BFS encirclement detector (SPEC.md §3.3).
 * Any disconnected land pocket that cannot reach the core territory
 * AND has no coastal sea supply line (when core also has sea access)
 * is marked `grid.encircled[idx] = 1`.
 */
export class EncirclementSystem {
  private readonly visitedStamp = new Uint32Array(TOTAL_CELLS);
  private readonly queue = new Int32Array(TOTAL_CELLS);
  private readonly compCells = new Int32Array(TOTAL_CELLS);
  private readonly compStarts: number[] = [];
  private readonly compLengths: number[] = [];
  private readonly compHasCoast: boolean[] = [];
  private stamp = 1;

  update(grid: MapGrid, factions: readonly Faction[]): void {
    const w = grid.width;
    const h = grid.height;
    const owner = grid.owner;
    const isCoastal = grid.isCoastal;
    const encircled = grid.encircled;

    this.stamp++;
    if (this.stamp === 0xffffffff) {
      this.visitedStamp.fill(0);
      this.stamp = 1;
    }
    const s = this.stamp;

    for (let fi = 0; fi < factions.length; fi++) {
      const f = factions[fi];
      if (!f.alive || f.tileCount <= 0) {
        f.encircledTileCount = 0;
        continue;
      }

      const fid = f.id;
      const x0 = Math.max(0, f.minX);
      const x1 = Math.min(w - 1, f.maxX);
      const y0 = Math.max(0, f.minY);
      const y1 = Math.min(h - 1, f.maxY);

      this.compStarts.length = 0;
      this.compLengths.length = 0;
      this.compHasCoast.length = 0;

      let totalStored = 0;
      let coreIndex = 0;
      let coreSize = -1;

      for (let y = y0; y <= y1; y++) {
        const row = y * w;
        for (let x = x0; x <= x1; x++) {
          const startIdx = row + x;
          if (owner[startIdx] !== fid || this.visitedStamp[startIdx] === s) continue;

          // BFS flood fill for this connected component
          let qHead = 0;
          let qTail = 0;
          this.visitedStamp[startIdx] = s;
          this.queue[qTail++] = startIdx;

          const cStart = totalStored;
          let hasCoast = false;

          while (qHead < qTail) {
            const cur = this.queue[qHead++];
            this.compCells[totalStored++] = cur;
            if (isCoastal[cur] === 1) hasCoast = true;

            const cx = cur % w;
            const cy = (cur - cx) / w;

            if (cx > 0) {
              const n = cur - 1;
              if (owner[n] === fid && this.visitedStamp[n] !== s) {
                this.visitedStamp[n] = s;
                this.queue[qTail++] = n;
              }
            }
            if (cx < w - 1) {
              const n = cur + 1;
              if (owner[n] === fid && this.visitedStamp[n] !== s) {
                this.visitedStamp[n] = s;
                this.queue[qTail++] = n;
              }
            }
            if (cy > 0) {
              const n = cur - w;
              if (owner[n] === fid && this.visitedStamp[n] !== s) {
                this.visitedStamp[n] = s;
                this.queue[qTail++] = n;
              }
            }
            if (cy < h - 1) {
              const n = cur + w;
              if (owner[n] === fid && this.visitedStamp[n] !== s) {
                this.visitedStamp[n] = s;
                this.queue[qTail++] = n;
              }
            }
          }

          const cLen = totalStored - cStart;
          const compIdx = this.compStarts.length;
          this.compStarts.push(cStart);
          this.compLengths.push(cLen);
          this.compHasCoast.push(hasCoast);

          if (cLen > coreSize) {
            coreSize = cLen;
            coreIndex = compIdx;
          }
        }
      }

      const coreHasCoast = this.compHasCoast[coreIndex] ?? false;
      let encircledCount = 0;

      for (let c = 0; c < this.compStarts.length; c++) {
        const isPocket =
          c !== coreIndex && (!coreHasCoast || !this.compHasCoast[c]);
        const flag = isPocket ? 1 : 0;
        const start = this.compStarts[c];
        const end = start + this.compLengths[c];

        for (let k = start; k < end; k++) {
          const cell = this.compCells[k];
          if (encircled[cell] !== flag) {
            encircled[cell] = flag;
            grid.markDirty(cell);
          }
        }
        if (isPocket) encircledCount += this.compLengths[c];
      }

      f.encircledTileCount = encircledCount;
    }
  }
}
