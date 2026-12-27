import {
  BuildingType,
  ECONOMY,
  TACTICAL_COMBAT,
  TerrainType,
  type BuildingTypeId,
} from '../config/balance';
import type { MapGrid } from './MapGrid';
import type { Mulberry32 } from './prng';
import type {
  ActionResult,
  Building,
  BuildingEffect,
  Faction,
  ProductionEfficiency,
  ProductionLine,
  ProductionLocks,
  ProductionSliders,
} from './types';

const LINES: readonly ProductionLine[] = ['ground', 'air', 'aa'];

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Progressive factory pricing formula from SPEC.md:
 * baseCost * (1 + 0.12 * existingCount)
 */
export function computeFactoryCost(type: BuildingTypeId, existingCount: number): number {
  if (type === BuildingType.CIV_FACTORY) {
    return Math.round(
      ECONOMY.CIV_FACTORY.baseCost * (1 + ECONOMY.CIV_FACTORY.costScaling * existingCount)
    );
  }
  if (type === BuildingType.MIL_FACTORY) {
    return Math.round(
      ECONOMY.MIL_FACTORY.baseCost * (1 + ECONOMY.MIL_FACTORY.costScaling * existingCount)
    );
  }
  return Infinity;
}

export function getBuildingLabel(type: BuildingTypeId): string | null {
  if (type === BuildingType.CIV_FACTORY) return ECONOMY.CIV_FACTORY.label;
  if (type === BuildingType.MIL_FACTORY) return ECONOMY.MIL_FACTORY.label;
  return null;
}

/**
 * Rebalances the 3 interdependent production sliders so their integer sum is ALWAYS strictly 100.
 * Respects optional lock flags.
 */
export function rebalanceSliders(
  current: ProductionSliders,
  locks: ProductionLocks,
  changedLine: ProductionLine,
  rawTarget: number
): ProductionSliders {
  if (locks[changedLine]) {
    return { ...current };
  }

  const others = LINES.filter((l) => l !== changedLine);
  const unlockedOthers = others.filter((l) => !locks[l]);
  const lockedOthers = others.filter((l) => locks[l]);

  // If both other lines are locked, nothing can move
  if (unlockedOthers.length === 0) {
    return { ...current };
  }

  const lockedSum = lockedOthers.reduce((acc, l) => acc + current[l], 0);
  const maxForChanged = Math.max(0, 100 - lockedSum);
  const newVal = clamp(Math.round(rawTarget), 0, maxForChanged);
  const remaining = 100 - lockedSum - newVal;

  const result: ProductionSliders = { ...current, [changedLine]: newVal };

  if (unlockedOthers.length === 1) {
    result[unlockedOthers[0]] = remaining;
    return result;
  }

  // Two unlocked lines: adjust proportionally (or 50/50 if both were 0)
  const [lineA, lineB] = unlockedOthers;
  const oldA = current[lineA];
  const oldB = current[lineB];
  const oldSum = oldA + oldB;

  let newA: number;
  if (oldSum <= 0) {
    newA = Math.round(remaining * 0.5);
  } else {
    newA = Math.round((oldA / oldSum) * remaining);
  }
  newA = clamp(newA, 0, remaining);
  const newB = remaining - newA;

  result[lineA] = newA;
  result[lineB] = newB;
  return result;
}

/**
 * Toggles a lock on one production line. Allows at most 1 locked line so the other 2 remain movable.
 */
export function toggleSliderLock(locks: ProductionLocks, line: ProductionLine): ProductionLocks {
  if (locks[line]) {
    return { ground: false, air: false, aa: false };
  }
  return {
    ground: line === 'ground',
    air: line === 'air',
    aa: line === 'aa',
  };
}

/**
 * Light HOI4-style production efficiency reaction:
 * When a line's share increases, the added share starts at MIN (50%) efficiency,
 * pulling the line's efficiency down to the weighted average.
 * Keeping or lowering a share never penalizes efficiency.
 */
