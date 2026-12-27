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
      className={`group flex flex-col overflow-hidden rounded-2xl border-2 text-left transition cursor-pointer ${
        selected
          ? 'border-slate-950 bg-amber-200 shadow-[0_4px_0_#0f172a] -translate-y-0.5'
          : 'border-slate-900 bg-white hover:bg-amber-50 shadow-[0_2px_0_#0f172a]'
      }`}
    >
      <div className="relative h-20 w-full overflow-hidden border-b-2 border-slate-900 bg-[#1b629c]">
        <canvas
          ref={ref}
          width={150}
          height={100}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
        <span
          className={`absolute right-1.5 top-1.5 rounded-md border border-slate-900 px-1.5 py-0.5 text-[9px] font-black uppercase ${
            selected ? 'bg-amber-400 text-slate-950' : 'bg-white text-slate-900'
          }`}
        >
          {badge}
        </span>
      </div>
      <div className="p-2">
        <div className="font-display text-xs font-extrabold text-slate-950">{label}</div>
        <div className="mt-0.5 line-clamp-2 text-[10px] font-medium leading-snug text-slate-700">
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
    <div className="it-radar-grid fixed inset-0 z-30 flex flex-col overflow-y-auto bg-[radial-gradient(ellipse_at_top,rgba(56,189,248,0.45),rgba(27,98,156,0.72))] backdrop-blur-[2px]">
      {/* Top strip */}
      <header className="flex items-center justify-between px-5 py-3.5">
        <div className="it-toon-btn flex items-center gap-2 rounded-full bg-white px-3 py-1 text-[11px] font-extrabold text-slate-900">
          <span className="inline-block h-2.5 w-2.5 rounded-full border border-slate-900 bg-emerald-400" />
          <span>V2.0 · ÉDITION CARTOON</span>
        </div>
        <AudioControls settings={audioSettings} onChange={onAudioChange} />
      </header>

      {/* Main center card */}
      <div className="mx-auto my-auto flex w-full max-w-5xl flex-col items-center gap-5 px-4 pb-8 pt-2">
        <div className="rounded-3xl border-[3px] border-slate-950 bg-slate-900 px-7 py-3 shadow-[0_6px_0_#0f172a]">
          <IronTideLogo size="lg" />
        </div>

        <div className="it-toon-card w-full rounded-3xl p-5 md:p-6 space-y-5">
          {/* Top config row */}
          <div className="grid grid-cols-1 gap-4 border-b-2 border-slate-200 pb-4 md:grid-cols-12 items-end">
            <label className="md:col-span-3 flex flex-col gap-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-700">
              <span>Nom de la nation</span>
              <input
                type="text"
                maxLength={18}
                value={playerName}
                onChange={(e) => onChangePlayerName(e.target.value)}
                className="rounded-xl border-2 border-slate-900 bg-white px-3 py-2 text-sm font-extrabold normal-case tracking-normal text-slate-950 outline-none focus:bg-amber-50"
              />
            </label>

            <div className="md:col-span-4 flex flex-col gap-1.5">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700">
                Couleur
              </span>
              <div className="flex flex-wrap items-center gap-1.5 py-1">
                {NATION_COLORS.slice(0, 10).map((c, idx) => (
                  <button
                    key={c.hex}
                    type="button"
                    title={c.name}
                    onClick={() => onChangeColor(idx)}
                    className={`h-6 w-6 rounded-full border-2 border-slate-950 transition-transform cursor-pointer ${
                      idx === playerColorIndex
                        ? 'scale-120 ring-2 ring-amber-400'
                        : 'opacity-85 hover:opacity-100 hover:scale-105'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>
            </div>

            <label className="md:col-span-2 flex flex-col gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-700">
              <div className="flex justify-between">
                <span>IA</span>
                <span className="font-mono text-slate-950">{botCount}</span>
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
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700">
                Graine (Seed)
              </span>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={999999}
                  value={seed}
                  onChange={(e) => onChangeSeed(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full rounded-xl border-2 border-slate-900 bg-white px-2.5 py-1.5 font-mono text-xs font-bold text-slate-950 outline-none"
                />
                <button
                  type="button"
                  onClick={() => onChangeSeed(Math.floor(Math.random() * 999999) + 1)}
                  className="it-toon-btn rounded-xl bg-amber-300 px-3 text-xs font-black text-slate-950 cursor-pointer"
                  title="Nouvelle graine"
                >
                  ↺
                </button>
              </div>
            </div>
          </div>

          {/* Map selector */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-display text-xs font-extrabold uppercase tracking-[0.18em] text-slate-900">
                Choisir une carte
              </span>
              <span className="text-[11px] font-bold text-slate-600">
                600 × 400 · Style Cartoon Cel-Shaded
              </span>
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
          <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2 text-[11px] font-bold text-slate-700">
              <span className="rounded-full bg-amber-100 border border-slate-900/20 px-2.5 py-0.5">
                🏙 Villes & Capacité
              </span>
              <span className="rounded-full bg-rose-100 border border-slate-900/20 px-2.5 py-0.5">
                🪖 Chars, Artillerie, Avions & AA
              </span>
              <span className="rounded-full bg-emerald-100 border border-slate-900/20 px-2.5 py-0.5">
                🤝 Alliances & Commerce
              </span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onOpenLobbies}
                className="it-toon-btn rounded-2xl bg-sky-400 px-5 py-3 font-display text-sm font-extrabold uppercase tracking-wider text-slate-950 cursor-pointer"
              >
                Salons en ligne
              </button>
              <button
                type="button"
                onClick={onPlaySolo}
                className="it-toon-btn-gold rounded-2xl px-8 py-3 font-display text-sm font-extrabold uppercase tracking-wider cursor-pointer"
              >
                Jouer (Solo)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
