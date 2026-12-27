import { describe, expect, it } from 'vitest';
import { TerrainType } from '../../config/balance';
import { computeLogisticGrowth } from '../CombatSystem';
import { FrontierHeap } from '../FrontierHeap';
import { GameEngine } from '../GameEngine';

function findCellOfType(engine: GameEngine, terrain: number, margin = 20): { x: number; y: number } {
  const { grid } = engine;
  for (let y = margin; y < grid.height - margin; y++) {
    for (let x = margin; x < grid.width - margin; x++) {
      if (grid.terrain[grid.index(x, y)] === terrain) {
        return { x, y };
      }
    }
  }
  throw new Error(`No cell found for terrain ${terrain}`);
}

function findFlatPatch(terrain: number, engine: GameEngine): { x: number; y: number } {
  const { grid } = engine;
  for (let y = 20; y < grid.height - 20; y++) {
    for (let x = 20; x < grid.width - 20; x++) {
      let ok = true;
      for (let dy = -3; dy <= 3 && ok; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          if (grid.terrain[grid.index(x + dx, y + dy)] !== terrain) {
            ok = false;
            break;
          }
        }
      }
      if (ok) return { x, y };
    }
  }
  return findCellOfType(engine, terrain, 10);
}

describe('FrontierHeap decrease-key', () => {
  it('reorders an existing cell upward when pushed again with lower priority', () => {
    const heap = new FrontierHeap(100, 16);
    heap.push(5, 10.0);
    heap.push(8, 6.0);
    heap.push(5, 2.0); // decrease-key on cell 5

    expect(heap.size).toBe(2);
    expect(heap.pop()).toBe(5);
    expect(heap.lastPoppedPriority).toBe(2.0);
    expect(heap.pop()).toBe(8);
    expect(heap.lastPoppedPriority).toBe(6.0);
  });
});

describe('Logistic troop growth curve', () => {
  it('peaks between 40% and 60% of maxTroops and tapers at extremes', () => {
    const cap = 10000;
    const g0 = computeLogisticGrowth(0, cap, 1);
    const g10 = computeLogisticGrowth(cap * 0.1, cap, 1);
    const g45 = computeLogisticGrowth(cap * 0.45, cap, 1);
    const g55 = computeLogisticGrowth(cap * 0.55, cap, 1);
    const g90 = computeLogisticGrowth(cap * 0.9, cap, 1);
    const g100 = computeLogisticGrowth(cap, cap, 1);

    expect(g0).toBeGreaterThan(0);
    expect(g45).toBeGreaterThan(g10);
    expect(g45).toBeGreaterThan(g90);
    expect(g55).toBeGreaterThan(g10);
    expect(g55).toBeGreaterThan(g90);
    expect(g100).toBe(0);
  });
});

