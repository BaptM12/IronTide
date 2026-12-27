export const MAP_WIDTH = 600;
export const MAP_HEIGHT = 400;
export const TOTAL_CELLS = MAP_WIDTH * MAP_HEIGHT;

export const COARSE_SCALE = 10;
export const COARSE_WIDTH = Math.floor(MAP_WIDTH / COARSE_SCALE);
export const COARSE_HEIGHT = Math.floor(MAP_HEIGHT / COARSE_SCALE);

export const TICK_RATE = 10;
export const TICK_MS = 1000 / TICK_RATE;

export type MapPresetId =
  | 'continents'
  | 'pangaea'
  | 'archipelago'
  | 'twin_worlds'
  | 'inland_sea';

export interface MapPresetMeta {
  readonly id: MapPresetId;
  readonly label: string;
  readonly subtitle: string;
  readonly badge: string;
}

export const MAP_PRESETS: readonly MapPresetMeta[] = [
  {
    id: 'continents',
    label: 'Continents',
    subtitle: '3 à 5 masses équilibrées et détroits stratégiques',
    badge: 'Équilibré',
  },
  {
    id: 'pangaea',
    label: 'Pangée',
    subtitle: 'Supercontinent massif idéal pour la guerre blindée',
    badge: 'Terrestre',
  },
  {
    id: 'archipelago',
    label: 'Archipel',
    subtitle: 'Nombreuses îles et mers ouvertes pour les débarquements',
    badge: 'Naval',
  },
  {
    id: 'twin_worlds',
    label: 'Deux Mondes',
    subtitle: 'Deux blocs rivaux séparés par un chenal océanique',
    badge: 'Duel',
  },
  {
    id: 'inland_sea',
    label: 'Mer Intérieure',
    subtitle: 'Anneau continental autour d’une mer centrale contestée',
    badge: 'Tactique',
  },
];

export const TerrainType = {
  WATER: 0,
  PLAINS: 1,
  FOREST: 2,
  MOUNTAIN: 3,
} as const;

export type TerrainId = (typeof TerrainType)[keyof typeof TerrainType];

export interface TerrainStats {
  readonly defenseMult: number;
  readonly speedMult: number;
  readonly label: string;
}

export const TERRAIN_STATS: Record<TerrainId, TerrainStats> = {
  [TerrainType.WATER]: {
    defenseMult: Infinity,
    speedMult: 0,
    label: 'Eau',
  },
  [TerrainType.PLAINS]: {
    defenseMult: 1.0,
    speedMult: 1.0,
    label: 'Plaine',
  },
  [TerrainType.FOREST]: {
    defenseMult: 1.2,
    speedMult: 0.85,
    label: 'Forêt',
  },
  [TerrainType.MOUNTAIN]: {
    defenseMult: 1.5,
    speedMult: 0.5,
    label: 'Montagne',
  },
};

export const TROOPS = {
  BASE_CAP: 2000,
  TROOPS_PER_TILE: 8,
  STARTING_TROOPS: 900,
  SPAWN_RADIUS: 6,
  BASE_REGEN_PER_SEC: 25,
  REGEN_PEAK_RATE_PER_SEC: 0.045,
  MIN_REGEN_RATIO: 0.04,
  /** Normalization factor for r^0.9 * (1 - r)^1.1 peaked at r = 0.45 */
  LOGISTIC_PEAK_NORM: 0.45 ** 0.9 * 0.55 ** 1.1,
} as const;

export const BuildingType = {
  NONE: 0,
  CIV_FACTORY: 1,
  MIL_FACTORY: 2,
  FORT: 3,
  RADAR: 4,
  CITY: 5,
  AA_BATTERY: 6,
} as const;

export type BuildingTypeId = (typeof BuildingType)[keyof typeof BuildingType];

export type UnitTypeId = 'tank' | 'artillery' | 'aircraft' | 'aa';

