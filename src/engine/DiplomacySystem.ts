import { DIPLOMACY, TICK_RATE } from '../config/balance';
import type { Mulberry32 } from './prng';
import type { ActionResult, AllianceOffer, Faction } from './types';

export interface DiplomacyEvent {
  text: string;
  kind: 'diplomacy' | 'alert';
}

/**
 * Pure diplomacy & alliance system inspired by OpenFront:
 * - Mutual non-aggression (blocks attacks between allies)
 * - Trade Gold bonus (+15% gross Gold income per ally)
 * - Troop aid transfer (25% of sender's troops, capped at receiver's maxTroops)
 * - Alliance offers (incoming AI offers to players, instant evaluation by AI)
 * - Breaking alliances inflicts a temporary "Traître" defense penalty (x0.8)
 */
export class DiplomacySystem {
  readonly pendingOffers: AllianceOffer[] = [];
  private nextOfferId = 1;
  private lastAiProposalTick = 60;

  reset(): void {
    this.pendingOffers.length = 0;
    this.nextOfferId = 1;
    this.lastAiProposalTick = 60;
  }

  areAllies(a: Faction | undefined, b: Faction | undefined): boolean {
    if (!a || !b) return false;
    return a.allies.includes(b.id);
  }

  isTraitor(faction: Faction | undefined, tickNumber: number): boolean {
    if (!faction) return false;
    return tickNumber < faction.traitorUntilTick;
  }

  getTraitorSecondsLeft(faction: Faction | undefined, tickNumber: number): number {
    if (!faction || tickNumber >= faction.traitorUntilTick) return 0;
    return (faction.traitorUntilTick - tickNumber) / TICK_RATE;
  }

  getTradeMultiplier(faction: Faction): number {
    return 1 + faction.allies.length * DIPLOMACY.TRADE_GOLD_BONUS_PER_ALLY;
  }

  private linkAllies(
    a: Faction,
    b: Faction,
    onMutualAlly?: (a: Faction, b: Faction) => void
  ): void {
    if (!a.allies.includes(b.id)) a.allies.push(b.id);
    if (!b.allies.includes(a.id)) b.allies.push(a.id);
    if (onMutualAlly) onMutualAlly(a, b);
  }

  proposeAlliance(
    sender: Faction,
    target: Faction,
    humanFactionIds: ReadonlySet<number>,
    tickNumber: number,
    rng: Mulberry32,
    onMutualAlly?: (a: Faction, b: Faction) => void
  ): ActionResult & { autoAccepted?: boolean; autoRejected?: boolean } {
    if (!sender.alive || !target.alive) return { ok: false, reason: 'FACTION_DEAD' };
    if (sender.id === target.id) return { ok: false, reason: 'SELF_TILE' };
    if (this.areAllies(sender, target)) return { ok: true, autoAccepted: true };
    if (sender.allies.length >= DIPLOMACY.MAX_ALLIES) {
      return { ok: false, reason: 'MAX_ALLIES' };
    }
    if (target.allies.length >= DIPLOMACY.MAX_ALLIES) {
      return { ok: false, reason: 'MAX_ALLIES' };
    }

    // If there is already a reverse offer from target -> sender, accept it mutually!
    const reverseIdx = this.pendingOffers.findIndex(
      (o) => o.fromId === target.id && o.toId === sender.id
    );
    if (reverseIdx >= 0) {
      this.pendingOffers.splice(reverseIdx, 1);
      this.linkAllies(sender, target, onMutualAlly);
      return { ok: true, autoAccepted: true };
    }

    // Avoid duplicate pending offer
    const dup = this.pendingOffers.some(
      (o) => o.fromId === sender.id && o.toId === target.id
    );
    if (dup) return { ok: true };

    // If target is AI, evaluate immediately for snappy OpenFront feel
    if (!humanFactionIds.has(target.id)) {
      const wasBetrayed = target.betrayedBy.includes(sender.id);
      const isSenderTraitor = this.isTraitor(sender, tickNumber);
      const underAttackBySender =
        tickNumber - target.lastAttackedTick < 60 && target.troops < sender.troops * 0.9;

      let acceptChance = 0.7;
      if (wasBetrayed) acceptChance = 0.08;
      else if (isSenderTraitor) acceptChance = 0.28;
      else if (underAttackBySender) acceptChance = 0.85;
      else if (target.archetype === 'industrial' || target.archetype === 'fortress') {
        acceptChance = 0.82;
      } else if (target.archetype === 'land_blitz') {
        acceptChance = 0.45;
      }

      if (target.allies.length >= 2) acceptChance *= 0.6;

      if (rng.next() < acceptChance) {
        this.linkAllies(sender, target, onMutualAlly);
        return { ok: true, autoAccepted: true };
      }
      return { ok: true, autoRejected: true };
    }

    // Target is human: queue an interactive offer card
    this.pendingOffers.push({
      id: this.nextOfferId++,
      fromId: sender.id,
      toId: target.id,
      fromName: sender.name,
      fromColorHex: sender.color.hex,
      createdTick: tickNumber,
      expiresTick: tickNumber + DIPLOMACY.OFFER_EXPIRE_SEC * TICK_RATE,
    });
    return { ok: true };
  }