describe('GameEngine Phase 1', () => {
  it('rejects spawn on water and spawns player + bots cleanly on land', () => {
    const engine = new GameEngine({ seed: 2026, botCount: 12 });
    const water = findCellOfType(engine, TerrainType.WATER, 5);
    expect(engine.spawnPlayer(water.x, water.y)).toEqual({ ok: false, reason: 'WATER_TILE' });
    expect(engine.phase).toBe('SPAWN');

    const land = findCellOfType(engine, TerrainType.PLAINS, 30);
    expect(engine.spawnPlayer(land.x, land.y).ok).toBe(true);
    expect(engine.phase).toBe('PLAYING');
    expect(engine.factions.length).toBe(13); // player + 12 bots

    for (const f of engine.factions) {
      expect(f.alive).toBe(true);
      expect(f.tileCount).toBeGreaterThan(0);
    }

    // Verify no water tile is owned
    for (let i = 0; i < engine.grid.size; i++) {
      if (engine.grid.terrain[i] === TerrainType.WATER) {
        expect(engine.grid.owner[i]).toBe(0);
      }
    }
  });

  it('expands into neutral territory and costs more on mountains than plains', () => {
    const plainsEngine = new GameEngine({ seed: 101, botCount: 10 });
    const mountainEngine = new GameEngine({ seed: 101, botCount: 10 });

    const plainsSpot = findFlatPatch(TerrainType.PLAINS, plainsEngine);
    const mountainSpot = findFlatPatch(TerrainType.MOUNTAIN, mountainEngine);

    // Override map terrain locally to isolate pure terrain cost comparison
    const pGrid = plainsEngine.grid;
    const mGrid = mountainEngine.grid;
    pGrid.terrain.fill(TerrainType.PLAINS);
    pGrid.computeDerived();
    mGrid.terrain.fill(TerrainType.MOUNTAIN);
    mGrid.computeDerived();

    expect(plainsEngine.spawnPlayer(plainsSpot.x, plainsSpot.y).ok).toBe(true);
    expect(mountainEngine.spawnPlayer(mountainSpot.x, mountainSpot.y).ok).toBe(true);

    const pPlayer = plainsEngine.factions[0];
    const mPlayer = mountainEngine.factions[0];
    pPlayer.troops = 1000;
    mPlayer.troops = 1000;

    // Disable AI interference by removing bots for exact controlled test
    plainsEngine.factions = [pPlayer];
    plainsEngine.factionsById = [undefined, pPlayer];
    mountainEngine.factions = [mPlayer];
    mountainEngine.factionsById = [undefined, mPlayer];
    pGrid.resetOwnership();
    mGrid.resetOwnership();
    pPlayer.tileCount = 0;
    mPlayer.tileCount = 0;
    pGrid.setOwner(pGrid.index(200, 200), pPlayer.id, plainsEngine.factionsById);
    mGrid.setOwner(mGrid.index(200, 200), mPlayer.id, mountainEngine.factionsById);

    expect(plainsEngine.handleMapClick(201, 200, 0.6).ok).toBe(true);
    expect(mountainEngine.handleMapClick(201, 200, 0.6).ok).toBe(true);

    for (let t = 0; t < 25; t++) {
      plainsEngine.stepTick();
      mountainEngine.stepTick();
    }

    expect(pPlayer.tileCount).toBeGreaterThan(10);
    expect(mPlayer.tileCount).toBeGreaterThan(5);
    expect(pPlayer.tileCount).toBeGreaterThan(mPlayer.tileCount);
  });

  it('resolves enemy combat and eliminates a defeated faction', () => {
    const engine = new GameEngine({ seed: 55, botCount: 10 });
    engine.grid.terrain.fill(TerrainType.PLAINS);
    engine.grid.computeDerived();
    engine.spawnPlayer(100, 100);

    const player = engine.factions[0];
    const bot = engine.factions[1];
    engine.factions = [player, bot];
    engine.factionsById = [undefined, player, bot];
    engine.grid.resetOwnership();
    player.tileCount = 0;
    bot.tileCount = 0;

    // Give player a big army bordering a tiny 2-tile bot
    for (let x = 100; x <= 110; x++) {
      for (let y = 100; y <= 110; y++) {
        engine.grid.setOwner(engine.grid.index(x, y), player.id, engine.factionsById);
      }
    }
    engine.grid.setOwner(engine.grid.index(111, 105), bot.id, engine.factionsById);
    engine.grid.setOwner(engine.grid.index(112, 105), bot.id, engine.factionsById);
    player.minX = 100;
    player.maxX = 110;
    player.minY = 100;
    player.maxY = 110;
    bot.minX = 111;
    bot.maxX = 112;
    bot.minY = 105;
    bot.maxY = 105;

    player.troops = 1500;
    bot.troops = 30;
    bot.nextDecisionTick = 99999;

    const res = engine.handleMapClick(111, 105, 0.5);
    expect(res.ok).toBe(true);

    for (let t = 0; t < 15; t++) {
      engine.stepTick();
    }

    expect(bot.alive).toBe(false);
    expect(bot.tileCount).toBe(0);
    expect(engine.phase).toBe('ENDED');
    expect(engine.winnerId).toBe(player.id);
  });

  it('launches and lands a naval invasion across water', () => {
    const engine = new GameEngine({ seed: 77, botCount: 10 });
    const g = engine.grid;
    g.terrain.fill(TerrainType.WATER);

    // Two islands separated by a 40-cell strait, plus a third island for a rival so game stays PLAYING
    for (let y = 180; y <= 200; y++) {
      for (let x = 100; x <= 120; x++) g.terrain[g.index(x, y)] = TerrainType.PLAINS;
      for (let x = 160; x <= 185; x++) g.terrain[g.index(x, y)] = TerrainType.PLAINS;
      for (let x = 400; x <= 420; x++) g.terrain[g.index(x, y)] = TerrainType.PLAINS;
    }
    g.computeDerived();

    const player = {
      id: 1,
      name: 'Test',
      isPlayer: true,
      color: { name: 'Blue', r: 50, g: 120, b: 240, hex: '#3278f0' },
      alive: true,
      troops: 1200,
      maxTroops: 4000,
      troopsPerSec: 0,
      tileCount: 0,
      encircledTileCount: 0,
      coastalCount: 0,
      peakTileCount: 0,
      totalProduced: { ground: 0, air: 0, aa: 0 },
      totalTroopsLost: 0,
      totalEnemyKilled: 0,
      capitalX: 110,
      capitalY: 190,
      gold: 0,
      goldPerSec: 0,
      civCount: 0,
      milCount: 0,
      fortCount: 0,
      radarCount: 0,
      cityCount: 0,
      aaBatteryCount: 0,
      upkeepPerSec: 0,
      unitCap: 6,
      prodPerSecTotal: 3,
      units: { tank: 0, artillery: 0, aircraft: 0, aa: 0 },
      productionQueue: [],
      autoProduce: null,
      allies: [],
      traitorUntilTick: -1,
      betrayedBy: [],
      lastAirStrikeTick: -9999,
      milCapacity: 0,
      stockCap: 0,
      sliders: { ground: 60, air: 25, aa: 15 },
      locks: { ground: false, air: false, aa: false },
      efficiency: { ground: 0.8, air: 0.8, aa: 0.8 },
      stocks: { ground: 0, air: 0, aa: 0 },
      prodPerSec: { ground: 0, air: 0, aa: 0 },
      netFlowPerSec: { ground: 0, air: 0, aa: 0 },
      useStock: { ground: true, air: true, aa: true },
      unlockedLines: { ground: true, air: true, aa: true },
      completedTechs: [],
      activeMilTech: null,
      activeCivTech: null,
      techGroundBonus: 0.4,
      techAirBonus: 0.8,
      techAAReduction: 0.75,
      techAALethalityMultiplier: 3.0,
      plainsSpeedMult: 1.0,
      attackLossMult: 1.0,
      tacticalBombing: false,
      aaConsumptionMult: 1.0,
      attackSpeedMult: 1.0,
      stockConsumptionMult: 1.0,
      globalDefenseMult: 1.0,
      civGoldMult: 1.0,
      milCapMult: 1.0,
      effClimbMult: 1.0,
      stockCapMult: 1.0,
      factoryCostMult: 1.0,
      troopCapMult: 1.0,
      radarUnlocked: false,
      intelProductionUnlocked: false,
      intelAlertUnlocked: false,
      archetype: 'industrial' as const,
      lastHitByAirTick: -999,
      combatConsumed: { ground: 0, air: 0, aa: 0 },
      sumX: 0,
      sumY: 0,
      minX: 100,
      maxX: 120,
      minY: 180,
      maxY: 200,
      labelX: 110,
      labelY: 190,
      nextDecisionTick: 0,
      lastAttackedTick: -999,
    };

    const rival = {
      id: 2,
      name: 'Rival',
      isPlayer: false,
      color: { name: 'Red', r: 220, g: 60, b: 60, hex: '#dc3c3c' },
      alive: true,
      troops: 500,
      maxTroops: 4000,
      troopsPerSec: 0,
      tileCount: 0,
      encircledTileCount: 0,
      coastalCount: 0,
      peakTileCount: 0,
      totalProduced: { ground: 0, air: 0, aa: 0 },
      totalTroopsLost: 0,
      totalEnemyKilled: 0,
      capitalX: 110,
      capitalY: 190,
      gold: 0,
      goldPerSec: 0,
      civCount: 0,
      milCount: 0,
      fortCount: 0,
      radarCount: 0,
      cityCount: 0,
      aaBatteryCount: 0,
      upkeepPerSec: 0,
      unitCap: 6,
      prodPerSecTotal: 3,
      units: { tank: 0, artillery: 0, aircraft: 0, aa: 0 },
      productionQueue: [],
      autoProduce: null,
      allies: [],
      traitorUntilTick: -1,
      betrayedBy: [],
      lastAirStrikeTick: -9999,
      milCapacity: 0,
      stockCap: 0,
      sliders: { ground: 60, air: 25, aa: 15 },
      locks: { ground: false, air: false, aa: false },
      efficiency: { ground: 0.8, air: 0.8, aa: 0.8 },
      stocks: { ground: 0, air: 0, aa: 0 },
      prodPerSec: { ground: 0, air: 0, aa: 0 },
      netFlowPerSec: { ground: 0, air: 0, aa: 0 },
      useStock: { ground: true, air: true, aa: true },
      unlockedLines: { ground: true, air: true, aa: true },
      completedTechs: [],
      activeMilTech: null,
      activeCivTech: null,
      techGroundBonus: 0.4,
      techAirBonus: 0.8,
      techAAReduction: 0.75,
      techAALethalityMultiplier: 3.0,
      plainsSpeedMult: 1.0,
      attackLossMult: 1.0,
      tacticalBombing: false,
      aaConsumptionMult: 1.0,
      attackSpeedMult: 1.0,
      stockConsumptionMult: 1.0,
      globalDefenseMult: 1.0,
      civGoldMult: 1.0,
      milCapMult: 1.0,
      effClimbMult: 1.0,
      stockCapMult: 1.0,
      factoryCostMult: 1.0,
      troopCapMult: 1.0,
      radarUnlocked: false,
      intelProductionUnlocked: false,
      intelAlertUnlocked: false,
      archetype: 'industrial' as const,
      lastHitByAirTick: -999,
      combatConsumed: { ground: 0, air: 0, aa: 0 },
      sumX: 0,
      sumY: 0,
      minX: 400,
      maxX: 420,
      minY: 180,
      maxY: 200,
      labelX: 410,
      labelY: 190,
      nextDecisionTick: 99999,
      lastAttackedTick: -999,
    };

    engine.factions = [player, rival];
    engine.factionsById = [undefined, player, rival];
    engine.playerFactionId = 1;
    engine.phase = 'PLAYING';

    for (let y = 180; y <= 200; y++) {
      for (let x = 100; x <= 120; x++) {
        g.setOwner(g.index(x, y), 1, engine.factionsById);
      }
      for (let x = 400; x <= 420; x++) {
        g.setOwner(g.index(x, y), 2, engine.factionsById);
      }
    }

    const res = engine.handleMapClick(161, 190, 0.5);
    expect(res.ok).toBe(true);
    expect(engine.combat.navalTransports.length).toBe(1);

    // Run enough ticks for ship to cross 40 cells at 28 cells/s (~1.5s = 15 ticks) + land & expand
    for (let t = 0; t < 35; t++) {
      engine.stepTick();
    }

    expect(engine.combat.navalTransports.length).toBe(0);
    expect(g.owner[g.index(161, 190)]).toBe(1);
  });
});
