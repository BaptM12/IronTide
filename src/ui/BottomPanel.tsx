import { BuildingType, COMBAT, ECONOMY, type BuildingTypeId } from '../config/balance';
import type { GameSnapshot, ProductionLine, TileHoverInfo } from '../engine/types';
import { formatTroops } from '../renderer/colors';

interface BottomPanelProps {
  snapshot: GameSnapshot;
  attackRatio: number;
  buildMode: BuildingTypeId | null;
  hoverTile: TileHoverInfo | null;
  toast: string | null;
  onChangeAttackRatio: (ratio: number) => void;
  onCancelAttack: (id: number) => void;
  onCancelNaval: (id: number) => void;
  onSliderChange: (line: ProductionLine, value: number) => void;
  onToggleLock: (line: ProductionLine) => void;
  onToggleBuildMode: (type: BuildingTypeId) => void;
}

const PRESETS = [0.2, 0.35, 0.5, 0.75];

const PROD_LINES: {
  key: ProductionLine;
  label: string;
  accent: string;
  barColor: string;
}[] = [
  { key: 'ground', label: 'Terrestre', accent: 'text-amber-300', barColor: '#f59e0b' },
  { key: 'air', label: 'Aviation', accent: 'text-sky-300', barColor: '#38bdf8' },
  { key: 'aa', label: 'Anti-Air', accent: 'text-emerald-300', barColor: '#10b981' },
];

