import {
  COMBAT,
  ECONOMY,
  NAVAL,
  TACTICAL_COMBAT,
  TERRAIN_STATS,
  TICK_RATE,
  TROOPS,
  TerrainType,
  type TerrainId,
} from '../config/balance';
import type { EconomySystem } from './EconomySystem';
import { FrontierHeap } from './FrontierHeap';
import type { MapGrid } from './MapGrid';
import { NavalPathfinder } from './NavalPathfinder';
import type { Mulberry32 } from './prng';
import type {
  AAFlakBurst,
  ActionResult,
  ActiveAttack,
  AirSortieVisual,
  EngineSoundEvent,
  Faction,
  FrontSpark,
  NavalTransport,
} from './types';

export interface TacticalCombatModifiers {
  groundCoverageA: number;
  airCoverageA: number;
  aaCoverageA: number;
  groundCoverageD: number;
  airCoverageD: number;
  aaCoverageD: number;
  groundMultA: number;
  airMultA: number;
  attackPowerMult: number;
  groundMultD: number;
  airMultD: number;
  defensePowerMult: number;
  groundConsumedA: number;
  airConsumedA: number;
  aaConsumedA: number;
  groundConsumedD: number;
  airConsumedD: number;
  aaConsumedD: number;
}

/**
 * Pure Phase 3 consumable combat triangle formula (SPEC.md §5.2).
 * - Stock at 0 or toggle OFF => coverage 0 => multiplier strictly 1.0
 * - AA only activates and consumes when enemy deploys air coverage > 0
 * - AA reduces enemy air bonus and multiplies enemy air attrition (up to 4x)
 */
