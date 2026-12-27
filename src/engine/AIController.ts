import {
  AI,
  AI_NATION_NAMES,
  BuildingType,
  ECONOMY,
  NATION_COLORS,
  TACTICAL_COMBAT,
  TROOPS,
  TerrainType,
} from '../config/balance';
import type { CombatSystem } from './CombatSystem';
import { computeFactoryCost, type EconomySystem } from './EconomySystem';
import type { MapGrid } from './MapGrid';
import type { Mulberry32 } from './prng';
import type { Faction, ProductionSliders } from './types';

const AI_SLIDER_PROFILES: readonly ProductionSliders[] = [
  { ground: 60, air: 25, aa: 15 },
  { ground: 70, air: 20, aa: 10 },
  { ground: 45, air: 40, aa: 15 },
  { ground: 50, air: 20, aa: 30 },
];

/**
 * Phase 2 AI controller:
 * - Spawns bots well-spaced across land tiles with varied production slider profiles
 * - Builds Civilian and Military factories when Gold allows
 * - Expands into neutral land early
 * - Attacks weaker neighboring nations when healthy
 * - Attempts occasional naval hops when landlocked near troop cap
 */
export class AIController {
  spawnBots(
    grid: MapGrid,
    economy: EconomySystem,
    factions: Faction[],
    factionsById: (Faction | undefined)[],
    botCount: number,
    playerColorHex: string,
    playerPos: { x: number; y: number },
    rng: Mulberry32,
    claimDisc: (faction: Faction, cx: number, cy: number, radius: number) => void
  ): void {
    const usedColors = new Set<string>([playerColorHex]);
    const availableColors = NATION_COLORS.filter((c) => !usedColors.has(c.hex));
    const availableNames = [...AI_NATION_NAMES];

    // Shuffle names & colors deterministically
    for (let i = availableNames.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      [availableNames[i], availableNames[j]] = [availableNames[j], availableNames[i]];
    }
    for (let i = availableColors.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      [availableColors[i], availableColors[j]] = [availableColors[j], availableColors[i]];
    }

    const placed: { x: number; y: number }[] = [playerPos];
    let minDist: number = AI.MIN_SPAWN_DISTANCE;

    for (let b = 0; b < botCount; b++) {
      let spawnX = -1;
      let spawnY = -1;

      for (let relax = 0; relax < 4 && spawnX < 0; relax++) {
        const curMinDistSq = minDist * minDist;
        for (let attempt = 0; attempt < 250; attempt++) {
          const x = rng.int(12, grid.width - 13);
          const y = rng.int(12, grid.height - 13);
          const idx = grid.index(x, y);
          if (grid.terrain[idx] === TerrainType.WATER || grid.owner[idx] !== 0) continue;

          let tooClose = false;
          for (let p = 0; p < placed.length; p++) {
            const dx = x - placed[p].x;
            const dy = y - placed[p].y;
            if (dx * dx + dy * dy < curMinDistSq) {
              tooClose = true;
              break;
            }
          }
          if (tooClose) continue;

          spawnX = x;
          spawnY = y;
          break;
        }
        if (spawnX < 0) {
          minDist = Math.max(16, minDist * 0.72);
        }
      }

      if (spawnX < 0) break;

      const id = factions.length + 1;
      const color = availableColors[b % availableColors.length] ?? NATION_COLORS[b % NATION_COLORS.length];
      const name = availableNames[b % availableNames.length] ?? `Bot ${b + 1}`;
      const profile = AI_SLIDER_PROFILES[b % AI_SLIDER_PROFILES.length];

      const faction: Faction = {
        id,
        name,
        isPlayer: false,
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
        sliders: { ...profile },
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
        minX: spawnX,
        maxX: spawnX,
        minY: spawnY,
        maxY: spawnY,
        labelX: spawnX,
        labelY: spawnY,
        nextDecisionTick: rng.int(4, AI.DECISION_INTERVAL_MAX_TICKS),
        lastAttackedTick: -999,
      };

      economy.initFactionEconomy(faction, profile);
      factions.push(faction);
      factionsById[id] = faction;
      claimDisc(faction, spawnX, spawnY, TROOPS.SPAWN_RADIUS);
      faction.maxTroops = TROOPS.BASE_CAP + faction.tileCount * TROOPS.TROOPS_PER_TILE;
      placed.push({ x: spawnX, y: spawnY });
    }
  }