export function BottomPanel({
  snapshot,
  attackRatio,
  buildMode,
  hoverTile,
  toast,
  onChangeAttackRatio,
  onCancelAttack,
  onCancelNaval,
  onSliderChange,
  onToggleLock,
  onToggleBuildMode,
}: BottomPanelProps) {
  const pf = snapshot.playerFaction;
  const econ = snapshot.playerEconomy;
  const troopsToSend = pf ? Math.floor(pf.troops * attackRatio) : 0;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center gap-1.5 p-2.5">
      {/* Build mode banner */}
      {snapshot.phase === 'PLAYING' && buildMode !== null && (
        <div className="rounded-full border border-emerald-400/50 bg-slate-900/92 px-3.5 py-1 text-[11px] font-medium text-emerald-200 shadow-lg backdrop-blur-md">
          Pose :{' '}
          <strong className="text-white">
            {buildMode === BuildingType.CIV_FACTORY
              ? ECONOMY.CIV_FACTORY.label
              : ECONOMY.MIL_FACTORY.label}
          </strong>{' '}
          — Clic gauche sur votre territoire · Clic droit / Échap pour annuler
        </div>
      )}

      {/* Feedback Toast */}
      {toast && (
        <div className="rounded-lg border border-amber-500/50 bg-slate-900/92 px-3 py-1 text-xs font-medium text-amber-200 shadow-lg backdrop-blur-md">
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
                className="flex items-center gap-2 rounded-full border border-slate-600/80 bg-slate-900/88 px-2.5 py-0.5 text-[11px] text-slate-200 shadow backdrop-blur-md"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: a.targetColorHex }}
                />
                <span className="max-w-[110px] truncate">{a.targetName}</span>
                <span className="font-mono font-semibold text-amber-300">
                  {formatTroops(a.remainingTroops)}
                </span>
                <button
                  type="button"
                  onClick={() => onCancelAttack(a.id)}
                  className="ml-0.5 rounded-full px-1 text-slate-400 hover:bg-slate-700 hover:text-white cursor-pointer"
                  title="Annuler l'offensive (50% récupérées)"
                >
                  ×
                </button>
              </div>
            ))}
            {snapshot.playerTransports.map((tr) => (
              <div
                key={`nav-${tr.id}`}
                className="flex items-center gap-2 rounded-full border border-cyan-500/50 bg-slate-900/88 px-2.5 py-0.5 text-[11px] text-cyan-100 shadow backdrop-blur-md"
              >
                <span className="text-[10px]">⚓</span>
                <span className="max-w-[110px] truncate">{tr.targetName}</span>
                <span className="font-mono font-semibold text-cyan-300">
                  {formatTroops(tr.troops)}
                </span>
                <span className="font-mono text-[10px] text-slate-400">
                  {Math.round(tr.progress * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => onCancelNaval(tr.id)}
                  className="ml-0.5 rounded-full px-1 text-slate-400 hover:bg-slate-700 hover:text-white cursor-pointer"
                  title="Annuler le débarquement (50% récupérées)"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

      <div className="flex w-full items-end justify-between gap-2.5">
        {/* Tile Hover Inspector (Bottom Left) */}
        <div className="min-w-[175px] shrink-0">
          {hoverTile && (
            <div className="it-panel rounded-xl px-3 py-2 text-[11px]">
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold text-slate-100">{hoverTile.terrainLabel}</span>
                <span className="font-mono text-[10px] text-slate-400">
                  ({hoverTile.x}, {hoverTile.y})
                </span>
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-slate-300">
                <span
                  className="h-2.5 w-2.5 rounded-sm"
                  style={{ backgroundColor: hoverTile.ownerColorHex }}
                />
                <span className="truncate font-medium">{hoverTile.ownerName}</span>
                {hoverTile.ownerId !== 0 && (
                  <span className="ml-auto font-mono text-[10px] text-amber-300">
                    {formatTroops(hoverTile.ownerTroops)}
                  </span>
                )}
              </div>
              {Number.isFinite(hoverTile.defenseMult) && (
                <div className="mt-0.5 flex items-center justify-between text-[10px] text-slate-400">
                  <span>Défense ×{hoverTile.defenseMult.toFixed(1)}</span>
                  {hoverTile.isCoastal && <span className="text-cyan-400">Côte</span>}
                </div>
              )}
              {hoverTile.buildingLabel && (
                <div className="mt-1 rounded bg-slate-800/90 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                  {hoverTile.buildingLabel}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Center Command Bar: Attack + Production Sliders + Factory Build */}
        {snapshot.phase === 'PLAYING' && econ && (
          <div className="it-panel pointer-events-auto flex flex-wrap items-center justify-center gap-3 rounded-xl px-3.5 py-2">
            {/* Attack ratio block */}
            <div className="flex flex-col gap-1 pr-3 border-r border-slate-700/80">
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <span className="font-bold uppercase tracking-wider text-slate-300">Attaque</span>
                <span className="font-mono font-bold text-sky-300">
                  {Math.round(attackRatio * 100)}%
                  <span className="ml-1 font-normal text-slate-400">
                    ({formatTroops(troopsToSend)})
                  </span>
                </span>
              </div>
              <input
                type="range"
                min={COMBAT.ATTACK_RATIO_MIN * 100}
                max={COMBAT.ATTACK_RATIO_MAX * 100}
                step={5}
                value={Math.round(attackRatio * 100)}
                onChange={(e) => onChangeAttackRatio(Number(e.target.value) / 100)}
                className="tactical-slider w-36"
              />
              <div className="flex items-center gap-1">
                {PRESETS.map((p, idx) => {
                  const active = Math.abs(attackRatio - p) < 0.01;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => onChangeAttackRatio(p)}
                      title={`Raccourci : ${idx + 1}`}
                      className={`flex-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold transition cursor-pointer ${
                        active
                          ? 'bg-sky-500 text-slate-950'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {Math.round(p * 100)}%
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Linked Production Sliders (always sum to 100%) */}
            <div className="flex flex-col gap-1 pr-3 border-r border-slate-700/80 min-w-[270px]">
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-bold uppercase tracking-wider text-slate-300">
                  Production (100%)
                </span>
                <span className="font-mono text-slate-400">
                  Cap. Mil <strong className="text-slate-200">{econ.milCapacity}</strong>
                </span>
              </div>

              {PROD_LINES.map((line) => {
                const pct = econ.sliders[line.key];
                const locked = econ.locks[line.key];
                const effPct = Math.round(econ.efficiency[line.key] * 100);
                const effColor =
                  effPct >= 90
                    ? 'text-emerald-400'
                    : effPct >= 70
                      ? 'text-amber-300'
                      : 'text-rose-400';

                return (
                  <div key={line.key} className="flex items-center gap-1.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => onToggleLock(line.key)}
                      title={
                        locked
                          ? 'Déverrouiller cette ligne'
                          : 'Verrouiller cette ligne (cadenas)'
                      }
                      className={`h-4 w-4 shrink-0 rounded flex items-center justify-center transition cursor-pointer ${
                        locked
                          ? 'bg-amber-500/30 text-amber-200 ring-1 ring-amber-400/70'
                          : 'bg-slate-800/90 text-slate-400 ring-1 ring-slate-700 hover:text-slate-100'
                      }`}
                    >
                      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                        <rect x="4" y="11" width="16" height="10" rx="2" />
                        {locked ? (
                          <path d="M8 11V7a4 4 0 018 0v4" />
                        ) : (
                          <path d="M8 11V7a4 4 0 017.5-1.9" />
                        )}
                      </svg>
                    </button>
                    <span className={`w-12 shrink-0 font-semibold ${line.accent}`}>
                      {line.label}
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={pct}
                      disabled={locked}
                      onChange={(e) => onSliderChange(line.key, Number(e.target.value))}
                      className={`tactical-slider w-24 ${locked ? 'opacity-50' : ''}`}
                      style={{ accentColor: line.barColor }}
                    />
                    <span className="w-7 text-right font-mono font-bold text-slate-100">
                      {pct}%
                    </span>
                    <div
                      className="flex items-center gap-1 pl-1"
                      title={`Efficacité industrielle : ${effPct}%`}
                    >
                      <div className="h-1.5 w-8 overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full rounded-full transition-[width] duration-150"
                          style={{
                            width: `${effPct}%`,
                            backgroundColor:
                              effPct >= 90 ? '#10b981' : effPct >= 70 ? '#fbbf24' : '#f87171',
                          }}
                        />
                      </div>
                      <span className={`w-7 font-mono text-[9px] ${effColor}`}>{effPct}%</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Quick Factory Build Bar */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onToggleBuildMode(BuildingType.CIV_FACTORY)}
                title="Construire une Usine Civile (Raccourci : C)"
                className={`flex flex-col items-start rounded-lg border px-2.5 py-1.5 text-left transition cursor-pointer min-w-[104px] ${
                  buildMode === BuildingType.CIV_FACTORY
                    ? 'border-amber-400 bg-amber-500/20 text-amber-100 ring-1 ring-amber-400/60'
                    : econ.gold >= econ.civCost
                      ? 'border-slate-600 bg-slate-800/90 text-slate-100 hover:border-amber-400/70'
                      : 'border-slate-700/70 bg-slate-900/60 text-slate-400'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-1 text-[11px] font-bold">
                  <span className="text-amber-300">Civ [C]</span>
                  <span className="font-mono text-[10px] text-slate-400">×{econ.civCount}</span>
                </div>
                <div className="mt-0.5 flex w-full items-center justify-between gap-2 text-[10px] font-mono">
                  <span className={econ.gold >= econ.civCost ? 'text-amber-200' : 'text-rose-400'}>
                    {econ.civCost} Or
                  </span>
                  <span className="text-emerald-400">+{ECONOMY.CIV_FACTORY.goldPerSec}/s</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onToggleBuildMode(BuildingType.MIL_FACTORY)}
                title="Construire une Usine Militaire (Raccourci : M)"
                className={`flex flex-col items-start rounded-lg border px-2.5 py-1.5 text-left transition cursor-pointer min-w-[104px] ${
                  buildMode === BuildingType.MIL_FACTORY
                    ? 'border-rose-400 bg-rose-500/20 text-rose-100 ring-1 ring-rose-400/60'
                    : econ.gold >= econ.milCost
                      ? 'border-slate-600 bg-slate-800/90 text-slate-100 hover:border-rose-400/70'
                      : 'border-slate-700/70 bg-slate-900/60 text-slate-400'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-1 text-[11px] font-bold">
                  <span className="text-rose-300">Mil [M]</span>
                  <span className="font-mono text-[10px] text-slate-400">×{econ.milCount}</span>
                </div>
                <div className="mt-0.5 flex w-full items-center justify-between gap-2 text-[10px] font-mono">
                  <span className={econ.gold >= econ.milCost ? 'text-amber-200' : 'text-rose-400'}>
                    {econ.milCost} Or
                  </span>
                  <span className="text-sky-300">+{ECONOMY.MIL_FACTORY.capacityBonus} Cap</span>
                </div>
              </button>
            </div>
          </div>
        )}

        {/* Controls hint (Bottom Right) */}
        <div className="hidden xl:block shrink-0 text-right text-[10px] leading-relaxed text-slate-400/90 drop-shadow">
          <div>Clic : Attaquer / Poser</div>
          <div>C/M : Usines · Échap : Annuler</div>
          <div>1–4 : % · ZQSD / Glisser · R</div>
        </div>
      </div>
    </div>
  );
}
