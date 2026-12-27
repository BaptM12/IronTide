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

/** Deterministic pixel micro-hash returning [-1, 1] for foliage & rock grain */
function microHash(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return (((n ^ (n >>> 16)) >>> 0) / 4294967296) * 2 - 1;
}

/**
 * Computes rich cartographic terrain RGB:
 * - Deep ocean bathymetry with subtle isobaths & 2-tier glowing shoreline shelf
 * - Multi-sample NW 3D hillshading with warm sunlight & cool slate shadow
 * - Forest canopy micro-texture & alpine snow-capped ridges
 */
export function computeBaseTerrainRGB(
  grid: MapGrid,
  idx: number,
  x: number,
  y: number
): [number, number, number] {
  const terrain = grid.terrain[idx];
  const elev = grid.elevation[idx];
  const w = grid.width;
  const h = grid.height;

  if (terrain === TerrainType.WATER) {
    const isShore1 =
      (x > 0 && grid.terrain[idx - 1] !== TerrainType.WATER) ||
      (x < w - 1 && grid.terrain[idx + 1] !== TerrainType.WATER) ||
      (y > 0 && grid.terrain[idx - w] !== TerrainType.WATER) ||
      (y < h - 1 && grid.terrain[idx + w] !== TerrainType.WATER);

    const isShore2 =
      !isShore1 &&
      ((x > 1 && grid.terrain[idx - 2] !== TerrainType.WATER) ||
        (x < w - 2 && grid.terrain[idx + 2] !== TerrainType.WATER) ||
        (y > 1 && grid.terrain[idx - w * 2] !== TerrainType.WATER) ||
        (y < h - 2 && grid.terrain[idx + w * 2] !== TerrainType.WATER) ||
        (x > 0 && y > 0 && grid.terrain[idx - w - 1] !== TerrainType.WATER) ||
        (x < w - 1 && y > 0 && grid.terrain[idx - w + 1] !== TerrainType.WATER) ||
        (x > 0 && y < h - 1 && grid.terrain[idx + w - 1] !== TerrainType.WATER) ||
        (x < w - 1 && y < h - 1 && grid.terrain[idx + w + 1] !== TerrainType.WATER));

    const t = elev / 127;
    const shelf = t * t * t;
    const isobath = elev < 118 && elev > 18 && elev % 22 === 0 ? 5.5 : 0;
    const grain = microHash(x, y) * 2.2;

    const shoreBoost = isShore1 ? 36 : isShore2 ? 15 : 0;
    const r = clampByte(7 + t * 15 + shelf * 30 + shoreBoost * 0.58 + isobath + grain);
    const g = clampByte(26 + t * 50 + shelf * 52 + shoreBoost * 0.98 + isobath * 1.3 + grain);
    const b = clampByte(58 + t * 76 + shelf * 40 + shoreBoost * 0.88 + isobath * 1.4 + grain);
    return [r, g, b];
  }

  // Multi-sample NW hillshading for richer 3D relief
  const eL = x > 0 ? grid.elevation[idx - 1] : elev;
  const eR = x < w - 1 ? grid.elevation[idx + 1] : elev;
  const eU = y > 0 ? grid.elevation[idx - w] : elev;
  const eD = y < h - 1 ? grid.elevation[idx + w] : elev;
  const eL2 = x > 1 ? grid.elevation[idx - 2] : eL;
  const eR2 = x < w - 2 ? grid.elevation[idx + 2] : eR;
  const eU2 = y > 1 ? grid.elevation[idx - w * 2] : eU;
  const eD2 = y < h - 2 ? grid.elevation[idx + w * 2] : eD;

  const slope = (eL - eR) * 0.55 + (eU - eD) * 0.55 + (eL2 - eR2) * 0.28 + (eU2 - eD2) * 0.28;
  const shade = Math.max(-44, Math.min(44, slope * 1.35));
  const sunWarm = shade > 0 ? shade * 0.16 : 0;
  const coolShadow = shade < 0 ? -shade * 0.14 : 0;

  const landNorm = Math.max(0, (elev - 128) / 127);
  const grain = microHash(x, y);

  if (terrain === TerrainType.MOUNTAIN) {
    // High-contrast alpine granite rising into crisp snow ridges
    const snow = landNorm > 0.72 ? Math.min(1, (landNorm - 0.72) * 4.2) : 0;
    const rockNoise = grain * (8 - snow * 4);
    const r = clampByte(112 + landNorm * 38 + snow * 88 + shade * 1.25 + sunWarm + rockNoise);
    const g = clampByte(109 + landNorm * 36 + snow * 90 + shade * 1.25 + sunWarm * 0.7 + rockNoise);
    const b = clampByte(108 + landNorm * 42 + snow * 96 + shade * 1.2 + coolShadow + rockNoise);
    return [r, g, b];
  }

  if (terrain === TerrainType.FOREST) {
    // Organic forest canopy clumps
    const clump = microHash(x >> 1, y >> 1) * 9 + grain * 5;
    const r = clampByte(58 + landNorm * 14 + shade * 0.9 + sunWarm + clump * 0.55);
    const g = clampByte(114 + landNorm * 16 + shade * 0.95 + clump);
    const b = clampByte(56 + landNorm * 10 + shade * 0.75 + coolShadow + clump * 0.45);
    return [r, g, b];
  }

  // Plains: crisp olive/sage steppe with subtle elevation contour rings
  const contour = elev > 134 && elev < 194 && elev % 16 === 0 ? -6 : 0;
  const r = clampByte(158 + landNorm * 18 + shade * 0.92 + sunWarm + grain * 3.5 + contour);
  const g = clampByte(174 + landNorm * 12 + shade * 0.92 + sunWarm * 0.6 + grain * 3.5 + contour);
  const b = clampByte(120 + landNorm * 10 + shade * 0.78 + coolShadow + grain * 2.5 + contour);
  return [r, g, b];
}

