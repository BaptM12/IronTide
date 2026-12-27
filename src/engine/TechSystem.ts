import { TACTICAL_COMBAT, TECH_MAP, type TechDefinition, type TechId } from '../config/balance';
import type { ActionResult, Faction } from './types';

/**
 * Military tech cost formula from SPEC.md §6.1:
 * cost = baseTroopCost + (maxTroops * percentageCost)
 */
export function computeMilitaryTechCost(tech: TechDefinition, maxTroops: number): number {
  if (tech.category !== 'military') return 0;
  const base = tech.baseTroopCost ?? 0;
  const pct = tech.percentageCost ?? 0;
  return Math.round(base + Math.max(0, maxTroops) * pct);
}

/**
 * Recomputes all tech-derived bonuses and line unlocks cleanly from `completedTechs`.
 * Pure and idempotent.
 */
export function recomputeTechBonuses(faction: Faction): void {
  const has = (id: TechId) => faction.completedTechs.includes(id);

  // Military branches
  faction.techGroundBonus =
    TACTICAL_COMBAT.BASE_GROUND_BONUS + (has('mil_ground_1') ? 0.15 : 0);
  faction.plainsSpeedMult = has('mil_ground_2') ? 1.2 : 1.0;
  faction.attackLossMult = has('mil_ground_3') ? 0.7 : 1.0;

  const airUnlocked = has('mil_air_1');
  faction.unlockedLines.air = airUnlocked;
  faction.techAirBonus = has('mil_air_2') ? 0.8 : airUnlocked ? 0.5 : 0;
  faction.tacticalBombing = has('mil_air_3');

  const aaUnlocked = has('mil_aa_1');
  faction.unlockedLines.aa = aaUnlocked;
  faction.techAAReduction = has('mil_aa_2') || has('mil_aa_3') ? 0.8 : aaUnlocked ? 0.6 : 0;
  faction.techAALethalityMultiplier = has('mil_aa_3')
    ? 3.5 // 1 + 3.5 = x4.5
    : has('mil_aa_2')
      ? 2.5 // 1 + 2.5 = x3.5
      : aaUnlocked
        ? 2.0
        : 0;
  faction.aaConsumptionMult = has('mil_aa_3') ? 0.7 : 1.0;

  // Doctrine (exclusive)
  faction.attackSpeedMult = has('mil_doc_blitz') ? 1.25 : 1.0;
  faction.stockConsumptionMult = has('mil_doc_blitz')
    ? 1.15
    : has('mil_doc_attrition')
      ? 0.75
      : 1.0;
  faction.globalDefenseMult = has('mil_doc_attrition') ? 1.15 : 1.0;

  // Civilian branches
  faction.civGoldMult = has('civ_ind_1') ? 1.2 : 1.0;
  faction.milCapMult = has('civ_ind_2') ? 1.25 : 1.0;
  faction.effClimbMult = has('civ_ind_3') ? 2.0 : 1.0;

  faction.stockCapMult = has('civ_log_1') ? 1.5 : 1.0;
  faction.factoryCostMult = has('civ_log_2') ? 0.85 : 1.0;
  faction.troopCapMult = has('civ_log_3') ? 1.2 : 1.0;

  faction.radarUnlocked = has('civ_int_1');
  faction.intelProductionUnlocked = has('civ_int_2');
  faction.intelAlertUnlocked = has('civ_int_3');
}

export function canStartTech(faction: Faction, techId: TechId): ActionResult {
  if (!faction.alive) return { ok: false, reason: 'FACTION_DEAD' };
  const tech = TECH_MAP[techId];
  if (!tech) return { ok: false, reason: 'INVALID_PHASE' };

  if (faction.completedTechs.includes(techId)) {
    return { ok: false, reason: 'TECH_ALREADY_DONE' };
  }

  if (tech.category === 'military' && faction.activeMilTech) {
    return { ok: false, reason: 'TECH_BUSY' };
  }
  if (tech.category === 'civilian' && faction.activeCivTech) {
    return { ok: false, reason: 'TECH_BUSY' };
  }

  if (tech.prereq && !faction.completedTechs.includes(tech.prereq)) {
    return { ok: false, reason: 'TECH_PREREQ' };
  }

  if (tech.exclusiveWith && faction.completedTechs.includes(tech.exclusiveWith)) {
    return { ok: false, reason: 'TECH_EXCLUSIVE' };
  }

  if (tech.category === 'military') {
    const cost = computeMilitaryTechCost(tech, faction.maxTroops);
    if (faction.troops < cost) return { ok: false, reason: 'INSUFFICIENT_TROOPS' };
  } else {
    const cost = tech.goldCost ?? 0;
    if (faction.gold < cost) return { ok: false, reason: 'INSUFFICIENT_GOLD' };
  }

  return { ok: true };
}

/**
 * Pure dual tech tree system (1 simultaneous military slot + 1 civilian slot).
 */
export class TechSystem {
  initFactionTech(faction: Faction): void {
    faction.completedTechs = [];
    faction.activeMilTech = null;
    faction.activeCivTech = null;
    faction.unlockedLines = { ground: true, air: false, aa: false };
    faction.sliders = { ground: 100, air: 0, aa: 0 };
    recomputeTechBonuses(faction);
  }

  startTech(faction: Faction, techId: TechId): ActionResult {
    const check = canStartTech(faction, techId);
    if (!check.ok) return check;

    const tech = TECH_MAP[techId];
    if (tech.category === 'military') {
      const cost = computeMilitaryTechCost(tech, faction.maxTroops);
      faction.troops = Math.max(0, faction.troops - cost);
      faction.activeMilTech = {
        techId,
        remainingSec: tech.durationSec,
        totalSec: tech.durationSec,
      };
    } else {
      const cost = tech.goldCost ?? 0;
      faction.gold = Math.max(0, faction.gold - cost);
      faction.activeCivTech = {
        techId,
        remainingSec: tech.durationSec,
        totalSec: tech.durationSec,
      };
    }

    return { ok: true };
  }

  tick(
    factions: readonly Faction[],
    dtSec: number,
    onCompleted?: (faction: Faction, tech: TechDefinition) => void
  ): void {
    for (let i = 0; i < factions.length; i++) {
      const f = factions[i];
      if (!f.alive) continue;

      if (f.activeMilTech) {
        f.activeMilTech.remainingSec -= dtSec;
        if (f.activeMilTech.remainingSec <= 0) {
          const id = f.activeMilTech.techId;
          f.activeMilTech = null;
          if (!f.completedTechs.includes(id)) {
            f.completedTechs.push(id);
            recomputeTechBonuses(f);
            if (onCompleted) onCompleted(f, TECH_MAP[id]);
          }
        }
      }

      if (f.activeCivTech) {
        f.activeCivTech.remainingSec -= dtSec;
        if (f.activeCivTech.remainingSec <= 0) {
          const id = f.activeCivTech.techId;
          f.activeCivTech = null;
          if (!f.completedTechs.includes(id)) {
            f.completedTechs.push(id);
            recomputeTechBonuses(f);
            if (onCompleted) onCompleted(f, TECH_MAP[id]);
          }
        }
      }
    }
  }
}
