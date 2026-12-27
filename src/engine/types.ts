import type { BuildingTypeId, MapPresetId, TerrainId } from '../config/balance';
import type { FrontierHeap } from './FrontierHeap';

export type GamePhase = 'SPAWN' | 'PLAYING' | 'ENDED';

export type ProductionLine = 'ground' | 'air' | 'aa';

export interface ProductionSliders {
  ground: number;
  air: number;
  aa: number;
}

export interface ProductionLocks {
  ground: boolean;
  air: boolean;
  aa: boolean;
}

export interface ProductionEfficiency {
  ground: number;
  air: number;
  aa: number;
}

export interface StockTriplet {
  ground: number;
  air: number;
  aa: number;
}

export interface StockToggles {
  ground: boolean;
  air: boolean;
  aa: boolean;
}

export interface Building {
  id: number;
  type: BuildingTypeId;
  ownerId: number;
  x: number;
  y: number;
  cellIdx: number;
}

export interface BuildingEffect {
  x: number;
  y: number;
  kind: 'captured' | 'destroyed';
  colorHex: string;
  createdTick: number;
}

export interface AirSortieVisual {
  id: number;
  attackerId: number;
  colorHex: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  createdTick: number;
  durationTicks: number;
}

export interface AAFlakBurst {
  x: number;
  y: number;
  createdTick: number;
  durationTicks: number;
  seed: number;
}

export type EngineSoundEvent =
  | 'spawn'
  | 'attack'
  | 'naval'
  | 'build'
  | 'air_sortie'
  | 'aa_flak'
  | 'factory_captured'
  | 'factory_destroyed'
  | 'victory'
  | 'defeat';

export interface MultiplayerPlayerConfig {
  clientId: string;
  factionId: number;
  name: string;
  colorIndex: number;
}

export type MultiplayerCommand =
  | { type: 'ATTACK'; x: number; y: number; ratio: number }
  | { type: 'BUILD'; buildingType: BuildingTypeId; x: number; y: number }
  | { type: 'SLIDER'; line: ProductionLine; value: number }
  | { type: 'LOCK'; line: ProductionLine }
  | { type: 'TOGGLE_STOCK'; line: ProductionLine }
  | { type: 'CANCEL_ATTACK'; attackId: number }
  | { type: 'CANCEL_NAVAL'; navalId: number };

export type ActionFailureReason =
  | 'INVALID_PHASE'
  | 'WATER_TILE'
  | 'SELF_TILE'
  | 'FACTION_DEAD'
  | 'INSUFFICIENT_TROOPS'
  | 'NO_BORDER'
  | 'NO_COAST'
  | 'NO_SEA_ROUTE'
  | 'INSUFFICIENT_GOLD'
  | 'NOT_OWNED'
  | 'TOO_CLOSE_BUILDING'
  | 'BUILDING_EXISTS';

export interface ActionResult {
  ok: boolean;
  reason?: ActionFailureReason;
}

export interface FactionColorRGB {
  name: string;
  r: number;
  g: number;
  b: number;
  hex: string;
}

export interface Faction {
  id: number;
  name: string;
  isPlayer: boolean;
  color: FactionColorRGB;
  alive: boolean;
  troops: number;
  maxTroops: number;
  troopsPerSec: number;
  tileCount: number;
  coastalCount: number;
  peakTileCount: number;
  /** Economy & industrial production (Phase 2) */
  gold: number;
  goldPerSec: number;
  civCount: number;
  milCount: number;
  milCapacity: number;
  stockCap: number;
  sliders: ProductionSliders;
  locks: ProductionLocks;
  efficiency: ProductionEfficiency;
  stocks: StockTriplet;
  prodPerSec: StockTriplet;
  netFlowPerSec: StockTriplet;
  useStock: StockToggles;
  /** Tactical combat modifiers & consumption (Phase 3) */
  techGroundBonus: number;
  techAirBonus: number;
  techAAReduction: number;
  techAALethalityMultiplier: number;
  combatConsumed: StockTriplet;
  /** Accumulated coordinate sums for centroid calculation */
  sumX: number;
  sumY: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /** Validated internal cell for drawing nation label */
  labelX: number;
  labelY: number;
  /** AI scheduling */
  nextDecisionTick: number;
  /** Tick of last incoming enemy attack */
  lastAttackedTick: number;
}

export interface ActiveAttack {
  id: number;
  attackerId: number;
  targetId: number;
  remainingTroops: number;
  initialTroops: number;
  heap: FrontierHeap;
  lastRescanTick: number;
  lastFrontX: number;
  lastFrontY: number;
  isNavalBridgehead: boolean;
  createdTick: number;
}

export interface NavalWaypoint {
  x: number;
  y: number;
}

export interface NavalTransport {
  id: number;
  attackerId: number;
  targetId: number;
  troops: number;
  waypoints: NavalWaypoint[];
  segmentIndex: number;
  segmentProgress: number;
  x: number;
  y: number;
  angle: number;
  targetLandX: number;
  targetLandY: number;
}

export interface FactionSummary {
  id: number;
  name: string;
  isPlayer: boolean;
  colorHex: string;
  alive: boolean;
  troops: number;
  maxTroops: number;
  troopsPerSec: number;
  tileCount: number;
  landShare: number;
  peakLandShare: number;
  rank: number;
}

export interface PlayerEconomySnapshot {
  gold: number;
  goldPerSec: number;
  civCount: number;
  milCount: number;
  civCost: number;
  milCost: number;
  milCapacity: number;
  stockCap: number;
  sliders: ProductionSliders;
  locks: ProductionLocks;
  efficiency: ProductionEfficiency;
  stocks: StockTriplet;
  prodPerSec: StockTriplet;
  netFlowPerSec: StockTriplet;
  useStock: StockToggles;
}

export interface AttackSummary {
  id: number;
  targetId: number;
  targetName: string;
  targetColorHex: string;
  remainingTroops: number;
  initialTroops: number;
}

export interface NavalSummary {
  id: number;
  targetId: number;
  targetName: string;
  targetColorHex: string;
  troops: number;
  progress: number;
}

export interface GameSnapshot {
  phase: GamePhase;
  mapPreset: MapPresetId;
  isMultiplayer: boolean;
  seed: number;
  tickCount: number;
  elapsedSec: number;
  totalLandTiles: number;
  playerFaction: FactionSummary | null;
  playerEconomy: PlayerEconomySnapshot | null;
  factions: FactionSummary[];
  playerAttacks: AttackSummary[];
  playerTransports: NavalSummary[];
  winnerId: number | null;
  winnerName: string | null;
  playerWon: boolean;
}

export interface TileHoverInfo {
  x: number;
  y: number;
  terrain: TerrainId;
  terrainLabel: string;
  defenseMult: number;
  ownerId: number;
  ownerName: string;
  ownerColorHex: string;
  ownerTroops: number;
  ownerTiles: number;
  isCoastal: boolean;
  buildingType: BuildingTypeId;
  buildingLabel: string | null;
}

export interface EngineResetOptions {
  seed?: number;
  mapPreset?: MapPresetId;
  botCount?: number;
  playerName?: string;
  playerColorIndex?: number;
}
