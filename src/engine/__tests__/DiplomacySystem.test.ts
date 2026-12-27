import { describe, expect, it } from 'vitest';
import { DIPLOMACY, TerrainType } from '../../config/balance';
import { GameEngine } from '../GameEngine';

describe('DiplomacySystem & Alliances (v2.0)', () => {
  function setupTwoFactions() {
    const engine = new GameEngine({ seed: 42, botCount: 2 });
    const g = engine.grid;
    g.terrain.fill(TerrainType.PLAINS);
    g.computeDerived();
    engine.spawnPlayer(100, 100);

    const player = engine.factions[0];
    const bot = engine.factions[1];
    bot.nextDecisionTick = 99999;

    // Make them share a border
    g.resetOwnership();
    player.tileCount = 0;
    bot.tileCount = 0;
    for (let y = 90; y <= 110; y++) {
      for (let x = 90; x <= 100; x++) g.setOwner(g.index(x, y), player.id, engine.factionsById);
      for (let x = 101; x <= 112; x++) g.setOwner(g.index(x, y), bot.id, engine.factionsById);
    }
    player.minX = 90; player.maxX = 100; player.minY = 90; player.maxY = 110;
    bot.minX = 101; bot.maxX = 112; bot.minY = 90; bot.maxY = 110;
    player.troops = 1500;
    bot.troops = 1000;
    return { engine, player, bot };
  }

  it('links allies via proposal/accept, blocks attacks on allies, and adds +15% trade Gold bonus', () => {
    const { engine, player, bot } = setupTwoFactions();

    // Base gold/s before alliance
    engine.economy.tick([player], 0.1, 1);
    const goldRateBefore = player.goldPerSec;

    // Simulate incoming offer from bot -> player and accept it
    engine.diplomacy.pendingOffers.push({
      id: 99,
      fromId: bot.id,
      toId: player.id,
      fromName: bot.name,
      fromColorHex: bot.color.hex,
      createdTick: 1,
      expiresTick: 500,
    });
    const res = engine.respondPlayerAlliance(99, true);
    expect(res.ok).toBe(true);
    expect(player.allies).toContain(bot.id);
    expect(bot.allies).toContain(player.id);

    // Attacks against an ally MUST be blocked
    const atkRes = engine.handleMapClick(102, 100, 0.5);
    expect(atkRes.ok).toBe(false);
    expect(atkRes.reason).toBe('ALLY_BLOCKED');

    // Trade Gold bonus (+15% per ally)
    engine.economy.tick([player], 0.1, 2);
    expect(player.goldPerSec).toBeCloseTo(
      goldRateBefore * (1 + DIPLOMACY.TRADE_GOLD_BONUS_PER_ALLY),
      2
    );
  });

  it('transfers 25% troop aid to an ally and applies Traître penalty on breakAlliance', () => {
    const { engine, player, bot } = setupTwoFactions();
    player.allies.push(bot.id);
    bot.allies.push(player.id);
    player.troops = 1000;
    bot.troops = 500;
    bot.maxTroops = 4000;

    const aid = engine.sendPlayerAid(bot.id);
    expect(aid.ok).toBe(true);
    expect(player.troops).toBe(750);
    expect(bot.troops).toBe(750);

    const brk = engine.breakPlayerAlliance(bot.id);
    expect(brk.ok).toBe(true);
    expect(player.allies).not.toContain(bot.id);
    expect(bot.allies).not.toContain(player.id);
    expect(engine.diplomacy.isTraitor(player, engine.tickCount)).toBe(true);
  });
});