export interface UnitDefinition {
  readonly id: UnitTypeId;
  readonly name: string;
  readonly shortName: string;
  readonly description: string;
  readonly prodCost: number;
  readonly goldCost: number;
  readonly upkeepPerSec: number;
  readonly techRequired: TechId | null;
  readonly colorHex: string;
}

export const UNIT_DEFS: Record<UnitTypeId, UnitDefinition> = {
  tank: {
    id: 'tank',
    name: 'Char d’assaut',
    shortName: 'Char',
    description: '+45 % puissance d’attaque',
    prodCost: 40,
    goldCost: 35,
    upkeepPerSec: 0.18,
    techRequired: null,
    colorHex: '#f59e0b',
  },
  artillery: {
    id: 'artillery',
    name: 'Artillerie',
    shortName: 'Art.',
    description: '+35 % défense, réduit les Forts',
    prodCost: 50,
    goldCost: 45,
    upkeepPerSec: 0.2,
    techRequired: null,
    colorHex: '#fb923c',
  },
  aircraft: {
    id: 'aircraft',
    name: 'Escadrille',
    shortName: 'Avion',
    description: 'Frappes aériennes ciblées [A]',
    prodCost: 65,
    goldCost: 60,
    upkeepPerSec: 0.35,
    techRequired: 'mil_air_1',
    colorHex: '#38bdf8',
  },
  aa: {
    id: 'aa',
    name: 'AA Mobile',
    shortName: 'AA',
    description: 'Intercepte et abat les raids',
    prodCost: 45,
    goldCost: 40,
    upkeepPerSec: 0.22,
    techRequired: 'mil_aa_1',
    colorHex: '#22c55e',
  },
};

export const UNIT_LIST: readonly UnitDefinition[] = [
  UNIT_DEFS.tank,
  UNIT_DEFS.artillery,
  UNIT_DEFS.aircraft,
  UNIT_DEFS.aa,
];

export const ECONOMY = {
  STARTING_GOLD: 120,
  BASE_GOLD_PER_SEC: 0.9,
  GOLD_PER_TILE_PER_SEC: 0.005,
  BASE_PROD_PER_SEC: 3,
  BASE_UNIT_CAP: 6,
  MAX_QUEUE_LENGTH: 5,
  CITY: {
    baseCost: 220,
    costScaling: 0.25,
    maxTroopsBonus: 2500,
    goldPerSec: 2.0,
    captureChance: 0.7,
    label: 'Ville',
  },
  CIV_FACTORY: {
    baseCost: 180,
    costScaling: 0.22,
    goldPerSec: 4.5,
    captureChance: 0.5,
    label: 'Usine Civile',
  },
  MIL_FACTORY: {
    baseCost: 220,
    costScaling: 0.2,
    prodPerSec: 8,
    unitCapBonus: 4,
    capacityBonus: 10,
    stockCapBonus: 150,
    captureChance: 0.5,
    label: 'Usine Militaire',
  },
  FORT: {
    baseCost: 150,
    costScaling: 0.14,
    defenseRadius: 16,
    defenseMult: 1.5,
    captureChance: 0,
    label: 'Fortification',
  },
  RADAR: {
    baseCost: 190,
    costScaling: 0.15,
    revealRadius: 90,
    captureChance: 0,
    label: 'Radar',
  },
  AA_BATTERY: {
    baseCost: 160,
    costScaling: 0.15,
    radius: 34,
    airDamageReduction: 0.72,
    shootdownChance: 0.45,
    captureChance: 0,
    label: 'Batterie AA',
  },
  BASE_MIL_CAPACITY: 4,
  BASE_STOCK_CAP: 120,
  PROD_PER_CAPACITY_PER_SEC: 0.5,
  EFFICIENCY: {
    MIN: 0.5,
    MAX: 1.0,
    START: 0.8,
    /** +1% every 2 seconds */
    CLIMB_PER_SEC: 0.005,
  },
  MIN_BUILDING_SPACING: 6,
  DEFAULT_SLIDERS: {
    ground: 100,
    air: 0,
    aa: 0,
  },
  EFFECT_DURATION_TICKS: 16,
} as const;