export function applyEfficiencyOnSliderChange(
  oldSliders: ProductionSliders,
  newSliders: ProductionSliders,
  currentEff: ProductionEfficiency
): ProductionEfficiency {
  const next: ProductionEfficiency = { ...currentEff };

  for (let i = 0; i < LINES.length; i++) {
    const k = LINES[i];
    const oldPct = oldSliders[k];
    const newPct = newSliders[k];
    if (newPct > oldPct && newPct > 0) {
      const addedPct = newPct - oldPct;
      const weighted =
        (oldPct * currentEff[k] + addedPct * ECONOMY.EFFICIENCY.MIN) / newPct;
      next[k] = clamp(weighted, ECONOMY.EFFICIENCY.MIN, ECONOMY.EFFICIENCY.MAX);
    }
  }

  return next;
}

/**
 * Pure economic, industrial production, factory placement, and capture system (Phase 2).
 */
export class EconomySystem {
  readonly buildings: Building[] = [];
  readonly buildingsById: (Building | undefined)[] = [];
  readonly recentEffects: BuildingEffect[] = [];
  private nextBuildingId = 1;

  reset(): void {
    this.buildings.length = 0;
    this.buildingsById.length = 0;
    this.recentEffects.length = 0;
    this.nextBuildingId = 1;
  }

  initFactionEconomy(faction: Faction, customSliders?: ProductionSliders): void {
    const baseSliders = customSliders
      ? { ...customSliders }
      : { ...ECONOMY.DEFAULT_SLIDERS };
    // Ensure initial sliders always sum to 100
    const sum = baseSliders.ground + baseSliders.air + baseSliders.aa;
    if (sum !== 100) {
      baseSliders.ground = 100 - baseSliders.air - baseSliders.aa;
    }

    faction.gold = ECONOMY.STARTING_GOLD;
    faction.goldPerSec = ECONOMY.BASE_GOLD_PER_SEC + faction.tileCount * ECONOMY.GOLD_PER_TILE_PER_SEC;
    faction.civCount = 0;
    faction.milCount = 0;
    faction.milCapacity = ECONOMY.BASE_MIL_CAPACITY;
    faction.stockCap = ECONOMY.BASE_STOCK_CAP;
    faction.sliders = baseSliders;
    faction.locks = { ground: false, air: false, aa: false };
    faction.efficiency = {
      ground: ECONOMY.EFFICIENCY.START,
      air: ECONOMY.EFFICIENCY.START,
      aa: ECONOMY.EFFICIENCY.START,
    };
    faction.stocks = { ground: 0, air: 0, aa: 0 };
    faction.prodPerSec = { ground: 0, air: 0, aa: 0 };
    faction.netFlowPerSec = { ground: 0, air: 0, aa: 0 };
    faction.useStock = { ground: true, air: true, aa: true };
    faction.techGroundBonus = TACTICAL_COMBAT.BASE_GROUND_BONUS;
    faction.techAirBonus = TACTICAL_COMBAT.BASE_AIR_BONUS;
    faction.techAAReduction = TACTICAL_COMBAT.BASE_AA_REDUCTION;
    faction.techAALethalityMultiplier = TACTICAL_COMBAT.BASE_AA_LETHALITY_MULT;
    faction.combatConsumed = { ground: 0, air: 0, aa: 0 };
  }

  recomputeCaps(faction: Faction): void {
    faction.milCapacity =
      ECONOMY.BASE_MIL_CAPACITY + faction.milCount * ECONOMY.MIL_FACTORY.capacityBonus;
    faction.stockCap =
      ECONOMY.BASE_STOCK_CAP + faction.milCount * ECONOMY.MIL_FACTORY.stockCapBonus;

    // Clamp stocks if factories were lost
    if (faction.stocks.ground > faction.stockCap) faction.stocks.ground = faction.stockCap;
    if (faction.stocks.air > faction.stockCap) faction.stocks.air = faction.stockCap;
    if (faction.stocks.aa > faction.stockCap) faction.stocks.aa = faction.stockCap;
  }

  getBuildingAt(grid: MapGrid, x: number, y: number): Building | undefined {
    if (!grid.inBounds(x, y)) return undefined;
    const id = grid.building[grid.index(x, y)];
    if (id === 0) return undefined;
    return this.buildingsById[id];
  }

