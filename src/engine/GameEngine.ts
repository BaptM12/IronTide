import {
  AI,
  AIR_STRIKE,
  BuildingType,
  COMBAT,
  DIPLOMACY,
  ECONOMY,
  HISTORY,
  NATION_COLORS,
  TACTICAL_COMBAT,
  TERRAIN_STATS,
  TICK_RATE,
  TROOPS,
  TerrainType,
  UNIT_DEFS,
  VICTORY_LAND_SHARE,
  type BuildingTypeId,
  type MapPresetId,
  type TechId,
  type UnitTypeId,
} from '../config/balance';
import { AIController } from './AIController';
import { CombatSystem, computeLogisticGrowth } from './CombatSystem';
import { DiplomacySystem } from './DiplomacySystem';
import {
  EconomySystem,
  computeFactoryCost,
  getBuildingLabel,
  getTotalUnitCount,
} from './EconomySystem';
import { EncirclementSystem } from './EncirclementSystem';
import { generateMap } from './MapGenerator';
import type { MapGrid } from './MapGrid';
import { Mulberry32 } from './prng';
import { TechSystem } from './TechSystem';
import type {
  ActionResult,
  AttackSummary,
  EngineResetOptions,
  EngineSoundEvent,
  Faction,
  FactionSummary,
  GameFeedEvent,
  GamePhase,
  GameSnapshot,
  HistorySample,
  MultiplayerCommand,
  MultiplayerPlayerConfig,
  NavalSummary,
  PlayerDiplomacySnapshot,
  PlayerEconomySnapshot,
  PlayerStatsSnapshot,
  PlayerTechSnapshot,
  ProductionLine,
  RadarIntel,
  TileHoverInfo,
} from './types';

/**
 * Pure simulation engine (zero DOM dependencies).
 * v2.0: Discrete unit production, Cities, Air Strikes, AA Batteries, Alliances & Diplomacy.
 */
export class GameEngine {
  grid!: MapGrid;
  readonly combat = new CombatSystem();
  readonly economy = new EconomySystem();
  readonly diplomacy = new DiplomacySystem();
  readonly tech = new TechSystem();
  readonly encirclement = new EncirclementSystem();
  readonly ai = new AIController();

  factions: Faction[] = [];
  factionsById: (Faction | undefined)[] = [];
  humanFactionIds = new Set<number>();
  phase: GamePhase = 'SPAWN';
  mapPreset: MapPresetId = 'continents';
  isMultiplayer = false;
  seed = 1337;
  botCount: number = AI.DEFAULT_BOT_COUNT;
  playerName = 'République';
  playerColorIndex = 0;
  playerFactionId = 1;
  winnerId: number | null = null;
  tickCount = 0;

  feedEvents: GameFeedEvent[] = [];
  history: HistorySample[] = [];
  private nextFeedId = 1;
  private rng = new Mulberry32(1337);
  private soundEvents: EngineSoundEvent[] = [];
  private aliveTracked = new Set<number>();
  private lastAlertTick = -999;
  private lastEncircledWarned = 0;

  mapVersion = 0;

  constructor(options?: EngineResetOptions) {
    this.reset(options);
  }

  emitSound(ev: EngineSoundEvent): void {
    if (this.soundEvents.length < 16) {
      this.soundEvents.push(ev);
    }
  }

  drainSoundEvents(): EngineSoundEvent[] {
    if (this.soundEvents.length === 0) return [];
    const copy = this.soundEvents;
    this.soundEvents = [];
    return copy;
  }

  private pushFeed(text: string, kind: GameFeedEvent['kind']): void {
    this.feedEvents.unshift({
      id: this.nextFeedId++,
      text,
      kind,
      tick: this.tickCount,
    });
    if (this.feedEvents.length > 5) {
      this.feedEvents.length = 5;
    }
  }

  private bindGridHooks(): void {
    this.grid.onOwnerChanged = (idx, oldOwnerId, newOwnerId) => {
      const prevEffects = this.economy.recentEffects.length;
      this.economy.onTileCaptured(
        this.grid,
        idx,
        oldOwnerId,
        newOwnerId,
        this.factionsById,
        this.tickCount,
        this.rng
      );
      if (
        this.economy.recentEffects.length > prevEffects &&
        (oldOwnerId === this.playerFactionId || newOwnerId === this.playerFactionId)
      ) {
        const last = this.economy.recentEffects[this.economy.recentEffects.length - 1];
        this.emitSound(last.kind === 'captured' ? 'factory_captured' : 'factory_destroyed');
      }
    };
  }

  reset(options?: EngineResetOptions): void {
    this.seed = options?.seed ?? Math.floor(Math.random() * 999999) + 1;
    if (options?.mapPreset !== undefined) {
      this.mapPreset = options.mapPreset;
    }
    this.botCount = Math.min(
      AI.MAX_BOT_COUNT,
      Math.max(AI.MIN_BOT_COUNT, options?.botCount ?? this.botCount)
    );
    if (options?.playerName !== undefined) {
      this.playerName = options.playerName.trim() || 'République';
    }
    if (options?.playerColorIndex !== undefined) {
      this.playerColorIndex =
        ((options.playerColorIndex % NATION_COLORS.length) + NATION_COLORS.length) %
        NATION_COLORS.length;
    }

    this.rng = new Mulberry32(this.seed);
    this.grid = generateMap(this.seed, this.mapPreset);
    this.bindGridHooks();
    this.mapVersion++;
    this.combat.reset();
    this.economy.reset();
    this.diplomacy.reset();
    this.factions = [];
    this.factionsById = [];
    this.humanFactionIds.clear();
    this.aliveTracked.clear();
    this.isMultiplayer = false;
    this.phase = 'SPAWN';
    this.winnerId = null;
    this.tickCount = 0;
    this.feedEvents = [];
    this.history = [];
    this.soundEvents = [];
    this.lastAlertTick = -999;
    this.lastEncircledWarned = 0;
  }