export const AIR_STRIKE = {
  COOLDOWN_SEC: 12,
  SPEED_CELLS_PER_SEC: 68,
  BASE_TROOP_DAMAGE_MIN: 190,
  BASE_TROOP_DAMAGE_RATIO: 0.09,
  ADVANCED_DAMAGE_MULT: 1.35,
  FACTORY_DESTROY_CHANCE: 0.35,
  MOBILE_AA_REDUCTION: 0.6,
  MOBILE_AA_SHOOTDOWN_BONUS: 0.25,
  MAX_REDUCTION: 0.82,
  EXPLOSION_TTL_TICKS: 10,
} as const;

export const DIPLOMACY = {
  MAX_ALLIES: 3,
  TRADE_GOLD_BONUS_PER_ALLY: 0.15,
  BETRAYAL_DURATION_SEC: 18,
  BETRAYAL_DEFENSE_PENALTY: 0.8,
  OFFER_EXPIRE_SEC: 25,
  AID_RATIO: 0.25,
  AI_OFFER_INTERVAL_TICKS: 180,
} as const;

export const TACTICAL_COMBAT = {
  GROUND_CONSUMPTION_RATE: 0.22,
  AIR_ENGAGEMENT_PER_TILE: 0.35,
  AA_ENGAGEMENT_PER_TILE: 0.35,
  BASE_GROUND_BONUS: 0.4,
  BASE_AIR_BONUS: 0.5,
  BASE_AA_REDUCTION: 0.6,
  BASE_AA_LETHALITY_MULT: 2.0,
  MIN_ENGAGED_EPS: 0.001,
  AIR_SORTIE_TTL_TICKS: 14,
  AA_FLAK_TTL_TICKS: 8,
  BOMBING_RADIUS: 22,
  BOMBING_CHANCE: 0.22,
} as const;

export type TechCategory = 'military' | 'civilian';

export type TechBranch =
  | 'ground'
  | 'air'
  | 'aa'
  | 'doctrine'
  | 'industry'
  | 'logistics'
  | 'intel';

export type TechId =
  | 'mil_ground_1'
  | 'mil_ground_2'
  | 'mil_ground_3'
  | 'mil_air_1'
  | 'mil_air_2'
  | 'mil_air_3'
  | 'mil_aa_1'
  | 'mil_aa_2'
  | 'mil_aa_3'
  | 'mil_doc_blitz'
  | 'mil_doc_attrition'
  | 'civ_ind_1'
  | 'civ_ind_2'
  | 'civ_ind_3'
  | 'civ_log_1'
  | 'civ_log_2'
  | 'civ_log_3'
  | 'civ_int_1'
  | 'civ_int_2'
  | 'civ_int_3';

export interface TechDefinition {
  readonly id: TechId;
  readonly category: TechCategory;
  readonly branch: TechBranch;
  readonly tier: 1 | 2 | 3;
  readonly name: string;
  readonly description: string;
  readonly durationSec: number;
  readonly prereq: TechId | null;
  readonly exclusiveWith?: TechId;
  /** Military techs: baseTroopCost + maxTroops * percentageCost */
  readonly baseTroopCost?: number;
  readonly percentageCost?: number;
  /** Civilian techs: fixed Gold cost */
  readonly goldCost?: number;
}

