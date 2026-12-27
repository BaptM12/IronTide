import type { AudioSettings } from '../audio/SoundEngine';
import { MAP_PRESETS } from '../config/balance';
import type { GameSnapshot, ProductionLine } from '../engine/types';
import { formatTroops } from '../renderer/colors';
import { AudioControls } from './AudioControls';
import { IronTideLogo } from './IronTideLogo';

interface TopBarProps {
  snapshot: GameSnapshot;
  audioSettings: AudioSettings;
  onAudioChange: (patch: Partial<AudioSettings>) => void;
  onNewMap: () => void;
  onGoHome: () => void;
  onToggleStockUse: (line: ProductionLine) => void;
  onOpenTechMil: () => void;
}

interface StockMeta {
  key: ProductionLine;
  shortLabel: string;
  barClass: string;
  accentClass: string;
}

const STOCK_LINES: readonly StockMeta[] = [
  {
    key: 'ground',
    shortLabel: 'TER',
    barClass: 'from-amber-500 to-orange-400',
    accentClass: 'text-amber-300',
  },
  {
    key: 'air',
    shortLabel: 'AIR',
    barClass: 'from-sky-500 to-cyan-300',
    accentClass: 'text-sky-300',
  },
  {
    key: 'aa',
    shortLabel: 'AA',
    barClass: 'from-emerald-500 to-teal-300',
    accentClass: 'text-emerald-300',
  },
];

/**
 * OpenFront-grade floating top-left resource bar (strictly single-line, zero overlap with right rail).
 */
