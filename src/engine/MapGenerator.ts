import { TerrainType } from '../config/balance';
import { MapGrid } from './MapGrid';
import { Mulberry32, Noise2D } from './prng';

/**
 * Generates an organic 600x400 map with continents, seas, straits, islands,
 * forests, and mountain ridges using domain-warped fBM noise.
 * Automatically adjusts sea level to guarantee 42%-58% playable land.
 */
export function generateMap(seed: number): MapGrid {
  const grid = new MapGrid();
  const w = grid.width;
  const h = grid.height;
  const size = grid.size;

  const rng = new Mulberry32(seed);
  const elevNoise = new Noise2D(rng.int(1, 0x7fffffff));
  const warpXNoise = new Noise2D(rng.int(1, 0x7fffffff));
  const warpYNoise = new Noise2D(rng.int(1, 0x7fffffff));
  const moistureNoise = new Noise2D(rng.int(1, 0x7fffffff));
  const ridgeNoise = new Noise2D(rng.int(1, 0x7fffffff));

  // Generate 3-5 continent anchors so maps have interesting straits and seas
  const continentCount = rng.int(3, 5);
  const anchorsX = new Float32Array(continentCount);
  const anchorsY = new Float32Array(continentCount);
  const anchorsR = new Float32Array(continentCount);
  for (let i = 0; i < continentCount; i++) {
    anchorsX[i] = rng.range(0.18, 0.82);
    anchorsY[i] = rng.range(0.2, 0.8);
    anchorsR[i] = rng.range(0.22, 0.36);
  }

  const rawHeight = new Float32Array(size);
  const hist = new Uint32Array(256);

  const aspect = w / h;
  const baseFreq = 2.65;

  for (let y = 0; y < h; y++) {
    const ny = y / h;
    // Soft edge falloff so oceans surround continents for naval play
    const dyEdge = Math.min(ny, 1 - ny);
    const edgeY = Math.min(1, dyEdge / 0.12);
    const row = y * w;

    for (let x = 0; x < w; x++) {
      const nx = x / w;
      const dxEdge = Math.min(nx, 1 - nx);
      const edgeX = Math.min(1, dxEdge / 0.09);
      const edgeFalloff = Math.min(edgeX, edgeY);
      const smoothEdge = edgeFalloff * edgeFalloff * (3 - 2 * edgeFalloff);

      // Domain warping for natural coastlines and bays
      const sx = nx * aspect * baseFreq;
      const sy = ny * baseFreq;
      const wx = (warpXNoise.fbm(sx * 0.8, sy * 0.8, 3) - 0.5) * 0.85;
      const wy = (warpYNoise.fbm(sx * 0.8 + 11.3, sy * 0.8 + 5.7, 3) - 0.5) * 0.85;

      const fbm = elevNoise.fbm(sx + wx, sy + wy, 5, 2.05, 0.5);
      const detail = elevNoise.fbm(sx * 3.1 + 21.4, sy * 3.1 - 7.1, 3, 2.0, 0.5);

      // Soft continent mask from anchors
      let mask = 0;
      for (let i = 0; i < continentCount; i++) {
        const dx = (nx - anchorsX[i]) * aspect;
        const dy = ny - anchorsY[i];
        const dist = Math.sqrt(dx * dx + dy * dy) / (anchorsR[i] * aspect * 0.72);
        const lobe = Math.max(0, 1 - dist * dist * 0.82);
        if (lobe > mask) mask = lobe;
      }

      // Blend noise with continent mask and coastal drop-off
      let heightVal = fbm * 0.62 + mask * 0.34 + detail * 0.12 - 0.1;
      heightVal *= 0.25 + 0.75 * smoothEdge;

      // Clamp to [0, 1]
      if (heightVal < 0) heightVal = 0;
      else if (heightVal > 1) heightVal = 1;

      const idx = row + x;
      rawHeight[idx] = heightVal;
      hist[Math.min(255, Math.floor(heightVal * 255))]++;
    }
  }

  // Pick a target land ratio between 45% and 56% and derive the exact sea level from histogram
  const targetLandRatio = rng.range(0.45, 0.56);
  const targetWaterCount = Math.floor(size * (1 - targetLandRatio));
  let cum = 0;
  let seaBucket = 120;
  for (let b = 0; b < 256; b++) {
    cum += hist[b];
    if (cum >= targetWaterCount) {
      seaBucket = b;
      break;
    }
  }
  const seaLevel = seaBucket / 255;

  const terrain = grid.terrain;
  const elevation = grid.elevation;
  const invWater = 1 / Math.max(0.05, seaLevel);
  const invLand = 1 / Math.max(0.05, 1 - seaLevel);

  for (let y = 0; y < h; y++) {
    const ny = y / h;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      const hv = rawHeight[idx];

      if (hv <= seaLevel) {
        terrain[idx] = TerrainType.WATER;
        // Map ocean depth to [0..127] (127 = shallow coast, 0 = deep abyss)
        elevation[idx] = Math.min(127, Math.max(0, Math.floor(hv * invWater * 127)));
        continue;
      }

      const normLand = Math.min(1, (hv - seaLevel) * invLand);
      const nx = (x / w) * aspect;
      const moist = moistureNoise.fbm(nx * 4.2 + 3.7, ny * 4.2 + 9.2, 4);
      const ridge = ridgeNoise.ridgedFbm(nx * 5.0 + 17.1, ny * 5.0 - 4.3, 4);

      const mountainScore = normLand * 0.65 + ridge * 0.55;

      let landElev = Math.floor(128 + normLand * 127);
      if (mountainScore > 0.78 && normLand > 0.24) {
        terrain[idx] = TerrainType.MOUNTAIN;
        landElev = Math.min(255, Math.max(202, Math.floor(195 + ridge * 60)));
      } else if (moist > 0.54 && normLand > 0.05 && normLand < 0.72) {
        terrain[idx] = TerrainType.FOREST;
        landElev = Math.min(210, Math.max(132, landElev));
      } else {
        terrain[idx] = TerrainType.PLAINS;
        landElev = Math.min(200, Math.max(128, landElev));
      }

      elevation[idx] = landElev;
    }
  }

  grid.computeDerived();
  return grid;
}
