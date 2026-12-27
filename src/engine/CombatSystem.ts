import {
  COMBAT,
  NAVAL,
  TERRAIN_STATS,
  TICK_RATE,
  TROOPS,
  TerrainType,
  type TerrainId,
} from '../config/balance';
import { FrontierHeap } from './FrontierHeap';
import type { MapGrid } from './MapGrid';
import { NavalPathfinder } from './NavalPathfinder';
import type { Mulberry32 } from './prng';
import type { ActionResult, ActiveAttack, Faction, NavalTransport } from './types';

/**
 * Smooth deterministic spatial wave used to give organic, rounded borders instead of flat diamonds.
 */
function hash2(ix: number, iy: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return (((n ^ (n >>> 16)) >>> 0) / 4294967296) * 2 - 1;
}

function spatialWave(x: number, y: number): number {
  const scale = 6;
  const gx = Math.floor(x / scale);
  const gy = Math.floor(y / scale);
  const fx = x / scale - gx;
  const fy = y / scale - gy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const a = hash2(gx, gy);
  const b = hash2(gx + 1, gy);
  const c = hash2(gx, gy + 1);
  const d = hash2(gx + 1, gy + 1);

  const top = a + (b - a) * sx;
  const bot = c + (d - c) * sx;
  return (top + (bot - top) * sy) * COMBAT.SPATIAL_WAVE_AMP;
}

/**
 * OpenFront-inspired logistic troop growth curve.
 * Peaked around 45% of maxTroops, slowing smoothly at very low and very high fill ratios.
 */
export function computeLogisticGrowth(troops: number, maxTroops: number, dtSec: number): number {
  if (maxTroops <= 0 || troops >= maxTroops || dtSec <= 0) return 0;

  const r = Math.min(1, Math.max(0, troops / maxTroops));
  const shape = ((r ** 0.9) * ((1 - r) ** 1.1)) / TROOPS.LOGISTIC_PEAK_NORM;
  const effectiveShape = Math.max(TROOPS.MIN_REGEN_RATIO, shape);

  // Near cap, taper smoothly to 0
  const capFade = r > 0.92 ? (1 - r) / 0.08 : 1;
  const growthPerSec =
    (TROOPS.BASE_REGEN_PER_SEC + maxTroops * TROOPS.REGEN_PEAK_RATE_PER_SEC) *
    effectiveShape *
    capFade;

  return Math.min(maxTroops - troops, growthPerSec * dtSec);
}

/**
 * Handles active land offensives (terrain-weighted BFS/min-heap propagation)
 * and amphibious naval transports.
 */
export class CombatSystem {
  readonly activeAttacks: ActiveAttack[] = [];
  readonly navalTransports: NavalTransport[] = [];
  private readonly pathfinder = new NavalPathfinder();
  private nextAttackId = 1;
  private nextNavalId = 1;

  reset(): void {
    this.activeAttacks.length = 0;
    this.navalTransports.length = 0;
    this.nextAttackId = 1;
    this.nextNavalId = 1;
  }