  setPlayerConfig(
    playerName: string,
    playerColorIndex: number,
    botCount: number,
    mapPreset?: MapPresetId
  ): void {
    if (this.phase !== 'SPAWN') return;
    this.playerName = playerName.trim() || 'République';
    this.playerColorIndex =
      ((playerColorIndex % NATION_COLORS.length) + NATION_COLORS.length) % NATION_COLORS.length;
    this.botCount = Math.min(AI.MAX_BOT_COUNT, Math.max(AI.MIN_BOT_COUNT, botCount));
    if (mapPreset && mapPreset !== this.mapPreset) {
      this.mapPreset = mapPreset;
      this.grid = generateMap(this.seed, this.mapPreset);
      this.bindGridHooks();
      this.mapVersion++;
    }
  }

  private createFactionRecord(
    id: number,
    name: string,
    isPlayer: boolean,
    colorIndex: number,
    cx: number,
    cy: number
  ): Faction {
    const color = NATION_COLORS[colorIndex % NATION_COLORS.length] ?? NATION_COLORS[0];
    return {
      id,
      name,
      isPlayer,
      color,
      alive: true,
      troops: TROOPS.STARTING_TROOPS,
      maxTroops: TROOPS.BASE_CAP,
      troopsPerSec: 0,
      tileCount: 0,
      encircledTileCount: 0,
      coastalCount: 0,
      peakTileCount: 0,
      totalProduced: { ground: 0, air: 0, aa: 0 },
      totalTroopsLost: 0,
      totalEnemyKilled: 0,
      capitalX: cx,
      capitalY: cy,
      gold: ECONOMY.STARTING_GOLD,
      goldPerSec: ECONOMY.BASE_GOLD_PER_SEC,
      civCount: 0,
      milCount: 0,
      fortCount: 0,
      radarCount: 0,
      cityCount: 0,
      aaBatteryCount: 0,
      upkeepPerSec: 0,
      unitCap: ECONOMY.BASE_UNIT_CAP,
      prodPerSecTotal: ECONOMY.BASE_PROD_PER_SEC,
      units: { tank: 0, artillery: 0, aircraft: 0, aa: 0 },
      productionQueue: [],
      autoProduce: null,
      allies: [],
      traitorUntilTick: -1,
      betrayedBy: [],
      lastAirStrikeTick: -9999,
      milCapacity: ECONOMY.BASE_MIL_CAPACITY,
      stockCap: ECONOMY.BASE_STOCK_CAP,
      sliders: { ground: 100, air: 0, aa: 0 },
      locks: { ground: false, air: false, aa: false },
      unlockedLines: { ground: true, air: false, aa: false },
      efficiency: {
        ground: ECONOMY.EFFICIENCY.START,
        air: ECONOMY.EFFICIENCY.START,
        aa: ECONOMY.EFFICIENCY.START,
      },
      stocks: { ground: 0, air: 0, aa: 0 },
      prodPerSec: { ground: 0, air: 0, aa: 0 },
      netFlowPerSec: { ground: 0, air: 0, aa: 0 },
      useStock: { ground: true, air: true, aa: true },
      completedTechs: [],
      activeMilTech: null,
      activeCivTech: null,
      techGroundBonus: TACTICAL_COMBAT.BASE_GROUND_BONUS,
      techAirBonus: 0,
      techAAReduction: 0,
      techAALethalityMultiplier: 0,
      plainsSpeedMult: 1.0,
      attackLossMult: 1.0,
      tacticalBombing: false,
      aaConsumptionMult: 1.0,
      attackSpeedMult: 1.0,
      stockConsumptionMult: 1.0,
      globalDefenseMult: 1.0,
      civGoldMult: 1.0,
      milCapMult: 1.0,
      effClimbMult: 1.0,
      stockCapMult: 1.0,
      factoryCostMult: 1.0,
      troopCapMult: 1.0,
      radarUnlocked: false,
      intelProductionUnlocked: false,
      intelAlertUnlocked: false,
      combatConsumed: { ground: 0, air: 0, aa: 0 },
      sumX: 0,
      sumY: 0,
      minX: cx,
      maxX: cx,
      minY: cy,
      maxY: cy,
      labelX: cx,
      labelY: cy,
      archetype: 'industrial',
      nextDecisionTick: 0,
      lastAttackedTick: -999,
      lastHitByAirTick: -999,
    };
  }

