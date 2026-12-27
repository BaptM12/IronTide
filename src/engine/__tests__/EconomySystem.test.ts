import { describe, expect, it } from 'vitest';
import { BuildingType, ECONOMY, TerrainType } from '../../config/balance';
import {
  EconomySystem,
  applyEfficiencyOnSliderChange,
  computeFactoryCost,
  rebalanceSliders,
  toggleSliderLock,
} from '../EconomySystem';
import { GameEngine } from '../GameEngine';
import { Mulberry32 } from '../prng';
import type { ProductionLine, ProductionLocks, ProductionSliders } from '../types';

describe('Production sliders invariant (always sums to 100%)', () => {
  it('handles edge values 0 and 100 with no locks', () => {
    const noLock: ProductionLocks = { ground: false, air: false, aa: false };
    const start: ProductionSliders = { ground: 60, air: 25, aa: 15 };

    const maxGround = rebalanceSliders(start, noLock, 'ground', 100);
    expect(maxGround).toEqual({ ground: 100, air: 0, aa: 0 });
    expect(maxGround.ground + maxGround.air + maxGround.aa).toBe(100);

    const zeroFromMax = rebalanceSliders(maxGround, noLock, 'ground', 0);
    expect(zeroFromMax.ground).toBe(0);
    expect(zeroFromMax.ground + zeroFromMax.air + zeroFromMax.aa).toBe(100);
    expect(zeroFromMax.air).toBe(50);
    expect(zeroFromMax.aa).toBe(50);
  });

  it('respects 1 locked slider and 2 locked sliders', () => {
    const start: ProductionSliders = { ground: 50, air: 30, aa: 20 };

    const lockAA = toggleSliderLock({ ground: false, air: false, aa: false }, 'aa');
    expect(lockAA).toEqual({ ground: false, air: false, aa: true });

    const moved = rebalanceSliders(start, lockAA, 'ground', 95);
    expect(moved).toEqual({ ground: 80, air: 0, aa: 20 });
    expect(moved.ground + moved.air + moved.aa).toBe(100);

    const triedLocked = rebalanceSliders(moved, lockAA, 'aa', 50);
    expect(triedLocked).toEqual(moved);

    const twoLocks: ProductionLocks = { ground: false, air: true, aa: true };
    expect(rebalanceSliders(start, twoLocks, 'ground', 10)).toEqual(start);
  });

  it('maintains exact sum === 100 across 200 deterministic random slider moves', () => {
    const rng = new Mulberry32(987654);
    const lines: ProductionLine[] = ['ground', 'air', 'aa'];
    let sliders: ProductionSliders = { ground: 60, air: 25, aa: 15 };
    let locks: ProductionLocks = { ground: false, air: false, aa: false };

    for (let i = 0; i < 200; i++) {
      if (i % 9 === 0) {
        locks = toggleSliderLock(locks, lines[rng.int(0, 2)]);
      }
      const line = lines[rng.int(0, 2)];
      const target = rng.int(0, 100);
      sliders = rebalanceSliders(sliders, locks, line, target);

      expect(Number.isInteger(sliders.ground)).toBe(true);
      expect(Number.isInteger(sliders.air)).toBe(true);
      expect(Number.isInteger(sliders.aa)).toBe(true);
      expect(sliders.ground).toBeGreaterThanOrEqual(0);
      expect(sliders.air).toBeGreaterThanOrEqual(0);
      expect(sliders.aa).toBeGreaterThanOrEqual(0);
      expect(sliders.ground + sliders.air + sliders.aa).toBe(100);
    }
  });
});

describe('Industrial efficiency & progressive factory costs', () => {
  it('computes progressive building costs using v2.0 baseCost * (1 + scaling * count)', () => {
    expect(computeFactoryCost(BuildingType.CIV_FACTORY, 0)).toBe(ECONOMY.CIV_FACTORY.baseCost);
    expect(computeFactoryCost(BuildingType.CIV_FACTORY, 5)).toBe(
      Math.round(ECONOMY.CIV_FACTORY.baseCost * (1 + ECONOMY.CIV_FACTORY.costScaling * 5))
    );
    expect(computeFactoryCost(BuildingType.MIL_FACTORY, 0)).toBe(ECONOMY.MIL_FACTORY.baseCost);
    expect(computeFactoryCost(BuildingType.MIL_FACTORY, 3)).toBe(
      Math.round(ECONOMY.MIL_FACTORY.baseCost * (1 + ECONOMY.MIL_FACTORY.costScaling * 3))
    );
    expect(computeFactoryCost(BuildingType.CITY, 0)).toBe(ECONOMY.CITY.baseCost);
  });

  it('drops efficiency to weighted average on sudden slider jump (10% -> 60%) and recovers slowly', () => {
    const oldS: ProductionSliders = { ground: 60, air: 30, aa: 10 };
    const newS: ProductionSliders = { ground: 30, air: 10, aa: 60 };
    const eff = { ground: 1.0, air: 1.0, aa: 1.0 };

    const after = applyEfficiencyOnSliderChange(oldS, newS, eff);
    // ground & air decreased -> stay at 1.0
    expect(after.ground).toBe(1.0);
    expect(after.air).toBe(1.0);
    // aa jumped 10 -> 60: (10*1.0 + 50*0.5) / 60 = 35/60 ≈ 0.58333
    expect(after.aa).toBeCloseTo(35 / 60, 4);

    // Recover for 2 seconds (+1% = +0.01)
    const eco = new EconomySystem();
    const engine = new GameEngine({ seed: 11, botCount: 10 });
    engine.grid.terrain.fill(TerrainType.PLAINS);
    engine.grid.computeDerived();
    engine.spawnPlayer(100, 100);
    const player = engine.factions[0];
    player.efficiency = { ...after };

    for (let t = 0; t < 20; t++) {
      eco.tick([player], 0.1, t);
    }
    expect(player.efficiency.aa).toBeCloseTo(35 / 60 + 0.01, 4);
  });
});

