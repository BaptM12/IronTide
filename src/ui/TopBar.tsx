import { AI, NATION_COLORS } from '../config/balance';
import type { GameSnapshot, ProductionLine } from '../engine/types';
import { formatTroops } from '../renderer/colors';

interface TopBarProps {
  snapshot: GameSnapshot;
  fps: number;
  playerName: string;
  playerColorIndex: number;
  botCount: number;
  onChangePlayerName: (name: string) => void;
  onChangeColor: (idx: number) => void;
  onChangeBotCount: (count: number) => void;
  onNewMap: () => void;
  onRestart: () => void;
  onToggleStockUse: (line: ProductionLine) => void;
}

function formatClock(totalSeconds: number): string {
  const s = Math.floor(totalSeconds);
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

interface StockMeta {
  key: ProductionLine;
  shortLabel: string;
  title: string;
  barClass: string;
  accentClass: string;
}

const STOCK_LINES: readonly StockMeta[] = [
  {
    key: 'ground',
    shortLabel: 'TER',
    title: 'Stock Matériel Terrestre',
    barClass: 'from-amber-500 to-orange-400',
    accentClass: 'text-amber-300',
  },
  {
    key: 'air',
    shortLabel: 'AIR',
    title: 'Stock Aviation',
    barClass: 'from-sky-500 to-cyan-300',
    accentClass: 'text-sky-300',
  },
  {
    key: 'aa',
    shortLabel: 'AA',
    title: 'Stock Anti-Aérien',
    barClass: 'from-emerald-500 to-teal-300',
    accentClass: 'text-emerald-300',
  },
];

export function TopBar({
  snapshot,
  fps,
  playerName,
  playerColorIndex,
  botCount,
  onChangePlayerName,
  onChangeColor,
  onChangeBotCount,
  onNewMap,
  onRestart,
  onToggleStockUse,
}: TopBarProps) {
  if (snapshot.phase === 'SPAWN') {
    return (
      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-col items-center gap-2 p-3">
        <div className="pointer-events-auto flex flex-wrap items-center gap-3 rounded-xl border border-slate-700/80 bg-slate-900/90 px-4 py-2.5 shadow-2xl backdrop-blur-md">
          <div className="flex items-center gap-2 pr-2 border-r border-slate-700/80">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.8)]" />
            <span className="text-sm font-black tracking-wider text-slate-100">
              IRONTIDE
            </span>
            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-sky-300">
              Phase 2
            </span>
          </div>

          <label className="flex items-center gap-1.5 text-xs text-slate-300">
            <span>Nation</span>
            <input
              type="text"
              maxLength={18}
              value={playerName}
              onChange={(e) => onChangePlayerName(e.target.value)}
              className="w-28 rounded-md border border-slate-600 bg-slate-800 px-2 py-1 text-xs font-medium text-slate-100 outline-none focus:border-sky-400"
            />
          </label>

          <div className="flex items-center gap-1">
            {NATION_COLORS.slice(0, 8).map((c, idx) => (
              <button
                key={c.hex}
                type="button"
                title={c.name}
                onClick={() => onChangeColor(idx)}
                className={`h-5 w-5 rounded-full transition-transform cursor-pointer ${
                  idx === playerColorIndex
                    ? 'scale-110 ring-2 ring-white ring-offset-1 ring-offset-slate-900'
                    : 'opacity-80 hover:opacity-100'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>

          <label className="flex items-center gap-1.5 text-xs text-slate-300">
            <span>IA</span>
            <input
              type="range"
              min={AI.MIN_BOT_COUNT}
              max={AI.MAX_BOT_COUNT}
              value={botCount}
              onChange={(e) => onChangeBotCount(Number(e.target.value))}
              className="tactical-slider w-16"
            />
            <span className="w-5 text-right font-mono font-semibold text-slate-100">
              {botCount}
            </span>
          </label>

          <button
            type="button"
            onClick={onNewMap}
            className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-100 transition hover:border-sky-400 hover:bg-slate-700 cursor-pointer"
          >
            Nouvelle carte
          </button>

          <span className="text-[11px] font-mono text-slate-400">
            #{snapshot.seed}
          </span>
        </div>

        <div className="rounded-full border border-emerald-500/40 bg-emerald-950/85 px-4 py-1 text-xs font-medium text-emerald-200 shadow-lg backdrop-blur-sm">
          Cliquez sur une zone terrestre de la carte pour établir votre capitale
        </div>
      </header>
    );
  }

  const pf = snapshot.playerFaction;
  const econ = snapshot.playerEconomy;
  const fillPct = pf && pf.maxTroops > 0 ? Math.min(100, (pf.troops / pf.maxTroops) * 100) : 0;

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-start justify-between gap-2 p-2.5">
      <div className="pointer-events-auto flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-700/80 bg-slate-900/90 px-3 py-1.5 shadow-xl backdrop-blur-md">
        {pf && (
          <>
            {/* Nation badge */}
            <div className="flex items-center gap-2 pr-2.5 border-r border-slate-700/80">
              <span
                className="h-3.5 w-3.5 rounded-sm ring-1 ring-white/30"
                style={{ backgroundColor: pf.colorHex }}
              />
              <div className="leading-tight">
                <div className="text-xs font-bold text-slate-100">{pf.name}</div>
                <div className="text-[10px] font-mono text-slate-400">
                  #{pf.rank} · {(pf.landShare * 100).toFixed(1)}%
                </div>
              </div>
            </div>

            {/* Troops meter */}
            <div className="flex flex-col gap-0.5 min-w-[162px] pr-2.5 border-r border-slate-700/80">
              <div className="flex items-baseline justify-between gap-2 text-[11px]">
                <span className="font-semibold text-slate-300">Troupes</span>
                <span className="font-mono font-bold text-slate-100">
                  {formatTroops(pf.troops)}
                  <span className="font-normal text-slate-400">/{formatTroops(pf.maxTroops)}</span>
                </span>
                <span className="font-mono text-[10px] font-semibold text-emerald-400">
                  +{Math.round(pf.troopsPerSec)}/s
                </span>
              </div>
              <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-400 transition-[width] duration-100"
                  style={{ width: `${fillPct}%` }}
                />
                <div
                  className="absolute inset-y-0 w-0.5 bg-amber-300/90"
                  style={{ left: '45%' }}
                  title="Zone de régénération optimale (~45%)"
                />
              </div>
            </div>
          </>
        )}

        {/* Gold counter */}
        {econ && (
          <>
            <div className="flex flex-col leading-tight pr-2.5 border-r border-slate-700/80 min-w-[78px]">
              <div className="flex items-baseline gap-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                  Or
                </span>
                <span className="ml-auto font-mono text-xs font-bold text-amber-200">
                  {econ.gold}
                </span>
              </div>
              <div className="text-right font-mono text-[10px] font-semibold text-amber-400/90">
                +{econ.goldPerSec.toFixed(1)}/s
              </div>
            </div>

            {/* 3 Stockpile widgets with real-time net flow & On/Off toggles */}
            <div className="flex items-center gap-2">
              {STOCK_LINES.map((meta) => {
                const stock = econ.stocks[meta.key];
                const cap = Math.max(1, econ.stockCap);
                const pct = Math.min(100, (stock / cap) * 100);
                const flow = econ.netFlowPerSec[meta.key];
                const isFull = stock >= econ.stockCap - 0.05;
                const enabled = econ.useStock[meta.key];

                const flowLabel =
                  flow < -0.05
                    ? `${flow.toFixed(1)}/s`
                    : isFull
                      ? 'MAX'
                      : `+${flow.toFixed(1)}/s`;
                const flowColor =
                  flow < -0.05
                    ? 'text-rose-400'
                    : isFull
                      ? 'text-slate-400'
                      : 'text-emerald-400';

                return (
                  <div
                    key={meta.key}
                    title={`${meta.title} (${Math.floor(stock)} / ${cap})`}
                    className={`flex flex-col gap-0.5 rounded-lg border px-2 py-1 min-w-[106px] transition ${
                      enabled
                        ? 'border-slate-700/80 bg-slate-800/70'
                        : 'border-slate-700/50 bg-slate-900/60 opacity-65'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px]">
                      <span className={`font-bold ${meta.accentClass}`}>{meta.shortLabel}</span>
                      <span className={`font-mono font-semibold ${flowColor}`}>{flowLabel}</span>
                      <button
                        type="button"
                        onClick={() => onToggleStockUse(meta.key)}
                        className={`rounded px-1 py-0.2 text-[9px] font-bold leading-tight transition cursor-pointer ${
                          enabled
                            ? 'bg-emerald-500/25 text-emerald-300 ring-1 ring-emerald-500/40 hover:bg-emerald-500/35'
                            : 'bg-slate-700 text-slate-400 hover:bg-slate-600'
                        }`}
                        title={
                          enabled
                            ? 'Utilisation au combat activée (cliquer pour couper)'
                            : 'Utilisation au combat coupée (cliquer pour activer)'
                        }
                      >
                        {enabled ? 'ON' : 'OFF'}
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-950/90">
                        <div
                          className={`h-full rounded-full bg-gradient-to-r ${meta.barClass} transition-[width] duration-100`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="font-mono text-[9px] text-slate-300 min-w-[38px] text-right">
                        {Math.floor(stock)}/{cap}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Right utility pill */}
      <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/90 px-3 py-1.5 shadow-xl backdrop-blur-md">
        <div className="text-right leading-tight">
          <div className="font-mono text-xs font-bold text-slate-100">
            {formatClock(snapshot.elapsedSec)}
          </div>
          <div className="font-mono text-[10px] text-slate-400">
            {fps} FPS
          </div>
        </div>
        <button
          type="button"
          onClick={onRestart}
          className="rounded-lg border border-slate-600 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 transition hover:border-sky-400 hover:bg-slate-700 cursor-pointer"
        >
          Nouvelle partie
        </button>
      </div>
    </header>
  );
}
