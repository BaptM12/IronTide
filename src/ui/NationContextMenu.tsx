import type { FactionSummary } from '../engine/types';
import { formatTroops } from '../renderer/colors';

interface NationContextMenuProps {
  faction: FactionSummary;
  x: number;
  y: number;
  canAirStrike: boolean;
  airStrikeCooldownSec: number;
  isPendingOutgoing: boolean;
  onAttack: () => void;
  onAirStrike: () => void;
  onProposeAlliance: () => void;
  onSendAid: () => void;
  onBreakAlliance: () => void;
  onClose: () => void;
}

/**
 * OpenFront-style cartoon context menu triggered by right-clicking any nation on the map
 * or clicking a nation in the leaderboard.
 */
export function NationContextMenu({
  faction,
  x,
  y,
  canAirStrike,
  airStrikeCooldownSec,
  isPendingOutgoing,
  onAttack,
  onAirStrike,
  onProposeAlliance,
  onSendAid,
  onBreakAlliance,
  onClose,
}: NationContextMenuProps) {
  const clampedX = Math.min(Math.max(12, x), typeof window !== 'undefined' ? window.innerWidth - 220 : x);
  const clampedY = Math.min(Math.max(12, y), typeof window !== 'undefined' ? window.innerHeight - 250 : y);

  return (
    <div
      className="fixed inset-0 z-40"
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        className="it-toon-card fixed w-52 rounded-2xl p-2.5 space-y-2"
        style={{ left: clampedX, top: clampedY }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b-2 border-slate-200 pb-1.5">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="h-4 w-4 shrink-0 rounded-md border-2 border-slate-900"
              style={{ backgroundColor: faction.colorHex }}
            />
            <div className="min-w-0 leading-tight">
              <div className="truncate text-xs font-extrabold text-slate-950">{faction.name}</div>
              <div className="font-mono text-[10px] font-bold text-slate-600">
                {formatTroops(faction.troops)} · {(faction.landShare * 100).toFixed(1)}%
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-1.5 text-xs font-black text-slate-500 hover:text-slate-900 cursor-pointer"
          >
            ×
          </button>
        </div>

        {/* Status pills */}
        {(faction.isAlly || faction.isTraitor) && (
          <div className="flex gap-1">
            {faction.isAlly && (
              <span className="rounded-full border border-slate-900 bg-emerald-400 px-2 py-0.5 text-[9px] font-black text-slate-950">
                ALLIÉ (+15% OR)
              </span>
            )}
            {faction.isTraitor && (
              <span className="rounded-full border border-slate-900 bg-rose-500 px-2 py-0.5 text-[9px] font-black text-white">
                TRAÎTRE
              </span>
            )}
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-col gap-1.5">
          {!faction.isAlly ? (
            <>
              <button
                type="button"
                onClick={() => {
                  onAttack();
                  onClose();
                }}
                className="it-toon-btn rounded-xl bg-rose-500 px-3 py-1.5 text-left text-xs font-extrabold text-white cursor-pointer"
              >
                ⚔ Attaquer
              </button>

              <button
                type="button"
                disabled={!canAirStrike || airStrikeCooldownSec > 0}
                onClick={() => {
                  onAirStrike();
                  onClose();
                }}
                className="it-toon-btn rounded-xl bg-sky-500 px-3 py-1.5 text-left text-xs font-extrabold text-white disabled:opacity-45 cursor-pointer"
              >
                ✈ Frappe aérienne
                {airStrikeCooldownSec > 0 ? ` (${Math.ceil(airStrikeCooldownSec)}s)` : ''}
              </button>

              <button
                type="button"
                disabled={isPendingOutgoing}
                onClick={() => {
                  onProposeAlliance();
                  onClose();
                }}
                className="it-toon-btn rounded-xl bg-emerald-400 px-3 py-1.5 text-left text-xs font-extrabold text-slate-950 disabled:opacity-55 cursor-pointer"
              >
                {isPendingOutgoing ? 'Offre envoyée…' : '🤝 Proposer Alliance'}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  onSendAid();
                  onClose();
                }}
                className="it-toon-btn rounded-xl bg-sky-400 px-3 py-1.5 text-left text-xs font-extrabold text-slate-950 cursor-pointer"
              >
                🎁 Envoyer renforts (25%)
              </button>

              <button
                type="button"
                onClick={() => {
                  onBreakAlliance();
                  onClose();
                }}
                className="it-toon-btn rounded-xl bg-amber-300 px-3 py-1.5 text-left text-xs font-extrabold text-slate-950 cursor-pointer"
              >
                ⚠ Rompre Alliance
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
