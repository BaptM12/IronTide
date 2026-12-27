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
} as const;

export type BuildingTypeId = (typeof BuildingType)[keyof typeof BuildingType];

export const ECONOMY = {
  STARTING_GOLD: 180,
  BASE_GOLD_PER_SEC: 1.5,
  GOLD_PER_TILE_PER_SEC: 0.008,
  CIV_FACTORY: {
    baseCost: 100,
    costScaling: 0.12,
    goldPerSec: 6.0,
    captureChance: 0.5,
    label: 'Usine Civile',
  },
  MIL_FACTORY: {
    baseCost: 120,
    costScaling: 0.12,
    capacityBonus: 10,
    stockCapBonus: 150,
    captureChance: 0.5,
    label: 'Usine Militaire',
  },
  FORT: {
    baseCost: 110,
    costScaling: 0.08,
    defenseRadius: 15,
    defenseMult: 1.5,
    captureChance: 0,
    label: 'Fortification',
  },
  RADAR: {
    baseCost: 160,
    costScaling: 0.1,
    revealRadius: 85,
    captureChance: 0,
    label: 'Radar',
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
  EFFECT_DURATION_TICKS: 15,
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
    description: 'Débloque Aviation (bonus +50 %)',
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
    description: 'Bonus aérien porté à +80 %',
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
    description: 'Détruit des usines proches du front',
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
    description: 'Débloque AA (-60 % air adverse)',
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
  { name: 'Bleu Acier', r: 56, g: 130, b: 246, hex: '#3882f6' },
  { name: 'Rouge Cramoisi', r: 220, g: 64, b: 64, hex: '#dc4040' },
  { name: 'Vert Émeraude', r: 34, g: 175, b: 102, hex: '#22af66' },
  { name: 'Laiton Impérial', r: 228, g: 176, b: 48, hex: '#e4b030' },
  { name: 'Violet Royal', r: 147, g: 92, b: 235, hex: '#935ceb' },
  { name: 'Cuivre Ardent', r: 238, g: 120, b: 42, hex: '#ee782a' },
  { name: 'Cyan Boréal', r: 28, g: 185, b: 208, hex: '#1cb9d0' },
  { name: 'Rose Magenta', r: 220, g: 72, b: 156, hex: '#dc489c' },
  { name: 'Vert Olive', r: 134, g: 162, b: 58, hex: '#86a23a' },
  { name: 'Teal Marin', r: 30, g: 146, b: 138, hex: '#1e928a' },
  { name: 'Ocre Sable', r: 196, g: 142, b: 78, hex: '#c48e4e' },
  { name: 'Indigo Acier', r: 92, g: 112, b: 214, hex: '#5c70d6' },
  { name: 'Corail Vif', r: 244, g: 108, b: 104, hex: '#f46c68' },
  { name: 'Citron Vert', r: 140, g: 208, b: 56, hex: '#8cd038' },
  { name: 'Bordeaux', r: 164, g: 48, b: 76, hex: '#a4304c' },
  { name: 'Ambre', r: 216, g: 140, b: 34, hex: '#d88c22' },
  { name: 'Lavande', r: 168, g: 138, b: 240, hex: '#a88af0' },
  { name: 'Turquoise', r: 52, g: 212, b: 178, hex: '#34d4b2' },
  { name: 'Gris Ardoise', r: 136, g: 154, b: 176, hex: '#889ab0' },
  { name: 'Pêche', r: 242, g: 156, b: 120, hex: '#f29c78' },
  { name: 'Prune', r: 128, g: 58, b: 138, hex: '#803a8a' },
  { name: 'Kaki Foncé', r: 104, g: 128, b: 84, hex: '#688054' },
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