  /**
   * Computes shared border cells (belonging to `targetId` and adjacent to `attackerId`)
   * and pushes them into `heap`. Returns how many frontier cells were seeded.
   */
  seedFrontier(
    grid: MapGrid,
    attacker: Faction,
    targetId: number,
    targetFaction: Faction | undefined,
    heap: FrontierHeap,
    focusX?: number,
    focusY?: number
  ): number {
    const w = grid.width;
    const h = grid.height;
    const owner = grid.owner;
    const terrain = grid.terrain;

    let x0 = Math.max(0, attacker.minX - 1);
    let x1 = Math.min(w - 1, attacker.maxX + 1);
    let y0 = Math.max(0, attacker.minY - 1);
    let y1 = Math.min(h - 1, attacker.maxY + 1);

    if (targetId !== 0 && targetFaction) {
      x0 = Math.max(x0, targetFaction.minX);
      x1 = Math.min(x1, targetFaction.maxX);
      y0 = Math.max(y0, targetFaction.minY);
      y1 = Math.min(y1, targetFaction.maxY);
    }

    if (x0 > x1 || y0 > y1) return 0;

    let seeded = 0;
    const attackerId = attacker.id;
    const hasFocus = focusX !== undefined && focusY !== undefined;

    for (let y = y0; y <= y1; y++) {
      const row = y * w;
      for (let x = x0; x <= x1; x++) {
        const idx = row + x;
        if (terrain[idx] === TerrainType.WATER) continue;
        if (owner[idx] !== targetId) continue;

        let ownedNeighbors = 0;
        if (x > 0 && owner[idx - 1] === attackerId) ownedNeighbors++;
        if (x < w - 1 && owner[idx + 1] === attackerId) ownedNeighbors++;
        if (y > 0 && owner[idx - w] === attackerId) ownedNeighbors++;
        if (y < h - 1 && owner[idx + w] === attackerId) ownedNeighbors++;

        if (ownedNeighbors > 0) {
          const tStats = TERRAIN_STATS[terrain[idx] as TerrainId];
          let priority =
            1 / tStats.speedMult -
            COMBAT.COHESION_BIAS * (ownedNeighbors - 1) +
            spatialWave(x, y);
          if (hasFocus) {
            const dist = Math.hypot(x - focusX, y - focusY);
            priority += Math.min(6, dist * 0.03);
          }
          heap.push(idx, priority);
          seeded++;
        }
      }
    }

    return seeded;
  }

  /** Checks if attacker has at least one land border cell adjacent to targetId. */
  hasSharedBorder(
    grid: MapGrid,
    attacker: Faction,
    targetId: number,
    targetFaction: Faction | undefined
  ): boolean {
    const w = grid.width;
    const h = grid.height;
    const owner = grid.owner;
    const terrain = grid.terrain;

    let x0 = Math.max(0, attacker.minX - 1);
    let x1 = Math.min(w - 1, attacker.maxX + 1);
    let y0 = Math.max(0, attacker.minY - 1);
    let y1 = Math.min(h - 1, attacker.maxY + 1);

    if (targetId !== 0 && targetFaction) {
      x0 = Math.max(x0, targetFaction.minX);
      x1 = Math.min(x1, targetFaction.maxX);
      y0 = Math.max(y0, targetFaction.minY);
      y1 = Math.min(y1, targetFaction.maxY);
    }

    if (x0 > x1 || y0 > y1) return false;

    const attackerId = attacker.id;
    for (let y = y0; y <= y1; y++) {
      const row = y * w;
      for (let x = x0; x <= x1; x++) {
        const idx = row + x;
        if (terrain[idx] === TerrainType.WATER || owner[idx] !== targetId) continue;
        if (
          (x > 0 && owner[idx - 1] === attackerId) ||
          (x < w - 1 && owner[idx + 1] === attackerId) ||
          (y > 0 && owner[idx - w] === attackerId) ||
          (y < h - 1 && owner[idx + w] === attackerId)
        ) {
          return true;
        }
      }
    }
    return false;
  }

