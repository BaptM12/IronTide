import {
  AI,
  AI_ARCHETYPES,
  AI_NATION_NAMES,
  AIR_STRIKE,
  BuildingType,
  ECONOMY,
  NATION_COLORS,
  TACTICAL_COMBAT,
  TICK_RATE,
  TROOPS,
  TerrainType,
  type AIArchetype,
  type BuildingTypeId,
  type TechId,
  type UnitTypeId,
} from '../config/balance';
import type { CombatSystem } from './CombatSystem';
import { computeFactoryCost, type EconomySystem } from './EconomySystem';
import type { MapGrid } from './MapGrid';
import type { Mulberry32 } from './prng';
import type { TechSystem } from './TechSystem';
import type { Faction } from './types';

/**
 * Phase 4 adaptive AI controller with 4 archetypes:
 * - industrial: prioritizes Civilian factories & industry techs
 * - land_blitz: favors ground production (70%+) & ground/blitz techs
 * - sky_lord: rushes aviation techs & favors air (60%+)
 * - fortress: builds Forts, unlocks AA early, picks attrition doctrine
 *
 * Reactive rules (SPEC.md §8):
 * - Never sacrifices troops for military tech while under attack or < 45% troop cap
 * - Shifts >= 35% to AA (or prioritizes AA tech) when struck by enemy aviation
 */
export class AIController {
  spawnBots(
    grid: MapGrid,
    economy: EconomySystem,
    tech: TechSystem,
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
      const archetype: AIArchetype = AI_ARCHETYPES[b % AI_ARCHETYPES.length];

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
        encircledTileCount: 0,
        coastalCount: 0,
        peakTileCount: 0,
        totalProduced: { ground: 0, air: 0, aa: 0 },
        totalTroopsLost: 0,
        totalEnemyKilled: 0,
        capitalX: spawnX,
        capitalY: spawnY,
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
        minX: spawnX,
        maxX: spawnX,
        minY: spawnY,
        maxY: spawnY,
        labelX: spawnX,
        labelY: spawnY,
        archetype,
        nextDecisionTick: rng.int(4, AI.DECISION_INTERVAL_MAX_TICKS),
        lastAttackedTick: -999,
        lastHitByAirTick: -999,
      };

