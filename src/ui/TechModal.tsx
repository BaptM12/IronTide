import { useEffect } from 'react';
import {
  TECH_TREE,
  type TechBranch,
  type TechCategory,
  type TechDefinition,
  type TechId,
} from '../config/balance';
import { computeMilitaryTechCost } from '../engine/TechSystem';
import type { PlayerTechSnapshot } from '../engine/types';
import { formatTroops } from '../renderer/colors';

interface TechModalProps {
  open: boolean;
  tab: TechCategory;
  techSnapshot: PlayerTechSnapshot;
  onChangeTab: (tab: TechCategory) => void;
  onStartTech: (techId: TechId) => void;
  onClose: () => void;
}

const BRANCH_LABELS: Record<TechBranch, { title: string; accent: string }> = {
  ground: { title: 'Terrestre', accent: 'text-amber-300' },
  air: { title: 'Aviation', accent: 'text-sky-300' },
  aa: { title: 'Anti-Aérien', accent: 'text-emerald-300' },
  doctrine: { title: 'Doctrine (Choix exclusif)', accent: 'text-rose-300' },
  industry: { title: 'Industrie', accent: 'text-amber-300' },
  logistics: { title: 'Logistique', accent: 'text-cyan-300' },
  intel: { title: 'Renseignement', accent: 'text-violet-300' },
};

const MIL_BRANCHES: readonly TechBranch[] = ['ground', 'air', 'aa', 'doctrine'];
const CIV_BRANCHES: readonly TechBranch[] = ['industry', 'logistics', 'intel'];