  launchAttack(
    grid: MapGrid,
    factionsById: readonly (Faction | undefined)[],
    attacker: Faction,
    targetId: number,
    ratio: number,
    tickNumber: number,
    clickX?: number,
    clickY?: number
  ): ActionResult {
    if (!attacker.alive || attacker.tileCount <= 0) {
      return { ok: false, reason: 'FACTION_DEAD' };
    }
    if (targetId === attacker.id) {
      return { ok: false, reason: 'SELF_TILE' };
    }

    const clampedRatio = Math.min(COMBAT.ATTACK_RATIO_MAX, Math.max(COMBAT.ATTACK_RATIO_MIN, ratio));
    const committed = Math.floor(attacker.troops * clampedRatio);
    if (committed < COMBAT.MIN_ATTACK_TROOPS) {
      return { ok: false, reason: 'INSUFFICIENT_TROOPS' };
    }

    const targetFaction = targetId !== 0 ? factionsById[targetId] : undefined;
    if (targetId !== 0 && (!targetFaction || !targetFaction.alive)) {
      return { ok: false, reason: 'FACTION_DEAD' };
    }

    // Check if an active land attack already exists against this target
    const existing = this.activeAttacks.find(
      (a) => a.attackerId === attacker.id && a.targetId === targetId
    );
    if (existing) {
      attacker.troops -= committed;
      existing.remainingTroops += committed;
      existing.initialTroops += committed;
      this.seedFrontier(grid, attacker, targetId, targetFaction, existing.heap, clickX, clickY);
      return { ok: true };
    }

    // Try land border attack first
    const heap = new FrontierHeap(grid.size, 512);
    const seeded = this.seedFrontier(grid, attacker, targetId, targetFaction, heap, clickX, clickY);

    if (seeded > 0) {
      attacker.troops -= committed;
      this.activeAttacks.push({
        id: this.nextAttackId++,
        attackerId: attacker.id,
        targetId,
        remainingTroops: committed,
        initialTroops: committed,
        heap,
        lastRescanTick: tickNumber,
        lastFrontX: clickX ?? Math.round(attacker.labelX),
        lastFrontY: clickY ?? Math.round(attacker.labelY),
        isNavalBridgehead: false,
        createdTick: tickNumber,
      });
      return { ok: true };
    }

    // Fallback: attempt amphibious naval invasion if we have a target coordinate
    if (clickX !== undefined && clickY !== undefined) {
      if (attacker.coastalCount <= 0) {
        return { ok: false, reason: 'NO_COAST' };
      }
      if (committed < NAVAL.MIN_NAVAL_TROOPS) {
        return { ok: false, reason: 'INSUFFICIENT_TROOPS' };
      }

      const targetCoast = this.pathfinder.findNearestCoastCell(
        grid,
        clickX,
        clickY,
        targetId,
        NAVAL.COAST_SNAP_RADIUS
      );
      if (!targetCoast) {
        return { ok: false, reason: 'NO_BORDER' };
      }

      const launchCoast = this.pathfinder.findBestLaunchCoast(
        grid,
        attacker.id,
        attacker.minX,
        attacker.maxX,
        attacker.minY,
        attacker.maxY,
        targetCoast.x,
        targetCoast.y
      );
      if (!launchCoast) {
        return { ok: false, reason: 'NO_COAST' };
      }

      const waypoints = this.pathfinder.findSeaRoute(
        grid,
        launchCoast.x,
        launchCoast.y,
        targetCoast.x,
        targetCoast.y
      );
      if (!waypoints || waypoints.length < 2) {
        return { ok: false, reason: 'NO_SEA_ROUTE' };
      }

      attacker.troops -= committed;
      const start = waypoints[0];
      const next = waypoints[1];
      this.navalTransports.push({
        id: this.nextNavalId++,
        attackerId: attacker.id,
        targetId,
        troops: committed,
        waypoints,
        segmentIndex: 0,
        segmentProgress: 0,
        x: start.x,
        y: start.y,
        angle: Math.atan2(next.y - start.y, next.x - start.x),
        targetLandX: targetCoast.x,
        targetLandY: targetCoast.y,
      });
      return { ok: true };
    }

    return { ok: false, reason: 'NO_BORDER' };
  }

  cancelAttack(attackId: number, factionId: number, factionsById: readonly (Faction | undefined)[]): boolean {
    const idx = this.activeAttacks.findIndex((a) => a.id === attackId && a.attackerId === factionId);
    if (idx === -1) return false;
    const attack = this.activeAttacks[idx];
    const faction = factionsById[factionId];
    if (faction && faction.alive) {
      faction.troops = Math.min(
        faction.maxTroops,
        faction.troops + attack.remainingTroops * COMBAT.CANCEL_REFUND_RATIO
      );
    }
    this.activeAttacks.splice(idx, 1);
    return true;
  }

  cancelNaval(navalId: number, factionId: number, factionsById: readonly (Faction | undefined)[]): boolean {
    const idx = this.navalTransports.findIndex((n) => n.id === navalId && n.attackerId === factionId);
    if (idx === -1) return false;
    const tr = this.navalTransports[idx];
    const faction = factionsById[factionId];
    if (faction && faction.alive) {
      faction.troops = Math.min(
        faction.maxTroops,
        faction.troops + tr.troops * COMBAT.CANCEL_REFUND_RATIO
      );
    }
    this.navalTransports.splice(idx, 1);
    return true;
  }

