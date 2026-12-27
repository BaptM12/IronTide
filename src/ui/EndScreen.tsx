import type { GameSnapshot } from '../engine/types';
import { formatTroops } from '../renderer/colors';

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
  const stats = snapshot.playerStats;
  const won = snapshot.playerWon;

  // Build SVG territory-share chart for player + top 3 nations
  const history = snapshot.history;
  const chartFactions = [...snapshot.factions]
    .filter((f) => f.isPlayer || f.rank <= 3)
    .slice(0, 4);

  let maxShare = 0.1;
  for (const sample of history) {
    for (const f of chartFactions) {
      const v = sample.shares[f.id] ?? 0;
      if (v > maxShare) maxShare = v;
    }
  }
  maxShare = Math.min(1, maxShare * 1.12);

  const svgW = 420;
  const svgH = 140;
  const padL = 34;
  const padR = 10;
  const padT = 10;
  const padB = 22;
  const innerW = svgW - padL - padR;
  const innerH = svgH - padT - padB;
  const maxTime = Math.max(1, history[history.length - 1]?.elapsedSec ?? snapshot.elapsedSec);

  const prod = stats?.totalProduced ?? { ground: 0, air: 0, aa: 0 };
  const maxProd = Math.max(1, prod.ground, prod.air, prod.aa);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
      <div className="it-panel w-full max-w-2xl rounded-2xl p-6 shadow-2xl space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700/70 pb-3">
          <div>
            <div
              className={`font-display text-3xl font-bold tracking-[0.12em] ${
                won ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {won ? 'VICTOIRE TOTALE' : 'DÉFAITE'}
            </div>
            <p className="text-xs text-slate-300">
              {won
                ? 'Votre empire contrôle le théâtre d’opérations.'
                : `${snapshot.winnerName ?? 'Une puissance adverse'} remporte la campagne.`}
            </p>
          </div>
          <div className="font-mono text-xs text-slate-400">
            Durée <strong className="text-slate-100">{formatClock(snapshot.elapsedSec)}</strong>
          </div>
        </div>

        {/* KPI row */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 text-center">
          <div className="rounded-xl bg-slate-900/80 p-2.5 border border-slate-700/60">
            <div className="text-[9.5px] uppercase tracking-wider text-slate-400">Rang final</div>
            <div className="mt-0.5 font-mono text-base font-bold text-slate-100">
              #{pf?.rank ?? '—'}
            </div>
          </div>
          <div className="rounded-xl bg-slate-900/80 p-2.5 border border-slate-700/60">
            <div className="text-[9.5px] uppercase tracking-wider text-slate-400">Pic territoire</div>
            <div className="mt-0.5 font-mono text-base font-bold text-[#e7b94f]">
              {((pf?.peakLandShare ?? 0) * 100).toFixed(1)}%
            </div>
          </div>
          <div className="rounded-xl bg-slate-900/80 p-2.5 border border-slate-700/60">
            <div className="text-[9.5px] uppercase tracking-wider text-slate-400">Pertes ennemies</div>
            <div className="mt-0.5 font-mono text-base font-bold text-emerald-400">
              {formatTroops(stats?.enemyKilled ?? 0)}
            </div>
          </div>
          <div className="rounded-xl bg-slate-900/80 p-2.5 border border-slate-700/60">
            <div className="text-[9.5px] uppercase tracking-wider text-slate-400">Pertes subies</div>
            <div className="mt-0.5 font-mono text-base font-bold text-rose-400">
              {formatTroops(stats?.troopsLost ?? 0)}
            </div>
          </div>
        </div>

        {/* Charts grid */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          {/* Territory Evolution SVG */}
          <div className="md:col-span-8 rounded-xl border border-slate-700/70 bg-slate-900/75 p-3">
            <div className="mb-1.5 flex items-center justify-between text-[10px]">
              <span className="font-display font-bold uppercase tracking-wider text-slate-300">
                Évolution du territoire (%)
              </span>
              <div className="flex flex-wrap gap-2">
                {chartFactions.map((f) => (
                  <span key={f.id} className="inline-flex items-center gap-1 text-[9.5px] text-slate-300">
                    <span
                      className="h-2 w-2 rounded-sm"
                      style={{ backgroundColor: f.colorHex }}
                    />
                    {f.name}
                  </span>
                ))}
              </div>
            </div>

            {history.length >= 2 ? (
              <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-36">
                {[0, 0.5, 1].map((g) => {
                  const y = padT + innerH * (1 - g);
                  return (
                    <g key={g}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={svgW - padR}
                        y2={y}
                        stroke="rgba(148,163,184,0.16)"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={padL - 5}
                        y={y + 3}
                        textAnchor="end"
                        fontSize="8.5"
                        fill="#94a3b8"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {Math.round(maxShare * g * 100)}%
                      </text>
                    </g>
                  );
                })}
                <text
                  x={padL}
                  y={svgH - 5}
                  fontSize="8.5"
                  fill="#94a3b8"
                  fontFamily="JetBrains Mono, monospace"
                >
                  00:00
                </text>
                <text
                  x={svgW - padR}
                  y={svgH - 5}
                  textAnchor="end"
                  fontSize="8.5"
                  fill="#94a3b8"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {formatClock(maxTime)}
                </text>

                {chartFactions.map((f) => {
                  const pts = history
                    .map((sample) => {
                      const x = padL + (sample.elapsedSec / maxTime) * innerW;
                      const y = padT + (1 - (sample.shares[f.id] ?? 0) / maxShare) * innerH;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ');
                  return (
                    <polyline
                      key={f.id}
                      fill="none"
                      stroke={f.colorHex}
                      strokeWidth={f.isPlayer ? 2.4 : 1.5}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={pts}
                    />
                  );
                })}
              </svg>
            ) : (
              <div className="flex h-36 items-center justify-center text-xs text-slate-500">
                Données insuffisantes (partie très courte)
              </div>
            )}
          </div>

          {/* Industrial Production Totals */}
          <div className="md:col-span-4 rounded-xl border border-slate-700/70 bg-slate-900/75 p-3 flex flex-col justify-between gap-2">
            <div className="font-display text-[10px] font-bold uppercase tracking-wider text-slate-300">
              Stocks produits
            </div>
            <div className="space-y-3 my-auto">
              {[
                { label: 'Terrestre', val: prod.ground, color: '#f59e0b' },
                { label: 'Aviation', val: prod.air, color: '#38bdf8' },
                { label: 'Anti-Air', val: prod.aa, color: '#10b981' },
              ].map((row) => (
                <div key={row.label} className="space-y-1">
                  <div className="flex justify-between text-[10.5px]">
                    <span className="font-semibold text-slate-200">{row.label}</span>
                    <span className="font-mono font-bold text-slate-100">
                      {formatTroops(row.val)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.max(row.val > 0 ? 4 : 0, (row.val / maxProd) * 100)}%`,
                        backgroundColor: row.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="text-[9.5px] font-mono text-slate-400">
              Total : {formatTroops(prod.ground + prod.air + prod.aa)} unités
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onReplay}
          className="it-brass-btn w-full rounded-xl py-2.5 font-display text-sm font-bold uppercase tracking-wider cursor-pointer"
        >
          {snapshot.isMultiplayer ? 'Retour à l’accueil' : 'Nouvelle campagne'}
        </button>
      </div>
    </div>
  );
}