  setFactionSlider(faction: Faction, line: ProductionLine, targetPct: number): void {
    const oldSliders = faction.sliders;
    const nextSliders = rebalanceSliders(oldSliders, faction.locks, line, targetPct);
    if (
      nextSliders.ground === oldSliders.ground &&
      nextSliders.air === oldSliders.air &&
      nextSliders.aa === oldSliders.aa
    ) {
      return;
    }
    faction.efficiency = applyEfficiencyOnSliderChange(
      oldSliders,
      nextSliders,
      faction.efficiency
    );
    faction.sliders = nextSliders;
  }

  toggleFactionSliderLock(faction: Faction, line: ProductionLine): void {
    faction.locks = toggleSliderLock(faction.locks, line);
  }

  toggleFactionStockUse(faction: Faction, line: ProductionLine): void {
    faction.useStock[line] = !faction.useStock[line];
  }

  canPlaceBuilding(
    grid: MapGrid,
    faction: Faction,
    type: BuildingTypeId,
    worldX: number,
    worldY: number
  ): ActionResult {
    if (!faction.alive) return { ok: false, reason: 'FACTION_DEAD' };
    if (type !== BuildingType.CIV_FACTORY && type !== BuildingType.MIL_FACTORY) {
      return { ok: false, reason: 'INVALID_PHASE' };
    }

    const cx = Math.floor(worldX);
    const cy = Math.floor(worldY);
    if (!grid.inBounds(cx, cy)) return { ok: false, reason: 'WATER_TILE' };

    const idx = grid.index(cx, cy);
    if (grid.terrain[idx] === TerrainType.WATER) return { ok: false, reason: 'WATER_TILE' };
    if (grid.owner[idx] !== faction.id) return { ok: false, reason: 'NOT_OWNED' };
    if (grid.building[idx] !== 0) return { ok: false, reason: 'BUILDING_EXISTS' };

    // Minimum spacing check between physical buildings on the map
    const minDistSq = ECONOMY.MIN_BUILDING_SPACING * ECONOMY.MIN_BUILDING_SPACING;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      const dx = b.x - cx;
      const dy = b.y - cy;
      if (dx * dx + dy * dy < minDistSq) {
        return { ok: false, reason: 'TOO_CLOSE_BUILDING' };
      }
    }

    const existingCount =
      type === BuildingType.CIV_FACTORY ? faction.civCount : faction.milCount;
    const cost = computeFactoryCost(type, existingCount);
    if (faction.gold < cost) {
      return { ok: false, reason: 'INSUFFICIENT_GOLD' };
    }

