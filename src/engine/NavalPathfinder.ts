import { COARSE_HEIGHT, COARSE_SCALE, COARSE_WIDTH, TerrainType } from '../config/balance';
import type { MapGrid } from './MapGrid';
import type { NavalWaypoint } from './types';

const COARSE_SIZE = COARSE_WIDTH * COARSE_HEIGHT;

const DIR_DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DIR_DY = [0, 0, 1, -1, 1, -1, 1, -1];
const DIR_COST = [1, 1, 1, 1, 1.414, 1.414, 1.414, 1.414];

/**
 * Coarse 60x40 A* pathfinder for naval invasions.
 * Reuses TypedArrays to avoid GC churn during gameplay.
 */
export class NavalPathfinder {
  private readonly gScore = new Float32Array(COARSE_SIZE);
  private readonly fScore = new Float32Array(COARSE_SIZE);
  private readonly cameFrom = new Int32Array(COARSE_SIZE);
  private readonly closedStamp = new Uint32Array(COARSE_SIZE);
  private readonly openStamp = new Uint32Array(COARSE_SIZE);
  private readonly openList = new Int32Array(COARSE_SIZE);
  private stamp = 1;

  private nextStamp(): void {
    this.stamp++;
    if (this.stamp === 0xffffffff) {
      this.closedStamp.fill(0);
      this.openStamp.fill(0);
      this.stamp = 1;
    }
  }

  /**
   * Finds nearest land cell owned by `ownerFilter` that is coastal within `radius`.
   * Pass `ownerFilter = -1` to accept any coastal land cell (non-water).
   */
  findNearestCoastCell(
    grid: MapGrid,
    cx: number,
    cy: number,
    ownerFilter: number,
    radius: number
  ): { x: number; y: number } | null {
    const w = grid.width;
    const h = grid.height;
    const x0 = Math.max(0, cx - radius);
    const x1 = Math.min(w - 1, cx + radius);
    const y0 = Math.max(0, cy - radius);
    const y1 = Math.min(h - 1, cy + radius);

    let bestDistSq = radius * radius + 1;
    let bestX = -1;
    let bestY = -1;

    const isCoastal = grid.isCoastal;
    const owner = grid.owner;
    const terrain = grid.terrain;

    for (let y = y0; y <= y1; y++) {
      const row = y * w;
      const dy = y - cy;
      for (let x = x0; x <= x1; x++) {
        const idx = row + x;
        if (isCoastal[idx] === 0 || terrain[idx] === TerrainType.WATER) continue;
        if (ownerFilter >= 0 && owner[idx] !== ownerFilter) continue;
        const dx = x - cx;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestX = x;
          bestY = y;
        }
      }
    }

