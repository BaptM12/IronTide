import { TerrainType } from '../config/balance';
import type { MapGrid } from '../engine/MapGrid';
import type { Faction } from '../engine/types';

/**
 * Packs RGBA channels into little-endian Uint32 (ABGR memory layout for Canvas ImageData).
 */
export function packRGBA(r: number, g: number, b: number, a = 255): number {
  return ((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255);
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

/**
 * Computes base terrain RGB color with bathymetry for ocean and subtle NW hillshading for land.
 */
export function computeBaseTerrainRGB(
  grid: MapGrid,
  idx: number,
  x: number,
  y: number
): [number, number, number] {
  const terrain = grid.terrain[idx];
  const elev = grid.elevation[idx];

  if (terrain === TerrainType.WATER) {
    const w = grid.width;
    const h = grid.height;
    const isShoreWater =
      (x > 0 && grid.terrain[idx - 1] !== TerrainType.WATER) ||
      (x < w - 1 && grid.terrain[idx + 1] !== TerrainType.WATER) ||
      (y > 0 && grid.terrain[idx - w] !== TerrainType.WATER) ||
      (y < h - 1 && grid.terrain[idx + w] !== TerrainType.WATER);

    // Bathymetry: deep navy ocean -> crisp OpenFront-style coastal shelf
    const t = elev / 127;
    const shelf = t * t * t;
    const shoreBoost = isShoreWater ? 26 : 0;
    const r = clampByte(10 + t * 14 + shelf * 28 + shoreBoost * 0.55);
    const g = clampByte(30 + t * 46 + shelf * 48 + shoreBoost * 0.95);
    const b = clampByte(66 + t * 70 + shelf * 36 + shoreBoost * 0.9);
    return [r, g, b];
  }

  // Hillshading from top-left (NW light)
  const w = grid.width;
  const h = grid.height;
  const eL = x > 0 ? grid.elevation[idx - 1] : elev;
  const eR = x < w - 1 ? grid.elevation[idx + 1] : elev;
  const eU = y > 0 ? grid.elevation[idx - w] : elev;
  const eD = y < h - 1 ? grid.elevation[idx + w] : elev;
  const slope = (eL - eR) * 0.65 + (eU - eD) * 0.65;
  const shade = Math.max(-34, Math.min(34, slope * 1.15));

  const landNorm = Math.max(0, (elev - 128) / 127);

  if (terrain === TerrainType.MOUNTAIN) {
    // Rocky alpine slate rising to snow peaks
    const snow = landNorm > 0.8 ? (landNorm - 0.8) * 5 : 0;
    const r = clampByte(116 + landNorm * 38 + snow * 65 + shade * 1.15);
    const g = clampByte(112 + landNorm * 36 + snow * 68 + shade * 1.15);
    const b = clampByte(108 + landNorm * 40 + snow * 74 + shade * 1.15);
    return [r, g, b];
  }

  if (terrain === TerrainType.FOREST) {
    // Rich temperate woodland green
    const r = clampByte(68 + landNorm * 14 + shade * 0.85);
    const g = clampByte(118 + landNorm * 18 + shade * 0.9);
    const b = clampByte(62 + landNorm * 10 + shade * 0.7);
    return [r, g, b];
  }

  // Plains: warm sage/steppe neutral
  const r = clampByte(160 + landNorm * 16 + shade * 0.9);
  const g = clampByte(174 + landNorm * 12 + shade * 0.9);
  const b = clampByte(126 + landNorm * 10 + shade * 0.75);
  return [r, g, b];
}

/**
 * Blends a nation color with the precomputed shaded terrain color.
 * Border pixels are darkened and saturated for crisp OpenFront-style borders.
 */
export function blendOwnedPixel(
  baseR: number,
  baseG: number,
  baseB: number,
  faction: Faction,
  isBorder: boolean,
  isPlayer: boolean
): number {
  const fr = faction.color.r;
  const fg = faction.color.g;
  const fb = faction.color.b;

  if (isBorder) {
    const darken = isPlayer ? 0.62 : 0.56;
    const r = clampByte(fr * darken + baseR * 0.08);
    const g = clampByte(fg * darken + baseG * 0.08);
    const b = clampByte(fb * darken + baseB * 0.08);
    return packRGBA(r, g, b, 255);
  }

  // Interior fill: 62% nation color + 38% terrain relief
  const r = clampByte(fr * 0.62 + baseR * 0.38);
  const g = clampByte(fg * 0.62 + baseG * 0.38);
  const b = clampByte(fb * 0.62 + baseB * 0.38);
  return packRGBA(r, g, b, 255);
}

export function formatTroops(value: number): string {
  const v = Math.floor(Math.max(0, value));
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 10_000) return `${(v / 1000).toFixed(1)}k`;
  if (v >= 1000) return `${(v / 1000).toFixed(2)}k`;
  return String(v);
}
