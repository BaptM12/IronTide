import type { AudioSettings } from '../audio/SoundEngine';
import { MAP_PRESETS } from '../config/balance';
import type { GameSnapshot } from '../engine/types';
import { formatTroops } from '../renderer/colors';
import { AudioControls } from './AudioControls';
import { IronTideLogo } from './IronTideLogo';

interface TopBarProps {
  snapshot: GameSnapshot;
  audioSettings: AudioSettings;
  onAudioChange: (patch: Partial<AudioSettings>) => void;
  onNewMap: () => void;
  onGoHome: () => void;
}

/**
 * Clean, airy single-row OpenFront-style Cartoon HUD bar (top-left).
 */
export function TopBar({
  snapshot,
  audioSettings,
  onAudioChange,
  onNewMap,
  onGoHome,
}: TopBarProps) {
  const mapLabel =
    MAP_PRESETS.find((m) => m.id === snapshot.mapPreset)?.label ?? snapshot.mapPreset;

  if (snapshot.phase === 'SPAWN') {
    return (
      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-col items-center gap-2 p-3">
        <div className="it-toon-card pointer-events-auto flex flex-wrap items-center gap-3 rounded-2xl px-4 py-2">
          <div className="rounded-xl bg-slate-900 px-2.5 py-1">
            <IronTideLogo size="sm" />
          </div>
          <span className="text-xs font-extrabold text-slate-900">{mapLabel}</span>
          <span className="font-mono text-[11px] font-bold text-slate-500">#{snapshot.seed}</span>
          <button
            type="button"
            onClick={onNewMap}
            className="it-toon-btn rounded-xl bg-amber-300 px-3 py-1 text-[11px] font-extrabold text-slate-950 cursor-pointer"
          >
            Autre carte
          </button>
          <button
            type="button"
            onClick={onGoHome}
            className="it-toon-btn rounded-xl bg-white px-3 py-1 text-[11px] font-bold text-slate-800 cursor-pointer"
          >
            Menu
          </button>
          <AudioControls settings={audioSettings} onChange={onAudioChange} />
        </div>

        <div className="it-toon-btn rounded-full bg-emerald-400 px-4 py-1 text-xs font-extrabold text-slate-950 shadow-md">
          Cliquez sur une terre pour poser votre capitale !
        </div>
      </header>
    );
  }

  const pf = snapshot.playerFaction;
  const econ = snapshot.playerEconomy;
  const dip = snapshot.playerDiplomacy;
  const fillPct = pf && pf.maxTroops > 0 ? Math.min(100, (pf.troops / pf.maxTroops) * 100) : 0;

  return (
    <header className="pointer-events-none fixed left-2.5 top-2.5 z-20 flex max-w-[calc(100vw-250px)] items-center">
      <div className="it-toon-card pointer-events-auto flex items-center gap-2.5 rounded-2xl px-3 py-1.5">
        {pf && (
          <>
            {/* Nation badge */}
            <div className="flex items-center gap-2 border-r-2 border-slate-300 pr-2.5">
              <span
                className="h-5 w-5 shrink-0 rounded-lg border-2 border-slate-900 shadow-sm"
                style={{ backgroundColor: pf.colorHex }}
              />
              <div className="leading-tight">
                <div className="flex items-center gap-1 text-xs font-extrabold text-slate-950">
                  <span className="max-w-[96px] truncate">{pf.name}</span>
                  {dip?.isTraitor && (
                    <span className="rounded bg-rose-500 px-1 text-[8px] font-black text-white">
                      TRAÎTRE
                    </span>
                  )}
                </div>
                <div className="font-mono text-[10px] font-bold text-slate-600">
                  #{pf.rank} · {(pf.landShare * 100).toFixed(1)}%
                </div>
              </div>
            </div>

            {/* Big Troops bar w/ 45% logistic marker */}
            <div className="flex min-w-[148px] flex-col gap-0.5 border-r-2 border-slate-300 pr-2.5">
              <div className="flex items-baseline justify-between gap-2 text-[11px]">
                <span className="font-mono font-extrabold text-slate-950">
                  {formatTroops(pf.troops)}
                  <span className="font-semibold text-slate-500">/{formatTroops(pf.maxTroops)}</span>
                </span>
                <span className="font-mono text-[10px] font-extrabold text-emerald-700">
                  +{Math.round(pf.troopsPerSec)}/s
                </span>
              </div>
              <div className="relative h-2.5 w-full overflow-hidden rounded-full border-2 border-slate-900 bg-slate-200">
                <div
                  className="h-full bg-gradient-to-r from-sky-400 to-blue-500 transition-[width] duration-100"
                  style={{ width: `${fillPct}%` }}
                />
                <div
                  className="absolute inset-y-0 w-0.5 bg-amber-400"
                  style={{ left: '45%' }}
                  title="Pic de régénération (~45%)"
                />
              </div>
            </div>
          </>
        )}

            {/* Gold & Upkeep */}
        {econ && (
          <>
            <div
              className="flex min-w-[70px] flex-col pr-2 sm:border-r-2 sm:border-slate-300 leading-tight"
              title={`Revenu brut : +${econ.grossGoldPerSec.toFixed(1)}/s | Entretien : -${econ.upkeepPerSec.toFixed(1)}/s | Commerce alliés : +${econ.tradeBonusPct}%`}
            >
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-[10px] font-black uppercase text-amber-600">OR</span>
                <span className="font-mono text-xs font-extrabold text-slate-950">{econ.gold}</span>
              </div>
              <div
                className={`text-right font-mono text-[10px] font-extrabold ${
                  econ.goldPerSec >= 0 ? 'text-emerald-700' : 'text-rose-600'
                }`}
              >
                {econ.goldPerSec >= 0 ? '+' : ''}
                {econ.goldPerSec.toFixed(1)}/s
              </div>
            </div>

            {/* Industry + discrete unit count pills */}
            <div className="hidden items-center gap-1 sm:flex">
              <div
                className="rounded-lg border-2 border-slate-900 bg-slate-100 px-1.5 py-0.5 font-mono text-[9.5px] font-extrabold text-slate-900 whitespace-nowrap"
                title="Production industrielle (points/s) et capacité d’unités"
              >
                {econ.prodPerSecTotal} PI/s
              </div>

              <span
                className="rounded-lg border-2 border-slate-900 bg-amber-200 px-1.5 py-0.5 font-mono text-[9.5px] font-extrabold text-slate-950 whitespace-nowrap"
                title="Chars d’assaut (+45% attaque)"
              >
                C:{econ.units.tank}
              </span>
              <span
                className="rounded-lg border-2 border-slate-900 bg-orange-200 px-1.5 py-0.5 font-mono text-[9.5px] font-extrabold text-slate-950 whitespace-nowrap"
                title="Artillerie (+35% déf, perce les Forts)"
              >
                A:{econ.units.artillery}
              </span>
              <span
                className="rounded-lg border-2 border-slate-900 bg-sky-200 px-1.5 py-0.5 font-mono text-[9.5px] font-extrabold text-slate-950 whitespace-nowrap"
                title="Escadrilles prêtes (Frappe aérienne)"
              >
                ✈{econ.units.aircraft}
              </span>
              <span
                className="rounded-lg border-2 border-slate-900 bg-emerald-200 px-1.5 py-0.5 font-mono text-[9.5px] font-extrabold text-slate-950 whitespace-nowrap"
                title="AA Mobile (intercepte les raids)"
              >
                AA:{econ.units.aa}
              </span>
            </div>
          </>
        )}
      </div>
    </header>
  );
}
