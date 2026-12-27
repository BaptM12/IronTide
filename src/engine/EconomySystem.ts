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
  StockToggles,
} from './types';

const LINES: readonly ProductionLine[] = ['ground', 'air', 'aa'];

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Progressive building pricing formula from SPEC.md:
 * baseCost * (1 + scaling * existingCount) * costMult
 */
export function computeFactoryCost(
  type: BuildingTypeId,
  existingCount: number,
  costMult = 1
): number {
  if (type === BuildingType.CIV_FACTORY) {
    return Math.round(
      ECONOMY.CIV_FACTORY.baseCost *
        (1 + ECONOMY.CIV_FACTORY.costScaling * existingCount) *
        costMult
    );
  }
  if (type === BuildingType.MIL_FACTORY) {
    return Math.round(
      ECONOMY.MIL_FACTORY.baseCost *
        (1 + ECONOMY.MIL_FACTORY.costScaling * existingCount) *
        costMult
    );
  }
  if (type === BuildingType.FORT) {
    return Math.round(
      ECONOMY.FORT.baseCost * (1 + ECONOMY.FORT.costScaling * existingCount)
    );
  }
  if (type === BuildingType.RADAR) {
    return Math.round(
      ECONOMY.RADAR.baseCost * (1 + ECONOMY.RADAR.costScaling * existingCount)
    );
  }
  return Infinity;
}

export function getBuildingLabel(type: BuildingTypeId): string | null {
  if (type === BuildingType.CIV_FACTORY) return ECONOMY.CIV_FACTORY.label;
  if (type === BuildingType.MIL_FACTORY) return ECONOMY.MIL_FACTORY.label;
  if (type === BuildingType.FORT) return ECONOMY.FORT.label;
  if (type === BuildingType.RADAR) return ECONOMY.RADAR.label;
  return null;
}

/**
 * Rebalances the 3 interdependent production sliders so their integer sum is ALWAYS strictly 100.
 * Respects locks and optional unlocked lines (locked/unresearched lines stay at 0).
 */
export function rebalanceSliders(
  current: ProductionSliders,
  locks: ProductionLocks,
  changedLine: ProductionLine,
  rawTarget: number,
  unlocked?: StockToggles
): ProductionSliders {
  const isUnlocked = (l: ProductionLine) => (unlocked ? unlocked[l] : true);
  if (locks[changedLine] || !isUnlocked(changedLine)) {
    return { ...current };
  }

  const others = LINES.filter((l) => l !== changedLine);
  const fixedOthers = others.filter((l) => locks[l] || !isUnlocked(l));
  const freeOthers = others.filter((l) => !locks[l] && isUnlocked(l));

  if (freeOthers.length === 0) {
    return { ...current };
  }

  const fixedSum = fixedOthers.reduce(
    (acc, l) => acc + (isUnlocked(l) ? current[l] : 0),
    0
  );
  const maxForChanged = Math.max(0, 100 - fixedSum);
  const newVal = clamp(Math.round(rawTarget), 0, maxForChanged);
  const remaining = 100 - fixedSum - newVal;

  const result: ProductionSliders = { ...current, [changedLine]: newVal };
  for (const l of others) {
    if (!isUnlocked(l)) result[l] = 0;
  }

  if (freeOthers.length === 1) {
    result[freeOthers[0]] = remaining;
    return result;
  }

  const [lineA, lineB] = freeOthers;
  const oldA = current[lineA];
  const oldB = current[lineB];
  const oldSum = oldA + oldB;

  let newA = oldSum <= 0 ? Math.round(remaining * 0.5) : Math.round((oldA / oldSum) * remaining);
  newA = clamp(newA, 0, remaining);
  const newB = remaining - newA;

  result[lineA] = newA;
  result[lineB] = newB;
  return result;
}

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
      const weighted = (oldPct * currentEff[k] + addedPct * ECONOMY.EFFICIENCY.MIN) / newPct;
      next[k] = clamp(weighted, ECONOMY.EFFICIENCY.MIN, ECONOMY.EFFICIENCY.MAX);
    }
  }
  return next;
}

