import {
  AI,
  BuildingType,
  ECONOMY,
  NATION_COLORS,
  TERRAIN_STATS,
  TICK_RATE,
  TROOPS,
  TerrainType,
  VICTORY_LAND_SHARE,
  type BuildingTypeId,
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
  Faction,
  FactionSummary,
  GamePhase,
  GameSnapshot,
  NavalSummary,
  PlayerEconomySnapshot,
  ProductionLine,
  TileHoverInfo,
} from './types';

/**
 * Pure simulation engine (zero DOM dependencies).
 * Fixed-timestep loop runs at TICK_RATE (10 ticks/s = 100 ms/tick).
 */
export class GameEngine {
  grid!: MapGrid;
  readonly combat = new CombatSystem();
  readonly economy = new EconomySystem();
  readonly ai = new AIController();

  factions: Faction[] = [];
  factionsById: (Faction | undefined)[] = [];
  phase: GamePhase = 'SPAWN';
  seed = 1337;
  botCount: number = AI.DEFAULT_BOT_COUNT;
  playerName = 'République';
  playerColorIndex = 0;
  playerFactionId = 1;
  winnerId: number | null = null;
  tickCount = 0;

  private rng = new Mulberry32(1337);
  /** Incremented whenever a new terrain grid is generated so the renderer rebuilds base terrain. */
  mapVersion = 0;

  constructor(options?: EngineResetOptions) {
    this.reset(options);
  }

  private bindGridHooks(): void {
    this.grid.onOwnerChanged = (idx, oldOwnerId, newOwnerId) => {
      this.economy.onTileCaptured(
        this.grid,
        idx,
        oldOwnerId,
        newOwnerId,
        this.factionsById,
        this.tickCount,
        this.rng
      );
    };
  }

  reset(options?: EngineResetOptions): void {
    this.seed = options?.seed ?? Math.floor(Math.random() * 999999) + 1;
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
    this.grid = generateMap(this.seed);
    this.bindGridHooks();
    this.mapVersion++;
    this.combat.reset();
    this.economy.reset();
    this.factions = [];
    this.factionsById = [];
    this.phase = 'SPAWN';
    this.winnerId = null;
    this.tickCount = 0;
  }

  setPlayerConfig(playerName: string, playerColorIndex: number, botCount: number): void {
    if (this.phase !== 'SPAWN') return;
    this.playerName = playerName.trim() || 'République';
    this.playerColorIndex =
      ((playerColorIndex % NATION_COLORS.length) + NATION_COLORS.length) % NATION_COLORS.length;
    this.botCount = Math.min(AI.MAX_BOT_COUNT, Math.max(AI.MIN_BOT_COUNT, botCount));
  }

  /** Claims a circular land patch for a newly spawned faction. */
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

    const playerColor = NATION_COLORS[this.playerColorIndex] ?? NATION_COLORS[0];
    const player: Faction = {
      id: 1,
      name: this.playerName,
      isPlayer: true,
      color: playerColor,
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

    this.economy.initFactionEconomy(player);
    this.factions = [player];
    this.factionsById = [undefined, player];
    this.playerFactionId = player.id;

    this.claimDisc(player, cx, cy, TROOPS.SPAWN_RADIUS);
    player.maxTroops = TROOPS.BASE_CAP + player.tileCount * TROOPS.TROOPS_PER_TILE;

    this.ai.spawnBots(
      this.grid,
      this.economy,
      this.factions,
      this.factionsById,
      this.botCount,
      playerColor.hex,
      { x: cx, y: cy },
      this.rng,
      (f, bx, by, r) => this.claimDisc(f, bx, by, r)
    );

    this.phase = 'PLAYING';
    this.grid.fullDirty = true;
    return { ok: true };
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

    if (this.phase !== 'PLAYING') {
      return { ok: false, reason: 'INVALID_PHASE' };
    }

    const player = this.factionsById[this.playerFactionId];
    if (!player || !player.alive) {
      return { ok: false, reason: 'FACTION_DEAD' };
    }

    const idx = this.grid.index(cx, cy);
    if (this.grid.terrain[idx] === TerrainType.WATER) {
      return { ok: false, reason: 'WATER_TILE' };
    }

    const targetId = this.grid.owner[idx];
    if (targetId === player.id) {
      return { ok: false, reason: 'SELF_TILE' };
    }

    return this.combat.launchAttack(
      this.grid,
      this.factionsById,
      player,
      targetId,
      attackRatio,
      this.tickCount,
      cx,
      cy
    );
  }

