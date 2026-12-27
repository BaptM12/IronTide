import { describe, expect, it } from 'vitest';
import { ECONOMY, TerrainType } from '../../config/balance';
import { GameEngine } from '../GameEngine';

describe('Phase 5 EncirclementSystem & End-Game History', () => {
  it('marks an inland disconnected pocket as encircled while keeping coastal bridgeheads supplied', () => {
    const engine = new GameEngine({ seed: 707, botCount: 2 });
    const g = engine.grid;
    g.terrain.fill(TerrainType.PLAINS);
    // Add a small sea patch on the far right so we can test coastal supply
    for (let y = 100; y <= 140; y++) {
      for (let x = 250; x <= 280; x++) {
        g.terrain[g.index(x, y)] = TerrainType.WATER;
      }
    }
    g.computeDerived();
    engine.spawnPlayer(100, 100);

    const player = engine.factions[0];
    const bot = engine.factions[1];
    g.resetOwnership();
    player.tileCount = 0;
    bot.tileCount = 0;
    player.minX = 50; player.maxX = 320; player.minY = 80; player.maxY = 160;

    // Large core touching the sea (x=230..249)
    for (let y = 100; y <= 130; y++) {
      for (let x = 220; x <= 249; x++) {
        g.setOwner(g.index(x, y), player.id, engine.factionsById);
      }
    }

    // Disconnected INLAND pocket (no sea access!) at x=60..64, y=100..104
    for (let y = 100; y <= 104; y++) {
      for (let x = 60; x <= 64; x++) {
        g.setOwner(g.index(x, y), player.id, engine.factionsById);
      }
    }

    // Disconnected COASTAL bridgehead (touches sea at x=281)
    for (let y = 110; y <= 115; y++) {
      for (let x = 281; x <= 288; x++) {
        g.setOwner(g.index(x, y), player.id, engine.factionsById);
      }
    }

    engine.encirclement.update(g, [player]);

    // Core is supplied
    expect(g.encircled[g.index(235, 115)]).toBe(0);
    // Inland pocket (5x5 = 25 tiles) is encircled!
    expect(g.encircled[g.index(62, 102)]).toBe(1);
    expect(player.encircledTileCount).toBe(25);
    // Coastal bridgehead connected by sea to coastal core is NOT encircled
    expect(g.encircled[g.index(284, 112)]).toBe(0);

    // Verify encircled tiles do NOT generate territorial gold
    const goldBefore = player.goldPerSec;
    engine.economy.tick([player], 0.1, 1, g);
    const expectedTiles = player.tileCount - player.encircledTileCount;
    expect(player.goldPerSec).toBeCloseTo(
      ECONOMY.BASE_GOLD_PER_SEC + expectedTiles * ECONOMY.GOLD_PER_TILE_PER_SEC,
      4
    );
    expect(goldBefore).toBeDefined();
  });

  it('records territory evolution samples and cumulative production for end-game charts', () => {
    const engine = new GameEngine({ seed: 808, botCount: 4 });
    engine.grid.terrain.fill(TerrainType.PLAINS);
    engine.grid.computeDerived();
    engine.spawnPlayer(150, 150);

    for (let t = 0; t < 45; t++) {
      engine.stepTick();
    }

    const snap = engine.getSnapshot();
    expect(snap.history.length).toBeGreaterThanOrEqual(2);
    expect(snap.playerStats).not.toBeNull();
    expect(snap.playerStats!.totalProduced.ground).toBeGreaterThan(0);
  });
});