/**
 * Pure economic, industrial production, factory/fort/radar placement, and capture system.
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
    const sum = baseSliders.ground + baseSliders.air + baseSliders.aa;
    if (sum !== 100) {
      baseSliders.ground = 100 - baseSliders.air - baseSliders.aa;
    }

    faction.gold = ECONOMY.STARTING_GOLD;
    faction.goldPerSec =
      ECONOMY.BASE_GOLD_PER_SEC + faction.tileCount * ECONOMY.GOLD_PER_TILE_PER_SEC;
    faction.civCount = 0;
    faction.milCount = 0;
    faction.fortCount = 0;
    faction.radarCount = 0;
    faction.milCapacity = ECONOMY.BASE_MIL_CAPACITY;
    faction.stockCap = ECONOMY.BASE_STOCK_CAP;
    faction.sliders = baseSliders;
    faction.locks = { ground: false, air: false, aa: false };
    faction.unlockedLines = { ground: true, air: true, aa: true };
    faction.efficiency = {
      ground: ECONOMY.EFFICIENCY.START,
      air: ECONOMY.EFFICIENCY.START,
      aa: ECONOMY.EFFICIENCY.START,
    };
    faction.stocks = { ground: 0, air: 0, aa: 0 };
    faction.prodPerSec = { ground: 0, air: 0, aa: 0 };
    faction.netFlowPerSec = { ground: 0, air: 0, aa: 0 };
    faction.useStock = { ground: true, air: true, aa: true };
    faction.encircledTileCount = 0;
    faction.totalProduced = { ground: 0, air: 0, aa: 0 };
    faction.totalTroopsLost = 0;
    faction.totalEnemyKilled = 0;
    faction.techGroundBonus = TACTICAL_COMBAT.BASE_GROUND_BONUS;
    faction.techAirBonus = TACTICAL_COMBAT.BASE_AIR_BONUS;
    faction.techAAReduction = TACTICAL_COMBAT.BASE_AA_REDUCTION;
    faction.techAALethalityMultiplier = TACTICAL_COMBAT.BASE_AA_LETHALITY_MULT;
    faction.plainsSpeedMult = 1.0;
    faction.attackLossMult = 1.0;
    faction.tacticalBombing = false;
    faction.aaConsumptionMult = 1.0;
    faction.attackSpeedMult = 1.0;
    faction.stockConsumptionMult = 1.0;
    faction.globalDefenseMult = 1.0;
    faction.civGoldMult = 1.0;
    faction.milCapMult = 1.0;
    faction.effClimbMult = 1.0;
    faction.stockCapMult = 1.0;
    faction.factoryCostMult = 1.0;
    faction.troopCapMult = 1.0;
    faction.radarUnlocked = false;
    faction.intelProductionUnlocked = false;
    faction.intelAlertUnlocked = false;
    faction.combatConsumed = { ground: 0, air: 0, aa: 0 };
  }

  recomputeCaps(faction: Faction): void {
    const rawCap =
      ECONOMY.BASE_MIL_CAPACITY +
      faction.milCount * ECONOMY.MIL_FACTORY.capacityBonus * faction.milCapMult;
    faction.milCapacity = Math.round(rawCap);
    faction.stockCap = Math.round(
      (ECONOMY.BASE_STOCK_CAP + faction.milCount * ECONOMY.MIL_FACTORY.stockCapBonus) *
        faction.stockCapMult
    );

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

  private getBuildingCount(faction: Faction, type: BuildingTypeId): number {
    if (type === BuildingType.CIV_FACTORY) return faction.civCount;
    if (type === BuildingType.MIL_FACTORY) return faction.milCount;
    if (type === BuildingType.FORT) return faction.fortCount;
    if (type === BuildingType.RADAR) return faction.radarCount;
    return 0;
  }

  setFactionSlider(faction: Faction, line: ProductionLine, targetPct: number): void {
    const oldSliders = faction.sliders;
    const nextSliders = rebalanceSliders(
      oldSliders,
      faction.locks,
      line,
      targetPct,
      faction.unlockedLines
    );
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

  hasFriendlyFortNear(x: number, y: number, ownerId: number): boolean {
    const rSq = ECONOMY.FORT.defenseRadius * ECONOMY.FORT.defenseRadius;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b.type !== BuildingType.FORT || b.ownerId !== ownerId) continue;
      const dx = b.x - x;
      const dy = b.y - y;
      if (dx * dx + dy * dy <= rSq) return true;
    }
    return false;
  }

  isCoveredByRadar(x: number, y: number, viewerId: number): boolean {
    const rSq = ECONOMY.RADAR.revealRadius * ECONOMY.RADAR.revealRadius;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b.type !== BuildingType.RADAR || b.ownerId !== viewerId) continue;
      const dx = b.x - x;
      const dy = b.y - y;
      if (dx * dx + dy * dy <= rSq) return true;
    }
    return false;
  }

  damageNearestEnemyFactory(
    grid: MapGrid,
    frontX: number,
    frontY: number,
    enemyId: number,
    factionsById: readonly (Faction | undefined)[],
    tickNumber: number
  ): boolean {
    const rSq = TACTICAL_COMBAT.BOMBING_RADIUS * TACTICAL_COMBAT.BOMBING_RADIUS;
    let best: Building | null = null;
    let bestDistSq = rSq + 1;

    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b.ownerId !== enemyId) continue;
      if (b.type !== BuildingType.CIV_FACTORY && b.type !== BuildingType.MIL_FACTORY) continue;
      const dx = b.x - frontX;
      const dy = b.y - frontY;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = b;
      }
    }

    if (!best) return false;
    this.destroyBuilding(grid, best, factionsById, tickNumber);
    return true;
  }

  private destroyBuilding(
    grid: MapGrid,
    b: Building,
    factionsById: readonly (Faction | undefined)[],
    tickNumber: number
  ): void {
    const owner = factionsById[b.ownerId];
    if (owner) {
      if (b.type === BuildingType.CIV_FACTORY) owner.civCount = Math.max(0, owner.civCount - 1);
      else if (b.type === BuildingType.MIL_FACTORY) owner.milCount = Math.max(0, owner.milCount - 1);
      else if (b.type === BuildingType.FORT) owner.fortCount = Math.max(0, owner.fortCount - 1);
      else if (b.type === BuildingType.RADAR) owner.radarCount = Math.max(0, owner.radarCount - 1);
      this.recomputeCaps(owner);
    }

    grid.building[b.cellIdx] = 0;
    this.buildingsById[b.id] = undefined;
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

  canPlaceBuilding(
    grid: MapGrid,
    faction: Faction,
    type: BuildingTypeId,
    worldX: number,
    worldY: number
  ): ActionResult {
    if (!faction.alive) return { ok: false, reason: 'FACTION_DEAD' };
    if (type === BuildingType.NONE) return { ok: false, reason: 'INVALID_PHASE' };
    if (type === BuildingType.RADAR && !faction.radarUnlocked) {
      return { ok: false, reason: 'TECH_LOCKED' };
    }

    const cx = Math.floor(worldX);
    const cy = Math.floor(worldY);
    if (!grid.inBounds(cx, cy)) return { ok: false, reason: 'WATER_TILE' };

    const idx = grid.index(cx, cy);
    if (grid.terrain[idx] === TerrainType.WATER) return { ok: false, reason: 'WATER_TILE' };
    if (grid.owner[idx] !== faction.id) return { ok: false, reason: 'NOT_OWNED' };
    if (grid.building[idx] !== 0) return { ok: false, reason: 'BUILDING_EXISTS' };

    const minDistSq = ECONOMY.MIN_BUILDING_SPACING * ECONOMY.MIN_BUILDING_SPACING;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      const dx = b.x - cx;
      const dy = b.y - cy;
      if (dx * dx + dy * dy < minDistSq) {
        return { ok: false, reason: 'TOO_CLOSE_BUILDING' };
      }
    }

    const existingCount = this.getBuildingCount(faction, type);
    const cost = computeFactoryCost(type, existingCount, faction.factoryCostMult);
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

    const existingCount = this.getBuildingCount(faction, type);
    const cost = computeFactoryCost(type, existingCount, faction.factoryCostMult);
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
    else if (type === BuildingType.FORT) faction.fortCount++;
    else if (type === BuildingType.RADAR) faction.radarCount++;

    this.recomputeCaps(faction);
    return { ok: true };
  }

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
    const newOwner = newOwnerId !== 0 ? factionsById[newOwnerId] : undefined;
    const captureChance =
      b.type === BuildingType.CIV_FACTORY
        ? ECONOMY.CIV_FACTORY.captureChance
        : b.type === BuildingType.MIL_FACTORY
          ? ECONOMY.MIL_FACTORY.captureChance
          : 0; // Forts & Radars are always destroyed on capture

    const captured = Boolean(
      captureChance > 0 && newOwner && newOwner.alive && rng.next() < captureChance
    );

    if (captured && newOwner) {
      if (oldOwner) {
        if (b.type === BuildingType.CIV_FACTORY) oldOwner.civCount = Math.max(0, oldOwner.civCount - 1);
        else if (b.type === BuildingType.MIL_FACTORY) oldOwner.milCount = Math.max(0, oldOwner.milCount - 1);
        this.recomputeCaps(oldOwner);
      }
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
      this.destroyBuilding(grid, b, factionsById, tickNumber);
    }
  }

  tick(
    factions: readonly Faction[],
    dtSec: number,
    tickNumber: number,
    grid?: MapGrid
  ): void {
    for (let i = 0; i < factions.length; i++) {
      const f = factions[i];
      if (!f.alive) continue;

      // Encircled pockets stop generating gold and encircled civ factories go offline
      const productiveTiles = Math.max(0, f.tileCount - f.encircledTileCount);
      let activeCiv = f.civCount;
      if (grid && f.encircledTileCount > 0) {
        let encircledCiv = 0;
        for (let bi = 0; bi < this.buildings.length; bi++) {
          const b = this.buildings[bi];
          if (
            b.ownerId === f.id &&
            b.type === BuildingType.CIV_FACTORY &&
            grid.encircled[b.cellIdx] === 1
          ) {
            encircledCiv++;
          }
        }
        activeCiv = Math.max(0, f.civCount - encircledCiv);
      }

      f.goldPerSec =
        ECONOMY.BASE_GOLD_PER_SEC +
        productiveTiles * ECONOMY.GOLD_PER_TILE_PER_SEC +
        activeCiv * ECONOMY.CIV_FACTORY.goldPerSec * f.civGoldMult;
      f.gold += f.goldPerSec * dtSec;

      this.recomputeCaps(f);

      const climb = ECONOMY.EFFICIENCY.CLIMB_PER_SEC * f.effClimbMult * dtSec;
      for (let l = 0; l < LINES.length; l++) {
        const k = LINES[l];
        if (f.efficiency[k] < ECONOMY.EFFICIENCY.MAX) {
          f.efficiency[k] = Math.min(ECONOMY.EFFICIENCY.MAX, f.efficiency[k] + climb);
        }
      }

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
        f.totalProduced[k] += gained;
        f.netFlowPerSec[k] = dtSec > 0 ? (gained - consumed) / dtSec : 0;
        f.combatConsumed[k] = 0;
      }
    }

    for (let i = this.recentEffects.length - 1; i >= 0; i--) {
      if (tickNumber - this.recentEffects[i].createdTick > ECONOMY.EFFECT_DURATION_TICKS) {
        this.recentEffects.splice(i, 1);
      }
    }
  }
}
