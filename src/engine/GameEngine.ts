import {
  AI,
  BuildingType,
  ECONOMY,
  NATION_COLORS,
  TACTICAL_COMBAT,
  TERRAIN_STATS,
  TICK_RATE,
  TROOPS,
  TerrainType,
  VICTORY_LAND_SHARE,
  type BuildingTypeId,
  type MapPresetId,
} from '../config/balance';
import { AIController } from './AIController';
import { CombatSystem, computeLogisticGrowth } from './CombatSystem';
import { EconomySystem, computeFactoryCost, getBuildingLabel } from './EconomySystem';
import { generateMap } from './MapGenerator';
import type { MapGrid } from './MapGrid';
import { Mulberry32 } from './prng';
import type {
  ActionResult,
  AttackSummary,
  EngineResetOptions,
  EngineSoundEvent,
  Faction,
  FactionSummary,
  GamePhase,
  GameSnapshot,
  MultiplayerCommand,
  MultiplayerPlayerConfig,
  NavalSummary,
  PlayerEconomySnapshot,
  ProductionLine,
  TileHoverInfo,
} from './types';

/**
 * Pure simulation engine (zero DOM dependencies).
 * Supports both Solo skirmish and deterministic Supabase lobby multiplayer.
 */
export class GameEngine {
  grid!: MapGrid;
  readonly combat = new CombatSystem();
  readonly economy = new EconomySystem();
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

  private rng = new Mulberry32(1337);
  private soundEvents: EngineSoundEvent[] = [];
  /** Incremented whenever a new terrain grid is generated so the renderer rebuilds base terrain. */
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
    this.factions = [];
    this.factionsById = [];
    this.humanFactionIds.clear();
    this.isMultiplayer = false;
    this.phase = 'SPAWN';
    this.winnerId = null;
    this.tickCount = 0;
    this.soundEvents = [];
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
      coastalCount: 0,
      peakTileCount: 0,
      gold: ECONOMY.STARTING_GOLD,
      goldPerSec: ECONOMY.BASE_GOLD_PER_SEC,
      civCount: 0,
      milCount: 0,
      milCapacity: ECONOMY.BASE_MIL_CAPACITY,
      stockCap: ECONOMY.BASE_STOCK_CAP,
      sliders: { ...ECONOMY.DEFAULT_SLIDERS },
      locks: { ground: false, air: false, aa: false },
      efficiency: {
        ground: ECONOMY.EFFICIENCY.START,
        air: ECONOMY.EFFICIENCY.START,
        aa: ECONOMY.EFFICIENCY.START,
      },
      stocks: { ground: 0, air: 0, aa: 0 },
      prodPerSec: { ground: 0, air: 0, aa: 0 },
      netFlowPerSec: { ground: 0, air: 0, aa: 0 },
      useStock: { ground: true, air: true, aa: true },
      techGroundBonus: TACTICAL_COMBAT.BASE_GROUND_BONUS,
      techAirBonus: TACTICAL_COMBAT.BASE_AIR_BONUS,
      techAAReduction: TACTICAL_COMBAT.BASE_AA_REDUCTION,
      techAALethalityMultiplier: TACTICAL_COMBAT.BASE_AA_LETHALITY_MULT,
      combatConsumed: { ground: 0, air: 0, aa: 0 },
      sumX: 0,
      sumY: 0,
      minX: cx,
      maxX: cx,
      minY: cy,
      maxY: cy,
      labelX: cx,
      labelY: cy,
      nextDecisionTick: 0,
      lastAttackedTick: -999,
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
    if (this.phase !== 'SPAWN') {
      return { ok: false, reason: 'INVALID_PHASE' };
    }
    const cx = Math.floor(worldX);
    const cy = Math.floor(worldY);
    if (!this.grid.inBounds(cx, cy)) {
      return { ok: false, reason: 'WATER_TILE' };
    }
    const idx = this.grid.index(cx, cy);
    if (this.grid.terrain[idx] === TerrainType.WATER) {
      return { ok: false, reason: 'WATER_TILE' };
    }

    const player = this.createFactionRecord(1, this.playerName, true, this.playerColorIndex, cx, cy);
    this.economy.initFactionEconomy(player);
    this.factions = [player];
    this.factionsById = [undefined, player];
    this.humanFactionIds = new Set([player.id]);
    this.playerFactionId = player.id;

