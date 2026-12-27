import { useState } from 'react';
import type { GameSnapshot } from '../engine/types';
import { formatTroops } from '../renderer/colors';

interface LeaderboardProps {
  snapshot: GameSnapshot;
}

export function Leaderboard({ snapshot }: LeaderboardProps) {
  const [collapsed, setCollapsed] = useState(false);

  if (snapshot.phase === 'SPAWN' || snapshot.factions.length === 0) return null;

  const top = snapshot.factions.slice(0, 7);
  const player = snapshot.playerFaction;
  const playerInTop = player ? top.some((f) => f.id === player.id) : true;
  const aliveCount = snapshot.factions.filter((f) => f.alive).length;

  return (
    <aside className="fixed right-2.5 top-[72px] xl:top-16 z-20 w-52 rounded-xl border border-slate-700/80 bg-slate-900/85 shadow-xl backdrop-blur-md">
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-300 hover:text-white cursor-pointer"
      >
        <span>Classement ({aliveCount} actives)</span>
        <span className="font-mono text-slate-400">{collapsed ? '+' : '−'}</span>
      </button>

      {!collapsed && (
        <div className="border-t border-slate-700/60 px-2 py-1.5 space-y-0.5">
          {top.map((f) => (
            <div
              key={f.id}
              className={`flex items-center justify-between gap-2 rounded-md px-1.5 py-1 text-[11px] ${
                f.isPlayer
                  ? 'bg-sky-500/20 text-white ring-1 ring-sky-400/40'
                  : f.alive
                    ? 'text-slate-200'
                    : 'text-slate-500 line-through'
              }`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-4 font-mono text-[10px] text-slate-400">{f.rank}</span>
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-sm"
                  style={{ backgroundColor: f.colorHex }}
                />
                <span className="truncate font-medium">{f.name}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0 font-mono text-[10px]">
                <span className="text-slate-300">{(f.landShare * 100).toFixed(1)}%</span>
                <span className="w-9 text-right text-slate-400">{formatTroops(f.troops)}</span>
              </div>
            </div>
          ))}

          {player && !playerInTop && (
            <>
              <div className="my-1 border-t border-slate-700/60" />
              <div className="flex items-center justify-between gap-2 rounded-md bg-sky-500/20 px-1.5 py-1 text-[11px] text-white ring-1 ring-sky-400/40">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="w-4 font-mono text-[10px] text-slate-300">{player.rank}</span>
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-sm"
                    style={{ backgroundColor: player.colorHex }}
                  />
                  <span className="truncate font-medium">{player.name}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0 font-mono text-[10px]">
                  <span>{(player.landShare * 100).toFixed(1)}%</span>
                  <span className="w-9 text-right text-slate-300">{formatTroops(player.troops)}</span>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </aside>
  );
}