export const TECH_TREE: readonly TechDefinition[] = [
  // --- MILITARY (paid in sacrificed active troops) ---
  {
    id: 'mil_ground_1',
    category: 'military',
    branch: 'ground',
    tier: 1,
    name: 'Équipement I',
    description: '+15 % bonus matériel terrestre',
    durationSec: 22,
    prereq: null,
    baseTroopCost: 150,
    percentageCost: 0.15,
  },
  {
    id: 'mil_ground_2',
    category: 'military',
    branch: 'ground',
    tier: 2,
    name: 'Blindés',
    description: '+20 % vitesse de percée en plaine',
    durationSec: 30,
    prereq: 'mil_ground_1',
    baseTroopCost: 250,
    percentageCost: 0.22,
  },
  {
    id: 'mil_ground_3',
    category: 'military',
    branch: 'ground',
    tier: 3,
    name: 'Chocs lourds',
    description: '-30 % de pertes en attaque',
    durationSec: 40,
    prereq: 'mil_ground_2',
    baseTroopCost: 350,
    percentageCost: 0.28,
  },
  {
    id: 'mil_air_1',
    category: 'military',
    branch: 'air',
    tier: 1,
    name: 'Chasseurs',
    description: 'Débloque les Escadrilles (frappes ciblées)',
    durationSec: 22,
    prereq: null,
    baseTroopCost: 150,
    percentageCost: 0.15,
  },
  {
    id: 'mil_air_2',
    category: 'military',
    branch: 'air',
    tier: 2,
    name: 'Appui au sol',
    description: '+35 % dégâts des frappes aériennes',
    durationSec: 32,
    prereq: 'mil_air_1',
    baseTroopCost: 250,
    percentageCost: 0.22,
  },
  {
    id: 'mil_air_3',
    category: 'military',
    branch: 'air',
    tier: 3,
    name: 'Bombardement',
    description: 'Les raids peuvent détruire des usines',
    durationSec: 42,
    prereq: 'mil_air_2',
    baseTroopCost: 350,
    percentageCost: 0.28,
  },
  {
    id: 'mil_aa_1',
    category: 'military',
    branch: 'aa',
    tier: 1,
    name: 'Batteries Flak',
    description: 'Débloque Batterie AA & AA Mobile',
    durationSec: 22,
    prereq: null,
    baseTroopCost: 150,
    percentageCost: 0.15,
  },
  {
    id: 'mil_aa_2',
    category: 'military',
    branch: 'aa',
    tier: 2,
    name: 'AA Mobile',
    description: '-80 % air adverse, attrition ×3.5',
    durationSec: 32,
    prereq: 'mil_aa_1',
    baseTroopCost: 250,
    percentageCost: 0.22,
  },
  {
    id: 'mil_aa_3',
    category: 'military',
    branch: 'aa',
    tier: 3,
    name: 'Missiles SAM',
    description: 'Conso AA -30 %, attrition ×4.5',
    durationSec: 42,
    prereq: 'mil_aa_2',
    baseTroopCost: 350,
    percentageCost: 0.28,
  },
  {
    id: 'mil_doc_blitz',
    category: 'military',
    branch: 'doctrine',
    tier: 2,
    name: 'Guerre Éclair',
    description: '+25 % vitesse attaque, +15 % conso',
    durationSec: 30,
    prereq: null,
    exclusiveWith: 'mil_doc_attrition',
    baseTroopCost: 250,
    percentageCost: 0.2,
  },
  {
    id: 'mil_doc_attrition',
    category: 'military',
    branch: 'doctrine',
    tier: 2,
    name: 'Guerre d’Usure',
    description: '-25 % conso stocks, +15 % défense',
    durationSec: 30,
    prereq: null,
    exclusiveWith: 'mil_doc_blitz',
    baseTroopCost: 250,
    percentageCost: 0.2,
  },

  // --- CIVILIAN (paid in Gold) ---
  {
    id: 'civ_ind_1',
    category: 'civilian',
    branch: 'industry',
    tier: 1,
    name: 'Standardisation',
    description: '+20 % revenu des Usines Civiles',
    durationSec: 20,
    prereq: null,
    goldCost: 180,
  },
  {
    id: 'civ_ind_2',
    category: 'civilian',
    branch: 'industry',
    tier: 2,
    name: 'Chaînes de montage',
    description: '+25 % capacité des Usines Militaires',
    durationSec: 30,
    prereq: 'civ_ind_1',
    goldCost: 340,
  },
  {
    id: 'civ_ind_3',
    category: 'civilian',
    branch: 'industry',
    tier: 3,
    name: 'Reconversion rapide',
    description: 'Efficacité remonte 2× plus vite',
    durationSec: 40,
    prereq: 'civ_ind_2',
    goldCost: 560,
  },
  {
    id: 'civ_log_1',
    category: 'civilian',
    branch: 'logistics',
    tier: 1,
    name: 'Dépôts avancés',
    description: '+50 % plafond de stockage',
    durationSec: 20,
    prereq: null,
    goldCost: 180,
  },
  {
    id: 'civ_log_2',
    category: 'civilian',
    branch: 'logistics',
    tier: 2,
    name: 'Réseaux transport',
    description: '-15 % coût de construction des usines',
    durationSec: 30,
    prereq: 'civ_log_1',
    goldCost: 340,
  },
  {
    id: 'civ_log_3',
    category: 'civilian',
    branch: 'logistics',
    tier: 3,
    name: 'Économie de guerre',
    description: '+20 % plafond de troupes global',
    durationSec: 40,
    prereq: 'civ_log_2',
    goldCost: 560,
  },
  {
    id: 'civ_int_1',
    category: 'civilian',
    branch: 'intel',
    tier: 1,
    name: 'Tours Radar',
    description: 'Débloque le bâtiment Radar',
    durationSec: 20,
    prereq: null,
    goldCost: 180,
  },
  {
    id: 'civ_int_2',
    category: 'civilian',
    branch: 'intel',
    tier: 2,
    name: 'Espionnage indus.',
    description: 'Affiche la prod majoritaire ennemie',
    durationSec: 30,
    prereq: 'civ_int_1',
    goldCost: 340,
  },
  {
    id: 'civ_int_3',
    category: 'civilian',
    branch: 'intel',
    tier: 3,
    name: 'Système d’alerte',
    description: 'Alerte si un voisin masse des forces',
    durationSec: 40,
    prereq: 'civ_int_2',
    goldCost: 560,
  },
];