  tick(
    grid: MapGrid,
    factions: Faction[],
    factionsById: readonly (Faction | undefined)[],
    tickNumber: number,
    rng: Mulberry32
  ): void {
    this.tickNavalTransports(grid, factionsById, tickNumber);
    this.tickLandAttacks(grid, factionsById, tickNumber, rng);

    // Eliminate factions with 0 tiles and cancel their active operations
    for (let i = 0; i < factions.length; i++) {
      const f = factions[i];
      if (f.alive && f.tileCount <= 0) {
        f.alive = false;
        f.troops = 0;
        f.maxTroops = 0;
        f.troopsPerSec = 0;
        this.purgeFactionOperations(f.id);
      }
    }
  }

  private purgeFactionOperations(factionId: number): void {
    for (let i = this.activeAttacks.length - 1; i >= 0; i--) {
      if (
        this.activeAttacks[i].attackerId === factionId ||
        this.activeAttacks[i].targetId === factionId
      ) {
        this.activeAttacks.splice(i, 1);
      }
    }
    for (let i = this.navalTransports.length - 1; i >= 0; i--) {
      if (this.navalTransports[i].attackerId === factionId) {
        this.navalTransports.splice(i, 1);
      }
    }
  }

  private tickNavalTransports(
    grid: MapGrid,
    factionsById: readonly (Faction | undefined)[],
    tickNumber: number
  ): void {
    const stepDist = NAVAL.SPEED_CELLS_PER_SEC / TICK_RATE;

    for (let i = this.navalTransports.length - 1; i >= 0; i--) {
      const tr = this.navalTransports[i];
      const attacker = factionsById[tr.attackerId];
      if (!attacker || !attacker.alive) {
        this.navalTransports.splice(i, 1);
        continue;
      }

      let remaining = stepDist;
      let arrived = false;

      while (remaining > 0) {
        const p0 = tr.waypoints[tr.segmentIndex];
        const p1 = tr.waypoints[tr.segmentIndex + 1];
        if (!p1) {
          arrived = true;
          break;
        }
        const segLen = Math.max(0.001, Math.hypot(p1.x - p0.x, p1.y - p0.y));
        const distLeft = segLen * (1 - tr.segmentProgress);

        if (remaining < distLeft) {
          tr.segmentProgress += remaining / segLen;
          tr.x = p0.x + (p1.x - p0.x) * tr.segmentProgress;
          tr.y = p0.y + (p1.y - p0.y) * tr.segmentProgress;
          tr.angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
          remaining = 0;
        } else {
          remaining -= distLeft;
          tr.segmentIndex++;
          tr.segmentProgress = 0;
          tr.x = p1.x;
          tr.y = p1.y;
          if (tr.segmentIndex >= tr.waypoints.length - 1) {
            arrived = true;
            break;
          }
        }
      }

      if (!arrived) continue;

      this.navalTransports.splice(i, 1);
      this.resolveNavalLanding(grid, factionsById, attacker, tr, tickNumber);
    }
  }