/**
 * HOI4 × OpenFront double-layer political territory blend:
 * - borderDepth 1: crisp darkened outer contour
 * - borderDepth 2: saturated luminous inner rim
 * - borderDepth 0: translucent interior wash that preserves 3D relief underneath
 * - encircled pockets: diagonal amber-crimson supply-cut hatching
 */
export function blendOwnedPixel(
  baseR: number,
  baseG: number,
  baseB: number,
  faction: Faction,
  borderDepth: 0 | 1 | 2,
  isPlayer: boolean,
  isEncircled = false,
  x = 0,
  y = 0
): number {
  const fr = faction.color.r;
  const fg = faction.color.g;
  const fb = faction.color.b;

  if (isEncircled && ((x + y) & 3) === 0) {
    return packRGBA(
      clampByte(fr * 0.35 + 170),
      clampByte(fg * 0.25 + 42),
      clampByte(fb * 0.25 + 32),
      255
    );
  }

  if (borderDepth === 1) {
    const darken = isPlayer ? 0.52 : 0.44;
    const r = clampByte(fr * darken + baseR * 0.08);
    const g = clampByte(fg * darken + baseG * 0.08);
    const b = clampByte(fb * darken + baseB * 0.08);
    return packRGBA(r, g, b, 255);
  }

  if (borderDepth === 2) {
    const boost = isPlayer ? 1.12 : 1.05;
    const r = clampByte(fr * 0.8 * boost + baseR * 0.18);
    const g = clampByte(fg * 0.8 * boost + baseG * 0.18);
    const b = clampByte(fb * 0.8 * boost + baseB * 0.18);
    return packRGBA(r, g, b, 255);
  }

  // Translucent interior wash showing full topography beneath
  const alpha = isPlayer ? 0.48 : 0.44;
  const inv = 1 - alpha;
  const r = clampByte(fr * alpha + baseR * inv);
  const g = clampByte(fg * alpha + baseG * inv);
  const b = clampByte(fb * alpha + baseB * inv);
  return packRGBA(r, g, b, 255);
}

export function formatTroops(value: number): string {
  const v = Math.floor(Math.max(0, value));
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 10_000) return `${(v / 1000).toFixed(1)}k`;
  if (v >= 1000) return `${(v / 1000).toFixed(2)}k`;
  return String(v);
}