export function TechModal({
  open,
  tab,
  techSnapshot,
  onChangeTab,
  onStartTech,
  onClose,
}: TechModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const branches = tab === 'military' ? MIL_BRANCHES : CIV_BRANCHES;
  const active =
    tab === 'military' ? techSnapshot.activeMilTech : techSnapshot.activeCivTech;

  const getStatus = (t: TechDefinition) => {
    if (techSnapshot.completedTechs.includes(t.id)) return 'done' as const;
    if (active?.techId === t.id) return 'active' as const;
    if (t.exclusiveWith && techSnapshot.completedTechs.includes(t.exclusiveWith)) {
      return 'excluded' as const;
    }
    if (t.prereq && !techSnapshot.completedTechs.includes(t.prereq)) {
      return 'locked' as const;
    }
    if (active) return 'busy' as const;

    const cost =
      t.category === 'military'
        ? computeMilitaryTechCost(t, techSnapshot.maxTroops)
        : t.goldCost ?? 0;
    const affordable =
      t.category === 'military' ? techSnapshot.troops >= cost : techSnapshot.gold >= cost;

    return affordable ? ('available' as const) : ('unaffordable' as const);
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="it-panel w-full max-w-4xl rounded-2xl p-5 shadow-2xl max-h-[88vh] flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header & Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-700/70 pb-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onChangeTab('military')}
              className={`rounded-xl px-4 py-2 font-display text-xs font-bold uppercase tracking-wider transition cursor-pointer ${
                tab === 'military'
                  ? 'bg-rose-500/25 text-rose-200 ring-1 ring-rose-400/70'
                  : 'bg-slate-800/80 text-slate-400 hover:text-slate-100'
              }`}
            >
              Militaire (Troupes)
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('civilian')}
              className={`rounded-xl px-4 py-2 font-display text-xs font-bold uppercase tracking-wider transition cursor-pointer ${
                tab === 'civilian'
                  ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/70'
                  : 'bg-slate-800/80 text-slate-400 hover:text-slate-100'
              }`}
            >
              Civil (Or)
            </button>
          </div>

          <div className="flex items-center gap-4 text-xs font-mono">
            {tab === 'military' ? (
              <span className="text-rose-200">
                Dispo : <strong>{formatTroops(techSnapshot.troops)}</strong> /{' '}
                {formatTroops(techSnapshot.maxTroops)}
              </span>
            ) : (
              <span className="text-amber-200">
                Or dispo : <strong>{techSnapshot.gold}</strong>
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-600 bg-slate-800 px-2.5 py-1 text-slate-300 hover:text-white cursor-pointer"
            >
              Fermer [Échap]
            </button>
          </div>
        </div>

        {/* Warning note for military sacrifice */}
        <p className="text-[11px] text-slate-400">
          {tab === 'military'
            ? 'La recherche militaire sacrifie immédiatement des troupes actives (base + % du plafond global), créant une fenêtre de vulnérabilité.'
            : 'La recherche civile consomme de l’Or et progresse en parallèle de la recherche militaire (2 emplacements indépendants).'}
        </p>

        {/* Tech Branches Grid */}
        <div className="overflow-y-auto space-y-3 pr-1">
          {branches.map((branch) => {
            const meta = BRANCH_LABELS[branch];
            const techs = TECH_TREE.filter((t) => t.branch === branch);
            return (
              <div
                key={branch}
                className="rounded-xl border border-slate-700/70 bg-slate-900/60 p-3"
              >
                <div className={`mb-2 font-display text-xs font-bold uppercase tracking-wider ${meta.accent}`}>
                  {meta.title}
                </div>
                <div className={`grid gap-2.5 ${branch === 'doctrine' ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-3'}`}>
                  {techs.map((t) => {
                    const status = getStatus(t);
                    const cost =
                      t.category === 'military'
                        ? computeMilitaryTechCost(t, techSnapshot.maxTroops)
                        : t.goldCost ?? 0;
                    const progress =
                      status === 'active' && active
                        ? Math.min(100, Math.max(0, ((active.totalSec - active.remainingSec) / active.totalSec) * 100))
                        : 0;

                    return (
                      <button
                        key={t.id}
                        type="button"
                        disabled={status !== 'available'}
                        onClick={() => onStartTech(t.id)}
                        className={`relative flex flex-col items-start gap-1 overflow-hidden rounded-xl border p-3 text-left transition ${
                          status === 'done'
                            ? 'border-emerald-500/60 bg-emerald-950/35 text-emerald-100'
                            : status === 'active'
                              ? 'border-sky-400 bg-sky-950/45 text-white ring-1 ring-sky-400/50'
                              : status === 'available'
                                ? 'border-slate-600 bg-slate-800/90 text-slate-100 hover:border-[#e7b94f] hover:bg-slate-800 cursor-pointer'
                                : status === 'excluded'
                                  ? 'border-slate-800 bg-slate-950/60 text-slate-600 line-through opacity-60'
                                  : 'border-slate-800 bg-slate-900/50 text-slate-500'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="font-display text-xs font-bold">{t.name}</span>
                          <span className="rounded bg-slate-950/60 px-1.5 py-0.5 font-mono text-[9px]">
                            P{t.tier}
                          </span>
                        </div>
                        <div className="text-[10.5px] leading-snug text-slate-300/90">
                          {t.description}
                        </div>
                        <div className="mt-1 flex w-full items-center justify-between font-mono text-[10px]">
                          {status === 'done' ? (
                            <span className="font-bold text-emerald-400">TERMINÉE</span>
                          ) : status === 'active' && active ? (
                            <span className="font-bold text-sky-300">
                              {Math.ceil(active.remainingSec)}s restantes
                            </span>
                          ) : status === 'excluded' ? (
                            <span>EXCLUE</span>
                          ) : (
                            <>
                              <span
                                className={
                                  t.category === 'military' ? 'text-rose-300' : 'text-amber-300'
                                }
                              >
                                {t.category === 'military'
                                  ? `${formatTroops(cost)} tr.`
                                  : `${cost} Or`}
                              </span>
                              <span className="text-slate-400">{t.durationSec}s</span>
                            </>
                          )}
                        </div>

                        {status === 'active' && (
                          <div className="absolute inset-x-0 bottom-0 h-1 bg-slate-900">
                            <div
                              className="h-full bg-sky-400 transition-[width] duration-150"
                              style={{ width: `${progress}%` }}
                            />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