export const TECH_MAP: Record<TechId, TechDefinition> = Object.fromEntries(
  TECH_TREE.map((t) => [t.id, t])
) as Record<TechId, TechDefinition>;

export type AIArchetype = 'industrial' | 'land_blitz' | 'sky_lord' | 'fortress';

export const AI_ARCHETYPES: readonly AIArchetype[] = [
  'industrial',
  'land_blitz',
  'sky_lord',
  'fortress',
];

export const HISTORY = {
  SAMPLE_INTERVAL_TICKS: 20,
  MAX_POINTS: 180,
} as const;

export const COMBAT = {
  NEUTRAL_CAPTURE_COST: 3.2,
  BASE_ENEMY_TILE_COST: 2.0,
  ENEMY_DENSITY_SCALE: 1.6,
  MIN_DEFENDER_PER_TILE: 1.5,
  MAX_DEFENDER_PER_TILE: 25,
  DEFENDER_LOSS_RATIO: 0.9,
  ENCIRCLED_DEFENSE_MULT: 0.5,
  ENCIRCLEMENT_CHECK_INTERVAL_TICKS: 20,
  MAX_WORK_PER_TICK_NEUTRAL: 110,
  MAX_WORK_PER_TICK_ENEMY: 55,
  MIN_ATTACK_TROOPS: 25,
  ATTACK_RATIO_MIN: 0.1,
  ATTACK_RATIO_MAX: 0.8,
  ATTACK_RATIO_DEFAULT: 0.35,
  CANCEL_REFUND_RATIO: 0.5,
  COHESION_BIAS: 0.58,
  SPATIAL_WAVE_AMP: 0.26,
  RESCAN_INTERVAL_TICKS: 10,
  MAX_CELLS_PER_TICK: 96,
} as const;

