import { useState } from 'react';
import type { AudioSettings } from '../audio/SoundEngine';
import type { FactionSummary, GameSnapshot } from '../engine/types';
import { formatTroops } from '../renderer/colors';
import { AudioControls } from './AudioControls';

interface LeaderboardProps {
  snapshot: GameSnapshot;
  fps: number;
  audioSettings: AudioSettings;
  onAudioChange: (patch: Partial<AudioSettings>) => void;
  onGoHome: () => void;
  onRestart: () => void;
  onSelectNation: (faction: FactionSummary, clientX: number, clientY: number) => void;
  onRespondOffer: (offerId: number, accept: boolean) => void;
}

function formatClock(totalSeconds: number): string {
  const s = Math.floor(totalSeconds);
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

/**
 * Top-right OpenFront Cartoon rail:
 * - Compact utility strip
 * - Clickable Nations leaderboard (opens NationContextMenu)
 * - Interactive incoming Alliance Offer cards
 * - Slim event feed (max 3 items)
 */
export function Leaderboard({
  snapshot,
  fps,
  audioSettings,
  onAudioChange,
  onGoHome,
  onRestart,
  onSelectNation,
  onRespondOffer,
}: LeaderboardProps) {
  const [collapsed, setCollapsed] = useState(false);

  if (snapshot.phase === 'SPAWN') return null;

  const top = snapshot.factions.slice(0, 6);
  const player = snapshot.playerFaction;
  const playerInTop = player ? top.some((f) => f.id === player.id) : true;
  const aliveCount = snapshot.factions.filter((f) => f.alive).length;
  const maxShare = Math.max(0.01, top[0]?.landShare ?? 0.01);
  const offers = snapshot.playerDiplomacy?.incomingOffers ?? [];

  return (
    <aside className="pointer-events-none fixed right-2.5 top-2.5 z-20 flex w-56 flex-col items-end gap-1.5">
      {/* Utility strip */}
      <div className="it-toon-card pointer-events-auto flex w-full items-center justify-between gap-1.5 rounded-2xl px-2.5 py-1.5">
        <div className="pl-0.5 leading-tight">
          <div className="font-mono text-xs font-extrabold text-slate-950">
            {formatClock(snapshot.elapsedSec)}
          </div>
          <div className="font-mono text-[9px] font-bold text-slate-500">{fps} FPS</div>
        </div>
        <div className="flex items-center gap-1">
          <AudioControls settings={audioSettings} onChange={onAudioChange} />
          <button
            type="button"
            onClick={onGoHome}
            className="it-toon-btn rounded-lg bg-white px-2 py-1 text-[10px] font-extrabold text-slate-900 cursor-pointer"
            title="Menu principal"
          >
            Menu
          </button>
          {!snapshot.isMultiplayer && (
            <button
              type="button"
              onClick={onRestart}
              className="it-toon-btn rounded-lg bg-amber-300 px-1.5 py-1 text-[10px] font-extrabold text-slate-950 cursor-pointer"
              title="Nouvelle partie"
            >
              ↺
            </button>
          )}
        </div>
      </div>

      {/* Clickable Leaderboard */}
      {snapshot.factions.length > 0 && (
        <div className="it-toon-card pointer-events-auto w-full overflow-hidden rounded-2xl">
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="flex w-full items-center justify-between px-3 py-1.5 text-[10px] font-display font-extrabold uppercase tracking-wider text-slate-900 hover:bg-slate-200/70 cursor-pointer"
          >
            <span>Nations ({aliveCount})</span>
            <span className="font-mono text-slate-600">{collapsed ? '+' : '−'}</span>
          </button>

          {!collapsed && (
            <div className="space-y-0.5 border-t-2 border-slate-300 px-1.5 py-1.5">
              {top.map((f) => {
                const barW = Math.min(100, (f.landShare / maxShare) * 100);
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={(e) => {
                      if (!f.isPlayer && f.alive) onSelectNation(f, e.clientX, e.clientY);
                    }}
                    className={`relative flex w-full items-center justify-between gap-1.5 overflow-hidden rounded-lg px-2 py-1 text-left text-[10.5px] transition ${
                      f.isPlayer
                        ? 'ring-2 ring-amber-400 font-extrabold text-slate-950'
                        : f.alive
                          ? 'text-slate-900 hover:bg-slate-200/80 cursor-pointer'
                          : 'text-slate-400 line-through'
                    }`}
                  >
                    <div
                      className="absolute inset-y-0 left-0 opacity-28 transition-[width] duration-200"
                      style={{ width: `${barW}%`, backgroundColor: f.colorHex }}
                    />
                    <div className="relative flex min-w-0 items-center gap-1.5">
                      <span className="w-3 font-mono text-[9.5px] font-bold text-slate-600">
                        {f.rank}
                      </span>
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-sm border border-slate-900"
                        style={{ backgroundColor: f.colorHex }}
                      />
                      <span className="truncate font-bold">{f.name}</span>
                      {f.isAlly && (
                        <span className="rounded bg-emerald-500 px-1 text-[7px] font-black text-white">
                          A
                        </span>
                      )}
                    </div>
                    <div className="relative flex shrink-0 items-center gap-1.5 font-mono text-[9.5px] font-bold">
                      <span>{(f.landShare * 100).toFixed(0)}%</span>
                      <span className="w-8 text-right text-slate-700">{formatTroops(f.troops)}</span>
                    </div>
                  </button>
                );
              })}

              {player && !playerInTop && (
                <>
                  <div className="my-0.5 border-t border-slate-300" />
                  <div className="relative flex items-center justify-between gap-1.5 overflow-hidden rounded-lg px-2 py-1 text-[10.5px] font-extrabold text-slate-950 ring-2 ring-amber-400">
                    <div
                      className="absolute inset-y-0 left-0 opacity-30"
                      style={{
                        width: `${Math.min(100, (player.landShare / maxShare) * 100)}%`,
                        backgroundColor: player.colorHex,
                      }}
                    />
                    <div className="relative flex min-w-0 items-center gap-1.5">
                      <span className="w-3 font-mono text-[9.5px]">{player.rank}</span>
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-sm border border-slate-900"
                        style={{ backgroundColor: player.colorHex }}
                      />
                      <span className="truncate">{player.name}</span>
                    </div>
                    <div className="relative flex shrink-0 items-center gap-1.5 font-mono text-[9.5px]">
                      <span>{(player.landShare * 100).toFixed(0)}%</span>
                      <span className="w-8 text-right">{formatTroops(player.troops)}</span>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Incoming Alliance Offer Cards */}
      {offers.slice(0, 2).map((o) => (
        <div
          key={o.id}
          className="it-toon-card pointer-events-auto w-full rounded-2xl p-2 space-y-1.5 bg-emerald-50"
        >
          <div className="flex items-center gap-1.5 text-[10.5px] font-extrabold text-slate-950">
            <span
              className="h-3 w-3 shrink-0 rounded-sm border border-slate-900"
              style={{ backgroundColor: o.fromColorHex }}
            />
            <span className="truncate">Alliance : {o.fromName}</span>
          </div>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => onRespondOffer(o.id, true)}
              className="it-toon-btn flex-1 rounded-lg bg-emerald-400 py-1 text-[10px] font-black text-slate-950 cursor-pointer"
            >
              Accepter ✓
            </button>
            <button
              type="button"
              onClick={() => onRespondOffer(o.id, false)}
              className="it-toon-btn flex-1 rounded-lg bg-rose-400 py-1 text-[10px] font-black text-white cursor-pointer"
            >
              Refuser ✕
            </button>
          </div>
        </div>
      ))}

      {/* Compact Feed */}
      {snapshot.feedEvents.length > 0 && (
        <div className="flex w-full flex-col gap-1">
          {snapshot.feedEvents.slice(0, 2).map((ev) => (
            <div
              key={ev.id}
              className={`rounded-xl border-2 border-slate-900 px-2.5 py-1 text-[10px] font-bold shadow ${
                ev.kind === 'alert'
                  ? 'bg-rose-500 text-white'
                  : ev.kind === 'diplomacy'
                    ? 'bg-emerald-300 text-slate-950'
                    : ev.kind === 'tech'
                      ? 'bg-sky-300 text-slate-950'
                      : 'bg-white/95 text-slate-900'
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
