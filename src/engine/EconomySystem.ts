import {
  BuildingType,
  DIPLOMACY,
  ECONOMY,
  TACTICAL_COMBAT,
  TerrainType,
  UNIT_DEFS,
  type BuildingTypeId,
  type UnitTypeId,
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
  if (type === BuildingType.CITY) {
    return Math.round(
      ECONOMY.CITY.baseCost *
        (1 + ECONOMY.CITY.costScaling * existingCount) *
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
  if (type === BuildingType.AA_BATTERY) {
    return Math.round(
      ECONOMY.AA_BATTERY.baseCost * (1 + ECONOMY.AA_BATTERY.costScaling * existingCount)
    );
  }
  return Infinity;
}

export function getBuildingLabel(type: BuildingTypeId): string | null {
  if (type === BuildingType.CIV_FACTORY) return ECONOMY.CIV_FACTORY.label;
  if (type === BuildingType.MIL_FACTORY) return ECONOMY.MIL_FACTORY.label;
  if (type === BuildingType.CITY) return ECONOMY.CITY.label;
  if (type === BuildingType.FORT) return ECONOMY.FORT.label;
  if (type === BuildingType.RADAR) return ECONOMY.RADAR.label;
  if (type === BuildingType.AA_BATTERY) return ECONOMY.AA_BATTERY.label;
  return null;
}

export function getTotalUnitCount(faction: Faction): number {
  return (
    faction.units.tank +
    faction.units.artillery +
    faction.units.aircraft +
    faction.units.aa
  );
}

export function computeUnitUpkeepPerSec(faction: Faction): number {
  return (
    faction.units.tank * UNIT_DEFS.tank.upkeepPerSec +
    faction.units.artillery * UNIT_DEFS.artillery.upkeepPerSec +
    faction.units.aircraft * UNIT_DEFS.aircraft.upkeepPerSec +
    faction.units.aa * UNIT_DEFS.aa.upkeepPerSec
  );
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
  private nextQueueId = 1;

  reset(): void {
    this.buildings.length = 0;
    this.buildingsById.length = 0;
    this.recentEffects.length = 0;
    this.nextBuildingId = 1;
    this.nextQueueId = 1;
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
    faction.cityCount = 0;
    faction.aaBatteryCount = 0;
    faction.upkeepPerSec = 0;
    faction.unitCap = ECONOMY.BASE_UNIT_CAP;
    faction.prodPerSecTotal = ECONOMY.BASE_PROD_PER_SEC;
    faction.units = { tank: 0, artillery: 0, aircraft: 0, aa: 0 };
    faction.productionQueue = [];
    faction.autoProduce = null;
    faction.allies = [];
    faction.traitorUntilTick = -1;
    faction.betrayedBy = [];
    faction.lastAirStrikeTick = -9999;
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
    faction.unitCap = ECONOMY.BASE_UNIT_CAP + faction.milCount * ECONOMY.MIL_FACTORY.unitCapBonus;
    faction.prodPerSecTotal =
      ECONOMY.BASE_PROD_PER_SEC +
      faction.milCount * ECONOMY.MIL_FACTORY.prodPerSec * faction.milCapMult;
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
    if (type === BuildingType.CITY) return faction.cityCount;
    if (type === BuildingType.FORT) return faction.fortCount;
    if (type === BuildingType.RADAR) return faction.radarCount;
    if (type === BuildingType.AA_BATTERY) return faction.aaBatteryCount;
    return 0;
  }

  countEncircledBuildings(grid: MapGrid, ownerId: number, type: BuildingTypeId): number {
    let count = 0;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b.ownerId === ownerId && b.type === type && grid.encircled[b.cellIdx] === 1) {
        count++;
      }
    }
    return count;
  }

  queueUnit(faction: Faction, unitType: UnitTypeId): ActionResult {
    if (!faction.alive) return { ok: false, reason: 'FACTION_DEAD' };
    const def = UNIT_DEFS[unitType];
    if (!def) return { ok: false, reason: 'INVALID_PHASE' };
    if (def.techRequired && !faction.completedTechs.includes(def.techRequired)) {
      return { ok: false, reason: 'TECH_LOCKED' };
    }
    if (faction.productionQueue.length >= ECONOMY.MAX_QUEUE_LENGTH) {
      return { ok: false, reason: 'QUEUE_FULL' };
    }
    const totalPending = getTotalUnitCount(faction) + faction.productionQueue.length;
    if (totalPending >= faction.unitCap) {
      return { ok: false, reason: 'UNIT_CAP' };
    }
    if (faction.gold < def.goldCost) {
      return { ok: false, reason: 'INSUFFICIENT_GOLD' };
    }

    faction.gold -= def.goldCost;
    faction.productionQueue.push({
      id: this.nextQueueId++,
      unitType,
      progress: 0,
      totalCost: def.prodCost,
    });
    return { ok: true };
  }

  cancelQueueItem(faction: Faction, itemId: number): boolean {
    const idx = faction.productionQueue.findIndex((q) => q.id === itemId);
    if (idx === -1) return false;
    const item = faction.productionQueue.splice(idx, 1)[0];
    const def = UNIT_DEFS[item.unitType];
    if (def) {
      faction.gold += Math.round(def.goldCost * 0.75);
    }
    return true;
  }

  setAutoProduce(faction: Faction, unitType: UnitTypeId | null): ActionResult {
    if (unitType === null) {
      faction.autoProduce = null;
      return { ok: true };
    }
    const def = UNIT_DEFS[unitType];
    if (!def) return { ok: false, reason: 'INVALID_PHASE' };
    if (def.techRequired && !faction.completedTechs.includes(def.techRequired)) {
      return { ok: false, reason: 'TECH_LOCKED' };
    }
    faction.autoProduce = faction.autoProduce === unitType ? null : unitType;
    return { ok: true };
  }

  hasFriendlyAABatteryNear(x: number, y: number, ownerId: number): boolean {
    const rSq = ECONOMY.AA_BATTERY.radius * ECONOMY.AA_BATTERY.radius;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b.type !== BuildingType.AA_BATTERY || b.ownerId !== ownerId) continue;
      const dx = b.x - x;
      const dy = b.y - y;
      if (dx * dx + dy * dy <= rSq) return true;
    }
    return false;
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
      else if (b.type === BuildingType.CITY) owner.cityCount = Math.max(0, owner.cityCount - 1);
      else if (b.type === BuildingType.FORT) owner.fortCount = Math.max(0, owner.fortCount - 1);
      else if (b.type === BuildingType.RADAR) owner.radarCount = Math.max(0, owner.radarCount - 1);
      else if (b.type === BuildingType.AA_BATTERY) owner.aaBatteryCount = Math.max(0, owner.aaBatteryCount - 1);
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
    if (type === BuildingType.AA_BATTERY && !faction.completedTechs.includes('mil_aa_1')) {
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
    else if (type === BuildingType.CITY) faction.cityCount++;
    else if (type === BuildingType.FORT) faction.fortCount++;
    else if (type === BuildingType.RADAR) faction.radarCount++;
    else if (type === BuildingType.AA_BATTERY) faction.aaBatteryCount++;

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
          : b.type === BuildingType.CITY
            ? ECONOMY.CITY.captureChance
            : 0; // Forts, Radars & AA Batteries are destroyed on capture

    const captured = Boolean(
      captureChance > 0 && newOwner && newOwner.alive && rng.next() < captureChance
    );

    if (captured && newOwner) {
      if (oldOwner) {
        if (b.type === BuildingType.CIV_FACTORY) oldOwner.civCount = Math.max(0, oldOwner.civCount - 1);
        else if (b.type === BuildingType.MIL_FACTORY) oldOwner.milCount = Math.max(0, oldOwner.milCount - 1);
        else if (b.type === BuildingType.CITY) oldOwner.cityCount = Math.max(0, oldOwner.cityCount - 1);
        this.recomputeCaps(oldOwner);
      }
      b.ownerId = newOwner.id;
      if (b.type === BuildingType.CIV_FACTORY) newOwner.civCount++;
      else if (b.type === BuildingType.MIL_FACTORY) newOwner.milCount++;
      else if (b.type === BuildingType.CITY) newOwner.cityCount++;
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
    grid?: MapGrid,
    onUnitProduced?: (faction: Faction, unitType: UnitTypeId) => void
  ): void {
    for (let i = 0; i < factions.length; i++) {
      const f = factions[i];
      if (!f.alive) continue;

      // Encircled pockets stop generating gold and encircled buildings go offline
      const productiveTiles = Math.max(0, f.tileCount - f.encircledTileCount);
      let activeCiv = f.civCount;
      let activeCities = f.cityCount;
      let activeMil = f.milCount;
      if (grid && f.encircledTileCount > 0) {
        activeCiv = Math.max(
          0,
          f.civCount - this.countEncircledBuildings(grid, f.id, BuildingType.CIV_FACTORY)
        );
        activeCities = Math.max(
          0,
          f.cityCount - this.countEncircledBuildings(grid, f.id, BuildingType.CITY)
        );
        activeMil = Math.max(
          0,
          f.milCount - this.countEncircledBuildings(grid, f.id, BuildingType.MIL_FACTORY)
        );
      }

      const tradeMult = 1 + f.allies.length * DIPLOMACY.TRADE_GOLD_BONUS_PER_ALLY;
      const grossGoldPerSec =
        (ECONOMY.BASE_GOLD_PER_SEC +
          productiveTiles * ECONOMY.GOLD_PER_TILE_PER_SEC +
          activeCiv * ECONOMY.CIV_FACTORY.goldPerSec * f.civGoldMult +
          activeCities * ECONOMY.CITY.goldPerSec) *
        tradeMult;

      f.upkeepPerSec = computeUnitUpkeepPerSec(f);
      f.goldPerSec = grossGoldPerSec - f.upkeepPerSec;
      f.gold = Math.max(0, f.gold + f.goldPerSec * dtSec);

      this.recomputeCaps(f);
      f.prodPerSecTotal =
        ECONOMY.BASE_PROD_PER_SEC +
        activeMil * ECONOMY.MIL_FACTORY.prodPerSec * f.milCapMult;

      // Advance discrete unit production queue
      if (f.productionQueue.length > 0) {
        const head = f.productionQueue[0];
        head.progress += f.prodPerSecTotal * dtSec;
        if (head.progress >= head.totalCost) {
          f.productionQueue.shift();
          f.units[head.unitType]++;
          if (onUnitProduced) onUnitProduced(f, head.unitType);
        }
      }

      // Auto-produce loop if enabled and queue is empty
      if (f.productionQueue.length === 0 && f.autoProduce !== null) {
        const res = this.queueUnit(f, f.autoProduce);
        if (!res.ok && res.reason === 'TECH_LOCKED') {
          f.autoProduce = null;
        }
      }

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