      economy.initFactionEconomy(faction);
      tech.initFactionTech(faction);
      factions.push(faction);
      factionsById[id] = faction;
      claimDisc(faction, spawnX, spawnY, TROOPS.SPAWN_RADIUS);
      faction.maxTroops = TROOPS.BASE_CAP + faction.tileCount * TROOPS.TROOPS_PER_TILE;
      placed.push({ x: spawnX, y: spawnY });
    }
  }

  /** Exposed helper for unit tests to verify reactive AA and safety gates. */
  evaluateTechAndSliders(
    bot: Faction,
    economy: EconomySystem,
    tech: TechSystem,
    tickNumber: number
  ): void {
    const fillRatio = bot.maxTroops > 0 ? bot.troops / bot.maxTroops : 0;
    const underAttack = tickNumber - bot.lastAttackedTick < 40;
    const hitByAir = tickNumber - bot.lastHitByAirTick < 60;

    // 1. Reactive AA slider shift if hit by enemy aviation
    if (hitByAir && bot.unlockedLines.aa && bot.sliders.aa < 35) {
      economy.setFactionSlider(bot, 'aa', 40);
    } else if (!hitByAir) {
      // Soft archetype slider targets for unlocked lines
      if (bot.archetype === 'sky_lord' && bot.unlockedLines.air && bot.sliders.air < 55) {
        economy.setFactionSlider(bot, 'air', 60);
      } else if (bot.archetype === 'fortress' && bot.unlockedLines.aa && bot.sliders.aa < 35) {
        economy.setFactionSlider(bot, 'aa', 40);
      } else if (bot.archetype === 'land_blitz' && bot.unlockedLines.air && bot.sliders.ground < 65) {
        economy.setFactionSlider(bot, 'ground', 70);
      }
    }

    // 2. Civilian tech (Gold-funded, no troop risk)
    if (!bot.activeCivTech) {
      const civOrder: TechId[] =
        bot.archetype === 'industrial'
          ? ['civ_ind_1', 'civ_log_1', 'civ_ind_2', 'civ_log_2', 'civ_ind_3', 'civ_log_3']
          : ['civ_log_1', 'civ_ind_1', 'civ_log_2', 'civ_ind_2', 'civ_int_1', 'civ_log_3'];
      for (const id of civOrder) {
        if (tech.startTech(bot, id).ok) break;
      }
    }

    // 3. Military tech: NEVER sacrifice troops while under attack or below 45% troop cap
    if (!bot.activeMilTech && !underAttack && fillRatio >= AI.TECH_SAFE_TROOP_RATIO) {
      let milOrder: TechId[];
      if (hitByAir && !bot.unlockedLines.aa) {
        milOrder = ['mil_aa_1', 'mil_aa_2', 'mil_ground_1', 'mil_doc_attrition'];
      } else if (bot.archetype === 'sky_lord') {
        milOrder = ['mil_air_1', 'mil_air_2', 'mil_ground_1', 'mil_doc_blitz', 'mil_air_3'];
      } else if (bot.archetype === 'fortress') {
        milOrder = ['mil_aa_1', 'mil_doc_attrition', 'mil_ground_1', 'mil_aa_2', 'mil_aa_3'];
      } else if (bot.archetype === 'land_blitz') {
        milOrder = ['mil_ground_1', 'mil_ground_2', 'mil_doc_blitz', 'mil_ground_3', 'mil_aa_1'];
      } else {
        milOrder = ['mil_ground_1', 'mil_air_1', 'mil_aa_1', 'mil_doc_attrition', 'mil_ground_2'];
      }

      for (const id of milOrder) {
        if (tech.startTech(bot, id).ok) break;
      }
    }
  }

  tick(
    grid: MapGrid,
    combat: CombatSystem,
    economy: EconomySystem,
    tech: TechSystem,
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

      this.evaluateTechAndSliders(bot, economy, tech, tickNumber);
      this.tryBuildStructure(grid, economy, bot, rng);
      this.tryQueueUnit(bot, economy, tickNumber);
      this.tryLaunchAirStrike(grid, combat, bot, factionsById, tickNumber);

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

      if (!expandingNeutral && fillRatio >= AI.NEUTRAL_EXPAND_TROOP_RATIO) {
        if (combat.hasSharedBorder(grid, bot, 0, undefined)) {
          combat.launchAttack(grid, factionsById, bot, 0, rng.range(0.32, 0.5), tickNumber);
          continue;
        }
      }

      if (fillRatio >= AI.ENEMY_ATTACK_TROOP_RATIO) {
        const neighborId = this.pickWeakestNeighbor(grid, bot, factionsById, rng);
        if (neighborId !== null) {
          const target = factionsById[neighborId];
          if (target && target.alive) {
            const advantage = bot.troops / Math.max(100, target.troops);
            if (advantage > 0.72 || fillRatio > 0.78) {
              combat.launchAttack(
                grid,
                factionsById,
                bot,
                neighborId,
                rng.range(0.3, 0.45),
                tickNumber
              );
              continue;
            }
          }
        }
      }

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

  private tryQueueUnit(
    bot: Faction,
    economy: EconomySystem,
    tickNumber: number
  ): void {
    if (bot.productionQueue.length >= 2 || bot.gold < 75) return;
    const hitByAir = tickNumber - bot.lastHitByAirTick < 120;

    let desired: UnitTypeId = 'tank';
    if (hitByAir && bot.completedTechs.includes('mil_aa_1') && bot.units.aa < 2) {
      desired = 'aa';
    } else if (bot.archetype === 'sky_lord' && bot.completedTechs.includes('mil_air_1') && bot.units.aircraft < 2) {
      desired = 'aircraft';
    } else if (bot.archetype === 'fortress') {
      if (bot.completedTechs.includes('mil_aa_1') && bot.units.aa < 2) desired = 'aa';
      else desired = bot.units.artillery <= bot.units.tank ? 'artillery' : 'tank';
    } else if (bot.archetype === 'land_blitz') {
      desired = bot.units.tank <= bot.units.artillery * 2 ? 'tank' : 'artillery';
    } else {
      desired = bot.units.tank <= bot.units.artillery ? 'tank' : 'artillery';
    }

    economy.queueUnit(bot, desired);
  }

  private tryLaunchAirStrike(
    grid: MapGrid,
    combat: CombatSystem,
    bot: Faction,
    factionsById: readonly (Faction | undefined)[],
    tickNumber: number
  ): void {
    if (bot.units.aircraft <= 0) return;
    // Bots launch at most 1 deliberate Air Strike every 18-24s on active non-ally enemies
    const minInterval = (AIR_STRIKE.COOLDOWN_SEC + 8) * TICK_RATE;
    if (tickNumber - bot.lastAirStrikeTick < minInterval) return;

    const active = combat.activeAttacks.find(
      (a) =>
        a.targetId !== 0 &&
        ((a.attackerId === bot.id && !bot.allies.includes(a.targetId)) ||
          (a.targetId === bot.id && !bot.allies.includes(a.attackerId)))
    );
    if (!active) return;

    const enemyId = active.attackerId === bot.id ? active.targetId : active.attackerId;
    const enemy = factionsById[enemyId];
    if (!enemy || !enemy.alive) return;

    combat.launchAirStrike(grid, factionsById, bot, enemy.capitalX, enemy.capitalY, tickNumber);
  }

  private tryBuildStructure(
    grid: MapGrid,
    economy: EconomySystem,
    bot: Faction,
    rng: Mulberry32
  ): void {
    if (bot.tileCount < 25) return;

    let type: BuildingTypeId = BuildingType.CIV_FACTORY;
    const hasAA = bot.completedTechs.includes('mil_aa_1');
    if (hasAA && bot.aaBatteryCount < 1 && bot.gold >= 160 && bot.archetype !== 'land_blitz') {
      type = BuildingType.AA_BATTERY;
    } else if (bot.cityCount < 1 && bot.tileCount >= 65) {
      type = BuildingType.CITY;
    } else if (bot.archetype === 'industrial') {
      if (bot.cityCount < 2 && bot.civCount >= 2) type = BuildingType.CITY;
      else type = bot.civCount <= bot.milCount + 1 ? BuildingType.CIV_FACTORY : BuildingType.MIL_FACTORY;
    } else if (bot.archetype === 'fortress' && bot.civCount >= 1 && bot.fortCount < 2) {
      type = BuildingType.FORT;
    } else {
      type = bot.civCount <= bot.milCount ? BuildingType.CIV_FACTORY : BuildingType.MIL_FACTORY;
    }

    const existing =
      type === BuildingType.CIV_FACTORY
        ? bot.civCount
        : type === BuildingType.MIL_FACTORY
          ? bot.milCount
          : type === BuildingType.CITY
            ? bot.cityCount
            : type === BuildingType.AA_BATTERY
              ? bot.aaBatteryCount
              : bot.fortCount;
    const cost = computeFactoryCost(type, existing, bot.factoryCostMult);
    if (bot.gold < cost) return;

    for (let attempt = 0; attempt < 18; attempt++) {
      const tx = rng.int(bot.minX, bot.maxX);
      const ty = rng.int(bot.minY, bot.maxY);
      const idx = grid.index(tx, ty);
      if (grid.owner[idx] !== bot.id || grid.building[idx] !== 0) continue;
      if (type !== BuildingType.FORT && attempt < 10 && grid.isBorderPixel(idx)) continue;

      if (economy.placeBuilding(grid, bot, type, tx, ty).ok) return;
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
      if (bot.allies.includes(nId)) continue;
      const score = f.troops * (0.85 + rng.next() * 0.3);
      if (score < bestScore) {
        bestScore = score;
        bestId = nId;
      }
    }

    return bestId;
  }
}