export function resolveCombatTickModifiers(
  attacker: Faction,
  defender: Faction,
  troopsEngagedOnTick: number,
  frontSizeInTiles: number
): TacticalCombatModifiers {
  const maxEngagedGround = Math.max(
    TACTICAL_COMBAT.MIN_ENGAGED_EPS,
    troopsEngagedOnTick * TACTICAL_COMBAT.GROUND_CONSUMPTION_RATE
  );
  const maxEngagedAir = Math.max(
    TACTICAL_COMBAT.MIN_ENGAGED_EPS,
    frontSizeInTiles * TACTICAL_COMBAT.AIR_ENGAGEMENT_PER_TILE
  );
  const maxEngagedAA = Math.max(
    TACTICAL_COMBAT.MIN_ENGAGED_EPS,
    frontSizeInTiles * TACTICAL_COMBAT.AA_ENGAGEMENT_PER_TILE
  );

  // Apply doctrine & SAM consumption modifiers
  const effGroundNeedA = maxEngagedGround * attacker.stockConsumptionMult;
  const effAirNeedA = maxEngagedAir * attacker.stockConsumptionMult;
  const effAANeedA = maxEngagedAA * attacker.stockConsumptionMult * attacker.aaConsumptionMult;

  const effGroundNeedD = maxEngagedGround * defender.stockConsumptionMult;
  const effAirNeedD = maxEngagedAir * defender.stockConsumptionMult;
  const effAANeedD = maxEngagedAA * defender.stockConsumptionMult * defender.aaConsumptionMult;

  const groundCoverageA =
    attacker.useStock.ground && attacker.stocks.ground > 0
      ? Math.min(1, attacker.stocks.ground / effGroundNeedA)
      : 0;
  const airCoverageA =
    attacker.useStock.air && attacker.stocks.air > 0
      ? Math.min(1, attacker.stocks.air / effAirNeedA)
      : 0;

  const groundCoverageD =
    defender.useStock.ground && defender.stocks.ground > 0
      ? Math.min(1, defender.stocks.ground / effGroundNeedD)
      : 0;
  const airCoverageD =
    defender.useStock.air && defender.stocks.air > 0
      ? Math.min(1, defender.stocks.air / effAirNeedD)
      : 0;

  // AA ONLY activates and consumes when opponent engages aviation
  const aaCoverageD =
    defender.useStock.aa && airCoverageA > 0 && defender.stocks.aa > 0
      ? Math.min(1, defender.stocks.aa / effAANeedD)
      : 0;
  const aaCoverageA =
    attacker.useStock.aa && airCoverageD > 0 && attacker.stocks.aa > 0
      ? Math.min(1, attacker.stocks.aa / effAANeedA)
      : 0;

  // Multipliers
  const groundMultA = 1 + groundCoverageA * attacker.techGroundBonus;
  const effectiveAirBonusA =
    airCoverageA * attacker.techAirBonus * (1 - aaCoverageD * defender.techAAReduction);
  const airMultA = 1 + effectiveAirBonusA;
  const attackPowerMult = groundMultA * airMultA;

  const groundMultD = 1 + groundCoverageD * defender.techGroundBonus;
  const effectiveAirBonusD =
    airCoverageD * defender.techAirBonus * (1 - aaCoverageA * attacker.techAAReduction);
  const airMultD = 1 + effectiveAirBonusD;
  const defensePowerMult = groundMultD * airMultD;

  // Stock attrition for this tick
  const groundConsumedA = Math.min(attacker.stocks.ground, groundCoverageA * effGroundNeedA);
  const airAttritionFactorA = 1 + aaCoverageD * defender.techAALethalityMultiplier;
  const airConsumedA = Math.min(
    attacker.stocks.air,
    airCoverageA * effAirNeedA * airAttritionFactorA
  );
  const aaConsumedD =
    airCoverageA > 0 ? Math.min(defender.stocks.aa, aaCoverageD * effAANeedD) : 0;

  const groundConsumedD = Math.min(defender.stocks.ground, groundCoverageD * effGroundNeedD);
  const airAttritionFactorD = 1 + aaCoverageA * attacker.techAALethalityMultiplier;
  const airConsumedD = Math.min(
    defender.stocks.air,
    airCoverageD * effAirNeedD * airAttritionFactorD
  );
  const aaConsumedA =
    airCoverageD > 0 ? Math.min(attacker.stocks.aa, aaCoverageA * effAANeedA) : 0;

  return {
    groundCoverageA,
    airCoverageA,
    aaCoverageA,
    groundCoverageD,
    airCoverageD,
    aaCoverageD,
    groundMultA,
    airMultA,
    attackPowerMult,
    groundMultD,
    airMultD,
    defensePowerMult,
    groundConsumedA,
    airConsumedA,
    aaConsumedA,
    groundConsumedD,
    airConsumedD,
    aaConsumedD,
  };
}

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

  const capFade = r > 0.92 ? (1 - r) / 0.08 : 1;
  const growthPerSec =
    (TROOPS.BASE_REGEN_PER_SEC + maxTroops * TROOPS.REGEN_PEAK_RATE_PER_SEC) *
    effectiveShape *
    capFade;

  return Math.min(maxTroops - troops, growthPerSec * dtSec);
}

/**
 * Handles active land offensives (terrain-weighted min-heap propagation + Phase 3 tactical triangle),
 * amphibious naval transports, and front-line visual effects (air sorties, AA flak bursts).
 */
export class CombatSystem {
  readonly activeAttacks: ActiveAttack[] = [];
  readonly navalTransports: NavalTransport[] = [];
  readonly airSorties: AirSortieVisual[] = [];
  readonly aaFlakBursts: AAFlakBurst[] = [];
  readonly frontSparks: FrontSpark[] = [];

  private readonly pathfinder = new NavalPathfinder();
  private nextAttackId = 1;
  private nextNavalId = 1;
  private nextSortieId = 1;

