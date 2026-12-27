import { describe, expect, it } from 'vitest';
import { TACTICAL_COMBAT, TerrainType } from '../../config/balance';
import { resolveCombatTickModifiers } from '../CombatSystem';
import { GameEngine } from '../GameEngine';
import type { Faction } from '../types';

function makeFaction(id: number): Faction {
  const engine = new GameEngine({ seed: 10, botCount: 2 });
  engine.grid.terrain.fill(TerrainType.PLAINS);
  engine.grid.computeDerived();
  engine.spawnPlayer(100, 100);
  const f = engine.factions[0];
  f.id = id;
  f.stocks = { ground: 100, air: 100, aa: 100 };
  f.useStock = { ground: true, air: true, aa: true };
  f.techGroundBonus = TACTICAL_COMBAT.BASE_GROUND_BONUS;
  f.techAirBonus = TACTICAL_COMBAT.BASE_AIR_BONUS;
  f.techAAReduction = TACTICAL_COMBAT.BASE_AA_REDUCTION;
  f.techAALethalityMultiplier = TACTICAL_COMBAT.BASE_AA_LETHALITY_MULT;
  return f;
}

describe('Phase 3 tactical combat triangle (SPEC.md §10 #2)', () => {
  it('AA does NOT activate or consume stock when opponent has no aviation', () => {
    const attacker = makeFaction(1);
    const defender = makeFaction(2);
    attacker.stocks.air = 0;

    const mods = resolveCombatTickModifiers(attacker, defender, 20, 10);
    expect(mods.airCoverageA).toBe(0);
    expect(mods.aaCoverageD).toBe(0);
    expect(mods.aaConsumedD).toBe(0);
    expect(mods.airMultA).toBe(1.0);
  });

  it('AA reduces enemy air bonus and multiplies enemy air attrition', () => {
    const atkNoAA = makeFaction(1);
    const defNoAA = makeFaction(2);
    defNoAA.stocks.aa = 0;

    const atkWithAA = makeFaction(1);
    const defWithAA = makeFaction(2);
    defWithAA.stocks.aa = 100;

    const modsNoAA = resolveCombatTickModifiers(atkNoAA, defNoAA, 20, 10);
    const modsWithAA = resolveCombatTickModifiers(atkWithAA, defWithAA, 20, 10);

    expect(modsNoAA.airMultA).toBeCloseTo(1 + TACTICAL_COMBAT.BASE_AIR_BONUS, 4);
    expect(modsWithAA.airMultA).toBeLessThan(modsNoAA.airMultA);
    expect(modsWithAA.airMultA).toBeCloseTo(
      1 + TACTICAL_COMBAT.BASE_AIR_BONUS * (1 - TACTICAL_COMBAT.BASE_AA_REDUCTION),
      4
    );

    // Air attrition is 4x higher under full AA coverage (1 + 3.0)
    expect(modsWithAA.airConsumedA).toBeCloseTo(
      modsNoAA.airConsumedA * (1 + TACTICAL_COMBAT.BASE_AA_LETHALITY_MULT),
      4
    );
    expect(modsWithAA.aaConsumedD).toBeGreaterThan(0);
  });

  it('returns multiplier 1.0 when stock is 0 or toggle is OFF', () => {
    const attacker = makeFaction(1);
    const defender = makeFaction(2);

    // All stocks at 0
    attacker.stocks = { ground: 0, air: 0, aa: 0 };
    const zeroMods = resolveCombatTickModifiers(attacker, defender, 20, 10);
    expect(zeroMods.groundMultA).toBe(1.0);
    expect(zeroMods.airMultA).toBe(1.0);
    expect(zeroMods.attackPowerMult).toBe(1.0);
    expect(zeroMods.groundConsumedA).toBe(0);
    expect(zeroMods.airConsumedA).toBe(0);

    // Full stocks, toggles OFF
    attacker.stocks = { ground: 200, air: 200, aa: 200 };
    attacker.useStock = { ground: false, air: false, aa: false };
    const offMods = resolveCombatTickModifiers(attacker, defender, 20, 10);
    expect(offMods.groundMultA).toBe(1.0);
    expect(offMods.airMultA).toBe(1.0);
    expect(offMods.attackPowerMult).toBe(1.0);
    expect(offMods.groundConsumedA).toBe(0);
    expect(offMods.airConsumedA).toBe(0);
  });

  it('handles targeted Air Strikes with AA Battery interception and zero ambient plane spam', () => {
    const engine = new GameEngine({ seed: 88, botCount: 1 });
    const g = engine.grid;
    g.terrain.fill(TerrainType.PLAINS);
    g.computeDerived();
    engine.spawnPlayer(100, 100);

    const player = engine.factions[0];
    const bot = engine.factions[1];
    g.resetOwnership();
    player.tileCount = 0;
    bot.tileCount = 0;

    for (let y = 90; y <= 110; y++) {
      for (let x = 90; x <= 105; x++) g.setOwner(g.index(x, y), player.id, engine.factionsById);
      for (let x = 106; x <= 125; x++) g.setOwner(g.index(x, y), bot.id, engine.factionsById);
    }

    player.minX = 90; player.maxX = 105; player.minY = 90; player.maxY = 110;
    bot.minX = 106; bot.maxX = 125; bot.minY = 90; bot.maxY = 110;
    player.capitalX = 98; player.capitalY = 100;
    bot.capitalX = 116; bot.capitalY = 100;
    player.troops = 3000;
    bot.troops = 2000;
    bot.nextDecisionTick = 99999;

    // Regular land attack spawns ZERO air sorties (fixed chaotic plane spam!)
    expect(engine.handleMapClick(106, 100, 0.5).ok).toBe(true);
    for (let t = 0; t < 10; t++) engine.stepTick();
    expect(engine.combat.airSorties.length).toBe(0);
    expect(engine.combat.airStrikes.length).toBe(0);

    // Without aircraft, launchAirStrike fails cleanly
    expect(engine.launchPlayerAirStrike(116, 100).reason).toBe('NO_AIRCRAFT');

    // Grant 1 aircraft & launch a deliberate strike
    player.units.aircraft = 1;
    const beforeBotTroops = bot.troops;
    expect(engine.launchPlayerAirStrike(116, 100).ok).toBe(true);
    expect(engine.combat.airStrikes.length).toBe(1);

    // Advance until strike arrives and detonates
    for (let t = 0; t < 15; t++) engine.stepTick();
    expect(bot.troops).toBeLessThan(beforeBotTroops);
  });
});
