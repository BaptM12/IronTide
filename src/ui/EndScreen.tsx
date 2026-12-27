import type { GameSnapshot } from '../engine/types';

interface EndScreenProps {
  snapshot: GameSnapshot;
  onReplay: () => void;
}

function formatClock(totalSeconds: number): string {
  const s = Math.floor(totalSeconds);
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function EndScreen({ snapshot, onReplay }: EndScreenProps) {
  if (snapshot.phase !== 'ENDED') return null;

  const pf = snapshot.playerFaction;
  const won = snapshot.playerWon;

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900/95 p-6 text-center shadow-2xl">
        <div
          className={`text-2xl font-black tracking-wide ${
            won ? 'text-emerald-400' : 'text-rose-400'
          }`}
        >
          {won ? 'VICTOIRE' : 'DÉFAITE'}
        </div>
        <p className="mt-1 text-sm text-slate-300">
          {won
            ? 'Votre empire domine la carte.'
            : `${snapshot.winnerName ?? 'Une coalition adverse'} remporte la partie.`}
        </p>

        <div className="mt-5 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-slate-800/80 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Durée</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-slate-100">
              {formatClock(snapshot.elapsedSec)}
            </div>
          </div>
          <div className="rounded-lg bg-slate-800/80 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Rang</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-slate-100">
              #{pf?.rank ?? '—'}
            </div>
          </div>
          <div className="rounded-lg bg-slate-800/80 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Pic terre</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-sky-300">
              {((pf?.peakLandShare ?? 0) * 100).toFixed(1)}%
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onReplay}
          className="mt-6 w-full rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-sky-400 cursor-pointer"
        >
          Rejouer
        </button>
      </div>
    </div>
  );
}
