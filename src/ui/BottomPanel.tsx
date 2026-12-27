import { useState } from 'react';
import {
  BuildingType,
  COMBAT,
  ECONOMY,
  TECH_MAP,
  type BuildingTypeId,
  type TechCategory,
} from '../config/balance';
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
  onOpenTech: (tab: TechCategory) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetView: () => void;
}

const PRESETS = [0.2, 0.35, 0.5, 0.75];

const PROD_LINES: {
  key: ProductionLine;
  label: string;
  accent: string;
}[] = [
  { key: 'ground', label: 'Terrestre', accent: 'text-amber-300' },
  { key: 'air', label: 'Aviation', accent: 'text-sky-300' },
  { key: 'aa', label: 'Anti-Air', accent: 'text-emerald-300' },
];

function getBuildLabel(type: BuildingTypeId): string {
  if (type === BuildingType.CIV_FACTORY) return ECONOMY.CIV_FACTORY.label;
  if (type === BuildingType.MIL_FACTORY) return ECONOMY.MIL_FACTORY.label;
  if (type === BuildingType.FORT) return ECONOMY.FORT.label;
  if (type === BuildingType.RADAR) return ECONOMY.RADAR.label;
  return '';
}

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
  onOpenTech,
  onZoomIn,
  onZoomOut,
  onResetView,
}: BottomPanelProps) {
  const [showHelp, setShowHelp] = useState(false);
  const pf = snapshot.playerFaction;
  const econ = snapshot.playerEconomy;
  const tech = snapshot.playerTech;
  const troopsToSend = pf ? Math.floor(pf.troops * attackRatio) : 0;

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

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center gap-1.5 p-2.5">
      {/* Build mode banner */}
      {snapshot.phase === 'PLAYING' && buildMode !== null && (
        <div className="rounded-full border border-emerald-400/50 bg-slate-900/92 px-3.5 py-1 text-[11px] font-medium text-emerald-200 shadow-lg backdrop-blur-md">
          Pose : <strong className="text-white">{getBuildLabel(buildMode)}</strong> — Clic gauche
          sur votre territoire · Clic droit / Échap pour annuler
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
                  title="Annuler (50% récupérées)"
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

      <div className="flex w-full items-end justify-between gap-2">
        {/* Tile Hover Inspector (Bottom Left) */}
        <div className="min-w-[168px] shrink-0">
          {hoverTile && (
            <div className="it-panel rounded-2xl px-3 py-2 text-[10.5px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-100">{hoverTile.terrainLabel}</span>
                <span className="font-mono text-[9.5px] text-slate-400">
                  {hoverTile.x},{hoverTile.y}
                </span>
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-slate-300">
                <span
                  className="h-2.5 w-2.5 rounded-sm"
                  style={{ backgroundColor: hoverTile.ownerColorHex }}
                />
                <span className="truncate font-medium">{hoverTile.ownerName}</span>
                {hoverTile.ownerId !== 0 && (
                  <span className="ml-auto font-mono text-[9.5px] text-amber-300">
                    {formatTroops(hoverTile.ownerTroops)}
                  </span>
                )}
              </div>
              {Number.isFinite(hoverTile.defenseMult) && (
                <div className="mt-0.5 flex items-center justify-between text-[9.5px] text-slate-400">
                  <span>Déf ×{hoverTile.defenseMult.toFixed(1)}</span>
                  {hoverTile.isCoastal && <span className="text-cyan-400">Côte</span>}
                </div>
              )}
              {hoverTile.buildingLabel && (
                <div className="mt-1 rounded bg-slate-800/90 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-300">
                  {hoverTile.buildingLabel}
                </div>
              )}
              {hoverTile.isEncircled && (
                <div className="mt-1 rounded bg-rose-950/90 px-1.5 py-0.5 text-[9px] font-bold text-rose-300 ring-1 ring-rose-500/50">
                  ENCERCLEMENT (déf ×0.5)
                </div>
              )}
              {hoverTile.radarIntel && (
                <div className="mt-1.5 border-t border-cyan-500/30 pt-1 text-[9px] font-mono space-y-0.5">
                  <div className="text-cyan-300 font-bold">RADAR INTEL</div>
                  <div className="flex justify-between text-slate-300">
                    <span>TER {Math.floor(hoverTile.radarIntel.stocks.ground)}</span>
                    <span>AIR {Math.floor(hoverTile.radarIntel.stocks.air)}</span>
                    <span>AA {Math.floor(hoverTile.radarIntel.stocks.aa)}</span>
                  </div>
                  <div className="text-slate-400">
                    Civ {hoverTile.radarIntel.civCount} · Mil {hoverTile.radarIntel.milCount}
                    {hoverTile.radarIntel.airThreat && (
                      <span className="ml-1.5 font-bold text-rose-400">AIR!</span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Center OpenFront Command Dock */}
        {snapshot.phase === 'PLAYING' && econ && tech && (
          <div className="it-panel pointer-events-auto flex flex-wrap items-center justify-center gap-2.5 rounded-2xl px-3 py-2">
            {/* Attack ratio */}
            <div className="flex flex-col gap-1 pr-2.5 border-r border-slate-700/80">
              <div className="flex items-center justify-between gap-2 text-[9.5px]">
                <span className="font-display font-bold uppercase tracking-wider text-slate-300">
                  Assaut
                </span>
                <span className="font-mono font-bold text-sky-300">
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
                className="tactical-slider w-32"
              />
              <div className="flex gap-1">
                {PRESETS.map((p, idx) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => onChangeAttackRatio(p)}
                    title={`Raccourci : ${idx + 1}`}
                    className={`flex-1 rounded px-1 py-0.5 font-mono text-[9.5px] font-semibold cursor-pointer ${
                      Math.abs(attackRatio - p) < 0.01
                        ? 'bg-[#e7b94f] text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {Math.round(p * 100)}%
                  </button>
                ))}
              </div>
            </div>

            {/* Production Sliders */}
            <div className="flex flex-col gap-1 pr-2.5 border-r border-slate-700/80 min-w-[238px]">
              <div className="flex items-center justify-between text-[9.5px]">
                <span className="font-display font-bold uppercase tracking-wider text-slate-300">
                  Production
                </span>
                <span className="font-mono text-slate-400">
                  Cap <strong className="text-slate-100">{econ.milCapacity}</strong>
                </span>
              </div>

              {PROD_LINES.map((line) => {
                const unlocked = econ.unlockedLines[line.key];
                const pct = econ.sliders[line.key];
                const locked = econ.locks[line.key];
                const effPct = Math.round(econ.efficiency[line.key] * 100);
                const effColor =
                  effPct >= 90
                    ? 'text-emerald-400'
                    : effPct >= 70
                      ? 'text-amber-300'
                      : 'text-rose-400';

                if (!unlocked) {
                  return (
                    <div key={line.key} className="flex items-center justify-between gap-2 text-[9.5px] opacity-75">
                      <span className={`w-12 font-semibold ${line.accent}`}>{line.label}</span>
                      <button
                        type="button"
                        onClick={() => onOpenTech('military')}
                        className="flex-1 rounded border border-dashed border-slate-600 bg-slate-900/70 px-2 py-0.5 text-left text-[9px] text-slate-400 hover:border-[#e7b94f]/60 hover:text-slate-200 cursor-pointer"
                      >
                        Débloquer dans Tech Mil [T]
                      </button>
                    </div>
                  );
                }

                return (
                  <div key={line.key} className="flex items-center gap-1.5 text-[9.5px]">
                    <button
                      type="button"
                      onClick={() => onToggleLock(line.key)}
                      title={locked ? 'Déverrouiller' : 'Verrouiller'}
                      className={`h-4 w-4 shrink-0 rounded flex items-center justify-center transition cursor-pointer ${
                        locked
                          ? 'bg-amber-500/30 text-amber-200 ring-1 ring-amber-400/70'
                          : 'bg-slate-800/90 text-slate-400 ring-1 ring-slate-700 hover:text-slate-100'
                      }`}
                    >
                      <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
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
                      className={`tactical-slider w-20 ${locked ? 'opacity-50' : ''}`}
                    />
                    <span className="w-7 text-right font-mono font-bold text-slate-100">
                      {pct}%
                    </span>
                    <span className={`w-7 text-right font-mono text-[9px] ${effColor}`}>
                      {effPct}%
                    </span>
                  </div>
                );
              })}
            </div>

            {/* 4-button compact build palette */}
            <div className="grid grid-cols-2 gap-1 pr-2.5 border-r border-slate-700/80">
              <button
                type="button"
                onClick={() => onToggleBuildMode(BuildingType.CIV_FACTORY)}
                title="Usine Civile (+6 Or/s) — [C]"
                className={`rounded-lg border px-2 py-1 text-left font-mono text-[9.5px] transition cursor-pointer min-w-[82px] ${
                  buildMode === BuildingType.CIV_FACTORY
                    ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                    : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:border-amber-400/60'
                }`}
              >
                <div className="flex justify-between font-sans font-bold">
                  <span className="text-amber-300">Civ [C]</span>
                  <span className="font-mono text-slate-400">{econ.civCount}</span>
                </div>
                <div className={econ.gold >= econ.civCost ? 'text-amber-200' : 'text-rose-400'}>
                  {econ.civCost} Or
                </div>
              </button>

              <button
                type="button"
                onClick={() => onToggleBuildMode(BuildingType.MIL_FACTORY)}
                title="Usine Militaire (+10 Cap) — [M]"
                className={`rounded-lg border px-2 py-1 text-left font-mono text-[9.5px] transition cursor-pointer min-w-[82px] ${
                  buildMode === BuildingType.MIL_FACTORY
                    ? 'border-rose-400 bg-rose-500/20 text-rose-100'
                    : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:border-rose-400/60'
                }`}
              >
                <div className="flex justify-between font-sans font-bold">
                  <span className="text-rose-300">Mil [M]</span>
                  <span className="font-mono text-slate-400">{econ.milCount}</span>
                </div>
                <div className={econ.gold >= econ.milCost ? 'text-amber-200' : 'text-rose-400'}>
                  {econ.milCost} Or
                </div>
              </button>

              <button
                type="button"
                onClick={() => onToggleBuildMode(BuildingType.FORT)}
                title="Fortification (×1.5 déf, rayon 15) — [F]"
                className={`rounded-lg border px-2 py-1 text-left font-mono text-[9.5px] transition cursor-pointer min-w-[82px] ${
                  buildMode === BuildingType.FORT
                    ? 'border-slate-300 bg-slate-500/25 text-white'
                    : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:border-slate-400'
                }`}
              >
                <div className="flex justify-between font-sans font-bold">
                  <span className="text-slate-200">Fort [F]</span>
                  <span className="font-mono text-slate-400">{econ.fortCount}</span>
                </div>
                <div className={econ.gold >= econ.fortCost ? 'text-amber-200' : 'text-rose-400'}>
                  {econ.fortCost} Or
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  econ.radarUnlocked
                    ? onToggleBuildMode(BuildingType.RADAR)
                    : onOpenTech('civilian')
                }
                title={
                  econ.radarUnlocked
                    ? 'Radar (révèle stocks & usines) — [V]'
                    : 'Débloquer via Tech Civile : Tours Radar'
                }
                className={`rounded-lg border px-2 py-1 text-left font-mono text-[9.5px] transition cursor-pointer min-w-[82px] ${
                  !econ.radarUnlocked
                    ? 'border-dashed border-slate-700 bg-slate-900/60 text-slate-500 hover:border-cyan-500/50'
                    : buildMode === BuildingType.RADAR
                      ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
                      : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:border-cyan-400/60'
                }`}
              >
                <div className="flex justify-between font-sans font-bold">
                  <span className={econ.radarUnlocked ? 'text-cyan-300' : 'text-slate-500'}>
                    Radar [V]
                  </span>
                  <span className="font-mono text-slate-400">{econ.radarCount}</span>
                </div>
                <div
                  className={
                    !econ.radarUnlocked
                      ? 'text-slate-500'
                      : econ.gold >= econ.radarCost
                        ? 'text-amber-200'
                        : 'text-rose-400'
                  }
                >
                  {econ.radarUnlocked ? `${econ.radarCost} Or` : 'Tech Civ.'}
                </div>
              </button>
            </div>

            {/* Dual Tech Tree buttons with miniature live progress bars */}
            <div className="flex flex-col gap-1">
              <button
                type="button"
                onClick={() => onOpenTech('military')}
                className="relative overflow-hidden rounded-lg border border-rose-500/50 bg-rose-950/35 px-2.5 py-1 text-left transition hover:bg-rose-900/45 cursor-pointer min-w-[116px]"
              >
                <div className="flex items-center justify-between text-[10px] font-display font-bold text-rose-200">
                  <span>Tech Mil [T]</span>
                  <span className="font-mono text-[9px] text-rose-300">
                    {tech.activeMilTech ? `${Math.ceil(tech.activeMilTech.remainingSec)}s` : 'Libre'}
                  </span>
                </div>
                <div className="truncate text-[8.5px] text-slate-300/80">
                  {tech.activeMilTech ? TECH_MAP[tech.activeMilTech.techId].name : 'Sacrifice troupes'}
                </div>
                {tech.activeMilTech && (
                  <div className="absolute inset-x-0 bottom-0 h-0.5 bg-slate-900">
                    <div className="h-full bg-rose-400" style={{ width: `${milProg}%` }} />
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={() => onOpenTech('civilian')}
                className="relative overflow-hidden rounded-lg border border-amber-500/50 bg-amber-950/35 px-2.5 py-1 text-left transition hover:bg-amber-900/45 cursor-pointer min-w-[116px]"
              >
                <div className="flex items-center justify-between text-[10px] font-display font-bold text-amber-200">
                  <span>Tech Civ [Y]</span>
                  <span className="font-mono text-[9px] text-amber-300">
                    {tech.activeCivTech ? `${Math.ceil(tech.activeCivTech.remainingSec)}s` : 'Libre'}
                  </span>
                </div>
                <div className="truncate text-[8.5px] text-slate-300/80">
                  {tech.activeCivTech ? TECH_MAP[tech.activeCivTech.techId].name : 'Industrie & Radar'}
                </div>
                {tech.activeCivTech && (
                  <div className="absolute inset-x-0 bottom-0 h-0.5 bg-slate-900">
                    <div className="h-full bg-[#e7b94f]" style={{ width: `${civProg}%` }} />
                  </div>
                )}
              </button>
            </div>
          </div>
        )}

        {/* OpenFront Zoom & Shortcut Help (Bottom Right) */}
        <div className="relative flex flex-col items-end gap-1.5 shrink-0">
          {showHelp && (
            <div className="it-panel pointer-events-auto w-52 rounded-xl p-2.5 text-[10px] text-slate-300 space-y-1">
              <div className="font-display font-bold uppercase tracking-wider text-[#e7b94f]">
                Raccourcis clavier
              </div>
              <div className="flex justify-between"><span>% d’attaque</span><span className="font-mono text-slate-100">1 – 4</span></div>
              <div className="flex justify-between"><span>Civ / Mil / Fort / Radar</span><span className="font-mono text-slate-100">C M F V</span></div>
              <div className="flex justify-between"><span>Tech Mil / Tech Civ</span><span className="font-mono text-slate-100">T / Y</span></div>
              <div className="flex justify-between"><span>Caméra</span><span className="font-mono text-slate-100">ZQSD / Glisser</span></div>
              <div className="flex justify-between"><span>Recentrer / Annuler</span><span className="font-mono text-slate-100">R / Échap</span></div>
            </div>
          )}
          <div className="it-panel pointer-events-auto flex flex-col gap-0.5 rounded-xl p-1">
            <button
              type="button"
              onClick={() => setShowHelp((v) => !v)}
              title="Raccourcis clavier"
              className={`h-7 w-7 rounded-lg text-xs font-bold cursor-pointer ${
                showHelp
                  ? 'bg-[#e7b94f] text-slate-950'
                  : 'text-slate-300 hover:bg-slate-700/80'
              }`}
            >
              ?
            </button>
            <button
              type="button"
              onClick={onZoomIn}
              title="Zoom +"
              className="h-7 w-7 rounded-lg text-sm font-bold text-slate-200 hover:bg-slate-700/80 cursor-pointer"
            >
              +
            </button>
            <button
              type="button"
              onClick={onResetView}
              title="Recentrer la carte [R]"
              className="h-7 w-7 rounded-lg text-xs font-bold text-[#e7b94f] hover:bg-slate-700/80 cursor-pointer"
            >
              ⌖
            </button>
            <button
              type="button"
              onClick={onZoomOut}
              title="Zoom −"
              className="h-7 w-7 rounded-lg text-sm font-bold text-slate-200 hover:bg-slate-700/80 cursor-pointer"
            >
              −
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