    return bestX >= 0 ? { x: bestX, y: bestY } : null;
  }

  /**
   * Finds an attacker coastal cell closest to the target coordinates.
   * Scans the attacker's bounding box with a stride for speed on large empires.
   */
  findBestLaunchCoast(
    grid: MapGrid,
    attackerId: number,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    targetX: number,
    targetY: number
  ): { x: number; y: number } | null {
    const w = grid.width;
    const owner = grid.owner;
    const isCoastal = grid.isCoastal;

    const span = Math.max(maxX - minX, maxY - minY);
    const step = span > 180 ? 3 : span > 90 ? 2 : 1;

    let bestDistSq = Infinity;
    let bestX = -1;
    let bestY = -1;

    for (let y = Math.max(0, minY); y <= Math.min(grid.height - 1, maxY); y += step) {
      const row = y * w;
      const dy = y - targetY;
      for (let x = Math.max(0, minX); x <= Math.min(w - 1, maxX); x += step) {
        const idx = row + x;
        if (owner[idx] !== attackerId || isCoastal[idx] === 0) continue;
        const dx = x - targetX;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestX = x;
          bestY = y;
        }
      }
    }

    if (bestX < 0 && step > 1) {
      // Fallback exact scan
      for (let y = Math.max(0, minY); y <= Math.min(grid.height - 1, maxY); y++) {
        const row = y * w;
        const dy = y - targetY;
        for (let x = Math.max(0, minX); x <= Math.min(w - 1, maxX); x++) {
          const idx = row + x;
          if (owner[idx] !== attackerId || isCoastal[idx] === 0) continue;
          const dx = x - targetX;
          const dSq = dx * dx + dy * dy;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestX = x;
            bestY = y;
          }
        }
      }
    }

    return bestX >= 0 ? { x: bestX, y: bestY } : null;
  }

  /** Finds a nearby water pixel adjacent to a coastal land cell. */
  private findAdjacentWater(grid: MapGrid, lx: number, ly: number): { x: number; y: number } {
    const w = grid.width;
    const h = grid.height;
    if (lx > 0 && grid.isWater(ly * w + lx - 1)) return { x: lx - 1, y: ly };
    if (lx < w - 1 && grid.isWater(ly * w + lx + 1)) return { x: lx + 1, y: ly };
    if (ly > 0 && grid.isWater((ly - 1) * w + lx)) return { x: lx, y: ly - 1 };
    if (ly < h - 1 && grid.isWater((ly + 1) * w + lx)) return { x: lx, y: ly + 1 };
    return { x: lx, y: ly };
  }

  /**
   * Computes a sea route between two coastal land cells.
   * Returns waypoints in world coordinates (start water -> coarse nodes -> target water),
   * or null if no sea path connects them.
   */
  findSeaRoute(
    grid: MapGrid,
    startLandX: number,
    startLandY: number,
    endLandX: number,
    endLandY: number
  ): NavalWaypoint[] | null {
    const startWater = this.findAdjacentWater(grid, startLandX, startLandY);
    const endWater = this.findAdjacentWater(grid, endLandX, endLandY);

    const scx = Math.min(COARSE_WIDTH - 1, Math.max(0, Math.floor(startWater.x / COARSE_SCALE)));
    const scy = Math.min(COARSE_HEIGHT - 1, Math.max(0, Math.floor(startWater.y / COARSE_SCALE)));
    const ecx = Math.min(COARSE_WIDTH - 1, Math.max(0, Math.floor(endWater.x / COARSE_SCALE)));
    const ecy = Math.min(COARSE_HEIGHT - 1, Math.max(0, Math.floor(endWater.y / COARSE_SCALE)));

    const startIdx = scy * COARSE_WIDTH + scx;
    const endIdx = ecy * COARSE_WIDTH + ecx;

    if (startIdx === endIdx) {
      return [
        { x: startWater.x, y: startWater.y },
        { x: endWater.x, y: endWater.y },
      ];
    }

    this.nextStamp();
    const s = this.stamp;
    const gScore = this.gScore;
    const fScore = this.fScore;
    const cameFrom = this.cameFrom;
    const closedStamp = this.closedStamp;
    const openStamp = this.openStamp;
    const openList = this.openList;
    const waterCoarse = grid.waterGridCoarse;

    gScore[startIdx] = 0;
    fScore[startIdx] = Math.hypot(ecx - scx, ecy - scy);
    cameFrom[startIdx] = -1;
    openStamp[startIdx] = s;
    let openCount = 1;
    openList[0] = startIdx;

    let found = false;

    while (openCount > 0) {
      // Linear pick is tiny on 60x40 (usually < 150 open nodes)
      let bestPos = 0;
      let current = openList[0];
      let bestF = fScore[current];
      for (let i = 1; i < openCount; i++) {
        const node = openList[i];
        const f = fScore[node];
        if (f < bestF) {
          bestF = f;
          bestPos = i;
          current = node;
        }
      }

      if (current === endIdx) {
        found = true;
        break;
      }

      openCount--;
      openList[bestPos] = openList[openCount];
      closedStamp[current] = s;

      const cx = current % COARSE_WIDTH;
      const cy = (current - cx) / COARSE_WIDTH;

      for (let d = 0; d < 8; d++) {
        const nx = cx + DIR_DX[d];
        const ny = cy + DIR_DY[d];
        if (nx < 0 || nx >= COARSE_WIDTH || ny < 0 || ny >= COARSE_HEIGHT) continue;
        const nIdx = ny * COARSE_WIDTH + nx;
        if (closedStamp[nIdx] === s) continue;
        if (nIdx !== endIdx && waterCoarse[nIdx] === 0) continue;

        const tentativeG = gScore[current] + DIR_COST[d];
        if (openStamp[nIdx] !== s || tentativeG < gScore[nIdx]) {
          cameFrom[nIdx] = current;
          gScore[nIdx] = tentativeG;
          fScore[nIdx] = tentativeG + Math.hypot(ecx - nx, ecy - ny);
          if (openStamp[nIdx] !== s) {
            openStamp[nIdx] = s;
            openList[openCount++] = nIdx;
          }
        }
      }
    }

    if (!found) return null;

    // Reconstruct path in reverse
    const reversed: NavalWaypoint[] = [];
    let node = endIdx;
    while (node !== -1 && node !== startIdx) {
      const cx = node % COARSE_WIDTH;
      const cy = (node - cx) / COARSE_WIDTH;
      reversed.push({
        x: cx * COARSE_SCALE + COARSE_SCALE * 0.5,
        y: cy * COARSE_SCALE + COARSE_SCALE * 0.5,
      });
      node = cameFrom[node];
    }

    const waypoints: NavalWaypoint[] = [{ x: startWater.x, y: startWater.y }];
    for (let i = reversed.length - 1; i >= 1; i--) {
      waypoints.push(reversed[i]);
    }
    waypoints.push({ x: endWater.x, y: endWater.y });
    return waypoints;
  }
}
