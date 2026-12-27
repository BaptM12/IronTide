import { useState } from 'react';
import type { AudioSettings } from '../audio/SoundEngine';
import type { GameSnapshot } from '../engine/types';
import { formatTroops } from '../renderer/colors';
import { AudioControls } from './AudioControls';

interface LeaderboardProps {
  snapshot: GameSnapshot;
  fps: number;
  audioSettings: AudioSettings;
  onAudioChange: (patch: Partial<AudioSettings>) => void;
  onGoHome: () => void;
  onRestart: () => void;
}

function formatClock(totalSeconds: number): string {
  const s = Math.floor(totalSeconds);
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

/**
 * Unified top-right OpenFront rail: utility bar + territory-bar leaderboard + tactical event feed.
 * Stacked in a single flex column so panels can NEVER overlap at any viewport size.
 */
export function Leaderboard({
  snapshot,
  fps,
  audioSettings,
  onAudioChange,
  onGoHome,
  onRestart,
}: LeaderboardProps) {
  const [collapsed, setCollapsed] = useState(false);

  if (snapshot.phase === 'SPAWN') return null;

  const top = snapshot.factions.slice(0, 6);
  const player = snapshot.playerFaction;
  const playerInTop = player ? top.some((f) => f.id === player.id) : true;
  const aliveCount = snapshot.factions.filter((f) => f.alive).length;
  const maxShare = Math.max(0.01, top[0]?.landShare ?? 0.01);

  return (
    <aside className="pointer-events-none fixed right-2.5 top-2.5 z-20 flex w-56 flex-col items-end gap-1.5">
      {/* Utility strip */}
      <div className="it-panel pointer-events-auto flex w-full items-center justify-between gap-1.5 rounded-2xl px-2.5 py-1.5">
        <div className="leading-tight pl-0.5">
          <div className="font-mono text-xs font-bold text-slate-100">
            {formatClock(snapshot.elapsedSec)}
          </div>
          <div className="font-mono text-[9px] text-slate-400">{fps} FPS</div>
        </div>
        <div className="flex items-center gap-1">
          <AudioControls settings={audioSettings} onChange={onAudioChange} />
          <button
            type="button"
            onClick={onGoHome}
            className="rounded-lg border border-slate-600/80 bg-slate-800/85 px-2 py-1.5 text-[10px] font-semibold text-slate-200 hover:border-[#e7b94f] cursor-pointer"
            title="Menu principal"
          >
            Menu
          </button>
          {!snapshot.isMultiplayer && (
            <button
              type="button"
              onClick={onRestart}
              className="rounded-lg border border-slate-600/80 bg-slate-800/85 px-1.5 py-1.5 text-[10px] font-semibold text-slate-200 hover:border-[#e7b94f] cursor-pointer"
              title="Nouvelle partie"
            >
              ↺
            </button>
          )}
        </div>
      </div>

      {/* OpenFront-style leaderboard with colored share bars */}
      {snapshot.factions.length > 0 && (
        <div className="it-panel pointer-events-auto w-full rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="flex w-full items-center justify-between px-3 py-1.5 text-[10px] font-display font-bold uppercase tracking-wider text-slate-300 hover:text-white cursor-pointer"
          >
            <span>Nations ({aliveCount})</span>
            <span className="font-mono text-slate-400">{collapsed ? '+' : '−'}</span>
          </button>

          {!collapsed && (
            <div className="border-t border-slate-700/60 px-1.5 py-1.5 space-y-0.5">
              {top.map((f) => {
                const barW = Math.min(100, (f.landShare / maxShare) * 100);
                return (
                  <div
                    key={f.id}
                    className={`relative flex items-center justify-between gap-2 overflow-hidden rounded-lg px-2 py-1 text-[10.5px] ${
                      f.isPlayer
                        ? 'ring-1 ring-[#e7b94f]/70 text-white'
                        : f.alive
                          ? 'text-slate-100'
                          : 'text-slate-500 line-through'
                    }`}
                  >
                    <div
                      className="absolute inset-y-0 left-0 opacity-25 transition-[width] duration-200"
                      style={{ width: `${barW}%`, backgroundColor: f.colorHex }}
                    />
                    <div className="relative flex items-center gap-1.5 min-w-0">
                      <span className="w-3 font-mono text-[9.5px] text-slate-400">{f.rank}</span>
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-sm ring-1 ring-white/25"
                        style={{ backgroundColor: f.colorHex }}
                      />
                      <span className="truncate font-semibold">{f.name}</span>
                    </div>
                    <div className="relative flex items-center gap-1.5 shrink-0 font-mono text-[9.5px]">
                      <span>{(f.landShare * 100).toFixed(1)}%</span>
                      <span className="w-8 text-right text-slate-300">{formatTroops(f.troops)}</span>
                    </div>
                  </div>
                );
              })}

              {player && !playerInTop && (
                <>
                  <div className="my-0.5 border-t border-slate-700/60" />
                  <div className="relative flex items-center justify-between gap-2 overflow-hidden rounded-lg px-2 py-1 text-[10.5px] text-white ring-1 ring-[#e7b94f]/70">
                    <div
                      className="absolute inset-y-0 left-0 opacity-30"
                      style={{
                        width: `${Math.min(100, (player.landShare / maxShare) * 100)}%`,
                        backgroundColor: player.colorHex,
                      }}
                    />
                    <div className="relative flex items-center gap-1.5 min-w-0">
                      <span className="w-3 font-mono text-[9.5px] text-slate-300">
                        {player.rank}
                      </span>
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-sm"
                        style={{ backgroundColor: player.colorHex }}
                      />
                      <span className="truncate font-bold">{player.name}</span>
                    </div>
                    <div className="relative flex items-center gap-1.5 shrink-0 font-mono text-[9.5px]">
                      <span>{(player.landShare * 100).toFixed(1)}%</span>
                      <span className="w-8 text-right">{formatTroops(player.troops)}</span>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Tactical Event Feed */}
      {snapshot.feedEvents.length > 0 && (
        <div className="flex w-full flex-col gap-1">
          {snapshot.feedEvents.slice(0, 3).map((ev) => (
            <div
              key={ev.id}
              className={`rounded-lg border px-2.5 py-1 text-[10px] font-medium shadow backdrop-blur-md ${
                ev.kind === 'alert'
                  ? 'border-rose-500/60 bg-rose-950/85 text-rose-200'
                  : ev.kind === 'tech'
                    ? 'border-sky-500/50 bg-sky-950/85 text-sky-200'
                    : 'border-slate-700/80 bg-slate-900/82 text-slate-300'
              }`}
            >
              {ev.text}
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}