  private resolveNavalLanding(
    grid: MapGrid,
    factionsById: readonly (Faction | undefined)[],
    attacker: Faction,
    tr: NavalTransport,
    tickNumber: number
  ): void {
    const landIdx = grid.index(tr.targetLandX, tr.targetLandY);
    if (!grid.isLand(landIdx)) return;

    const currentOwner = grid.owner[landIdx];
    if (currentOwner === attacker.id) {
      // Friendly shore already captured — refund troops
      attacker.troops = Math.min(attacker.maxTroops, attacker.troops + tr.troops);
      return;
    }

    const tStats = TERRAIN_STATS[grid.getTerrain(landIdx)];
    let tileCost: number;
    let defenderLoss = 0;
    const defender = currentOwner !== 0 ? factionsById[currentOwner] : undefined;

    if (currentOwner === 0) {
      tileCost = COMBAT.NEUTRAL_CAPTURE_COST * tStats.defenseMult * NAVAL.AMPHIBIOUS_COST_MULT;
    } else if (defender && defender.alive) {
      const defDensity = Math.min(
        COMBAT.MAX_DEFENDER_PER_TILE,
        Math.max(
          COMBAT.MIN_DEFENDER_PER_TILE,
          (defender.troops / Math.max(1, defender.tileCount)) * COMBAT.ENEMY_DENSITY_SCALE
        )
      );
      tileCost = (COMBAT.BASE_ENEMY_TILE_COST + defDensity) * tStats.defenseMult * NAVAL.AMPHIBIOUS_COST_MULT;
      defenderLoss = Math.min(defender.troops, (defDensity * COMBAT.DEFENDER_LOSS_RATIO) / tStats.defenseMult);
      defender.lastAttackedTick = tickNumber;
    } else {
      tileCost = COMBAT.NEUTRAL_CAPTURE_COST * tStats.defenseMult;
    }

    if (tr.troops < tileCost) {
      // Landing repelled
      if (defender && defender.alive) {
        defender.troops = Math.max(0, defender.troops - tr.troops * 0.6);
      }
      return;
    }

    tr.troops -= tileCost;
    if (defender && defender.alive) {
      defender.troops = Math.max(0, defender.troops - defenderLoss);
    }
    grid.setOwner(landIdx, attacker.id, factionsById);

    // Seed beachhead offensive against the landed owner
    const targetId = currentOwner;
    const existing = this.activeAttacks.find(
      (a) => a.attackerId === attacker.id && a.targetId === targetId
    );
    if (existing) {
      existing.remainingTroops += tr.troops;
      existing.initialTroops += tr.troops;
      this.pushNeighbors(grid, existing.heap, tr.targetLandX, tr.targetLandY, targetId, attacker.id, 0, 0);
      return;
    }

    const heap = new FrontierHeap(grid.size, 256);
    this.pushNeighbors(grid, heap, tr.targetLandX, tr.targetLandY, targetId, attacker.id, 0, 0);

    if (tr.troops >= 4 && heap.size > 0) {
      this.activeAttacks.push({
        id: this.nextAttackId++,
        attackerId: attacker.id,
        targetId,
        remainingTroops: tr.troops,
        initialTroops: tr.troops,
        heap,
        lastRescanTick: tickNumber,
        lastFrontX: tr.targetLandX,
        lastFrontY: tr.targetLandY,
        isNavalBridgehead: true,
        createdTick: tickNumber,
      });
    } else {
      attacker.troops = Math.min(attacker.maxTroops, attacker.troops + tr.troops);
    }
  }