  private claimDisc(faction: Faction, cx: number, cy: number, radius: number): void {
    const rSq = radius * radius;
    const x0 = Math.max(0, cx - radius);
    const x1 = Math.min(this.grid.width - 1, cx + radius);
    const y0 = Math.max(0, cy - radius);
    const y1 = Math.min(this.grid.height - 1, cy + radius);

    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        if (dx * dx + dy * dy > rSq) continue;
        const idx = this.grid.index(x, y);
        if (this.grid.terrain[idx] !== TerrainType.WATER && this.grid.owner[idx] === 0) {
          this.grid.setOwner(idx, faction.id, this.factionsById);
        }
      }
    }

    if (faction.tileCount > 0) {
      faction.labelX = faction.sumX / faction.tileCount;
      faction.labelY = faction.sumY / faction.tileCount;
    }
  }

  spawnPlayer(worldX: number, worldY: number): ActionResult {
    if (this.phase !== 'SPAWN') return { ok: false, reason: 'INVALID_PHASE' };
    const cx = Math.floor(worldX);
    const cy = Math.floor(worldY);
    if (!this.grid.inBounds(cx, cy)) return { ok: false, reason: 'WATER_TILE' };
    const idx = this.grid.index(cx, cy);
    if (this.grid.terrain[idx] === TerrainType.WATER) {
      return { ok: false, reason: 'WATER_TILE' };
    }

    const player = this.createFactionRecord(1, this.playerName, true, this.playerColorIndex, cx, cy);
    this.economy.initFactionEconomy(player);
    this.tech.initFactionTech(player);
    this.factions = [player];
    this.factionsById = [undefined, player];
    this.humanFactionIds = new Set([player.id]);
    this.playerFactionId = player.id;

    this.claimDisc(player, cx, cy, TROOPS.SPAWN_RADIUS);
    player.maxTroops = TROOPS.BASE_CAP + player.tileCount * TROOPS.TROOPS_PER_TILE;

    this.ai.spawnBots(
      this.grid,
      this.economy,
      this.tech,
      this.factions,
      this.factionsById,
      this.botCount,
      player.color.hex,
      { x: cx, y: cy },
      this.rng,
      (f, bx, by, r) => this.claimDisc(f, bx, by, r)
    );

    this.aliveTracked = new Set(this.factions.map((f) => f.id));
    this.phase = 'PLAYING';
    this.grid.fullDirty = true;
    this.emitSound('spawn');
    return { ok: true };
  }

  startMultiplayerMatch(
    players: MultiplayerPlayerConfig[],
    localClientId: string,
    options: { seed: number; mapPreset: MapPresetId; botCount: number }
  ): void {
    this.reset({
      seed: options.seed,
      mapPreset: options.mapPreset,
      botCount: options.botCount,
    });
    this.isMultiplayer = true;

    const placed: { x: number; y: number }[] = [];
    let minDist = Math.max(40, AI.MIN_SPAWN_DISTANCE * 1.15);
    const ordered = [...players].sort((a, b) => a.factionId - b.factionId);
    let firstHumanColorHex = NATION_COLORS[0].hex;
    let firstPos = { x: Math.floor(this.grid.width / 2), y: Math.floor(this.grid.height / 2) };

    for (let i = 0; i < ordered.length; i++) {
      const p = ordered[i];
      let sx = -1;
      let sy = -1;

      for (let relax = 0; relax < 5 && sx < 0; relax++) {
        const curMinDistSq = minDist * minDist;
        for (let attempt = 0; attempt < 300; attempt++) {
          const x = this.rng.int(16, this.grid.width - 17);
          const y = this.rng.int(16, this.grid.height - 17);
          const idx = this.grid.index(x, y);
          if (this.grid.terrain[idx] === TerrainType.WATER || this.grid.owner[idx] !== 0) continue;

          let tooClose = false;
          for (let j = 0; j < placed.length; j++) {
            const dx = x - placed[j].x;
            const dy = y - placed[j].y;
            if (dx * dx + dy * dy < curMinDistSq) {
              tooClose = true;
              break;
            }
          }
          if (tooClose) continue;
          sx = x;
          sy = y;
          break;
        }
        if (sx < 0) minDist = Math.max(18, minDist * 0.72);
      }

      if (sx < 0) {
        for (let idx = 0; idx < this.grid.size; idx++) {
          if (this.grid.terrain[idx] !== TerrainType.WATER && this.grid.owner[idx] === 0) {
            sx = idx % this.grid.width;
            sy = (idx - sx) / this.grid.width;
            break;
          }
        }
      }

      const isLocal = p.clientId === localClientId;
      const faction = this.createFactionRecord(p.factionId, p.name, isLocal, p.colorIndex, sx, sy);
      this.economy.initFactionEconomy(faction);
      this.tech.initFactionTech(faction);
      this.factions.push(faction);
      this.factionsById[faction.id] = faction;
      this.humanFactionIds.add(faction.id);

      if (isLocal) {
        this.playerFactionId = faction.id;
        this.playerName = faction.name;
        this.playerColorIndex = p.colorIndex;
      }

      this.claimDisc(faction, sx, sy, TROOPS.SPAWN_RADIUS);
      faction.maxTroops = TROOPS.BASE_CAP + faction.tileCount * TROOPS.TROOPS_PER_TILE;
      placed.push({ x: sx, y: sy });

      if (i === 0) {
        firstHumanColorHex = faction.color.hex;
        firstPos = { x: sx, y: sy };
      }
    }

    if (this.botCount > 0) {
      this.ai.spawnBots(
        this.grid,
        this.economy,
        this.tech,
        this.factions,
        this.factionsById,
        this.botCount,
        firstHumanColorHex,
        firstPos,
        this.rng,
        (f, bx, by, r) => this.claimDisc(f, bx, by, r)
      );
    }

    this.aliveTracked = new Set(this.factions.map((f) => f.id));
    this.phase = 'PLAYING';
    this.grid.fullDirty = true;
    this.emitSound('spawn');
  }

  applyCommand(factionId: number, cmd: MultiplayerCommand): ActionResult {
    if (this.phase !== 'PLAYING') return { ok: false, reason: 'INVALID_PHASE' };
    const faction = this.factionsById[factionId];
    if (!faction || !faction.alive) return { ok: false, reason: 'FACTION_DEAD' };

    const isLocal = factionId === this.playerFactionId;

    switch (cmd.type) {
      case 'ATTACK': {
        const cx = Math.floor(cmd.x);
        const cy = Math.floor(cmd.y);
        if (!this.grid.inBounds(cx, cy)) return { ok: false, reason: 'WATER_TILE' };
        const idx = this.grid.index(cx, cy);
        if (this.grid.terrain[idx] === TerrainType.WATER) return { ok: false, reason: 'WATER_TILE' };
        const targetId = this.grid.owner[idx];
        if (targetId === factionId) return { ok: false, reason: 'SELF_TILE' };
        const res = this.combat.launchAttack(
          this.grid,
          this.factionsById,
          faction,
          targetId,
          cmd.ratio,
          this.tickCount,
          cx,
          cy
        );
        if (res.ok && isLocal) {
          this.emitSound(res.isNaval ? 'naval' : 'attack');
        }
        return res;
      }
      case 'BUILD': {
        const res = this.economy.placeBuilding(this.grid, faction, cmd.buildingType, cmd.x, cmd.y);
        if (res.ok && isLocal) this.emitSound('build');
        return res;
      }
      case 'SLIDER': {
        this.economy.setFactionSlider(faction, cmd.line, cmd.value);
        return { ok: true };
      }
      case 'LOCK': {
        this.economy.toggleFactionSliderLock(faction, cmd.line);
        return { ok: true };
      }
      case 'TOGGLE_STOCK': {
        this.economy.toggleFactionStockUse(faction, cmd.line);
        return { ok: true };
      }
      case 'QUEUE_UNIT': {
        const res = this.economy.queueUnit(faction, cmd.unitType);
        if (res.ok && isLocal) this.emitSound('build');
        return res;
      }
      case 'CANCEL_QUEUE': {
        const ok = this.economy.cancelQueueItem(faction, cmd.itemId);
        return { ok };
      }
      case 'SET_AUTO_PRODUCE': {
        return this.economy.setAutoProduce(faction, cmd.unitType);
      }
      case 'LAUNCH_AIR_STRIKE': {
        const res = this.combat.launchAirStrike(
          this.grid,
          this.factionsById,
          faction,
          cmd.x,
          cmd.y,
          this.tickCount
        );
        if (res.ok && isLocal) {
          this.emitSound('air_sortie');
          this.pushFeed('Frappe aérienne lancée !', 'alert');
        }
        return res;
      }
      case 'PROPOSE_ALLIANCE': {
        const target = this.factionsById[cmd.targetId];
        if (!target) return { ok: false, reason: 'FACTION_DEAD' };
        const res = this.diplomacy.proposeAlliance(
          faction,
          target,
          this.humanFactionIds,
          this.tickCount,
          this.rng,
          (a, b) => {
            this.combat.cancelOperationsBetween(a.id, b.id);
            if (a.id === this.playerFactionId || b.id === this.playerFactionId) {
              const other = a.id === this.playerFactionId ? b.name : a.name;
              this.pushFeed(`Alliance conclue avec ${other} (+15% Or)`, 'diplomacy');
              this.emitSound('tech_done');
            }
          }
        );
        if (res.ok && isLocal && res.autoRejected) {
          this.pushFeed(`${target.name} a refusé l’alliance`, 'diplomacy');
        }
        return res;
      }
      case 'RESPOND_ALLIANCE': {
        const res = this.diplomacy.respondOffer(
          cmd.offerId,
          factionId,
          cmd.accept,
          this.factionsById,
          (a, b) => {
            this.combat.cancelOperationsBetween(a.id, b.id);
            if (a.id === this.playerFactionId || b.id === this.playerFactionId) {
              const other = a.id === this.playerFactionId ? b.name : a.name;
              this.pushFeed(`Alliance conclue avec ${other} (+15% Or)`, 'diplomacy');
              this.emitSound('tech_done');
            }
          }
        );
        return res;
      }
      case 'BREAK_ALLIANCE': {
        const target = this.factionsById[cmd.targetId];
        if (!target) return { ok: false, reason: 'FACTION_DEAD' };
        const res = this.diplomacy.breakAlliance(faction, target, this.tickCount);
        if (res.ok && isLocal) {
          this.pushFeed(`Alliance rompue avec ${target.name} — Traître (18s)`, 'alert');
        }
        return res;
      }
      case 'SEND_AID': {
        const target = this.factionsById[cmd.targetId];
        if (!target) return { ok: false, reason: 'FACTION_DEAD' };
        const res = this.diplomacy.sendAid(faction, target);
        if (res.ok && isLocal && res.amount) {
          this.pushFeed(`Renforts envoyés à ${target.name} (+${res.amount})`, 'diplomacy');
          this.emitSound('attack');
        }
        return res;
      }
      case 'START_TECH': {
        const res = this.tech.startTech(faction, cmd.techId);
        if (res.ok && isLocal) this.emitSound('build');
        return res;
      }
      case 'CANCEL_ATTACK': {
        const ok = this.combat.cancelAttack(cmd.attackId, factionId, this.factionsById);
        return { ok };
      }
      case 'CANCEL_NAVAL': {
        const ok = this.combat.cancelNaval(cmd.navalId, factionId, this.factionsById);
        return { ok };
      }
    }
  }

  handleMapClick(worldX: number, worldY: number, attackRatio: number): ActionResult {
    const cx = Math.floor(worldX);
    const cy = Math.floor(worldY);
    if (!this.grid.inBounds(cx, cy)) return { ok: false, reason: 'WATER_TILE' };
    if (this.phase === 'SPAWN') return this.spawnPlayer(cx, cy);
    return this.applyCommand(this.playerFactionId, {
      type: 'ATTACK',
      x: cx,
      y: cy,
      ratio: attackRatio,
    });
  }

  setPlayerSlider(line: ProductionLine, targetPct: number): void {
    this.applyCommand(this.playerFactionId, { type: 'SLIDER', line, value: targetPct });
  }

  togglePlayerSliderLock(line: ProductionLine): void {
    this.applyCommand(this.playerFactionId, { type: 'LOCK', line });
  }

  togglePlayerStockUse(line: ProductionLine): void {
    this.applyCommand(this.playerFactionId, { type: 'TOGGLE_STOCK', line });
  }

  startPlayerTech(techId: TechId): ActionResult {
    return this.applyCommand(this.playerFactionId, { type: 'START_TECH', techId });
  }

  canPlacePlayerBuilding(type: BuildingTypeId, worldX: number, worldY: number): ActionResult {
    if (this.phase !== 'PLAYING') return { ok: false, reason: 'INVALID_PHASE' };
    const player = this.factionsById[this.playerFactionId];
    if (!player) return { ok: false, reason: 'FACTION_DEAD' };
    return this.economy.canPlaceBuilding(this.grid, player, type, worldX, worldY);
  }

  placePlayerBuilding(type: BuildingTypeId, worldX: number, worldY: number): ActionResult {
    return this.applyCommand(this.playerFactionId, {
      type: 'BUILD',
      buildingType: type,
      x: Math.floor(worldX),
      y: Math.floor(worldY),
    });
  }

  cancelPlayerAttack(attackId: number): boolean {
    return this.applyCommand(this.playerFactionId, { type: 'CANCEL_ATTACK', attackId }).ok;
  }

  cancelPlayerNaval(navalId: number): boolean {
    return this.applyCommand(this.playerFactionId, { type: 'CANCEL_NAVAL', navalId }).ok;
  }

  queuePlayerUnit(unitType: UnitTypeId): ActionResult {
    return this.applyCommand(this.playerFactionId, { type: 'QUEUE_UNIT', unitType });
  }

  cancelPlayerQueueItem(itemId: number): boolean {
    return this.applyCommand(this.playerFactionId, { type: 'CANCEL_QUEUE', itemId }).ok;
  }

  setPlayerAutoProduce(unitType: UnitTypeId | null): ActionResult {
    return this.applyCommand(this.playerFactionId, { type: 'SET_AUTO_PRODUCE', unitType });
  }

  launchPlayerAirStrike(worldX: number, worldY: number): ActionResult {
    return this.applyCommand(this.playerFactionId, {
      type: 'LAUNCH_AIR_STRIKE',
      x: Math.floor(worldX),
      y: Math.floor(worldY),
    });
  }

  proposePlayerAlliance(targetId: number): ActionResult {
    return this.applyCommand(this.playerFactionId, { type: 'PROPOSE_ALLIANCE', targetId });
  }

  respondPlayerAlliance(offerId: number, accept: boolean): ActionResult {
    return this.applyCommand(this.playerFactionId, { type: 'RESPOND_ALLIANCE', offerId, accept });
  }

  breakPlayerAlliance(targetId: number): ActionResult {
    return this.applyCommand(this.playerFactionId, { type: 'BREAK_ALLIANCE', targetId });
  }

  sendPlayerAid(targetId: number): ActionResult {
    return this.applyCommand(this.playerFactionId, { type: 'SEND_AID', targetId });
  }

  stepTick(): void {
    if (this.phase !== 'PLAYING') return;

    this.tickCount++;
    const dtSec = 1 / TICK_RATE;

    // 1. Troop cap (excludes encircled pockets, adds non-encircled Cities + civ_log_3 bonus) & logistic growth
    for (let i = 0; i < this.factions.length; i++) {
      const f = this.factions[i];
      if (!f.alive) continue;
      const suppliedTiles = Math.max(0, f.tileCount - f.encircledTileCount);
      const encircledCities =
        f.encircledTileCount > 0
          ? this.economy.countEncircledBuildings(this.grid, f.id, BuildingType.CITY)
          : 0;
      const activeCities = Math.max(0, f.cityCount - encircledCities);
      f.maxTroops = Math.round(
        (TROOPS.BASE_CAP +
          suppliedTiles * TROOPS.TROOPS_PER_TILE +
          activeCities * ECONOMY.CITY.maxTroopsBonus) *
          f.troopCapMult
      );
      const delta = computeLogisticGrowth(f.troops, f.maxTroops, dtSec);
      f.troops = Math.min(f.maxTroops, f.troops + delta);
      f.troopsPerSec = delta * TICK_RATE;
    }

    // 2. Active research timers
    this.tech.tick(this.factions, dtSec, (faction, techDef) => {
      if (faction.id === this.playerFactionId) {
        this.pushFeed(`Recherche terminée : ${techDef.name}`, 'tech');
        this.emitSound('tech_done');
      }
    });

    // 3. Active combat & tactical consumption (with Forts + Tactical Bombing)
    this.combat.tick(
      this.grid,
      this.factions,
      this.factionsById,
      this.tickCount,
      this.rng,
      (ev) => this.emitSound(ev),
      this.playerFactionId,
      this.economy
    );

    // 4. Economy, discrete unit production & upkeep (excludes encircled pockets)
    this.economy.tick(this.factions, dtSec, this.tickCount, this.grid, (faction, unitType) => {
      if (faction.id === this.playerFactionId) {
        this.pushFeed(`Unité prête : ${UNIT_DEFS[unitType].name}`, 'capture');
        this.emitSound('factory_captured');
      }
    });

    // 4a. Diplomacy & AI alliance offers
    this.diplomacy.tick(
      this.factions,
      this.factionsById,
      this.humanFactionIds,
      this.tickCount,
      this.rng,
      (a, b) => {
        this.combat.cancelOperationsBetween(a.id, b.id);
        if (a.id === this.playerFactionId || b.id === this.playerFactionId) {
          const other = a.id === this.playerFactionId ? b.name : a.name;
          this.pushFeed(`Alliance conclue avec ${other} (+15% Or)`, 'diplomacy');
          this.emitSound('tech_done');
        }
      }
    );

    // 4b. Periodic encirclement check & history sample for EndScreen charts
    if (this.tickCount % COMBAT.ENCIRCLEMENT_CHECK_INTERVAL_TICKS === 0) {
      this.encirclement.update(this.grid, this.factions);
      const p = this.factionsById[this.playerFactionId];
      if (p && p.alive && p.encircledTileCount >= 25 && p.encircledTileCount > this.lastEncircledWarned + 10) {
        this.lastEncircledWarned = p.encircledTileCount;
        this.pushFeed(`Poche encerclée (${p.encircledTileCount} tuiles, déf ×0.5)`, 'alert');
      } else if (p && p.encircledTileCount < 10) {
        this.lastEncircledWarned = 0;
      }
    }

    if (this.tickCount % HISTORY.SAMPLE_INTERVAL_TICKS === 0) {
      this.recordHistorySample();
    }

    // 5. Track eliminations in tactical feed
    for (let i = 0; i < this.factions.length; i++) {
      const f = this.factions[i];
      if (!f.alive && this.aliveTracked.has(f.id)) {
        this.aliveTracked.delete(f.id);
        this.pushFeed(`${f.name} a été annexée`, 'elimination');
      }
    }

    // 6. Early warning system (civ_int_3): alert if a nearby rival masses troops/air
    const player = this.factionsById[this.playerFactionId];
    if (
      player &&
      player.alive &&
      player.intelAlertUnlocked &&
      this.tickCount - this.lastAlertTick > 180
    ) {
      for (let i = 0; i < this.factions.length; i++) {
        const f = this.factions[i];
        if (!f.alive || f.id === player.id) continue;
        if (f.troops > player.troops * 1.35 || f.stocks.air > 150) {
          this.lastAlertTick = this.tickCount;
          this.pushFeed(`Alerte : ${f.name} concentre des forces`, 'alert');
          break;
        }
      }
    }

    // 7. Adaptive AI decisions
    this.ai.tick(
      this.grid,
      this.combat,
      this.economy,
      this.tech,
      this.factions.filter((f) => !this.humanFactionIds.has(f.id)),
      this.factionsById,
      this.tickCount,
      this.rng
    );

    if (this.tickCount % 5 === 0) {
      this.refreshLabels();
    }

    this.checkEndCondition();
  }

  private recordHistorySample(): void {
    const totalLand = Math.max(1, this.grid.totalLandTiles);
    const shares: Record<number, number> = {};
    for (let i = 0; i < this.factions.length; i++) {
      const f = this.factions[i];
      shares[f.id] = f.tileCount / totalLand;
    }
    const p = this.factionsById[this.playerFactionId];
    this.history.push({
      elapsedSec: this.tickCount / TICK_RATE,
      shares,
      playerProduced: p ? { ...p.totalProduced } : { ground: 0, air: 0, aa: 0 },
      playerTroopsLost: p ? Math.round(p.totalTroopsLost) : 0,
      playerEnemyKilled: p ? Math.round(p.totalEnemyKilled) : 0,
    });
    if (this.history.length > HISTORY.MAX_POINTS) {
      this.history.shift();
    }
  }

  private refreshLabels(): void {
    const grid = this.grid;
    for (let i = 0; i < this.factions.length; i++) {
      const f = this.factions[i];
      if (!f.alive || f.tileCount <= 0) continue;

      const cx = Math.min(grid.width - 1, Math.max(0, Math.round(f.sumX / f.tileCount)));
      const cy = Math.min(grid.height - 1, Math.max(0, Math.round(f.sumY / f.tileCount)));

      if (grid.owner[grid.index(cx, cy)] === f.id) {
        f.labelX = cx;
        f.labelY = cy;
      } else {
        const currentIdx = grid.index(
          Math.min(grid.width - 1, Math.max(0, Math.round(f.labelX))),
          Math.min(grid.height - 1, Math.max(0, Math.round(f.labelY)))
        );
        if (grid.owner[currentIdx] !== f.id) {
          const found = this.findNearestOwnedCell(f, cx, cy);
          if (found) {
            f.labelX = found.x;
            f.labelY = found.y;
          }
        }
      }
      // Relocate capital marker if capital tile was captured
      const capIdx = grid.index(
        Math.min(grid.width - 1, Math.max(0, Math.round(f.capitalX))),
        Math.min(grid.height - 1, Math.max(0, Math.round(f.capitalY)))
      );
      if (grid.owner[capIdx] !== f.id) {
        f.capitalX = Math.round(f.labelX);
        f.capitalY = Math.round(f.labelY);
      }
    }
  }

  private findNearestOwnedCell(f: Faction, cx: number, cy: number): { x: number; y: number } | null {
    const grid = this.grid;
    const owner = grid.owner;
    const w = grid.width;

    for (let r = 2; r <= 60; r += 3) {
      const x0 = Math.max(0, cx - r);
      const x1 = Math.min(grid.width - 1, cx + r);
      const y0 = Math.max(0, cy - r);
      const y1 = Math.min(grid.height - 1, cy + r);
      for (let x = x0; x <= x1; x += 2) {
        if (owner[y0 * w + x] === f.id) return { x, y: y0 };
        if (owner[y1 * w + x] === f.id) return { x, y: y1 };
      }
      for (let y = y0; y <= y1; y += 2) {
        if (owner[y * w + x0] === f.id) return { x: x0, y };
        if (owner[y * w + x1] === f.id) return { x: x1, y };
      }
    }
    return null;
  }

  private checkEndCondition(): void {
    const player = this.factionsById[this.playerFactionId];
    if (player && !player.alive) {
      let best: Faction | null = null;
      for (let i = 0; i < this.factions.length; i++) {
        const f = this.factions[i];
        if (!f.alive) continue;
        if (!best || f.tileCount > best.tileCount) best = f;
      }
      this.winnerId = best?.id ?? null;
      this.phase = 'ENDED';
      this.emitSound('defeat');
      return;
    }

    const threshold = this.grid.totalLandTiles * VICTORY_LAND_SHARE;
    let aliveCount = 0;
    let soleSurvivor: Faction | null = null;

    for (let i = 0; i < this.factions.length; i++) {
      const f = this.factions[i];
      if (!f.alive) continue;
      aliveCount++;
      soleSurvivor = f;
      if (f.tileCount >= threshold) {
        this.winnerId = f.id;
        this.phase = 'ENDED';
        this.emitSound(f.id === this.playerFactionId ? 'victory' : 'defeat');
        return;
      }
    }

    if (aliveCount === 1 && soleSurvivor) {
      this.winnerId = soleSurvivor.id;
      this.phase = 'ENDED';
      this.emitSound(soleSurvivor.id === this.playerFactionId ? 'victory' : 'defeat');
    }
  }

  getTileInfo(worldX: number, worldY: number): TileHoverInfo | null {
    const cx = Math.floor(worldX);
    const cy = Math.floor(worldY);
    if (!this.grid.inBounds(cx, cy)) return null;

    const idx = this.grid.index(cx, cy);
    const terrain = this.grid.getTerrain(idx);
    const tStats = TERRAIN_STATS[terrain];
    const ownerId = this.grid.owner[idx];
    const ownerFaction = ownerId !== 0 ? this.factionsById[ownerId] : undefined;
    const b = this.economy.getBuildingAt(this.grid, cx, cy);
    const buildingType = b ? b.type : BuildingType.NONE;

    let radarIntel: RadarIntel | null = null;
    if (
      ownerFaction &&
      ownerFaction.id !== this.playerFactionId &&
      this.economy.isCoveredByRadar(cx, cy, this.playerFactionId)
    ) {
      radarIntel = {
        stocks: { ...ownerFaction.stocks },
        civCount: ownerFaction.civCount,
        milCount: ownerFaction.milCount,
        airThreat: ownerFaction.stocks.air > 20,
      };
    }

    return {
      x: cx,
      y: cy,
      terrain,
      terrainLabel: tStats.label,
      defenseMult: tStats.defenseMult,
      ownerId,
      ownerName: ownerFaction ? ownerFaction.name : terrain === TerrainType.WATER ? 'Océan' : 'Neutre',
      ownerColorHex: ownerFaction ? ownerFaction.color.hex : '#64748b',
      ownerTroops: ownerFaction ? Math.floor(ownerFaction.troops) : 0,
      ownerTiles: ownerFaction ? ownerFaction.tileCount : 0,
      isCoastal: this.grid.isCoastal[idx] === 1,
      isEncircled: this.grid.encircled[idx] === 1,
      buildingType,
      buildingLabel: getBuildingLabel(buildingType),
      radarIntel,
    };
  }

  isPlayerInActiveCombat(): boolean {
    for (let i = 0; i < this.combat.activeAttacks.length; i++) {
      const a = this.combat.activeAttacks[i];
      if (a.targetId !== 0 && (a.attackerId === this.playerFactionId || a.targetId === this.playerFactionId)) {
        return true;
      }
    }
    return false;
  }

  getSnapshot(): GameSnapshot {
    const totalLand = Math.max(1, this.grid.totalLandTiles);

    const pRef = this.factionsById[this.playerFactionId];
    const summaries: FactionSummary[] = this.factions.map((f) => ({
      id: f.id,
      name: f.name,
      isPlayer: f.isPlayer,
      colorHex: f.color.hex,
      alive: f.alive,
      troops: Math.floor(f.troops),
      maxTroops: Math.floor(f.maxTroops),
      troopsPerSec: f.troopsPerSec,
      tileCount: f.tileCount,
      landShare: f.tileCount / totalLand,
      peakLandShare: f.peakTileCount / totalLand,
      rank: 0,
      isAlly: Boolean(pRef && pRef.allies.includes(f.id)),
      isTraitor: this.diplomacy.isTraitor(f, this.tickCount),
    }));

    summaries.sort((a, b) => {
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      return b.tileCount - a.tileCount;
    });
    for (let i = 0; i < summaries.length; i++) {
      summaries[i].rank = i + 1;
    }

    const playerFaction = summaries.find((s) => s.id === this.playerFactionId) ?? null;
    const pObj = this.factionsById[this.playerFactionId];

    const playerEconomy: PlayerEconomySnapshot | null = pObj
      ? {
          gold: Math.floor(pObj.gold),
          goldPerSec: pObj.goldPerSec,
          grossGoldPerSec: pObj.goldPerSec + pObj.upkeepPerSec,
          upkeepPerSec: pObj.upkeepPerSec,
          tradeBonusPct: Math.round(pObj.allies.length * DIPLOMACY.TRADE_GOLD_BONUS_PER_ALLY * 100),
          civCount: pObj.civCount,
          milCount: pObj.milCount,
          fortCount: pObj.fortCount,
          radarCount: pObj.radarCount,
          cityCount: pObj.cityCount,
          aaBatteryCount: pObj.aaBatteryCount,
          civCost: computeFactoryCost(BuildingType.CIV_FACTORY, pObj.civCount, pObj.factoryCostMult),
          milCost: computeFactoryCost(BuildingType.MIL_FACTORY, pObj.milCount, pObj.factoryCostMult),
          fortCost: computeFactoryCost(BuildingType.FORT, pObj.fortCount),
          radarCost: computeFactoryCost(BuildingType.RADAR, pObj.radarCount),
          cityCost: computeFactoryCost(BuildingType.CITY, pObj.cityCount, pObj.factoryCostMult),
          aaBatteryCost: computeFactoryCost(BuildingType.AA_BATTERY, pObj.aaBatteryCount),
          radarUnlocked: pObj.radarUnlocked,
          aaUnlocked: pObj.completedTechs.includes('mil_aa_1'),
          airUnlocked: pObj.completedTechs.includes('mil_air_1'),
          milCapacity: pObj.milCapacity,
          prodPerSecTotal: pObj.prodPerSecTotal,
          unitCap: pObj.unitCap,
          totalUnits: getTotalUnitCount(pObj),
          units: { ...pObj.units },
          productionQueue: pObj.productionQueue.map((q) => ({ ...q })),
          autoProduce: pObj.autoProduce,
          airStrikeCooldownSec: Math.max(
            0,
            AIR_STRIKE.COOLDOWN_SEC - (this.tickCount - pObj.lastAirStrikeTick) / TICK_RATE
          ),
          stockCap: pObj.stockCap,
          sliders: { ...pObj.sliders },
          locks: { ...pObj.locks },
          unlockedLines: { ...pObj.unlockedLines },
          efficiency: { ...pObj.efficiency },
          stocks: { ...pObj.stocks },
          prodPerSec: { ...pObj.prodPerSec },
          netFlowPerSec: { ...pObj.netFlowPerSec },
          useStock: { ...pObj.useStock },
        }
      : null;

    const playerDiplomacy: PlayerDiplomacySnapshot | null = pObj
      ? {
          allies: pObj.allies
            .map((id) => this.factionsById[id])
            .filter((f): f is Faction => Boolean(f))
            .map((f) => ({
              id: f.id,
              name: f.name,
              colorHex: f.color.hex,
              troops: Math.floor(f.troops),
              maxTroops: Math.floor(f.maxTroops),
              alive: f.alive,
            })),
          incomingOffers: this.diplomacy.pendingOffers
            .filter((o) => o.toId === pObj.id)
            .map((o) => ({ ...o })),
          outgoingTargetIds: this.diplomacy.pendingOffers
            .filter((o) => o.fromId === pObj.id)
            .map((o) => o.toId),
          isTraitor: this.diplomacy.isTraitor(pObj, this.tickCount),
          traitorSecLeft: this.diplomacy.getTraitorSecondsLeft(pObj, this.tickCount),
          tradeBonusPct: Math.round(pObj.allies.length * DIPLOMACY.TRADE_GOLD_BONUS_PER_ALLY * 100),
        }
      : null;

    const playerTech: PlayerTechSnapshot | null = pObj
      ? {
          completedTechs: [...pObj.completedTechs],
          activeMilTech: pObj.activeMilTech ? { ...pObj.activeMilTech } : null,
          activeCivTech: pObj.activeCivTech ? { ...pObj.activeCivTech } : null,
          maxTroops: Math.floor(pObj.maxTroops),
          troops: Math.floor(pObj.troops),
          gold: Math.floor(pObj.gold),
          intelProductionUnlocked: pObj.intelProductionUnlocked,
          intelAlertUnlocked: pObj.intelAlertUnlocked,
        }
      : null;

    const playerAttacks: AttackSummary[] = [];
    for (let i = 0; i < this.combat.activeAttacks.length; i++) {
      const a = this.combat.activeAttacks[i];
      if (a.attackerId !== this.playerFactionId) continue;
      const target = a.targetId !== 0 ? this.factionsById[a.targetId] : undefined;
      playerAttacks.push({
        id: a.id,
        targetId: a.targetId,
        targetName: target ? target.name : 'Territoire neutre',
        targetColorHex: target ? target.color.hex : '#94a3b8',
        remainingTroops: Math.floor(a.remainingTroops),
        initialTroops: Math.floor(a.initialTroops),
      });
    }

    const playerTransports: NavalSummary[] = [];
    for (let i = 0; i < this.combat.navalTransports.length; i++) {
      const tr = this.combat.navalTransports[i];
      if (tr.attackerId !== this.playerFactionId) continue;
      const target = tr.targetId !== 0 ? this.factionsById[tr.targetId] : undefined;
      const totalSegs = Math.max(1, tr.waypoints.length - 1);
      playerTransports.push({
        id: tr.id,
        targetId: tr.targetId,
        targetName: target ? target.name : 'Côte neutre',
        targetColorHex: target ? target.color.hex : '#38bdf8',
        troops: Math.floor(tr.troops),
        progress: (tr.segmentIndex + tr.segmentProgress) / totalSegs,
      });
    }

    const winner = this.winnerId !== null ? this.factionsById[this.winnerId] : undefined;

    const playerStats: PlayerStatsSnapshot | null = pObj
      ? {
          totalProduced: {
            ground: Math.round(pObj.totalProduced.ground),
            air: Math.round(pObj.totalProduced.air),
            aa: Math.round(pObj.totalProduced.aa),
          },
          troopsLost: Math.round(pObj.totalTroopsLost),
          enemyKilled: Math.round(pObj.totalEnemyKilled),
          encircledTiles: pObj.encircledTileCount,
        }
      : null;

    return {
      phase: this.phase,
      mapPreset: this.mapPreset,
      isMultiplayer: this.isMultiplayer,
      seed: this.seed,
      tickCount: this.tickCount,
      elapsedSec: this.tickCount / TICK_RATE,
      totalLandTiles: this.grid.totalLandTiles,
      playerFaction,
      playerEconomy,
      playerTech,
      playerDiplomacy,
      factions: summaries,
      playerAttacks,
      playerTransports,
      feedEvents: [...this.feedEvents],
      history: this.history,
      playerStats,
      winnerId: this.winnerId,
      winnerName: winner ? winner.name : null,
      playerWon: this.phase === 'ENDED' && this.winnerId === this.playerFactionId,
    };
  }
}