  // --- Player Economy Commands (strictly delegated from UI) ---

  setPlayerSlider(line: ProductionLine, targetPct: number): void {
    const player = this.factionsById[this.playerFactionId];
    if (!player || !player.alive) return;
    this.economy.setFactionSlider(player, line, targetPct);
  }

  togglePlayerSliderLock(line: ProductionLine): void {
    const player = this.factionsById[this.playerFactionId];
    if (!player || !player.alive) return;
    this.economy.toggleFactionSliderLock(player, line);
  }

  togglePlayerStockUse(line: ProductionLine): void {
    const player = this.factionsById[this.playerFactionId];
    if (!player || !player.alive) return;
    this.economy.toggleFactionStockUse(player, line);
  }

  canPlacePlayerBuilding(type: BuildingTypeId, worldX: number, worldY: number): ActionResult {
    if (this.phase !== 'PLAYING') return { ok: false, reason: 'INVALID_PHASE' };
    const player = this.factionsById[this.playerFactionId];
    if (!player) return { ok: false, reason: 'FACTION_DEAD' };
    return this.economy.canPlaceBuilding(this.grid, player, type, worldX, worldY);
  }

  placePlayerBuilding(type: BuildingTypeId, worldX: number, worldY: number): ActionResult {
    if (this.phase !== 'PLAYING') return { ok: false, reason: 'INVALID_PHASE' };
    const player = this.factionsById[this.playerFactionId];
    if (!player) return { ok: false, reason: 'FACTION_DEAD' };
    return this.economy.placeBuilding(this.grid, player, type, worldX, worldY);
  }

  cancelPlayerAttack(attackId: number): boolean {
    return this.combat.cancelAttack(attackId, this.playerFactionId, this.factionsById);
  }

  cancelPlayerNaval(navalId: number): boolean {
    return this.combat.cancelNaval(navalId, this.playerFactionId, this.factionsById);
  }

  /**
   * Advances simulation by exactly 1 fixed tick (100 ms).
   */
  stepTick(): void {
    if (this.phase !== 'PLAYING') return;

    this.tickCount++;
    const dtSec = 1 / TICK_RATE;

    // 1. Update troop caps and logistic regeneration
    for (let i = 0; i < this.factions.length; i++) {
      const f = this.factions[i];
      if (!f.alive) continue;
      f.maxTroops = TROOPS.BASE_CAP + f.tileCount * TROOPS.TROOPS_PER_TILE;
      const delta = computeLogisticGrowth(f.troops, f.maxTroops, dtSec);
      f.troops = Math.min(f.maxTroops, f.troops + delta);
      f.troopsPerSec = delta * TICK_RATE;
    }

    // 2. Process active offensives and naval invasions (triggers building capture/destruction hooks)
    this.combat.tick(this.grid, this.factions, this.factionsById, this.tickCount, this.rng);

    // 3. Process economy, efficiency recovery, and stock production
    this.economy.tick(this.factions, dtSec, this.tickCount);

    // 4. Process bot decisions
    this.ai.tick(
      this.grid,
      this.combat,
      this.economy,
      this.factions,
      this.factionsById,
      this.tickCount,
      this.rng
    );

    // 5. Periodically refresh label positions so they stay inside each nation's territory
    if (this.tickCount % 5 === 0) {
      this.refreshLabels();
    }

    // 6. Check victory / defeat conditions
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
        return;
      }
    }

    if (aliveCount === 1 && soleSurvivor) {
      this.winnerId = soleSurvivor.id;
      this.phase = 'ENDED';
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

    const playerFaction = summaries.find((s) => s.isPlayer) ?? null;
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
