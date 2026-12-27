import type {
  AIArchetype,
  BuildingTypeId,
  MapPresetId,
  TechId,
  TerrainId,
  UnitTypeId,
} from '../config/balance';
import type { FrontierHeap } from './FrontierHeap';

export interface UnitInventory {
  tank: number;
  artillery: number;
  aircraft: number;
  aa: number;
}

export interface ProductionQueueItem {
  id: number;
  unitType: UnitTypeId;
  progress: number;
  totalCost: number;
}

export interface AirStrikeMission {
  id: number;
  attackerId: number;
  targetId: number;
  colorHex: string;
  fromX: number;
  fromY: number;
  targetX: number;
  targetY: number;
  x: number;
  y: number;
  angle: number;
  phase: 'outbound' | 'returning';
  intercepted: boolean;
  shotDown: boolean;
  damageMultiplier: number;
  createdTick: number;
}

export interface StrikeExplosion {
  x: number;
  y: number;
  createdTick: number;
  durationTicks: number;
  kind: 'bomb' | 'flak' | 'shootdown';
}

export interface AllianceOffer {
  id: number;
  fromId: number;
  toId: number;
  fromName: string;
  fromColorHex: string;
  createdTick: number;
  expiresTick: number;
}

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

export interface ActiveResearch {
  techId: TechId;
  remainingSec: number;
  totalSec: number;
}