  tick(
    grid: MapGrid,
    combat: CombatSystem,
    economy: EconomySystem,
    factions: Faction[],
    factionsById: readonly (Faction | undefined)[],
    tickNumber: number,
    rng: Mulberry32
  ): void {
    for (let i = 0; i < factions.length; i++) {
      const bot = factions[i];
      if (bot.isPlayer || !bot.alive) continue;
      if (tickNumber < bot.nextDecisionTick) continue;

      bot.nextDecisionTick =
        tickNumber + rng.int(AI.DECISION_INTERVAL_MIN_TICKS, AI.DECISION_INTERVAL_MAX_TICKS);

      // 0. Economy: build Civilian early, then alternate with Military factories
      this.tryBuildFactory(grid, economy, bot, rng);

      const fillRatio = bot.maxTroops > 0 ? bot.troops / bot.maxTroops : 0;
      const underAttack = tickNumber - bot.lastAttackedTick < 25;

      if (underAttack && fillRatio < AI.UNDER_ATTACK_SAFE_RATIO) {
        continue;
      }

      let activeCount = 0;
      let expandingNeutral = false;
      for (let a = 0; a < combat.activeAttacks.length; a++) {
        const atk = combat.activeAttacks[a];
        if (atk.attackerId === bot.id) {
          activeCount++;
          if (atk.targetId === 0) expandingNeutral = true;
        }
      }
      if (activeCount >= 2) continue;

      // 1. Prefer neutral expansion when available and healthy
      if (!expandingNeutral && fillRatio >= AI.NEUTRAL_EXPAND_TROOP_RATIO) {
        const hasNeutral = combat.hasSharedBorder(grid, bot, 0, undefined);
        if (hasNeutral) {
          const ratio = rng.range(0.32, 0.5);
          combat.launchAttack(grid, factionsById, bot, 0, ratio, tickNumber);
          continue;
        }
      }

      // 2. Attack weakest neighboring faction
      if (fillRatio >= AI.ENEMY_ATTACK_TROOP_RATIO) {
        const neighborId = this.pickWeakestNeighbor(grid, bot, factionsById, rng);
        if (neighborId !== null) {
          const target = factionsById[neighborId];
          if (target && target.alive) {
            const advantage = bot.troops / Math.max(100, target.troops);
            if (advantage > 0.72 || fillRatio > 0.78) {
              const ratio = rng.range(0.3, 0.45);
              combat.launchAttack(grid, factionsById, bot, neighborId, ratio, tickNumber);
              continue;
            }
          }
        }
      }

      // 3. Landlocked island hop: occasional naval expansion toward random neutral coast
      if (fillRatio >= AI.NAVAL_EXPAND_TROOP_RATIO && bot.coastalCount > 0) {
        const hasAnyNaval = combat.navalTransports.some((n) => n.attackerId === bot.id);
        if (!hasAnyNaval) {
          for (let tries = 0; tries < 10; tries++) {
            const rx = rng.int(10, grid.width - 11);
            const ry = rng.int(10, grid.height - 11);
            const idx = grid.index(rx, ry);
            if (grid.isCoastal[idx] === 1 && grid.owner[idx] === 0) {
              const res = combat.launchAttack(grid, factionsById, bot, 0, 0.35, tickNumber, rx, ry);
              if (res.ok) break;
            }
          }
        }
      }
    }
  }

  private tryBuildFactory(
    grid: MapGrid,
    economy: EconomySystem,
    bot: Faction,
    rng: Mulberry32
  ): void {
    // Keep soft cap so tiny bots don't clutter their heartland
    if (bot.tileCount < 25) return;

    const wantCiv = bot.civCount <= bot.milCount;
    const type = wantCiv ? BuildingType.CIV_FACTORY : BuildingType.MIL_FACTORY;
    const count = wantCiv ? bot.civCount : bot.milCount;
    const cost = computeFactoryCost(type, count);
    if (bot.gold < cost) return;

    const spanX = bot.maxX - bot.minX;
    const spanY = bot.maxY - bot.minY;
    if (spanX <= 0 || spanY <= 0) return;

    for (let attempt = 0; attempt < 18; attempt++) {
      const tx = rng.int(bot.minX, bot.maxX);
      const ty = rng.int(bot.minY, bot.maxY);
      const idx = grid.index(tx, ty);
      if (grid.owner[idx] !== bot.id || grid.building[idx] !== 0) continue;
      // Slightly prefer interior tiles so factories survive border skirmishes
      if (attempt < 10 && grid.isBorderPixel(idx)) continue;

      const res = economy.placeBuilding(grid, bot, type, tx, ty);
      if (res.ok) return;
    }
  }

  private pickWeakestNeighbor(
    grid: MapGrid,
    bot: Faction,
    factionsById: readonly (Faction | undefined)[],
    rng: Mulberry32
  ): number | null {
    const w = grid.width;
    const h = grid.height;
    const owner = grid.owner;
    const terrain = grid.terrain;

    const x0 = Math.max(0, bot.minX - 1);
    const x1 = Math.min(w - 1, bot.maxX + 1);
    const y0 = Math.max(0, bot.minY - 1);
    const y1 = Math.min(h - 1, bot.maxY + 1);

    const span = Math.max(x1 - x0, y1 - y0);
    const step = span > 140 ? 3 : span > 70 ? 2 : 1;

    const seen = new Set<number>();
    const botId = bot.id;

    for (let y = y0; y <= y1; y += step) {
      const row = y * w;
      for (let x = x0; x <= x1; x += step) {
        const idx = row + x;
        if (owner[idx] !== botId) continue;

        if (x > 0 && terrain[idx - 1] !== TerrainType.WATER) {
          const n = owner[idx - 1];
          if (n !== 0 && n !== botId) seen.add(n);
        }
        if (x < w - 1 && terrain[idx + 1] !== TerrainType.WATER) {
          const n = owner[idx + 1];
          if (n !== 0 && n !== botId) seen.add(n);
        }
        if (y > 0 && terrain[idx - w] !== TerrainType.WATER) {
          const n = owner[idx - w];
          if (n !== 0 && n !== botId) seen.add(n);
        }
        if (y < h - 1 && terrain[idx + w] !== TerrainType.WATER) {
          const n = owner[idx + w];
          if (n !== 0 && n !== botId) seen.add(n);
        }
      }
    }

    if (seen.size === 0) return null;

    let bestId: number | null = null;
    let bestScore = Infinity;

    for (const nId of seen) {
      const f = factionsById[nId];
      if (!f || !f.alive) continue;
      const score = f.troops * (0.85 + rng.next() * 0.3);
      if (score < bestScore) {
        bestScore = score;
        bestId = nId;
      }
    }

    return bestId;
  }
}