describe('EconomySystem placement, stockpiles, and capture', () => {
  it('validates factory placement rules and updates gold/capacity/stock caps', () => {
    const engine = new GameEngine({ seed: 42, botCount: 10 });
    const g = engine.grid;
    g.terrain.fill(TerrainType.PLAINS);
    g.terrain[g.index(10, 10)] = TerrainType.WATER;
    g.computeDerived();

    engine.spawnPlayer(100, 100);
    const player = engine.factions[0];
    player.gold = 500;

    // Cannot place on water or unowned tile
    expect(engine.placePlayerBuilding(BuildingType.CIV_FACTORY, 10, 10).reason).toBe('WATER_TILE');
    expect(engine.placePlayerBuilding(BuildingType.CIV_FACTORY, 200, 200).reason).toBe('NOT_OWNED');

    // Valid Civilian factory placement
    const resCiv = engine.placePlayerBuilding(BuildingType.CIV_FACTORY, 100, 100);
    expect(resCiv.ok).toBe(true);
    expect(player.civCount).toBe(1);
    expect(player.gold).toBe(500 - ECONOMY.CIV_FACTORY.baseCost);

    // Cannot place too close to existing building
    expect(engine.placePlayerBuilding(BuildingType.MIL_FACTORY, 102, 100).reason).toBe(
      'TOO_CLOSE_BUILDING'
    );

    // Valid Military factory placement at spacing >= MIN_BUILDING_SPACING
    const resMil = engine.placePlayerBuilding(
      BuildingType.MIL_FACTORY,
      100 + ECONOMY.MIN_BUILDING_SPACING,
      100
    );
    expect(resMil.ok).toBe(true);
    expect(player.milCount).toBe(1);
    expect(player.milCapacity).toBe(ECONOMY.BASE_MIL_CAPACITY + ECONOMY.MIL_FACTORY.capacityBonus);
    expect(player.stockCap).toBe(ECONOMY.BASE_STOCK_CAP + ECONOMY.MIL_FACTORY.stockCapBonus);

    // Valid City placement raises maxTroops by +2500
    player.gold = 9999;
    const beforeCap = player.maxTroops;
    expect(
      engine.placePlayerBuilding(
        BuildingType.CITY,
        100 - ECONOMY.MIN_BUILDING_SPACING,
        100
      ).ok
    ).toBe(true);
    expect(player.cityCount).toBe(1);
    engine.stepTick();
    expect(player.maxTroops).toBeGreaterThanOrEqual(beforeCap + ECONOMY.CITY.maxTroopsBonus - 50);

    // Discrete unit queue: queue a Tank and verify it completes into inventory + charges upkeep
    const goldBeforeQueue = player.gold;
    expect(engine.queuePlayerUnit('tank').ok).toBe(true);
    expect(player.productionQueue.length).toBe(1);
    expect(player.gold).toBeLessThan(goldBeforeQueue);
    for (let t = 0; t < 60; t++) {
      engine.economy.tick([player], 0.1, t);
    }
    expect(player.units.tank).toBe(1);
    expect(player.upkeepPerSec).toBeGreaterThan(0);

    // Stockpile fills and clamps to stockCap
    for (let t = 0; t < 2000; t++) {
      engine.economy.tick([player], 0.1, t);
    }
    expect(player.stocks.ground).toBe(player.stockCap);
    expect(player.netFlowPerSec.ground).toBe(0);
  });

  it('destroys ~50% and captures ~50% of factories on enemy tile capture', () => {
    const engine = new GameEngine({ seed: 303, botCount: 10 });
    const g = engine.grid;
    g.terrain.fill(TerrainType.PLAINS);
    g.computeDerived();
    engine.spawnPlayer(100, 100);

    const player = engine.factions[0];
    const bot = engine.factions[1];
    player.gold = 99999;

    const rng = new Mulberry32(777);
    let captured = 0;
    let destroyed = 0;
    const total = 80;

    for (let i = 0; i < total; i++) {
      const x = 10 + (i % 10) * 10;
      const y = 10 + Math.floor(i / 10) * 10;
      const idx = g.index(x, y);
      g.owner[idx] = player.id;
      const prevCiv = player.civCount;
      expect(engine.economy.placeBuilding(g, player, BuildingType.CIV_FACTORY, x, y).ok).toBe(true);
      expect(player.civCount).toBe(prevCiv + 1);

      const botBefore = bot.civCount;
      engine.economy.onTileCaptured(g, idx, player.id, bot.id, engine.factionsById, i, rng);
      if (bot.civCount === botBefore + 1) {
        captured++;
        expect(g.building[idx]).toBeGreaterThan(0);
      } else {
        destroyed++;
        expect(g.building[idx]).toBe(0);
      }
    }

    expect(player.civCount).toBe(0);
    expect(captured + destroyed).toBe(total);
    expect(captured).toBeGreaterThan(20);
    expect(destroyed).toBeGreaterThan(20);
  });
});