    return { ok: true };
  }

  placeBuilding(
    grid: MapGrid,
    faction: Faction,
    type: BuildingTypeId,
    worldX: number,
    worldY: number
  ): ActionResult {
    const check = this.canPlaceBuilding(grid, faction, type, worldX, worldY);
    if (!check.ok) return check;

    const cx = Math.floor(worldX);
    const cy = Math.floor(worldY);
    const idx = grid.index(cx, cy);

    const existingCount =
      type === BuildingType.CIV_FACTORY ? faction.civCount : faction.milCount;
    const cost = computeFactoryCost(type, existingCount);
    faction.gold -= cost;

    const id = this.nextBuildingId++;
    const building: Building = {
      id,
      type,
      ownerId: faction.id,
      x: cx,
      y: cy,
      cellIdx: idx,
    };

    grid.building[idx] = id;
    this.buildings.push(building);
    this.buildingsById[id] = building;

    if (type === BuildingType.CIV_FACTORY) faction.civCount++;
    else if (type === BuildingType.MIL_FACTORY) faction.milCount++;

    this.recomputeCaps(faction);
    return { ok: true };
  }

  /**
   * Called whenever a land cell changes ownership.
   * For Civilian and Military factories: 50% destroyed, 50% captured intact.
   */
  onTileCaptured(
    grid: MapGrid,
    idx: number,
    oldOwnerId: number,
    newOwnerId: number,
    factionsById: readonly (Faction | undefined)[],
    tickNumber: number,
    rng: Mulberry32
  ): void {
    const bId = grid.building[idx];
    if (bId === 0) return;

    const b = this.buildingsById[bId];
    if (!b) {
      grid.building[idx] = 0;
      return;
    }

    const oldOwner = oldOwnerId !== 0 ? factionsById[oldOwnerId] : undefined;
    if (oldOwner) {
      if (b.type === BuildingType.CIV_FACTORY) oldOwner.civCount = Math.max(0, oldOwner.civCount - 1);
      else if (b.type === BuildingType.MIL_FACTORY) oldOwner.milCount = Math.max(0, oldOwner.milCount - 1);
      this.recomputeCaps(oldOwner);
    }

    const newOwner = newOwnerId !== 0 ? factionsById[newOwnerId] : undefined;
    const captureChance =
      b.type === BuildingType.CIV_FACTORY
        ? ECONOMY.CIV_FACTORY.captureChance
        : b.type === BuildingType.MIL_FACTORY
          ? ECONOMY.MIL_FACTORY.captureChance
          : 0;

    const captured = Boolean(newOwner && newOwner.alive && rng.next() < captureChance);

    if (captured && newOwner) {
      b.ownerId = newOwner.id;
      if (b.type === BuildingType.CIV_FACTORY) newOwner.civCount++;
      else if (b.type === BuildingType.MIL_FACTORY) newOwner.milCount++;
      this.recomputeCaps(newOwner);
      this.recentEffects.push({
        x: b.x,
        y: b.y,
        kind: 'captured',
        colorHex: newOwner.color.hex,
        createdTick: tickNumber,
      });
    } else {
      // Destroy building
      grid.building[idx] = 0;
      this.buildingsById[bId] = undefined;
      const listIdx = this.buildings.indexOf(b);
      if (listIdx >= 0) this.buildings.splice(listIdx, 1);
      this.recentEffects.push({
        x: b.x,
        y: b.y,
        kind: 'destroyed',
        colorHex: '#f97316',
        createdTick: tickNumber,
      });
    }
  }

  tick(factions: readonly Faction[], dtSec: number, tickNumber: number): void {
    const climb = ECONOMY.EFFICIENCY.CLIMB_PER_SEC * dtSec;

    for (let i = 0; i < factions.length; i++) {
      const f = factions[i];
      if (!f.alive) continue;

      // 1. Gold income
      f.goldPerSec =
        ECONOMY.BASE_GOLD_PER_SEC +
        f.tileCount * ECONOMY.GOLD_PER_TILE_PER_SEC +
        f.civCount * ECONOMY.CIV_FACTORY.goldPerSec;
      f.gold += f.goldPerSec * dtSec;

      // 2. Industrial capacity & stock cap
      this.recomputeCaps(f);

      // 3. Gradual efficiency recovery toward 100%
      for (let l = 0; l < LINES.length; l++) {
        const k = LINES[l];
        if (f.efficiency[k] < ECONOMY.EFFICIENCY.MAX) {
          f.efficiency[k] = Math.min(ECONOMY.EFFICIENCY.MAX, f.efficiency[k] + climb);
        }
      }

      // 4. Stock production (clamped at stockCap) & real-time net flow including combat consumption
      const baseProdRate = f.milCapacity * ECONOMY.PROD_PER_CAPACITY_PER_SEC;
      for (let l = 0; l < LINES.length; l++) {
        const k = LINES[l];
        const potentialPerSec = baseProdRate * (f.sliders[k] / 100) * f.efficiency[k];
        f.prodPerSec[k] = potentialPerSec;

        const prev = f.stocks[k];
        const next = Math.min(f.stockCap, prev + potentialPerSec * dtSec);
        const gained = next - prev;
        const consumed = f.combatConsumed[k];
        f.stocks[k] = next;
        f.netFlowPerSec[k] = dtSec > 0 ? (gained - consumed) / dtSec : 0;
        f.combatConsumed[k] = 0;
      }
    }

    // Expire old visual effects
    for (let i = this.recentEffects.length - 1; i >= 0; i--) {
      if (tickNumber - this.recentEffects[i].createdTick > ECONOMY.EFFECT_DURATION_TICKS) {
        this.recentEffects.splice(i, 1);
      }
    }
  }
}
