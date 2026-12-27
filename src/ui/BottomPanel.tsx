import { useState } from 'react';
import {
  BuildingType,
  COMBAT,
  DIPLOMACY,
  ECONOMY,
  TECH_MAP,
  UNIT_LIST,
  type BuildingTypeId,
  type TechCategory,
  type UnitTypeId,
} from '../config/balance';
import type { GameSnapshot, TileHoverInfo } from '../engine/types';
import { formatTroops } from '../renderer/colors';

type DockTab = 'build' | 'units' | 'tech' | 'diplomacy';

interface BottomPanelProps {
  snapshot: GameSnapshot;
  attackRatio: number;
  buildMode: BuildingTypeId | null;
  airStrikeMode: boolean;
  hoverTile: TileHoverInfo | null;
  toast: string | null;
  onChangeAttackRatio: (ratio: number) => void;
  onCancelAttack: (id: number) => void;
  onCancelNaval: (id: number) => void;
  onToggleBuildMode: (type: BuildingTypeId) => void;
  onToggleAirStrikeMode: () => void;
  onQueueUnit: (unitType: UnitTypeId) => void;
  onCancelQueueItem: (itemId: number) => void;
  onToggleAutoProduce: (unitType: UnitTypeId) => void;
  onOpenTech: (tab: TechCategory) => void;
  onProposeAlliance: (targetId: number) => void;
  onRespondOffer: (offerId: number, accept: boolean) => void;
  onBreakAlliance: (targetId: number) => void;
  onSendAid: (targetId: number) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetView: () => void;
}

const PRESETS = [0.25, 0.5, 0.75];

function getBuildLabel(type: BuildingTypeId): string {
  if (type === BuildingType.CITY) return ECONOMY.CITY.label;
  if (type === BuildingType.CIV_FACTORY) return ECONOMY.CIV_FACTORY.label;
  if (type === BuildingType.MIL_FACTORY) return ECONOMY.MIL_FACTORY.label;
  if (type === BuildingType.FORT) return ECONOMY.FORT.label;
  if (type === BuildingType.AA_BATTERY) return ECONOMY.AA_BATTERY.label;
  if (type === BuildingType.RADAR) return ECONOMY.RADAR.label;
  return '';
}

/**
 * Airy, OpenFront-style tabbed Cartoon command dock leaving >85% of the map clear.
 */