  reset(): void {
    this.activeAttacks.length = 0;
    this.navalTransports.length = 0;
    this.airSorties.length = 0;
    this.aaFlakBursts.length = 0;
    this.frontSparks.length = 0;
    this.nextAttackId = 1;
    this.nextNavalId = 1;
    this.nextSortieId = 1;
  }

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
  ): ActionResult & { isNaval?: boolean } {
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

    const existing = this.activeAttacks.find(
      (a) => a.attackerId === attacker.id && a.targetId === targetId
    );
    if (existing) {
      attacker.troops -= committed;
      existing.remainingTroops += committed;
      existing.initialTroops += committed;
      this.seedFrontier(grid, attacker, targetId, targetFaction, existing.heap, clickX, clickY);
      return { ok: true, isNaval: false };
    }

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
      return { ok: true, isNaval: false };
    }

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
      return { ok: true, isNaval: true };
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
    rng: Mulberry32,
    onSoundEvent?: (ev: EngineSoundEvent) => void,
    localPlayerId = 1,
    economy?: EconomySystem
  ): void {
    this.tickNavalTransports(grid, factionsById, tickNumber);
    this.tickLandAttacks(grid, factionsById, tickNumber, rng, onSoundEvent, localPlayerId, economy);

    // Expire visual combat effects
    for (let i = this.airSorties.length - 1; i >= 0; i--) {
      if (tickNumber - this.airSorties[i].createdTick > this.airSorties[i].durationTicks) {
        this.airSorties.splice(i, 1);
      }
    }
    for (let i = this.aaFlakBursts.length - 1; i >= 0; i--) {
      if (tickNumber - this.aaFlakBursts[i].createdTick > this.aaFlakBursts[i].durationTicks) {
        this.aaFlakBursts.splice(i, 1);
      }
    }
    for (let i = this.frontSparks.length - 1; i >= 0; i--) {
      if (tickNumber - this.frontSparks[i].createdTick > this.frontSparks[i].durationTicks) {
        this.frontSparks.splice(i, 1);
      }
    }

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
    rng: Mulberry32,
    onSoundEvent?: (ev: EngineSoundEvent) => void,
    localPlayerId = 1,
    economy?: EconomySystem
  ): void {
    const w = grid.width;
    const owner = grid.owner;
    const terrain = grid.terrain;

    let emittedAirSound = false;
    let emittedFlakSound = false;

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
        attacker.troops = Math.min(attacker.maxTroops, attacker.troops + attack.remainingTroops);
        this.activeAttacks.splice(i, 1);
        continue;
      }

      const isNeutral = targetId === 0;
      const baseMaxWork = isNeutral
        ? Math.min(COMBAT.MAX_WORK_PER_TICK_NEUTRAL, Math.max(12, attack.remainingTroops * 0.22))
        : Math.min(COMBAT.MAX_WORK_PER_TICK_ENEMY, Math.max(8, attack.remainingTroops * 0.14));
      const maxWork = baseMaxWork * attacker.attackSpeedMult;

      if (attack.heap.size === 0 && tickNumber - attack.lastRescanTick >= COMBAT.RESCAN_INTERVAL_TICKS) {
        attack.lastRescanTick = tickNumber;
        this.seedFrontier(grid, attacker, targetId, defender, attack.heap);
      }

      // Phase 3: Compute tactical equipment multipliers & consume stocks on faction-vs-faction combat
      let attackMult = 1.0;
      let defenseMult = 1.0;
      if (!isNeutral && defender && attack.heap.size > 0) {
        const frontSize = Math.max(2, Math.min(40, Math.round(attack.heap.size * 0.25)));
        const troopsEngaged = Math.min(attack.remainingTroops, maxWork);
        const mods = resolveCombatTickModifiers(attacker, defender, troopsEngaged, frontSize);

        attacker.stocks.ground = Math.max(0, attacker.stocks.ground - mods.groundConsumedA);
        attacker.stocks.air = Math.max(0, attacker.stocks.air - mods.airConsumedA);
        attacker.stocks.aa = Math.max(0, attacker.stocks.aa - mods.aaConsumedA);
        attacker.combatConsumed.ground += mods.groundConsumedA;
        attacker.combatConsumed.air += mods.airConsumedA;
        attacker.combatConsumed.aa += mods.aaConsumedA;

        defender.stocks.ground = Math.max(0, defender.stocks.ground - mods.groundConsumedD);
        defender.stocks.air = Math.max(0, defender.stocks.air - mods.airConsumedD);
        defender.stocks.aa = Math.max(0, defender.stocks.aa - mods.aaConsumedD);
        defender.combatConsumed.ground += mods.groundConsumedD;
        defender.combatConsumed.air += mods.airConsumedD;
        defender.combatConsumed.aa += mods.aaConsumedD;

        attackMult = mods.attackPowerMult;
        defenseMult = mods.defensePowerMult;

        const involvesPlayer = attacker.id === localPlayerId || defender.id === localPlayerId;

        // Track air strikes for reactive AI anti-air switching
        if (mods.airCoverageA > 0.1) defender.lastHitByAirTick = tickNumber;
        if (mods.airCoverageD > 0.1) attacker.lastHitByAirTick = tickNumber;

        // Tactical bombing tech (mil_air_3): light damage to enemy factories near front
        if (
          economy &&
          attacker.tacticalBombing &&
          mods.airCoverageA > 0.3 &&
          tickNumber % 15 === 0 &&
          rng.next() < TACTICAL_COMBAT.BOMBING_CHANCE
        ) {
          const hit = economy.damageNearestEnemyFactory(
            grid,
            attack.lastFrontX,
            attack.lastFrontY,
            defender.id,
            factionsById,
            tickNumber
          );
          if (hit && involvesPlayer && onSoundEvent) onSoundEvent('factory_destroyed');
        }

        // Visual air sortie planes flying over the contested front
        if (mods.airCoverageA > 0.05 && tickNumber % 3 === 0 && this.airSorties.length < 36) {
          this.spawnAirSortie(attacker, defender, attack.lastFrontX, attack.lastFrontY, tickNumber, rng);
          if (involvesPlayer && !emittedAirSound && onSoundEvent) {
            emittedAirSound = true;
            onSoundEvent('air_sortie');
          }
        }
        if (mods.airCoverageD > 0.05 && tickNumber % 4 === 0 && this.airSorties.length < 36) {
          this.spawnAirSortie(defender, attacker, attack.lastFrontX, attack.lastFrontY, tickNumber, rng);
        }

        // Visual AA flak bursts interrupting aircraft over the frontline
        if (
          (mods.aaCoverageD > 0.05 || mods.aaCoverageA > 0.05) &&
          this.aaFlakBursts.length < 48
        ) {
          const burstCount = tickNumber % 2 === 0 ? 2 : 1;
          for (let b = 0; b < burstCount; b++) {
            this.aaFlakBursts.push({
              x: attack.lastFrontX + rng.range(-10, 10),
              y: attack.lastFrontY + rng.range(-10, 10),
              createdTick: tickNumber,
              durationTicks: TACTICAL_COMBAT.AA_FLAK_TTL_TICKS,
              seed: rng.next(),
            });
          }
          if (involvesPlayer && !emittedFlakSound && onSoundEvent) {
            emittedFlakSound = true;
            onSoundEvent('aa_flak');
          }
        }
      }

      // Higher attackMult lowers attacker cost per tile and increases defender losses;
      // higher defenseMult does the opposite.
      const costFactor =
        ((defenseMult * (defender?.globalDefenseMult ?? 1)) / Math.max(0.25, attackMult)) *
        attacker.attackLossMult;
      const lossFactor =
        attackMult / Math.max(0.25, defenseMult * (defender?.globalDefenseMult ?? 1));

      let workSpent = 0;
      let cellsCaptured = 0;
      let outOfTroops = false;

      while (
        workSpent < maxWork &&
        cellsCaptured < COMBAT.MAX_CELLS_PER_TICK &&
        attack.heap.size > 0
      ) {
        const cellIdx = attack.heap.pop();
        const basePrio = attack.heap.lastPoppedPriority;

        if (terrain[cellIdx] === TerrainType.WATER || owner[cellIdx] !== targetId) continue;
        if (!grid.hasNeighborOwner(cellIdx, attacker.id)) continue;

        const terrainId = terrain[cellIdx] as TerrainId;
        const tStats = TERRAIN_STATS[terrainId];
        let tileCost: number;
        let defenderLoss = 0;

        if (isNeutral) {
          tileCost = COMBAT.NEUTRAL_CAPTURE_COST * tStats.defenseMult;
          if (terrainId === TerrainType.PLAINS) tileCost /= attacker.plainsSpeedMult;
        } else if (defender) {
          const cxTmp = cellIdx % w;
          const cyTmp = (cellIdx - cxTmp) / w;
          const fortMult =
            economy && economy.hasFriendlyFortNear(cxTmp, cyTmp, defender.id)
              ? ECONOMY.FORT.defenseMult
              : 1.0;
          const encircledMult =
            grid.encircled[cellIdx] === 1 ? COMBAT.ENCIRCLED_DEFENSE_MULT : 1.0;
          const defDensity = Math.min(
            COMBAT.MAX_DEFENDER_PER_TILE,
            Math.max(
              COMBAT.MIN_DEFENDER_PER_TILE,
              (defender.troops / Math.max(1, defender.tileCount)) * COMBAT.ENEMY_DENSITY_SCALE
            )
          );
          tileCost =
            (COMBAT.BASE_ENEMY_TILE_COST + defDensity) *
            tStats.defenseMult *
            fortMult *
            encircledMult *
            costFactor;
          if (terrainId === TerrainType.PLAINS) tileCost /= attacker.plainsSpeedMult;
          defenderLoss = Math.min(
            defender.troops,
            ((defDensity * COMBAT.DEFENDER_LOSS_RATIO) /
              (tStats.defenseMult * fortMult * encircledMult)) *
              lossFactor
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

        attacker.totalTroopsLost += tileCost;
        if (defender) {
          defender.troops = Math.max(0, defender.troops - defenderLoss);
          defender.lastAttackedTick = tickNumber;
          defender.totalTroopsLost += defenderLoss;
          defender.totalEnemyKilled += tileCost;
          attacker.totalEnemyKilled += defenderLoss;
        }

        grid.setOwner(cellIdx, attacker.id, factionsById);

        const cx = cellIdx % w;
        const cy = (cellIdx - cx) / w;
        attack.lastFrontX = cx;
        attack.lastFrontY = cy;

        // Battlefield sparks & artillery smoke on contested nation fronts
        if (!isNeutral && cellsCaptured <= 2 && this.frontSparks.length < 70 && rng.next() < 0.55) {
          this.frontSparks.push({
            x: cx + rng.range(-3, 3),
            y: cy + rng.range(-3, 3),
            tx: cx + rng.range(-6, 6),
            ty: cy + rng.range(-6, 6),
            createdTick: tickNumber,
            durationTicks: rng.int(4, 7),
            kind: rng.next() < 0.55 ? 'artillery' : 'smoke',
          });
        }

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
        attack.lastRescanTick = tickNumber;
        const found = this.seedFrontier(grid, attacker, targetId, defender, attack.heap);
        if (found === 0) {
          attacker.troops = Math.min(attacker.maxTroops, attacker.troops + attack.remainingTroops);
          this.activeAttacks.splice(i, 1);
        }
      }
    }
  }

  private spawnAirSortie(
    ownerFaction: Faction,
    enemyFaction: Faction,
    frontX: number,
    frontY: number,
    tickNumber: number,
    rng: Mulberry32
  ): void {
    const dx = enemyFaction.labelX - ownerFaction.labelX;
    const dy = enemyFaction.labelY - ownerFaction.labelY;
    const len = Math.max(1, Math.hypot(dx, dy));
    const ux = dx / len;
    const uy = dy / len;
    const px = -uy;
    const py = ux;

    const lateral = rng.range(-12, 12);
    const span = rng.range(18, 28);

    this.airSorties.push({
      id: this.nextSortieId++,
      attackerId: ownerFaction.id,
      colorHex: ownerFaction.color.hex,
      fromX: frontX - ux * span + px * lateral,
      fromY: frontY - uy * span + py * lateral,
      toX: frontX + ux * span + px * lateral,
      toY: frontY + uy * span + py * lateral,
      createdTick: tickNumber,
      durationTicks: TACTICAL_COMBAT.AIR_SORTIE_TTL_TICKS,
    });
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