export interface GameFeedEvent {
  id: number;
  text: string;
  kind: 'elimination' | 'tech' | 'alert' | 'capture' | 'diplomacy';
  tick: number;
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

export interface FrontSpark {
  x: number;
  y: number;
  tx: number;
  ty: number;
  createdTick: number;
  durationTicks: number;
  kind: 'artillery' | 'smoke';
}

export interface HistorySample {
  elapsedSec: number;
  shares: Record<number, number>;
  playerProduced: StockTriplet;
  playerTroopsLost: number;
  playerEnemyKilled: number;
}

export interface PlayerStatsSnapshot {
  totalProduced: StockTriplet;
  troopsLost: number;
  enemyKilled: number;
  encircledTiles: number;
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
  | 'tech_done'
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
  | { type: 'QUEUE_UNIT'; unitType: UnitTypeId }
  | { type: 'CANCEL_QUEUE'; itemId: number }
  | { type: 'SET_AUTO_PRODUCE'; unitType: UnitTypeId | null }
  | { type: 'LAUNCH_AIR_STRIKE'; x: number; y: number }
  | { type: 'PROPOSE_ALLIANCE'; targetId: number }
  | { type: 'RESPOND_ALLIANCE'; offerId: number; accept: boolean }
  | { type: 'BREAK_ALLIANCE'; targetId: number }
  | { type: 'SEND_AID'; targetId: number }
  | { type: 'START_TECH'; techId: TechId }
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
  | 'BUILDING_EXISTS'
  | 'TECH_LOCKED'
  | 'TECH_BUSY'
  | 'TECH_ALREADY_DONE'
  | 'TECH_PREREQ'
  | 'TECH_EXCLUSIVE'
  | 'ALLY_BLOCKED'
  | 'UNIT_CAP'
  | 'QUEUE_FULL'
  | 'NO_AIRCRAFT'
  | 'AIR_COOLDOWN'
  | 'MAX_ALLIES'
  | 'OFFER_EXPIRED';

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
  encircledTileCount: number;
  coastalCount: number;
  peakTileCount: number;
  totalProduced: StockTriplet;
  totalTroopsLost: number;
  totalEnemyKilled: number;
  capitalX: number;
  capitalY: number;
  /** Economy & buildings (Phase 2 & 4) */
  gold: number;
  goldPerSec: number;
  civCount: number;
  milCount: number;
  fortCount: number;
  radarCount: number;
  cityCount: number;
  aaBatteryCount: number;
  upkeepPerSec: number;
  unitCap: number;
  prodPerSecTotal: number;
  units: UnitInventory;
  productionQueue: ProductionQueueItem[];
  autoProduce: UnitTypeId | null;
  allies: number[];
  traitorUntilTick: number;
  betrayedBy: number[];
  lastAirStrikeTick: number;
  milCapacity: number;
  stockCap: number;
  sliders: ProductionSliders;
  locks: ProductionLocks;
  unlockedLines: StockToggles;
  efficiency: ProductionEfficiency;
  stocks: StockTriplet;
  prodPerSec: StockTriplet;
  netFlowPerSec: StockTriplet;
  useStock: StockToggles;
  /** Dual Tech Tree (Phase 4) */
  completedTechs: TechId[];
  activeMilTech: ActiveResearch | null;
  activeCivTech: ActiveResearch | null;
  /** Derived combat & economic tech modifiers */
  techGroundBonus: number;
  techAirBonus: number;
  techAAReduction: number;
  techAALethalityMultiplier: number;
  plainsSpeedMult: number;
  attackLossMult: number;
  tacticalBombing: boolean;
  aaConsumptionMult: number;
  attackSpeedMult: number;
  stockConsumptionMult: number;
  globalDefenseMult: number;
  civGoldMult: number;
  milCapMult: number;
  effClimbMult: number;
  stockCapMult: number;
  factoryCostMult: number;
  troopCapMult: number;
  radarUnlocked: boolean;
  intelProductionUnlocked: boolean;
  intelAlertUnlocked: boolean;
  combatConsumed: StockTriplet;
  /** Coordinates & bounds */
  sumX: number;
  sumY: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  labelX: number;
  labelY: number;
  /** AI scheduling & reactive state */
  archetype: AIArchetype;
  nextDecisionTick: number;
  lastAttackedTick: number;
  lastHitByAirTick: number;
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
  isAlly: boolean;
  isTraitor: boolean;
}

export interface PlayerEconomySnapshot {
  gold: number;
  goldPerSec: number;
  grossGoldPerSec: number;
  upkeepPerSec: number;
  tradeBonusPct: number;
  civCount: number;
  milCount: number;
  fortCount: number;
  radarCount: number;
  cityCount: number;
  aaBatteryCount: number;
  civCost: number;
  milCost: number;
  fortCost: number;
  radarCost: number;
  cityCost: number;
  aaBatteryCost: number;
  radarUnlocked: boolean;
  aaUnlocked: boolean;
  airUnlocked: boolean;
  milCapacity: number;
  prodPerSecTotal: number;
  unitCap: number;
  totalUnits: number;
  units: UnitInventory;
  productionQueue: ProductionQueueItem[];
  autoProduce: UnitTypeId | null;
  airStrikeCooldownSec: number;
  stockCap: number;
  sliders: ProductionSliders;
  locks: ProductionLocks;
  unlockedLines: StockToggles;
  efficiency: ProductionEfficiency;
  stocks: StockTriplet;
  prodPerSec: StockTriplet;
  netFlowPerSec: StockTriplet;
  useStock: StockToggles;
}

export interface PlayerDiplomacySnapshot {
  allies: {
    id: number;
    name: string;
    colorHex: string;
    troops: number;
    maxTroops: number;
    alive: boolean;
  }[];
  incomingOffers: AllianceOffer[];
  outgoingTargetIds: number[];
  isTraitor: boolean;
  traitorSecLeft: number;
  tradeBonusPct: number;
}

export interface PlayerTechSnapshot {
  completedTechs: TechId[];
  activeMilTech: ActiveResearch | null;
  activeCivTech: ActiveResearch | null;
  maxTroops: number;
  troops: number;
  gold: number;
  intelProductionUnlocked: boolean;
  intelAlertUnlocked: boolean;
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
  playerTech: PlayerTechSnapshot | null;
  playerDiplomacy: PlayerDiplomacySnapshot | null;
  factions: FactionSummary[];
  playerAttacks: AttackSummary[];
  playerTransports: NavalSummary[];
  feedEvents: GameFeedEvent[];
  history: HistorySample[];
  playerStats: PlayerStatsSnapshot | null;
  winnerId: number | null;
  winnerName: string | null;
  playerWon: boolean;
}

export interface RadarIntel {
  stocks: StockTriplet;
  civCount: number;
  milCount: number;
  airThreat: boolean;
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
  isEncircled: boolean;
  buildingType: BuildingTypeId;
  buildingLabel: string | null;
  radarIntel: RadarIntel | null;
}

export interface EngineResetOptions {
  seed?: number;
  mapPreset?: MapPresetId;
  botCount?: number;
  playerName?: string;
  playerColorIndex?: number;
}