  respondOffer(
    offerId: number,
    responderId: number,
    accept: boolean,
    factionsById: readonly (Faction | undefined)[],
    onMutualAlly?: (a: Faction, b: Faction) => void
  ): ActionResult & { fromName?: string; accepted?: boolean } {
    const idx = this.pendingOffers.findIndex(
      (o) => o.id === offerId && o.toId === responderId
    );
    if (idx === -1) return { ok: false, reason: 'OFFER_EXPIRED' };
    const offer = this.pendingOffers.splice(idx, 1)[0];
    const from = factionsById[offer.fromId];
    const to = factionsById[offer.toId];
    if (!from || !to || !from.alive || !to.alive) {
      return { ok: false, reason: 'FACTION_DEAD' };
    }

    if (!accept) {
      return { ok: true, fromName: from.name, accepted: false };
    }

    if (
      from.allies.length >= DIPLOMACY.MAX_ALLIES ||
      to.allies.length >= DIPLOMACY.MAX_ALLIES
    ) {
      return { ok: false, reason: 'MAX_ALLIES' };
    }

    this.linkAllies(from, to, onMutualAlly);
    return { ok: true, fromName: from.name, accepted: true };
  }

  breakAlliance(
    breaker: Faction,
    target: Faction,
    tickNumber: number
  ): ActionResult {
    if (!this.areAllies(breaker, target)) return { ok: false, reason: 'INVALID_PHASE' };

    breaker.allies = breaker.allies.filter((id) => id !== target.id);
    target.allies = target.allies.filter((id) => id !== breaker.id);

    breaker.traitorUntilTick = Math.max(
      breaker.traitorUntilTick,
      tickNumber + DIPLOMACY.BETRAYAL_DURATION_SEC * TICK_RATE
    );
    if (!target.betrayedBy.includes(breaker.id)) {
      target.betrayedBy.push(breaker.id);
    }
    return { ok: true };
  }

  sendAid(sender: Faction, ally: Faction): ActionResult & { amount?: number } {
    if (!sender.alive || !ally.alive) return { ok: false, reason: 'FACTION_DEAD' };
    if (!this.areAllies(sender, ally)) return { ok: false, reason: 'INVALID_PHASE' };

    const amount = Math.floor(sender.troops * DIPLOMACY.AID_RATIO);
    if (amount < 40) return { ok: false, reason: 'INSUFFICIENT_TROOPS' };

    sender.troops = Math.max(0, sender.troops - amount);
    const room = Math.max(0, ally.maxTroops - ally.troops);
    const delivered = Math.min(room, amount);
    ally.troops += delivered;
    return { ok: true, amount: Math.round(amount) };
  }

  tick(
    factions: readonly Faction[],
    factionsById: readonly (Faction | undefined)[],
    humanFactionIds: ReadonlySet<number>,
    tickNumber: number,
    rng: Mulberry32,
    onMutualAlly?: (a: Faction, b: Faction) => void
  ): void {
    // 1. Clean up dead allies & expired offers
    for (let i = 0; i < factions.length; i++) {
      const f = factions[i];
      if (!f.alive) {
        if (f.allies.length > 0) f.allies.length = 0;
        continue;
      }
      if (f.allies.length > 0) {
        f.allies = f.allies.filter((id) => Boolean(factionsById[id]?.alive));
      }
    }

    for (let i = this.pendingOffers.length - 1; i >= 0; i--) {
      const o = this.pendingOffers[i];
      const from = factionsById[o.fromId];
      const to = factionsById[o.toId];
      if (tickNumber >= o.expiresTick || !from?.alive || !to?.alive) {
        this.pendingOffers.splice(i, 1);
      }
    }

    // 2. Periodic peaceful AI alliance proposals (AI -> Player and AI -> AI)
    if (tickNumber - this.lastAiProposalTick < DIPLOMACY.AI_OFFER_INTERVAL_TICKS) return;
    this.lastAiProposalTick = tickNumber;

    const aliveBots = factions.filter((f) => !humanFactionIds.has(f.id) && f.alive);
    if (aliveBots.length === 0) return;

    const proposer = aliveBots[rng.int(0, aliveBots.length - 1)];
    if (!proposer || proposer.allies.length >= DIPLOMACY.MAX_ALLIES) return;

    // 65% chance to propose to a human player if available & not already allied/betrayed
    const humans = factions.filter((f) => humanFactionIds.has(f.id) && f.alive);
    const playerCandidate = humans.find(
      (h) =>
        h.allies.length < DIPLOMACY.MAX_ALLIES &&
        !this.areAllies(proposer, h) &&
        !proposer.betrayedBy.includes(h.id) &&
        !this.pendingOffers.some((o) => o.fromId === proposer.id && o.toId === h.id) &&
        !this.pendingOffers.some((o) => o.fromId === h.id && o.toId === proposer.id)
    );

    if (playerCandidate && rng.next() < 0.65) {
      this.proposeAlliance(proposer, playerCandidate, humanFactionIds, tickNumber, rng, onMutualAlly);
      return;
    }

    // Otherwise try a light AI-AI pact
    const otherBot = aliveBots[rng.int(0, aliveBots.length - 1)];
    if (
      otherBot &&
      otherBot.id !== proposer.id &&
      otherBot.allies.length < DIPLOMACY.MAX_ALLIES &&
      !this.areAllies(proposer, otherBot)
    ) {
      this.proposeAlliance(proposer, otherBot, humanFactionIds, tickNumber, rng, onMutualAlly);
    }
  }
}