    this.claimDisc(player, cx, cy, TROOPS.SPAWN_RADIUS);
    player.maxTroops = TROOPS.BASE_CAP + player.tileCount * TROOPS.TROOPS_PER_TILE;

    this.ai.spawnBots(
      this.grid,
      this.economy,
      this.factions,
      this.factionsById,
      this.botCount,
      player.color.hex,
      { x: cx, y: cy },
      this.rng,
      (f, bx, by, r) => this.claimDisc(f, bx, by, r)
    );

    this.phase = 'PLAYING';
    this.grid.fullDirty = true;
    this.emitSound('spawn');
    return { ok: true };
  }

  /**
   * Starts a deterministic multiplayer lobby match.
   * Every client running this with the same seed, mapPreset, and sorted players spawns identically.
   */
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
        // Fallback: first free land cell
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
        this.factions,
        this.factionsById,
        this.botCount,
        firstHumanColorHex,
        firstPos,
        this.rng,
        (f, bx, by, r) => this.claimDisc(f, bx, by, r)
      );
    }

    this.phase = 'PLAYING';
    this.grid.fullDirty = true;
    this.emitSound('spawn');
  }

  /**
   * Executes a command for any human faction (used locally AND for Realtime broadcast sync).
   */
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
    if (!this.grid.inBounds(cx, cy)) {
      return { ok: false, reason: 'WATER_TILE' };
    }
    if (this.phase === 'SPAWN') {
      return this.spawnPlayer(cx, cy);
    }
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

  stepTick(): void {
    if (this.phase !== 'PLAYING') return;

    this.tickCount++;
    const dtSec = 1 / TICK_RATE;

    // 1. Troop cap & logistic growth
    for (let i = 0; i < this.factions.length; i++) {
      const f = this.factions[i];
      if (!f.alive) continue;
      f.maxTroops = TROOPS.BASE_CAP + f.tileCount * TROOPS.TROOPS_PER_TILE;
      const delta = computeLogisticGrowth(f.troops, f.maxTroops, dtSec);
      f.troops = Math.min(f.maxTroops, f.troops + delta);
      f.troopsPerSec = delta * TICK_RATE;
    }

    // 2. Active combat & tactical consumption (fills faction.combatConsumed)
    this.combat.tick(
      this.grid,
      this.factions,
      this.factionsById,
      this.tickCount,
      this.rng,
      (ev) => this.emitSound(ev),
      this.playerFactionId
    );

    // 3. Economy, efficiency recovery, stock production & net flow (subtracts combatConsumed)
    this.economy.tick(this.factions, dtSec, this.tickCount);

    // 4. Bot decisions (skip human-controlled factions!)
    this.ai.tick(
      this.grid,
      this.combat,
      this.economy,
      this.factions.filter((f) => !this.humanFactionIds.has(f.id)),
      this.factionsById,
      this.tickCount,
      this.rng
    );

    // 5. Refresh nation labels
    if (this.tickCount % 5 === 0) {
      this.refreshLabels();
    }

    // 6. Victory / defeat check
    this.checkEndCondition();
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
      buildingType,
      buildingLabel: getBuildingLabel(buildingType),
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
          civCount: pObj.civCount,
          milCount: pObj.milCount,
          civCost: computeFactoryCost(BuildingType.CIV_FACTORY, pObj.civCount),
          milCost: computeFactoryCost(BuildingType.MIL_FACTORY, pObj.milCount),
          milCapacity: pObj.milCapacity,
          stockCap: pObj.stockCap,
          sliders: { ...pObj.sliders },
          locks: { ...pObj.locks },
          efficiency: { ...pObj.efficiency },
          stocks: { ...pObj.stocks },
          prodPerSec: { ...pObj.prodPerSec },
          netFlowPerSec: { ...pObj.netFlowPerSec },
          useStock: { ...pObj.useStock },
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
      factions: summaries,
      playerAttacks,
      playerTransports,
      winnerId: this.winnerId,
      winnerName: winner ? winner.name : null,
      playerWon: this.phase === 'ENDED' && this.winnerId === this.playerFactionId,
    };
  }
}
