import { TerrainType, type MapPresetId } from '../config/balance';
import { MapGrid } from './MapGrid';
import { Mulberry32, Noise2D } from './prng';

/**
 * Generates an organic 600x400 map for any of the 5 IronTide strategic presets.
 * Deterministic for identical (seed, preset) inputs.
 */
export function generateMap(seed: number, preset: MapPresetId = 'continents'): MapGrid {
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

  // Continent anchors used for 'continents' preset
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
  const baseFreq = preset === 'archipelago' ? 4.4 : preset === 'pangaea' ? 2.1 : 2.65;

  for (let y = 0; y < h; y++) {
    const ny = y / h;
    const dyEdge = Math.min(ny, 1 - ny);
    const edgeY = Math.min(1, dyEdge / (preset === 'inland_sea' ? 0.08 : 0.12));
    const row = y * w;

    for (let x = 0; x < w; x++) {
      const nx = x / w;
      const dxEdge = Math.min(nx, 1 - nx);
      const edgeX = Math.min(1, dxEdge / (preset === 'inland_sea' ? 0.07 : 0.09));
      const edgeFalloff = Math.min(edgeX, edgeY);
      const smoothEdge = edgeFalloff * edgeFalloff * (3 - 2 * edgeFalloff);

      const sx = nx * aspect * baseFreq;
      const sy = ny * baseFreq;
      const wx = (warpXNoise.fbm(sx * 0.8, sy * 0.8, 3) - 0.5) * 0.85;
      const wy = (warpYNoise.fbm(sx * 0.8 + 11.3, sy * 0.8 + 5.7, 3) - 0.5) * 0.85;

      const fbm = elevNoise.fbm(sx + wx, sy + wy, 5, 2.05, 0.5);
      const detail = elevNoise.fbm(sx * 3.1 + 21.4, sy * 3.1 - 7.1, 3, 2.0, 0.5);

      let heightVal = 0;

      if (preset === 'pangaea') {
        const dx = (nx - 0.5) * 1.15;
        const dy = (ny - 0.5) * 1.35;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const mask = Math.max(0, 1 - dist * dist * 1.7);
        heightVal = fbm * 0.52 + mask * 0.44 + detail * 0.1 - 0.08;
      } else if (preset === 'archipelago') {
        const islandBias = elevNoise.fbm(sx * 1.65 - 4.2, sy * 1.65 + 7.9, 3);
        heightVal = fbm * 0.56 + islandBias * 0.34 + detail * 0.16 - 0.08;
      } else if (preset === 'twin_worlds') {
        const dWest = Math.hypot((nx - 0.27) * 1.55, (ny - 0.5) * 1.25);
        const dEast = Math.hypot((nx - 0.73) * 1.55, (ny - 0.5) * 1.25);
        const westMask = Math.max(0, 1 - dWest * dWest * 1.65);
        const eastMask = Math.max(0, 1 - dEast * dEast * 1.65);
        const mask = Math.max(westMask, eastMask);
        // Carve a navigable north-south central strait with gentle noise wobble
        const channelCenter = 0.5 + (warpXNoise.sample(ny * 3.2, 1.5) * 0.045);
        const channelDist = Math.abs(nx - channelCenter);
        const channelCarve = channelDist < 0.075 ? Math.pow(1 - channelDist / 0.075, 2) * 0.48 : 0;
        heightVal = fbm * 0.48 + mask * 0.46 + detail * 0.1 - 0.08 - channelCarve;
      } else if (preset === 'inland_sea') {
        const dx = (nx - 0.5) * 1.1;
        const dy = (ny - 0.5) * 1.28;
        const dist = Math.sqrt(dx * dx + dy * dy);
        // Ring-shaped landmass surrounding an open central sea
        const ring = Math.exp(-Math.pow((dist - 0.36) / 0.155, 2));
        const innerSeaCarve = dist < 0.22 ? Math.pow(1 - dist / 0.22, 1.7) * 0.52 : 0;
        heightVal = fbm * 0.46 + ring * 0.48 + detail * 0.1 - 0.08 - innerSeaCarve;
      } else {
        // 'continents'
        let mask = 0;
        for (let i = 0; i < continentCount; i++) {
          const dx = (nx - anchorsX[i]) * aspect;
          const dy = ny - anchorsY[i];
          const dist = Math.sqrt(dx * dx + dy * dy) / (anchorsR[i] * aspect * 0.72);
          const lobe = Math.max(0, 1 - dist * dist * 0.82);
          if (lobe > mask) mask = lobe;
        }
        heightVal = fbm * 0.62 + mask * 0.34 + detail * 0.12 - 0.1;
      }

      heightVal *= 0.24 + 0.76 * smoothEdge;

      if (heightVal < 0) heightVal = 0;
      else if (heightVal > 1) heightVal = 1;

      const idx = row + x;
      rawHeight[idx] = heightVal;
      hist[Math.min(255, Math.floor(heightVal * 255))]++;
    }
  }

  // Target land ratio tuned per preset
  let targetLandRatio: number;
  if (preset === 'pangaea') targetLandRatio = rng.range(0.56, 0.62);
  else if (preset === 'archipelago') targetLandRatio = rng.range(0.36, 0.44);
  else if (preset === 'twin_worlds') targetLandRatio = rng.range(0.46, 0.54);
  else if (preset === 'inland_sea') targetLandRatio = rng.range(0.44, 0.52);
  else targetLandRatio = rng.range(0.45, 0.56);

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
  const mountainThreshold = preset === 'pangaea' ? 0.74 : 0.78;

  for (let y = 0; y < h; y++) {
    const ny = y / h;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      const hv = rawHeight[idx];

      if (hv <= seaLevel) {
        terrain[idx] = TerrainType.WATER;
        elevation[idx] = Math.min(127, Math.max(0, Math.floor(hv * invWater * 127)));
        continue;
      }

      const normLand = Math.min(1, (hv - seaLevel) * invLand);
      const nx = (x / w) * aspect;
      const moist = moistureNoise.fbm(nx * 4.2 + 3.7, ny * 4.2 + 9.2, 4);
      const ridge = ridgeNoise.ridgedFbm(nx * 5.0 + 17.1, ny * 5.0 - 4.3, 4);

      const mountainScore = normLand * 0.65 + ridge * 0.55;

      let landElev = Math.floor(128 + normLand * 127);
      if (mountainScore > mountainThreshold && normLand > 0.24) {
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
