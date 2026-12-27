import { describe, expect, it } from 'vitest';
import { MAP_HEIGHT, MAP_PRESETS, MAP_WIDTH, TerrainType } from '../../config/balance';
import { generateMap } from '../MapGenerator';

describe('MapGenerator', () => {
  it('generates exact 600x400 grid deterministically by seed', () => {
    const a = generateMap(4242, 'continents');
    const b = generateMap(4242, 'continents');

    expect(a.width).toBe(MAP_WIDTH);
    expect(a.height).toBe(MAP_HEIGHT);
    expect(a.terrain.length).toBe(MAP_WIDTH * MAP_HEIGHT);
    expect(a.totalLandTiles).toBe(b.totalLandTiles);
    expect(a.terrain).toEqual(b.terrain);
    expect(a.elevation).toEqual(b.elevation);
  });

  it('generates all 5 map presets with playable land ratios', () => {
    for (const preset of MAP_PRESETS) {
      const grid = generateMap(2026, preset.id);
      const landShare = grid.totalLandTiles / grid.size;
      expect(landShare).toBeGreaterThan(0.3);
      expect(landShare).toBeLessThan(0.7);
    }
  });

  it('produces all terrain types with balanced land share', () => {
    const grid = generateMap(1337);
    const counts = {
      [TerrainType.WATER]: 0,
      [TerrainType.PLAINS]: 0,
      [TerrainType.FOREST]: 0,
      [TerrainType.MOUNTAIN]: 0,
    };

    for (let i = 0; i < grid.size; i++) {
      counts[grid.terrain[i] as keyof typeof counts]++;
    }

    const landShare = grid.totalLandTiles / grid.size;
    expect(landShare).toBeGreaterThan(0.35);
    expect(landShare).toBeLessThan(0.65);

    expect(counts[TerrainType.WATER]).toBeGreaterThan(0);
    expect(counts[TerrainType.PLAINS]).toBeGreaterThan(0);
    expect(counts[TerrainType.FOREST]).toBeGreaterThan(0);
    expect(counts[TerrainType.MOUNTAIN]).toBeGreaterThan(0);
  });

  it('marks coastal tiles accurately (land with at least one orthogonal water neighbor)', () => {
    const grid = generateMap(99);
    let coastalTotal = 0;

    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) {
        const idx = grid.index(x, y);
        const flagged = grid.isCoastal[idx] === 1;
        if (!flagged) continue;
        coastalTotal++;

        expect(grid.terrain[idx]).not.toBe(TerrainType.WATER);
        const hasWater =
          (x > 0 && grid.terrain[idx - 1] === TerrainType.WATER) ||
          (x < grid.width - 1 && grid.terrain[idx + 1] === TerrainType.WATER) ||
          (y > 0 && grid.terrain[idx - grid.width] === TerrainType.WATER) ||
          (y < grid.height - 1 && grid.terrain[idx + grid.width] === TerrainType.WATER);
        expect(hasWater).toBe(true);
      }
    }

    expect(coastalTotal).toBeGreaterThan(100);
  });
});