  private tickLandAttacks(
    grid: MapGrid,
    factionsById: readonly (Faction | undefined)[],
    tickNumber: number,
    rng: Mulberry32
  ): void {
    const w = grid.width;
    const owner = grid.owner;
    const terrain = grid.terrain;

    for (let i = this.activeAttacks.length - 1; i >= 0; i--) {
      const attack = this.activeAttacks[i];
      const attacker = factionsById[attack.attackerId];
      if (!attacker || !attacker.alive) {
        this.activeAttacks.splice(i, 1);
        continue;
      }

      const targetId = attack.targetId;
      const defender = targetId !== 0 ? factionsById[targetId] : undefined;
      if (targetId !== 0 && (!defender || !defender.alive)) {
        // Target eliminated — refund leftover troops
        attacker.troops = Math.min(attacker.maxTroops, attacker.troops + attack.remainingTroops);
        this.activeAttacks.splice(i, 1);
        continue;
      }

      const isNeutral = targetId === 0;
      const maxWork = isNeutral
        ? Math.min(COMBAT.MAX_WORK_PER_TICK_NEUTRAL, Math.max(12, attack.remainingTroops * 0.22))
        : Math.min(COMBAT.MAX_WORK_PER_TICK_ENEMY, Math.max(8, attack.remainingTroops * 0.14));

      let workSpent = 0;
      let cellsCaptured = 0;
      let outOfTroops = false;

      // Keep track of heap exhaustion
      if (attack.heap.size === 0 && tickNumber - attack.lastRescanTick >= COMBAT.RESCAN_INTERVAL_TICKS) {
        attack.lastRescanTick = tickNumber;
        this.seedFrontier(grid, attacker, targetId, defender, attack.heap);
      }

      while (
        workSpent < maxWork &&
        cellsCaptured < COMBAT.MAX_CELLS_PER_TICK &&
        attack.heap.size > 0
      ) {
        const cellIdx = attack.heap.pop();
        const basePrio = attack.heap.lastPoppedPriority;

        if (terrain[cellIdx] === TerrainType.WATER || owner[cellIdx] !== targetId) continue;
        // Must still border attacker
        if (!grid.hasNeighborOwner(cellIdx, attacker.id)) continue;

        const tStats = TERRAIN_STATS[terrain[cellIdx] as TerrainId];
        let tileCost: number;
        let defenderLoss = 0;

        if (isNeutral) {
          tileCost = COMBAT.NEUTRAL_CAPTURE_COST * tStats.defenseMult;
        } else if (defender) {
          const defDensity = Math.min(
            COMBAT.MAX_DEFENDER_PER_TILE,
            Math.max(
              COMBAT.MIN_DEFENDER_PER_TILE,
              (defender.troops / Math.max(1, defender.tileCount)) * COMBAT.ENEMY_DENSITY_SCALE
            )
          );
          tileCost = (COMBAT.BASE_ENEMY_TILE_COST + defDensity) * tStats.defenseMult;
          defenderLoss = Math.min(
            defender.troops,
            (defDensity * COMBAT.DEFENDER_LOSS_RATIO) / tStats.defenseMult
          );
        } else {
          break;
        }

        if (attack.remainingTroops < tileCost) {
          outOfTroops = true;
          break;
        }

        attack.remainingTroops -= tileCost;
        workSpent += tileCost;
        cellsCaptured++;

        if (defender) {
          defender.troops = Math.max(0, defender.troops - defenderLoss);
          defender.lastAttackedTick = tickNumber;
        }

        grid.setOwner(cellIdx, attacker.id, factionsById);

        const cx = cellIdx % w;
        const cy = (cellIdx - cx) / w;
        attack.lastFrontX = cx;
        attack.lastFrontY = cy;

        this.pushNeighbors(
          grid,
          attack.heap,
          cx,
          cy,
          targetId,
          attacker.id,
          basePrio,
          (rng.next() - 0.5) * 0.35
        );
      }

      if (outOfTroops || attack.remainingTroops < 1) {
        if (attack.remainingTroops > 0) {
          attacker.troops = Math.min(attacker.maxTroops, attacker.troops + attack.remainingTroops * 0.5);
        }
        this.activeAttacks.splice(i, 1);
      } else if (attack.heap.size === 0 && tickNumber - attack.lastRescanTick >= COMBAT.RESCAN_INTERVAL_TICKS) {
        // Rescan once more to confirm border is truly exhausted
        attack.lastRescanTick = tickNumber;
        const found = this.seedFrontier(grid, attacker, targetId, defender, attack.heap);
        if (found === 0) {
          attacker.troops = Math.min(attacker.maxTroops, attacker.troops + attack.remainingTroops);
          this.activeAttacks.splice(i, 1);
        }
      }
    }
  }

  private pushNeighbors(
    grid: MapGrid,
    heap: FrontierHeap,
    cx: number,
    cy: number,
    targetId: number,
    attackerId: number,
    basePriority: number,
    jitter: number
  ): void {
    const w = grid.width;
    const h = grid.height;
    const owner = grid.owner;
    const terrain = grid.terrain;

    const tryPush = (nx: number, ny: number): void => {
      const nIdx = ny * w + nx;
      if (terrain[nIdx] === TerrainType.WATER || owner[nIdx] !== targetId) return;
      const ownedNeighbors = grid.countNeighborOwner(nIdx, attackerId);
      const speedMult = TERRAIN_STATS[terrain[nIdx] as TerrainId].speedMult;
      const prio =
        basePriority +
        1 / speedMult -
        COMBAT.COHESION_BIAS * (ownedNeighbors - 1) +
        spatialWave(nx, ny) * 0.55 +
        jitter;
      heap.push(nIdx, prio);
    };

    if (cx > 0) tryPush(cx - 1, cy);
    if (cx < w - 1) tryPush(cx + 1, cy);
    if (cy > 0) tryPush(cx, cy - 1);
    if (cy < h - 1) tryPush(cx, cy + 1);
  }
}
