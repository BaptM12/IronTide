import { useEffect, useRef } from 'react';
import type { AudioSettings } from '../audio/SoundEngine';
import { AI, MAP_PRESETS, NATION_COLORS, type MapPresetId } from '../config/balance';
import { renderMapThumbnail } from '../renderer/MapRenderer';
import { AudioControls } from './AudioControls';
import { IronTideLogo } from './IronTideLogo';

interface HomeScreenProps {
  playerName: string;
  playerColorIndex: number;
  botCount: number;
  mapPreset: MapPresetId;
  seed: number;
  audioSettings: AudioSettings;
  onChangePlayerName: (name: string) => void;
  onChangeColor: (idx: number) => void;
  onChangeBotCount: (count: number) => void;
  onChangeMapPreset: (preset: MapPresetId) => void;
  onChangeSeed: (seed: number) => void;
  onAudioChange: (patch: Partial<AudioSettings>) => void;
  onPlaySolo: () => void;
  onOpenLobbies: () => void;
}

function MapPreviewCard({
  preset,
  label,
  subtitle,
  badge,
  seed,
  selected,
  onSelect,
}: {
  preset: MapPresetId;
  label: string;
  subtitle: string;
  badge: string;
  seed: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (ref.current) {
      renderMapThumbnail(ref.current, preset, seed);
    }
  }, [preset, seed]);

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`group flex flex-col overflow-hidden rounded-xl border text-left transition cursor-pointer ${
        selected
          ? 'border-[#e7b94f] bg-slate-800/95 ring-1 ring-[#e7b94f]/60 shadow-[0_0_18px_rgba(231,185,79,0.22)]'
          : 'border-slate-700/80 bg-slate-900/70 hover:border-slate-500 hover:bg-slate-800/80'
      }`}
    >
      <div className="relative h-20 w-full overflow-hidden bg-[#061222]">
        <canvas
          ref={ref}
          width={150}
          height={100}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
        <span
          className={`absolute right-1.5 top-1.5 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
            selected
              ? 'bg-[#e7b94f] text-slate-950'
              : 'bg-slate-950/80 text-slate-300'
          }`}
        >
          {badge}
        </span>
      </div>
      <div className="p-2">
        <div className="font-display text-xs font-bold tracking-wide text-slate-100">
          {label}
        </div>
        <div className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-slate-400">
          {subtitle}
        </div>
      </div>
    </button>
  );
}

export function HomeScreen({
  playerName,
  playerColorIndex,
  botCount,
  mapPreset,
  seed,
  audioSettings,
  onChangePlayerName,
  onChangeColor,
  onChangeBotCount,
  onChangeMapPreset,
  onChangeSeed,
  onAudioChange,
  onPlaySolo,
  onOpenLobbies,
}: HomeScreenProps) {
  return (
    <div className="it-radar-grid fixed inset-0 z-30 flex flex-col overflow-y-auto bg-[radial-gradient(ellipse_at_top,rgba(10,24,48,0.88),rgba(5,12,23,0.94))] backdrop-blur-[2px]">
      {/* Top strip */}
      <header className="flex items-center justify-between px-5 py-3.5">
        <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400">
          <span className="inline-block h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
          <span>PHASE 3 · OPÉRATIONS INTERARMES</span>
        </div>
        <AudioControls settings={audioSettings} onChange={onAudioChange} />
      </header>

      {/* Main center card */}
      <div className="mx-auto my-auto flex w-full max-w-5xl flex-col items-center gap-6 px-4 pb-8 pt-2">
        <IronTideLogo size="lg" />

        <div className="it-panel w-full rounded-2xl p-5 md:p-6 space-y-5">
          {/* Top config row: Nation + Color + IA + Seed */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12 items-end border-b border-slate-700/70 pb-4">
            <label className="md:col-span-3 flex flex-col gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <span>Nom de la nation</span>
              <input
                type="text"
                maxLength={18}
                value={playerName}
                onChange={(e) => onChangePlayerName(e.target.value)}
                className="rounded-lg border border-slate-600/80 bg-slate-900/90 px-3 py-2 text-sm font-semibold normal-case tracking-normal text-slate-100 outline-none focus:border-[#e7b94f]"
              />
            </label>

            <div className="md:col-span-4 flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Couleur impériale
              </span>
              <div className="flex flex-wrap items-center gap-1.5 py-1">
                {NATION_COLORS.slice(0, 10).map((c, idx) => (
                  <button
                    key={c.hex}
                    type="button"
                    title={c.name}
                    onClick={() => onChangeColor(idx)}
                    className={`h-6 w-6 rounded-full transition-transform cursor-pointer ${
                      idx === playerColorIndex
                        ? 'scale-110 ring-2 ring-[#e7b94f] ring-offset-2 ring-offset-slate-900'
                        : 'opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>
            </div>

            <label className="md:col-span-2 flex flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <div className="flex justify-between">
                <span>IA</span>
                <span className="font-mono text-slate-100">{botCount}</span>
              </div>
              <input
                type="range"
                min={AI.MIN_BOT_COUNT}
                max={AI.MAX_BOT_COUNT}
                value={botCount}
                onChange={(e) => onChangeBotCount(Number(e.target.value))}
                className="tactical-slider w-full mt-1"
              />
            </label>

            <div className="md:col-span-3 flex flex-col gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Graine (Seed)
              </span>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={999999}
                  value={seed}
                  onChange={(e) => onChangeSeed(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full rounded-lg border border-slate-600/80 bg-slate-900/90 px-2.5 py-1.5 font-mono text-xs text-slate-100 outline-none focus:border-[#e7b94f]"
                />
                <button
                  type="button"
                  onClick={() => onChangeSeed(Math.floor(Math.random() * 999999) + 1)}
                  className="rounded-lg border border-slate-600/80 bg-slate-800 px-2.5 text-xs font-semibold text-slate-200 hover:border-[#e7b94f] cursor-pointer"
                  title="Nouvelle graine aléatoire"
                >
                  ↺
                </button>
              </div>
            </div>
          </div>

          {/* Map selector */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-display text-xs font-bold uppercase tracking-[0.2em] text-slate-300">
                Théâtre d’opérations
              </span>
              <span className="text-[11px] text-slate-400">600 × 400 · Génération procédurale</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-5">
              {MAP_PRESETS.map((m) => (
                <MapPreviewCard
                  key={m.id}
                  preset={m.id}
                  label={m.label}
                  subtitle={m.subtitle}
                  badge={m.badge}
                  seed={seed}
                  selected={mapPreset === m.id}
                  onSelect={() => onChangeMapPreset(m.id)}
                />
              ))}
            </div>
          </div>

          {/* Primary CTAs */}
          <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-400">
              <span>• Triangle Terrestre / Aviation / AA</span>
              <span>• Usines physiques & stocks</span>
              <span>• Débarquements navals</span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onOpenLobbies}
                className="rounded-xl border border-sky-500/50 bg-sky-500/15 px-5 py-3 font-display text-sm font-bold uppercase tracking-wider text-sky-200 transition hover:bg-sky-500/25 cursor-pointer"
              >
                Salons en ligne
              </button>
              <button
                type="button"
                onClick={onPlaySolo}
                className="it-brass-btn rounded-xl px-8 py-3 font-display text-sm font-bold uppercase tracking-wider transition cursor-pointer"
              >
                Déployer (Solo)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
