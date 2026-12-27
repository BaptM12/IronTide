import { describe, expect, it } from 'vitest';
import { BuildingType, ECONOMY, TECH_MAP, TerrainType } from '../../config/balance';
import { GameEngine } from '../GameEngine';
import { computeMilitaryTechCost } from '../TechSystem';
import { Mulberry32 } from '../prng';

describe('Phase 4 Dual Tech Tree (SPEC.md §10 #3)', () => {
  it('computes military tech cost proportionally to maxTroops and sacrifices troops immediately', () => {
    const tech = TECH_MAP.mil_ground_1;
    expect(computeMilitaryTechCost(tech, 1000)).toBe(150 + 150);
    expect(computeMilitaryTechCost(tech, 10000)).toBe(150 + 1500);

    const engine = new GameEngine({ seed: 12, botCount: 2 });
    engine.grid.terrain.fill(TerrainType.PLAINS);
    engine.grid.computeDerived();
    engine.spawnPlayer(100, 100);

    const player = engine.factions[0];
    player.maxTroops = 4000;
    player.troops = 3000;

    const expectedCost = computeMilitaryTechCost(tech, player.maxTroops);
    expect(engine.startPlayerTech('mil_ground_1').ok).toBe(true);
    expect(player.troops).toBe(3000 - expectedCost);
    expect(player.activeMilTech?.techId).toBe('mil_ground_1');
  });

  it('runs 1 military and 1 civilian research simultaneously and applies bonuses on completion', () => {
    const engine = new GameEngine({ seed: 15, botCount: 2 });
    engine.grid.terrain.fill(TerrainType.PLAINS);
    engine.grid.computeDerived();
    engine.spawnPlayer(100, 100);

    const player = engine.factions[0];
    player.troops = 5000;
    player.maxTroops = 6000;
    player.gold = 1000;

    expect(engine.startPlayerTech('mil_air_1').ok).toBe(true);
    expect(engine.startPlayerTech('civ_int_1').ok).toBe(true);
    // Second military tech while busy must fail
    expect(engine.startPlayerTech('mil_ground_1').reason).toBe('TECH_BUSY');

    // Advance 25 seconds (250 ticks)
    for (let t = 0; t < 250; t++) {
      engine.stepTick();
    }

    expect(player.completedTechs).toContain('mil_air_1');
    expect(player.completedTechs).toContain('civ_int_1');
    expect(player.unlockedLines.air).toBe(true);
    expect(player.techAirBonus).toBe(0.5);
    expect(player.radarUnlocked).toBe(true);
  });

  it('enforces exclusive doctrine choice (Blitz vs Attrition)', () => {
    const engine = new GameEngine({ seed: 21, botCount: 2 });
    engine.grid.terrain.fill(TerrainType.PLAINS);
    engine.grid.computeDerived();
    engine.spawnPlayer(100, 100);

    const player = engine.factions[0];
    player.troops = 9999;
    player.maxTroops = 10000;

    expect(engine.startPlayerTech('mil_doc_blitz').ok).toBe(true);
    for (let t = 0; t < 310; t++) {
      engine.stepTick();
    }
    expect(player.completedTechs).toContain('mil_doc_blitz');
    expect(player.attackSpeedMult).toBe(1.25);
    expect(engine.startPlayerTech('mil_doc_attrition').reason).toBe('TECH_EXCLUSIVE');
  });

  it('places Fortification & Radar (gated by tech) and always destroys them on capture', () => {
    const engine = new GameEngine({ seed: 33, botCount: 2 });
    const g = engine.grid;
    g.terrain.fill(TerrainType.PLAINS);
    g.computeDerived();
    engine.spawnPlayer(100, 100);

    const player = engine.factions[0];
    const bot = engine.factions[1];
    player.gold = 2000;

    // Radar blocked until civ_int_1
    expect(engine.placePlayerBuilding(BuildingType.RADAR, 100, 100).reason).toBe('TECH_LOCKED');

    // Fort placement allowed immediately
    expect(engine.placePlayerBuilding(BuildingType.FORT, 100, 100).ok).toBe(true);
    expect(engine.economy.hasFriendlyFortNear(110, 100, player.id)).toBe(true);
    expect(engine.economy.hasFriendlyFortNear(100 + ECONOMY.FORT.defenseRadius + 5, 100, player.id)).toBe(
      false
    );

    // Unlock Radar and place it (distance 6 from Fort at 100,100)
    player.completedTechs.push('civ_int_1');
    player.radarUnlocked = true;
    expect(engine.placePlayerBuilding(BuildingType.RADAR, 106, 100).ok).toBe(true);
    expect(engine.economy.isCoveredByRadar(140, 100, player.id)).toBe(true);

    // Capture destroys Fort & Radar (0% capture chance)
    const rng = new Mulberry32(1);
    engine.economy.onTileCaptured(g, g.index(100, 100), player.id, bot.id, engine.factionsById, 5, rng);
    engine.economy.onTileCaptured(g, g.index(106, 100), player.id, bot.id, engine.factionsById, 5, rng);
    expect(player.fortCount).toBe(0);
    expect(bot.fortCount).toBe(0);
    expect(player.radarCount).toBe(0);
    expect(bot.radarCount).toBe(0);
  });

  it('adaptive AI skips military tech under attack / low troops and shifts >=35% to AA under air attack', () => {
    const engine = new GameEngine({ seed: 44, botCount: 2 });
    engine.grid.terrain.fill(TerrainType.PLAINS);
    engine.grid.computeDerived();
    engine.spawnPlayer(100, 100);

    const bot = engine.factions[1];
    bot.maxTroops = 4000;
    bot.troops = 1000; // 25% (< 45%)
    bot.lastAttackedTick = -999;

    engine.ai.evaluateTechAndSliders(bot, engine.economy, engine.tech, 100);
    expect(bot.activeMilTech).toBeNull();

    // Healthy troops + attacked recently -> still skip military tech
    bot.troops = 3000;
    bot.lastAttackedTick = 90;
    engine.ai.evaluateTechAndSliders(bot, engine.economy, engine.tech, 100);
    expect(bot.activeMilTech).toBeNull();

    // Hit by air with AA unlocked -> shift >= 35% to AA
    bot.lastAttackedTick = -999;
    bot.lastHitByAirTick = 95;
    bot.unlockedLines = { ground: true, air: true, aa: true };
    bot.sliders = { ground: 70, air: 20, aa: 10 };
    engine.ai.evaluateTechAndSliders(bot, engine.economy, engine.tech, 100);
    expect(bot.sliders.aa).toBeGreaterThanOrEqual(35);
    expect(bot.sliders.ground + bot.sliders.air + bot.sliders.aa).toBe(100);
  });
});