export function BottomPanel({
  snapshot,
  attackRatio,
  buildMode,
  airStrikeMode,
  hoverTile,
  toast,
  onChangeAttackRatio,
  onCancelAttack,
  onCancelNaval,
  onToggleBuildMode,
  onToggleAirStrikeMode,
  onQueueUnit,
  onCancelQueueItem,
  onToggleAutoProduce,
  onOpenTech,
  onProposeAlliance,
  onRespondOffer,
  onBreakAlliance,
  onSendAid,
  onZoomIn,
  onZoomOut,
  onResetView,
}: BottomPanelProps) {
  const [activeTab, setActiveTab] = useState<DockTab | null>(null);
  const [showHelp, setShowHelp] = useState(false);

  const pf = snapshot.playerFaction;
  const econ = snapshot.playerEconomy;
  const tech = snapshot.playerTech;
  const dip = snapshot.playerDiplomacy;
  const troopsToSend = pf ? Math.floor(pf.troops * attackRatio) : 0;

  const toggleTab = (tab: DockTab) => {
    setActiveTab((cur) => (cur === tab ? null : tab));
  };

  const milProg =
    tech?.activeMilTech
      ? Math.min(
          100,
          Math.max(
            0,
            ((tech.activeMilTech.totalSec - tech.activeMilTech.remainingSec) /
              tech.activeMilTech.totalSec) *
              100
          )
        )
      : 0;
  const civProg =
    tech?.activeCivTech
      ? Math.min(
          100,
          Math.max(
            0,
            ((tech.activeCivTech.totalSec - tech.activeCivTech.remainingSec) /
              tech.activeCivTech.totalSec) *
              100
          )
        )
      : 0;

  const rivals = snapshot.factions.filter(
    (f) => !f.isPlayer && f.alive && !f.isAlly
  );
  const offerCount = dip?.incomingOffers.length ?? 0;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center gap-1.5 p-2.5">
      {/* Targeting banners */}
      {snapshot.phase === 'PLAYING' && buildMode !== null && (
        <div className="it-toon-btn rounded-full bg-emerald-400 px-4 py-1 text-[11px] font-extrabold text-slate-950">
          Pose : {getBuildLabel(buildMode)} — Clic sur votre territoire · Échap pour annuler
        </div>
      )}
      {snapshot.phase === 'PLAYING' && airStrikeMode && (
        <div className="it-toon-btn rounded-full bg-rose-500 px-4 py-1 text-[11px] font-extrabold text-white">
          ✈ Frappe aérienne — Cliquez sur un territoire ennemi · Échap pour annuler
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="it-toon-btn rounded-xl bg-amber-300 px-3.5 py-1 text-xs font-extrabold text-slate-950">
          {toast}
        </div>
      )}

      {/* Active player attacks & naval transports */}
      {snapshot.phase === 'PLAYING' &&
        (snapshot.playerAttacks.length > 0 || snapshot.playerTransports.length > 0) && (
          <div className="pointer-events-auto flex flex-wrap justify-center gap-1.5">
            {snapshot.playerAttacks.map((a) => (
              <div
                key={`atk-${a.id}`}
                className="it-toon-card flex items-center gap-2 rounded-full px-2.5 py-0.5 text-[10.5px] font-bold"
              >
                <span
                  className="h-2.5 w-2.5 rounded-full border border-slate-900"
                  style={{ backgroundColor: a.targetColorHex }}
                />
                <span className="max-w-[100px] truncate">{a.targetName}</span>
                <span className="font-mono font-extrabold text-rose-600">
                  {formatTroops(a.remainingTroops)}
                </span>
                <button
                  type="button"
                  onClick={() => onCancelAttack(a.id)}
                  className="rounded-full px-1 font-black text-slate-500 hover:text-slate-950 cursor-pointer"
                  title="Annuler (50% récupérées)"
                >
                  ×
                </button>
              </div>
            ))}
            {snapshot.playerTransports.map((tr) => (
              <div
                key={`nav-${tr.id}`}
                className="it-toon-card flex items-center gap-2 rounded-full px-2.5 py-0.5 text-[10.5px] font-bold"
              >
                <span>⚓</span>
                <span className="max-w-[100px] truncate">{tr.targetName}</span>
                <span className="font-mono font-extrabold text-sky-700">
                  {formatTroops(tr.troops)}
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  {Math.round(tr.progress * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => onCancelNaval(tr.id)}
                  className="rounded-full px-1 font-black text-slate-500 hover:text-slate-950 cursor-pointer"
                  title="Annuler le débarquement"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

      {/* Expandable drawer above the compact pill bar */}
      {snapshot.phase === 'PLAYING' && activeTab && econ && tech && dip && (
        <div className="it-toon-card pointer-events-auto max-w-[92vw] rounded-2xl p-3">
          {activeTab === 'build' && (
            <div className="flex flex-wrap justify-center gap-2">
              {[
                {
                  type: BuildingType.CITY,
                  label: 'Ville [H]',
                  effect: '+2500 cap · +2 Or/s',
                  count: econ.cityCount,
                  cost: econ.cityCost,
                  unlocked: true,
                  bg: 'bg-amber-100',
                },
                {
                  type: BuildingType.CIV_FACTORY,
                  label: 'Usine Civ [C]',
                  effect: '+4.5 Or/s',
                  count: econ.civCount,
                  cost: econ.civCost,
                  unlocked: true,
                  bg: 'bg-yellow-100',
                },
                {
                  type: BuildingType.MIL_FACTORY,
                  label: 'Usine Mil [M]',
                  effect: '+8 PI/s · +4 unités',
                  count: econ.milCount,
                  cost: econ.milCost,
                  unlocked: true,
                  bg: 'bg-rose-100',
                },
                {
                  type: BuildingType.FORT,
                  label: 'Fort [F]',
                  effect: 'Déf ×1.5 (r=16)',
                  count: econ.fortCount,
                  cost: econ.fortCost,
                  unlocked: true,
                  bg: 'bg-slate-200',
                },
                {
                  type: BuildingType.AA_BATTERY,
                  label: 'Batterie AA [G]',
                  effect: '-72% raids · abat',
                  count: econ.aaBatteryCount,
                  cost: econ.aaBatteryCost,
                  unlocked: econ.aaUnlocked,
                  bg: 'bg-emerald-100',
                },
                {
                  type: BuildingType.RADAR,
                  label: 'Radar [V]',
                  effect: 'Révèle les stocks',
                  count: econ.radarCount,
                  cost: econ.radarCost,
                  unlocked: econ.radarUnlocked,
                  bg: 'bg-cyan-100',
                },
              ].map((b) => {
                const active = buildMode === b.type;
                const canAfford = econ.gold >= b.cost;
                return (
                  <button
                    key={b.type}
                    type="button"
                    onClick={() =>
                      b.unlocked
                        ? onToggleBuildMode(b.type)
                        : onOpenTech(b.type === BuildingType.RADAR ? 'civilian' : 'military')
                    }
                    className={`it-toon-btn flex min-w-[122px] flex-col items-start rounded-xl px-2.5 py-1.5 text-left cursor-pointer ${
                      active
                        ? 'bg-emerald-400 text-slate-950'
                        : b.unlocked
                          ? b.bg
                          : 'bg-slate-200 opacity-75'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between text-[11px] font-extrabold text-slate-950">
                      <span>{b.label}</span>
                      <span className="font-mono text-[10px] text-slate-700">{b.count}</span>
                    </div>
                    <div className="text-[9.5px] font-semibold text-slate-700">{b.effect}</div>
                    <div
                      className={`mt-0.5 font-mono text-[10px] font-black ${
                        !b.unlocked
                          ? 'text-slate-500'
                          : canAfford
                            ? 'text-emerald-800'
                            : 'text-rose-600'
                      }`}
                    >
                      {b.unlocked ? `${b.cost} Or` : 'Tech requise'}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {activeTab === 'units' && (
            <div className="space-y-2">
              <div className="flex flex-wrap justify-center gap-2">
                {UNIT_LIST.map((u) => {
                  const owned = econ.units[u.id];
                  const unlocked =
                    u.techRequired === null || tech.completedTechs.includes(u.techRequired);
                  const isAuto = econ.autoProduce === u.id;
                  const canAfford = econ.gold >= u.goldCost;
                  const capFull =
                    econ.totalUnits + econ.productionQueue.length >= econ.unitCap;

                  return (
                    <div
                      key={u.id}
                      className="flex min-w-[144px] flex-col justify-between gap-1.5 rounded-xl border-2 border-slate-900 bg-white p-2"
                    >
                      <div className="flex items-start justify-between gap-1">
                        <div>
                          <div className="text-[11px] font-extrabold text-slate-950">{u.name}</div>
                          <div className="text-[9.5px] font-semibold text-slate-600">
                            {u.description}
                          </div>
                        </div>
                        <span
                          className="rounded-lg border-2 border-slate-900 px-1.5 py-0.5 font-mono text-[11px] font-black text-slate-950"
                          style={{ backgroundColor: u.colorHex }}
                        >
                          {owned}
                        </span>
                      </div>

                      <div className="font-mono text-[9.5px] font-bold text-slate-600">
                        {u.prodCost} PI · {u.goldCost} Or · -{u.upkeepPerSec}/s
                      </div>

                      {unlocked ? (
                        <div className="flex gap-1">
                          <button
                            type="button"
                            disabled={!canAfford || capFull}
                            onClick={() => onQueueUnit(u.id)}
                            className="it-toon-btn flex-1 rounded-lg bg-amber-300 py-1 text-[10px] font-black text-slate-950 disabled:opacity-45 cursor-pointer"
                          >
                            +1
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleAutoProduce(u.id)}
                            className={`it-toon-btn rounded-lg px-2 py-1 text-[10px] font-black cursor-pointer ${
                              isAuto
                                ? 'bg-emerald-400 text-slate-950'
                                : 'bg-slate-200 text-slate-700'
                            }`}
                            title="Production automatique en boucle"
                          >
                            Auto
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenTech('military')}
                          className="it-toon-btn rounded-lg bg-slate-200 py-1 text-[10px] font-extrabold text-slate-700 cursor-pointer"
                        >
                          Débloquer [T]
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Active Production Queue */}
              <div className="flex items-center gap-2 border-t-2 border-slate-200 pt-1.5 text-[10px]">
                <span className="font-extrabold uppercase text-slate-700">File :</span>
                {econ.productionQueue.length === 0 ? (
                  <span className="font-semibold text-slate-400">
                    Aucune unité en cours ({econ.prodPerSecTotal} PI/s)
                  </span>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {econ.productionQueue.map((item, idx) => {
                      const pct = Math.min(100, Math.round((item.progress / item.totalCost) * 100));
                      return (
                        <div
                          key={item.id}
                          className="relative flex items-center gap-1.5 overflow-hidden rounded-lg border-2 border-slate-900 bg-slate-100 px-2 py-0.5 font-mono text-[9.5px] font-bold"
                        >
                          {idx === 0 && (
                            <div
                              className="absolute inset-y-0 left-0 bg-amber-300/65"
                              style={{ width: `${pct}%` }}
                            />
                          )}
                          <span className="relative">
                            {UNIT_LIST.find((u) => u.id === item.unitType)?.shortName}
                            {idx === 0 ? ` ${pct}%` : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => onCancelQueueItem(item.id)}
                            className="relative font-black text-rose-600 cursor-pointer"
                            title="Annuler (75% Or remboursé)"
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'tech' && (
            <div className="flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={() => onOpenTech('military')}
                className="it-toon-btn relative min-w-[200px] overflow-hidden rounded-xl bg-rose-100 px-3 py-2 text-left cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs font-extrabold text-slate-950">
                  <span>⚔ Tech Militaire [T]</span>
                  <span className="font-mono text-[10px] text-rose-700">
                    {tech.activeMilTech ? `${Math.ceil(tech.activeMilTech.remainingSec)}s` : 'Libre'}
                  </span>
                </div>
                <div className="text-[10px] font-semibold text-slate-700">
                  {tech.activeMilTech
                    ? TECH_MAP[tech.activeMilTech.techId].name
                    : 'Débloquer Aviation, AA & Blindés'}
                </div>
                {tech.activeMilTech && (
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white">
                    <div className="h-full bg-rose-500" style={{ width: `${milProg}%` }} />
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={() => onOpenTech('civilian')}
                className="it-toon-btn relative min-w-[200px] overflow-hidden rounded-xl bg-amber-100 px-3 py-2 text-left cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs font-extrabold text-slate-950">
                  <span>🏭 Tech Civile [Y]</span>
                  <span className="font-mono text-[10px] text-amber-800">
                    {tech.activeCivTech ? `${Math.ceil(tech.activeCivTech.remainingSec)}s` : 'Libre'}
                  </span>
                </div>
                <div className="text-[10px] font-semibold text-slate-700">
                  {tech.activeCivTech
                    ? TECH_MAP[tech.activeCivTech.techId].name
                    : 'Économie, Capacité & Radar'}
                </div>
                {tech.activeCivTech && (
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white">
                    <div className="h-full bg-amber-500" style={{ width: `${civProg}%` }} />
                  </div>
                )}
              </button>
            </div>
          )}

          {activeTab === 'diplomacy' && (
            <div className="flex flex-wrap items-start gap-4 text-[10.5px]">
              {/* Allies */}
              <div className="min-w-[200px] space-y-1">
                <div className="font-extrabold uppercase text-slate-700">
                  Alliés ({dip.allies.length}/{DIPLOMACY.MAX_ALLIES}) · +{dip.tradeBonusPct}% Or
                </div>
                {dip.allies.length === 0 ? (
                  <div className="font-semibold text-slate-400">Aucun allié actif</div>
                ) : (
                  dip.allies.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between gap-2 rounded-xl border-2 border-slate-900 bg-emerald-100 px-2 py-1"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-sm border border-slate-900"
                          style={{ backgroundColor: a.colorHex }}
                        />
                        <span className="truncate font-extrabold">{a.name}</span>
                      </div>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => onSendAid(a.id)}
                          className="it-toon-btn rounded-md bg-sky-400 px-1.5 py-0.5 text-[9px] font-black text-slate-950 cursor-pointer"
                        >
                          Aider
                        </button>
                        <button
                          type="button"
                          onClick={() => onBreakAlliance(a.id)}
                          className="it-toon-btn rounded-md bg-rose-400 px-1.5 py-0.5 text-[9px] font-black text-white cursor-pointer"
                        >
                          Rompre
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Incoming Offers */}
              {dip.incomingOffers.length > 0 && (
                <div className="min-w-[180px] space-y-1">
                  <div className="font-extrabold uppercase text-emerald-700">Offres reçues</div>
                  {dip.incomingOffers.map((o) => (
                    <div
                      key={o.id}
                      className="flex items-center justify-between gap-2 rounded-xl border-2 border-slate-900 bg-white px-2 py-1"
                    >
                      <span className="font-extrabold truncate">{o.fromName}</span>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => onRespondOffer(o.id, true)}
                          className="it-toon-btn rounded-md bg-emerald-400 px-1.5 py-0.5 text-[9px] font-black cursor-pointer"
                        >
                          ✓
                        </button>
                        <button
                          type="button"
                          onClick={() => onRespondOffer(o.id, false)}
                          className="it-toon-btn rounded-md bg-rose-400 px-1.5 py-0.5 text-[9px] font-black text-white cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Quick Propose */}
              <div className="min-w-[210px] space-y-1">
                <div className="font-extrabold uppercase text-slate-700">
                  Proposer un pacte
                </div>
                <div className="flex flex-wrap gap-1">
                  {rivals.slice(0, 6).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => onProposeAlliance(r.id)}
                      disabled={dip.outgoingTargetIds.includes(r.id)}
                      className="it-toon-btn flex items-center gap-1 rounded-lg bg-white px-2 py-0.5 text-[10px] font-bold text-slate-900 disabled:opacity-50 cursor-pointer"
                    >
                      <span
                        className="h-2 w-2 rounded-sm border border-slate-900"
                        style={{ backgroundColor: r.colorHex }}
                      />
                      <span>{r.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main bottom row */}
      <div className="flex w-full items-end justify-between gap-2">
        {/* Compact Tile Hover Badge */}
        <div className="min-w-[160px] shrink-0">
          {hoverTile && (
            <div className="it-toon-card rounded-2xl px-2.5 py-1.5 text-[10px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-slate-950">{hoverTile.terrainLabel}</span>
                <span className="font-mono font-bold text-slate-500">
                  {hoverTile.x},{hoverTile.y}
                </span>
              </div>
              <div className="mt-0.5 flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-sm border border-slate-900"
                  style={{ backgroundColor: hoverTile.ownerColorHex }}
                />
                <span className="truncate font-bold text-slate-800">{hoverTile.ownerName}</span>
                {hoverTile.ownerId !== 0 && (
                  <span className="ml-auto font-mono font-extrabold text-slate-900">
                    {formatTroops(hoverTile.ownerTroops)}
                  </span>
                )}
              </div>
              {hoverTile.buildingLabel && (
                <div className="mt-0.5 rounded bg-amber-200 px-1.5 py-0.5 font-bold text-slate-950">
                  {hoverTile.buildingLabel}
                </div>
              )}
              {hoverTile.isEncircled && (
                <div className="mt-0.5 rounded bg-rose-500 px-1.5 py-0.5 font-black text-white">
                  ENCERCLEMENT (×0.5)
                </div>
              )}
            </div>
          )}
        </div>

        {/* Center Compact OpenFront Pill Dock */}
        {snapshot.phase === 'PLAYING' && econ && (
          <div className="it-toon-card pointer-events-auto flex flex-wrap md:flex-nowrap items-center justify-center gap-1.5 rounded-2xl px-2.5 py-1.5">
            {/* Attack ratio */}
            <div className="flex items-center gap-1.5 border-r-2 border-slate-300 pr-2">
              <div className="flex flex-col">
                <div className="flex items-center justify-between gap-1.5 text-[9.5px] font-extrabold whitespace-nowrap">
                  <span className="uppercase text-slate-700">Assaut</span>
                  <span className="font-mono text-blue-700">
                    {Math.round(attackRatio * 100)}% ({formatTroops(troopsToSend)})
                  </span>
                </div>
                <input
                  type="range"
                  min={COMBAT.ATTACK_RATIO_MIN * 100}
                  max={COMBAT.ATTACK_RATIO_MAX * 100}
                  step={5}
                  value={Math.round(attackRatio * 100)}
                  onChange={(e) => onChangeAttackRatio(Number(e.target.value) / 100)}
                  className="tactical-slider w-24"
                />
              </div>
              <div className="hidden gap-1 lg:flex">
                {PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => onChangeAttackRatio(p)}
                    className={`it-toon-btn rounded-lg px-1.5 py-0.5 font-mono text-[9px] font-black cursor-pointer ${
                      Math.abs(attackRatio - p) < 0.01
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-white text-slate-800'
                    }`}
                  >
                    {Math.round(p * 100)}%
                  </button>
                ))}
              </div>
            </div>

            {/* Air Strike button */}
            <button
              type="button"
              disabled={econ.units.aircraft <= 0 || econ.airStrikeCooldownSec > 0}
              onClick={onToggleAirStrikeMode}
              title="Lancer une frappe aérienne ciblée [E]"
              className={`it-toon-btn rounded-xl px-2 py-1.5 text-[10px] font-extrabold whitespace-nowrap cursor-pointer disabled:opacity-45 ${
                airStrikeMode
                  ? 'bg-rose-500 text-white'
                  : 'bg-sky-400 text-slate-950'
              }`}
            >
              ✈ Frappe [E]
              {econ.airStrikeCooldownSec > 0
                ? ` ${Math.ceil(econ.airStrikeCooldownSec)}s`
                : ` (${econ.units.aircraft})`}
            </button>

            {/* 4 Clean Dock Tabs */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => toggleTab('build')}
                className={`it-toon-btn rounded-xl px-2 py-1.5 text-[10px] font-extrabold whitespace-nowrap cursor-pointer ${
                  activeTab === 'build'
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-white text-slate-900'
                }`}
              >
                🏗 Construire
              </button>
              <button
                type="button"
                onClick={() => toggleTab('units')}
                className={`it-toon-btn rounded-xl px-2 py-1.5 text-[10px] font-extrabold whitespace-nowrap cursor-pointer ${
                  activeTab === 'units'
                    ? 'bg-rose-400 text-white'
                    : 'bg-white text-slate-900'
                }`}
              >
                🪖 Unités ({econ.totalUnits})
              </button>
              <button
                type="button"
                onClick={() => toggleTab('tech')}
                className={`it-toon-btn rounded-xl px-2 py-1.5 text-[10px] font-extrabold whitespace-nowrap cursor-pointer ${
                  activeTab === 'tech'
                    ? 'bg-sky-400 text-slate-950'
                    : 'bg-white text-slate-900'
                }`}
              >
                🔬 Tech
              </button>
              <button
                type="button"
                onClick={() => toggleTab('diplomacy')}
                className={`it-toon-btn relative rounded-xl px-2 py-1.5 text-[10px] font-extrabold whitespace-nowrap cursor-pointer ${
                  activeTab === 'diplomacy'
                    ? 'bg-emerald-400 text-slate-950'
                    : 'bg-white text-slate-900'
                }`}
              >
                🤝 Diplomatie
                {offerCount > 0 && (
                  <span className="ml-1 inline-flex h-4 w-4 items-center justify-center rounded-full border border-slate-900 bg-rose-500 text-[9px] font-black text-white">
                    {offerCount}
                  </span>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Zoom & Shortcuts */}
        <div className="relative flex shrink-0 flex-col items-end gap-1.5">
          {showHelp && (
            <div className="it-toon-card pointer-events-auto w-56 rounded-2xl p-2.5 text-[10px] font-bold text-slate-800 space-y-1">
              <div className="font-display text-[11px] font-extrabold uppercase text-slate-950">
                Raccourcis clavier
              </div>
              <div className="flex justify-between"><span>% d’assaut</span><span className="font-mono">1 – 3</span></div>
              <div className="flex justify-between"><span>Ville / Civ / Mil</span><span className="font-mono">H / C / M</span></div>
              <div className="flex justify-between"><span>Fort / AA / Radar</span><span className="font-mono">F / G / V</span></div>
              <div className="flex justify-between"><span>Frappe aérienne</span><span className="font-mono">E</span></div>
              <div className="flex justify-between"><span>Tech Mil / Civ</span><span className="font-mono">T / Y</span></div>
              <div className="flex justify-between"><span>Menu Nation</span><span className="font-mono">Clic droit</span></div>
              <div className="flex justify-between"><span>Recentrer / Annuler</span><span className="font-mono">R / Échap</span></div>
            </div>
          )}
          <div className="it-toon-card pointer-events-auto flex flex-col gap-0.5 rounded-2xl p-1">
            <button
              type="button"
              onClick={() => setShowHelp((v) => !v)}
              className={`h-7 w-7 rounded-xl text-xs font-black cursor-pointer ${
                showHelp ? 'bg-amber-400 text-slate-950' : 'text-slate-800 hover:bg-slate-200'
              }`}
              title="Aide"
            >
              ?
            </button>
            <button
              type="button"
              onClick={onZoomIn}
              className="h-7 w-7 rounded-xl text-sm font-black text-slate-900 hover:bg-slate-200 cursor-pointer"
              title="Zoom +"
            >
              +
            </button>
            <button
              type="button"
              onClick={onResetView}
              className="h-7 w-7 rounded-xl text-xs font-black text-amber-600 hover:bg-slate-200 cursor-pointer"
              title="Recentrer [R]"
            >
              ⌖
            </button>
            <button
              type="button"
              onClick={onZoomOut}
              className="h-7 w-7 rounded-xl text-sm font-black text-slate-900 hover:bg-slate-200 cursor-pointer"
              title="Zoom −"
            >
              −
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