export const NAVAL = {
  SPEED_CELLS_PER_SEC: 28,
  AMPHIBIOUS_COST_MULT: 1.25,
  COAST_SNAP_RADIUS: 10,
  MIN_NAVAL_TROOPS: 80,
} as const;

export const AI = {
  DEFAULT_BOT_COUNT: 15,
  MIN_BOT_COUNT: 0,
  MAX_BOT_COUNT: 20,
  DECISION_INTERVAL_MIN_TICKS: 15,
  DECISION_INTERVAL_MAX_TICKS: 28,
  MIN_SPAWN_DISTANCE: 48,
  NEUTRAL_EXPAND_TROOP_RATIO: 0.32,
  ENEMY_ATTACK_TROOP_RATIO: 0.52,
  UNDER_ATTACK_SAFE_RATIO: 0.4,
  TECH_SAFE_TROOP_RATIO: 0.45,
  NAVAL_EXPAND_TROOP_RATIO: 0.75,
} as const;

export const VICTORY_LAND_SHARE = 0.8;

export interface NationColor {
  readonly name: string;
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly hex: string;
}

export const NATION_COLORS: readonly NationColor[] = [
  { name: 'Bleu Azur', r: 46, g: 134, b: 255, hex: '#2e86ff' },
  { name: 'Rouge Carmin', r: 240, g: 68, b: 68, hex: '#f04444' },
  { name: 'Vert Menthe', r: 34, g: 197, b: 94, hex: '#22c55e' },
  { name: 'Jaune Soleil', r: 250, g: 196, b: 28, hex: '#fac41c' },
  { name: 'Violet Pop', r: 162, g: 92, b: 255, hex: '#a25cff' },
  { name: 'Orange Mandarine', r: 255, g: 126, b: 36, hex: '#ff7e24' },
  { name: 'Cyan Lagon', r: 18, g: 204, b: 224, hex: '#12cce0' },
  { name: 'Rose Bonbon', r: 246, g: 78, b: 168, hex: '#f64ea8' },
  { name: 'Lime Vif', r: 132, g: 222, b: 42, hex: '#84de2a' },
  { name: 'Turquoise', r: 20, g: 184, b: 166, hex: '#14b8a6' },
  { name: 'Caramel', r: 224, g: 148, b: 62, hex: '#e0943e' },
  { name: 'Indigo Vif', r: 96, g: 112, b: 248, hex: '#6070f8' },
  { name: 'Corail', r: 255, g: 106, b: 102, hex: '#ff6a66' },
  { name: 'Chartreuse', r: 176, g: 224, b: 46, hex: '#b0e02e' },
  { name: 'Framboise', r: 214, g: 48, b: 102, hex: '#d63066' },
  { name: 'Ambre Doré', r: 245, g: 158, b: 11, hex: '#f59e0b' },
  { name: 'Lavande', r: 176, g: 140, b: 255, hex: '#b08cff' },
  { name: 'Aigue-Marine', r: 52, g: 228, b: 192, hex: '#34e4c0' },
  { name: 'Ardoise Bleue', r: 120, g: 148, b: 182, hex: '#7894b6' },
  { name: 'Pêche', r: 255, g: 158, b: 122, hex: '#ff9e7a' },
  { name: 'Prune Vive', r: 168, g: 64, b: 188, hex: '#a840bc' },
  { name: 'Pistache', r: 118, g: 176, b: 78, hex: '#76b04e' },
];

export const AI_NATION_NAMES: readonly string[] = [
  'Valorie',
  'Nordmark',
  'Korslavie',
  'Solaria',
  'Aurelia',
  'Bravonne',
  'Ferrovia',
  'Meridie',
  'Thalassia',
  'Ostheim',
  'Veridia',
  'Cinderland',
  'Alpenreich',
  'Drakovie',
  'Sylvania',
  'Castellia',
  'Baltora',
  'Helvetia',
  'Iberia',
  'Pannonie',
  'Mordovie',
  'Galatia',
];