export function TopBar({
  snapshot,
  audioSettings,
  onAudioChange,
  onNewMap,
  onGoHome,
  onToggleStockUse,
  onOpenTechMil,
}: TopBarProps) {
  const mapLabel =
    MAP_PRESETS.find((m) => m.id === snapshot.mapPreset)?.label ?? snapshot.mapPreset;

  if (snapshot.phase === 'SPAWN') {
    return (
      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-col items-center gap-2 p-3">
        <div className="it-panel pointer-events-auto flex flex-wrap items-center gap-3 rounded-2xl px-4 py-2">
          <IronTideLogo size="sm" />
          <div className="h-4 w-px bg-slate-700" />
          <span className="text-xs font-semibold text-slate-200">{mapLabel}</span>
          <span className="font-mono text-[11px] text-slate-400">#{snapshot.seed}</span>
          <button
            type="button"
            onClick={onNewMap}
            className="rounded-lg border border-slate-600 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-100 hover:border-[#e7b94f] cursor-pointer"
          >
            Autre graine
          </button>
          <button
            type="button"
            onClick={onGoHome}
            className="rounded-lg border border-slate-600 bg-slate-800/80 px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:text-white cursor-pointer"
          >
            Menu
          </button>
          <AudioControls settings={audioSettings} onChange={onAudioChange} />
        </div>

        <div className="rounded-full border border-emerald-400/50 bg-emerald-950/90 px-4 py-1 text-xs font-semibold text-emerald-200 shadow-lg backdrop-blur-sm">
          Cliquez sur une terre pour fonder votre capitale
        </div>
      </header>
    );
  }

  const pf = snapshot.playerFaction;
  const econ = snapshot.playerEconomy;
  const fillPct = pf && pf.maxTroops > 0 ? Math.min(100, (pf.troops / pf.maxTroops) * 100) : 0;

  return (
    <header className="pointer-events-none fixed left-2.5 top-2.5 z-20 flex max-w-[calc(100vw-260px)] items-center">
      <div className="it-panel pointer-events-auto flex items-center gap-2.5 rounded-2xl px-3 py-1.5">
        {pf && (
          <>
            {/* Nation pill */}
            <div className="flex items-center gap-2 pr-2.5 border-r border-slate-700/80">
              <span
                className="h-4 w-4 rounded-md ring-1 ring-white/30 shadow-inner"
                style={{ backgroundColor: pf.colorHex }}
              />
              <div className="leading-tight">
                <div className="flex items-center gap-1 text-xs font-bold text-slate-50">
                  <span className="truncate max-w-[100px]">{pf.name}</span>
                  {snapshot.isMultiplayer && (
                    <span className="rounded bg-sky-500/20 px-1 text-[8px] font-bold text-sky-300">
                      MP
                    </span>
                  )}
                </div>
                <div className="font-mono text-[10px] text-slate-400">
                  #{pf.rank} · {(pf.landShare * 100).toFixed(1)}%
                </div>
              </div>
            </div>

            {/* Troops meter with 45% logistic peak marker */}
            <div className="flex flex-col gap-0.5 min-w-[156px] pr-2.5 border-r border-slate-700/80">
              <div className="flex items-baseline justify-between gap-2 text-[11px]">
                <span className="font-mono font-bold text-slate-100">
                  {formatTroops(pf.troops)}
                  <span className="font-normal text-slate-400">/{formatTroops(pf.maxTroops)}</span>
                </span>
                <span className="font-mono text-[10px] font-semibold text-emerald-400">
                  +{Math.round(pf.troopsPerSec)}/s
                </span>
              </div>
              <div className="relative h-2 w-full overflow-hidden rounded-full bg-slate-900 ring-1 ring-slate-700/70">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-[width] duration-100"
                  style={{ width: `${fillPct}%` }}
                />
                <div
                  className="absolute inset-y-0 w-0.5 bg-[#e7b94f]"
                  style={{ left: '45%' }}
                  title="Pic de régénération logistique (~45%)"
                />
              </div>
            </div>
          </>
        )}

        {/* Gold */}
        {econ && (
          <>
            <div className="flex flex-col leading-tight pr-2.5 border-r border-slate-700/80 min-w-[68px]">
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-[9px] font-bold uppercase tracking-wider text-[#e7b94f]">
                  OR
                </span>
                <span className="font-mono text-xs font-bold text-amber-100">{econ.gold}</span>
              </div>
              <div className="text-right font-mono text-[10px] font-semibold text-amber-400">
                +{econ.goldPerSec.toFixed(1)}/s
              </div>
            </div>

            {/* Compact Stockpile widgets */}
            <div className="hidden lg:flex items-center gap-1.5">
              {STOCK_LINES.map((meta) => {
                const unlocked = econ.unlockedLines[meta.key];
                if (!unlocked) {
                  return (
                    <button
                      key={meta.key}
                      type="button"
                      onClick={onOpenTechMil}
                      className="flex items-center gap-1 rounded-lg border border-dashed border-slate-700 bg-slate-900/50 px-2 py-1 text-[10px] font-semibold text-slate-500 hover:border-[#e7b94f]/60 hover:text-slate-300 cursor-pointer"
                      title={`Débloquer ${meta.shortLabel} via l'arbre Tech Militaire`}
                    >
                      <span>{meta.shortLabel}</span>
                      <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <rect x="4" y="11" width="16" height="10" rx="2" />
                        <path d="M8 11V7a4 4 0 018 0v4" />
                      </svg>
                    </button>
                  );
                }

                const stock = econ.stocks[meta.key];
                const cap = Math.max(1, econ.stockCap);
                const pct = Math.min(100, (stock / cap) * 100);
                const flow = econ.netFlowPerSec[meta.key];
                const isFull = stock >= econ.stockCap - 0.05 && flow >= -0.05;
                const isDraining = flow < -0.1;
                const enabled = econ.useStock[meta.key];

                const flowLabel = isDraining
                  ? `${flow.toFixed(1)}/s`
                  : isFull
                    ? 'MAX'
                    : `+${Math.max(0, flow).toFixed(1)}/s`;
                const flowColor = isDraining
                  ? 'text-rose-400'
                  : isFull
                    ? 'text-slate-400'
                    : 'text-emerald-400';

                return (
                  <div
                    key={meta.key}
                    className={`flex flex-col gap-0.5 rounded-lg border px-2 py-0.5 min-w-[96px] transition ${
                      isDraining
                        ? 'stock-alert-pulse bg-rose-950/60 border-rose-500/80'
                        : enabled
                          ? 'border-slate-700/80 bg-slate-800/65'
                          : 'border-slate-700/50 bg-slate-900/55 opacity-60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[9.5px]">
                      <span className={`font-bold ${meta.accentClass}`}>{meta.shortLabel}</span>
                      <span className={`font-mono font-semibold ${flowColor}`}>{flowLabel}</span>
                      <button
                        type="button"
                        onClick={() => onToggleStockUse(meta.key)}
                        title={enabled ? 'Désactiver au combat' : 'Activer au combat'}
                        className={`h-2.5 w-2.5 rounded-full transition cursor-pointer ${
                          enabled
                            ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]'
                            : 'bg-slate-600'
                        }`}
                      />
                    </div>
                    <div className="flex items-center gap-1">
                      <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-950">
                        <div
                          className={`h-full rounded-full bg-gradient-to-r ${meta.barClass}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="font-mono text-[8.5px] text-slate-300">
                        {Math.floor(stock)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </header>
  );
}
