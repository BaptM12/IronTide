import { useState } from 'react';
import type { AudioSettings } from '../audio/SoundEngine';

interface AudioControlsProps {
  settings: AudioSettings;
  onChange: (patch: Partial<AudioSettings>) => void;
}

export function AudioControls({ settings, onChange }: AudioControlsProps) {
  const [open, setOpen] = useState(false);

  const effectiveVol = settings.muted ? 0 : Math.round(settings.volume * 100);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 rounded-lg border border-slate-600/80 bg-slate-800/85 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-[#d4a64a]/70 hover:bg-slate-700 cursor-pointer"
        title="Audio & Volume"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M11 5L6 9H2v6h4l5 4V5z" />
          {settings.muted || settings.volume === 0 ? (
            <path d="M23 9l-6 6M17 9l6 6" stroke="#f87171" />
          ) : (
            <>
              <path d="M15.54 8.46a5 5 0 010 7.07" />
              <path d="M19.07 4.93a10 10 0 010 14.14" />
            </>
          )}
        </svg>
        <span className="font-mono text-[10px] w-7 text-right">{effectiveVol}%</span>
      </button>

      {open && (
        <div className="it-panel absolute right-0 top-10 z-40 w-56 rounded-xl p-3 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-display text-[11px] font-bold uppercase tracking-wider text-slate-200">
              Audio Tactique
            </span>
            <button
              type="button"
              onClick={() => onChange({ muted: !settings.muted })}
              className={`rounded px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                settings.muted
                  ? 'bg-rose-500/25 text-rose-300 ring-1 ring-rose-500/40'
                  : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
              }`}
            >
              {settings.muted ? 'MUET' : 'ACTIF'}
            </button>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[10px] text-slate-400">
              <span>Volume principal</span>
              <span className="font-mono text-slate-200">{Math.round(settings.volume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(settings.volume * 100)}
              onChange={(e) => onChange({ volume: Number(e.target.value) / 100, muted: false })}
              className="tactical-slider w-full"
            />
          </div>

          <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-700/70">
            <button
              type="button"
              onClick={() => onChange({ musicEnabled: !settings.musicEnabled })}
              className={`rounded-md py-1 text-[10px] font-bold transition cursor-pointer ${
                settings.musicEnabled
                  ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/50'
                  : 'bg-slate-800 text-slate-500'
              }`}
            >
              Musique {settings.musicEnabled ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => onChange({ sfxEnabled: !settings.sfxEnabled })}
              className={`rounded-md py-1 text-[10px] font-bold transition cursor-pointer ${
                settings.sfxEnabled
                  ? 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/50'
                  : 'bg-slate-800 text-slate-500'
              }`}
            >
              Effets {settings.sfxEnabled ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
