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

/** Deterministic pixel micro-hash returning [-1, 1] for stylized foliage tufts */
function microHash(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return (((n ^ (n >>> 16)) >>> 0) / 4294967296) * 2 - 1;
}

/**
 * Vibrant cel-shaded Cartoon palette (Advance Wars × Polytopia × OpenFront):
 * - Crisp azure ocean with turquoise coastal shallows & white foam rim
 * - Warm cream sandy beaches lining every island & continent
 * - Bright sunlit meadow plains with 2-step cel-shading
 * - Lush rounded emerald forest canopy tufts
 * - Cel-shaded lavender-slate mountains with clean snow caps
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

    // White seafoam hugging the beach
    if (isShore1) return [214, 245, 255];
    // Bright lagoon turquoise shallows
    if (isShore2) return [96, 206, 236];

    // Stepped cel-shaded ocean bathymetry bands
    const t = elev / 127;
    if (t > 0.78) return [64, 178, 228]; // shallow azure
    if (t > 0.5) return [46, 152, 214]; // bright ocean blue
    if (t > 0.28) return [36, 128, 194]; // mid azure
    return [30, 108, 174]; // deep crisp cobalt
  }

  // Soft cream sandy beach on coastal land pixels
  const isBeach =
    grid.isCoastal[idx] === 1 &&
    terrain !== TerrainType.MOUNTAIN &&
    elev < 148;
  if (isBeach) {
    const shade = (x > 0 ? grid.elevation[idx - 1] : elev) - (x < w - 1 ? grid.elevation[idx + 1] : elev);
    const step = shade > 3 ? 10 : shade < -3 ? -10 : 0;
    return [clampByte(244 + step), clampByte(226 + step), clampByte(168 + step)];
  }

  // Simple 2-step cel-shaded NW sunlight
  const eL = x > 0 ? grid.elevation[idx - 1] : elev;
  const eR = x < w - 1 ? grid.elevation[idx + 1] : elev;
  const eU = y > 0 ? grid.elevation[idx - w] : elev;
  const eD = y < h - 1 ? grid.elevation[idx + w] : elev;
  const slope = (eL - eR) * 0.7 + (eU - eD) * 0.7;
  const cel = slope > 3.5 ? 14 : slope < -3.5 ? -14 : 0;

  const landNorm = Math.max(0, (elev - 128) / 127);

  if (terrain === TerrainType.MOUNTAIN) {
    // Crisp snow caps on peaks
    if (landNorm > 0.72) {
      return [
        clampByte(240 + cel * 0.6),
        clampByte(245 + cel * 0.6),
        clampByte(252 + cel * 0.4),
      ];
    }
    // Cel-shaded lavender-slate alpine rock
    const rock = landNorm > 0.56 ? 12 : 0;
    return [
      clampByte(142 + rock + cel),
      clampByte(146 + rock + cel),
      clampByte(176 + rock + cel * 0.9),
    ];
  }

  if (terrain === TerrainType.FOREST) {
    // Stylized rounded emerald tree canopy tufts
    const tuft = microHash(x >> 1, y >> 1);
    const isHighlight = tuft > 0.35;
    const isShadow = tuft < -0.45;
    const rOff = isHighlight ? 22 : isShadow ? -18 : 0;
    const gOff = isHighlight ? 24 : isShadow ? -18 : 0;
    const bOff = isHighlight ? 6 : isShadow ? -10 : 0;
    return [
      clampByte(72 + cel * 0.6 + rOff),
      clampByte(172 + cel * 0.6 + gOff),
      clampByte(78 + cel * 0.4 + bOff),
    ];
  }

  // Cheerful sunlit meadow plains with subtle contour stripes
  const band = elev > 168 ? 1 : 0;
  return [
    clampByte(138 + band * 16 + cel * 0.7),
    clampByte(208 + band * 12 + cel * 0.7),
    clampByte(88 + band * 8 + cel * 0.5),
  ];
}

/**
 * Bold Cartoon / Comic-ink political territory blending:
 * - borderDepth 1: crisp dark ink contour (comic border!)
 * - borderDepth 2: vivid saturated inner rim
 * - borderDepth 0: bright playful pastel wash showing cel-shaded terrain underneath
 * - encircled pockets: bright red-amber diagonal hazard stripes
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
    return packRGBA(239, 68, 68, 255);
  }

  if (borderDepth === 1) {
    // Bold comic dark ink outline tinted lightly with the nation's color
    const inkMix = isPlayer ? 0.28 : 0.22;
    return packRGBA(
      clampByte(fr * inkMix + 20),
      clampByte(fg * inkMix + 26),
      clampByte(fb * inkMix + 38),
      255
    );
  }

  if (borderDepth === 2) {
    // Bright vivid border highlight band
    const boost = isPlayer ? 1.08 : 1.0;
    return packRGBA(
      clampByte(fr * 0.88 * boost + 20),
      clampByte(fg * 0.88 * boost + 20),
      clampByte(fb * 0.88 * boost + 20),
      255
    );
  }

  // Bright playful interior wash preserving meadow/forest/mountain readability
  const alpha = isPlayer ? 0.5 : 0.46;
  const inv = 1 - alpha;
  return packRGBA(
    clampByte(fr * alpha + baseR * inv),
    clampByte(fg * alpha + baseG * inv),
    clampByte(fb * alpha + baseB * inv),
    255
  );
}

export function formatTroops(value: number): string {
  const v = Math.floor(Math.max(0, value));
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 10_000) return `${(v / 1000).toFixed(1)}k`;
  if (v >= 1000) return `${(v / 1000).toFixed(2)}k`;
  return String(v);
}
