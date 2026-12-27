import { useCallback, useEffect, useState } from 'react';
import type { AudioSettings } from '../audio/SoundEngine';
import { MAP_PRESETS, NATION_COLORS, type MapPresetId } from '../config/balance';
import type {
  LobbyPlayerRow,
  LobbyRow,
  LobbyService,
  MatchStartPayload,
} from '../net/LobbyService';
import { getClientId, isSupabaseConfigured } from '../net/supabaseClient';
import { AudioControls } from './AudioControls';
import { IronTideLogo } from './IronTideLogo';

interface LobbyScreenProps {
  lobbyService: LobbyService;
  playerName: string;
  playerColorIndex: number;
  defaultMapPreset: MapPresetId;
  defaultSeed: number;
  defaultBotCount: number;
  initialJoinCode?: string | null;
  audioSettings: AudioSettings;
  onAudioChange: (patch: Partial<AudioSettings>) => void;
  onBackHome: () => void;
  onMatchStart: (lobby: LobbyRow, payload: MatchStartPayload) => void;
}

export function LobbyScreen({
  lobbyService,
  playerName,
  playerColorIndex,
  defaultMapPreset,
  defaultSeed,
  defaultBotCount,
  initialJoinCode,
  audioSettings,
  onAudioChange,
  onBackHome,
  onMatchStart,
}: LobbyScreenProps) {
  const clientId = getClientId();
  const [lobbies, setLobbies] = useState<LobbyRow[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [activeLobby, setActiveLobby] = useState<LobbyRow | null>(null);
  const [players, setPlayers] = useState<LobbyPlayerRow[]>([]);
  const [lobbyName, setLobbyName] = useState(`Salon de ${playerName || 'Commandant'}`);
  const [joinCode, setJoinCode] = useState(initialJoinCode ?? '');
  const [mapPreset, setMapPreset] = useState<MapPresetId>(defaultMapPreset);
  const [botCount, setBotCount] = useState<number>(Math.min(14, defaultBotCount));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const refreshList = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    setLoadingList(true);
    try {
      const list = await lobbyService.listOpenLobbies();
      setLobbies(list);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingList(false);
    }
  }, [lobbyService]);

  useEffect(() => {
    if (!activeLobby) {
      void refreshList();
      const id = window.setInterval(() => void refreshList(), 6000);
      return () => window.clearInterval(id);
    }
  }, [activeLobby, refreshList]);

  const enterLobby = useCallback(
    (lobby: LobbyRow, initialPlayers: LobbyPlayerRow[]) => {
      setActiveLobby(lobby);
      setPlayers(initialPlayers);
      setError(null);

      lobbyService.subscribeToLobby(lobby.id, {
        onLobbyUpdated: (updated) => {
          setActiveLobby(updated);
        },
        onPlayersChanged: (nextPlayers) => {
          setPlayers(nextPlayers);
        },
        onMatchStart: (payload) => {
          onMatchStart(lobby, payload);
        },
        onCommand: () => {
          // Game-phase commands are handled in App.tsx once screen === 'GAME'
        },
      });
    },
    [lobbyService, onMatchStart]
  );

  // Auto-join when opened with ?lobby=CODE
  useEffect(() => {
    if (!initialJoinCode || !isSupabaseConfigured || activeLobby) return;
    setBusy(true);
    lobbyService
      .joinLobbyByCode({
        code: initialJoinCode,
        playerName,
        colorIndex: playerColorIndex,
      })
      .then(({ lobby, players: p }) => enterLobby(lobby, p))
      .catch((e) => setError((e as Error).message))
      .finally(() => setBusy(false));
  }, [initialJoinCode, activeLobby, lobbyService, playerName, playerColorIndex, enterLobby]);

  const handleCreate = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await lobbyService.createLobby({
        name: lobbyName,
        mapPreset,
        seed: defaultSeed || Math.floor(Math.random() * 999999) + 1,
        botCount,
        playerName,
        colorIndex: playerColorIndex,
      });
      enterLobby(res.lobby, res.players);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleJoinByCode = async () => {
    if (!joinCode.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await lobbyService.joinLobbyByCode({
        code: joinCode,
        playerName,
        colorIndex: playerColorIndex,
      });
      enterLobby(res.lobby, res.players);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleJoinRow = async (lobby: LobbyRow) => {
    setBusy(true);
    setError(null);
    try {
      const res = await lobbyService.joinLobby({
        lobby,
        playerName,
        colorIndex: playerColorIndex,
      });
      enterLobby(res.lobby, res.players);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = async () => {
    if (activeLobby) {
      await lobbyService.leaveLobby(activeLobby);
    }
    setActiveLobby(null);
    setPlayers([]);
    void refreshList();
  };

  const handleToggleReady = async () => {
    if (!activeLobby) return;
    const me = players.find((p) => p.client_id === clientId);
    if (!me) return;
    await lobbyService.setPlayerReady(activeLobby.id, !me.is_ready);
  };

  const handleStartMatch = async () => {
    if (!activeLobby) return;
    setBusy(true);
    setError(null);
    try {
      const payload = await lobbyService.startMatch(activeLobby, players);
      onMatchStart(activeLobby, payload);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleCopyInvite = () => {
    if (!activeLobby) return;
    const url = `${window.location.origin}/?lobby=${activeLobby.code}`;
    void navigator.clipboard?.writeText(url);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const isHost = activeLobby?.host_client_id === clientId;
  const me = players.find((p) => p.client_id === clientId);

  return (
    <div className="it-radar-grid fixed inset-0 z-30 flex flex-col overflow-y-auto bg-[radial-gradient(ellipse_at_top,rgba(15,36,68,0.88),rgba(5,12,23,0.95))]">
      <header className="flex items-center justify-between px-5 py-3.5">
        <button
          type="button"
          onClick={() => {
            if (activeLobby) void handleLeave();
            onBackHome();
          }}
          className="flex items-center gap-3 cursor-pointer"
        >
          <IronTideLogo size="sm" />
          <span className="rounded border border-slate-700 bg-slate-900/80 px-2 py-0.5 text-[10px] font-semibold text-slate-300 hover:border-[#e7b94f]">
            ← Accueil
          </span>
        </button>
        <AudioControls settings={audioSettings} onChange={onAudioChange} />
      </header>

      <div className="mx-auto my-auto w-full max-w-4xl px-4 pb-10">
        {!isSupabaseConfigured ? (
          <div className="it-panel rounded-2xl p-6 text-center">
            <div className="font-display text-lg font-bold text-amber-300">
              Supabase non configuré
            </div>
            <p className="mt-2 text-sm text-slate-300">
              Ajoutez <code className="font-mono text-sky-300">VITE_SUPABASE_URL</code> et{' '}
              <code className="font-mono text-sky-300">VITE_SUPABASE_PUBLISHABLE_KEY</code> pour
              activer les salons en ligne.
            </p>
          </div>
        ) : activeLobby ? (
          <div className="it-panel rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-700/70 pb-4">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-400">
                  Salon ouvert · Supabase Realtime
                </div>
                <h2 className="font-display text-2xl font-bold text-slate-100">
                  {activeLobby.name}
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <div className="rounded-lg border border-[#e7b94f]/50 bg-slate-900 px-3 py-1.5 font-mono text-lg font-bold tracking-[0.2em] text-[#e7b94f]">
                  {activeLobby.code}
                </div>
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-[#e7b94f] cursor-pointer"
                >
                  {copied ? 'Lien copié !' : 'Copier lien'}
                </button>
              </div>
            </div>

            {/* Settings summary */}
            <div className="grid grid-cols-3 gap-3 text-center text-xs">
              <div className="rounded-lg bg-slate-900/80 p-2.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Carte</div>
                <div className="mt-0.5 font-display font-bold text-slate-100">
                  {MAP_PRESETS.find((m) => m.id === activeLobby.map_preset)?.label ??
                    activeLobby.map_preset}
                </div>
              </div>
              <div className="rounded-lg bg-slate-900/80 p-2.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Seed</div>
                <div className="mt-0.5 font-mono font-bold text-slate-100">
                  #{activeLobby.seed}
                </div>
              </div>
              <div className="rounded-lg bg-slate-900/80 p-2.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">IA en renfort</div>
                <div className="mt-0.5 font-mono font-bold text-slate-100">
                  {activeLobby.bot_count} bots
                </div>
              </div>
            </div>

            {/* Players list */}
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Commandants ({players.length}/{activeLobby.max_players})
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {players.map((p) => {
                  const col = NATION_COLORS[p.color_index % NATION_COLORS.length];
                  return (
                    <div
                      key={p.id}
                      className="flex items-center justify-between rounded-xl border border-slate-700/80 bg-slate-900/80 px-3 py-2"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className="h-3.5 w-3.5 rounded-sm ring-1 ring-white/30"
                          style={{ backgroundColor: col.hex }}
                        />
                        <div>
                          <div className="text-xs font-bold text-slate-100">
                            {p.player_name}
                            {p.client_id === clientId && (
                              <span className="ml-1.5 text-[10px] text-sky-400">(vous)</span>
                            )}
                          </div>
                          {p.is_host && (
                            <div className="text-[9px] font-bold uppercase tracking-wider text-[#e7b94f]">
                              Hôte
                            </div>
                          )}
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          p.is_ready
                            ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {p.is_ready ? 'PRÊT' : 'ATTENTE'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-rose-500/50 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">
                {error}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-700/70 pt-4">
              <button
                type="button"
                onClick={handleLeave}
                className="rounded-lg border border-slate-600 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-700 cursor-pointer"
              >
                Quitter le salon
              </button>
              <div className="flex items-center gap-2.5">
                {!isHost && (
                  <button
                    type="button"
                    onClick={handleToggleReady}
                    className={`rounded-xl px-5 py-2.5 font-display text-xs font-bold uppercase tracking-wider cursor-pointer ${
                      me?.is_ready
                        ? 'border border-slate-600 bg-slate-800 text-slate-200'
                        : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                    }`}
                  >
                    {me?.is_ready ? 'Annuler Prêt' : 'Je suis prêt'}
                  </button>
                )}
                {isHost && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleStartMatch}
                    className="it-brass-btn rounded-xl px-7 py-2.5 font-display text-xs font-bold uppercase tracking-wider disabled:opacity-60 cursor-pointer"
                  >
                    Lancer la partie
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            {/* Create Lobby */}
            <div className="it-panel md:col-span-5 rounded-2xl p-5 space-y-4">
              <div>
                <h2 className="font-display text-lg font-bold uppercase tracking-wider text-slate-100">
                  Créer un salon
                </h2>
                <p className="text-[11px] text-slate-400">
                  Hébergez une partie multijoueur synchronisée via Supabase.
                </p>
              </div>

              <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-300">
                <span>Nom du salon</span>
                <input
                  type="text"
                  maxLength={36}
                  value={lobbyName}
                  onChange={(e) => setLobbyName(e.target.value)}
                  className="rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none focus:border-[#e7b94f]"
                />
              </label>

              <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-300">
                <span>Carte</span>
                <select
                  value={mapPreset}
                  onChange={(e) => setMapPreset(e.target.value as MapPresetId)}
                  className="rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none focus:border-[#e7b94f]"
                >
                  {MAP_PRESETS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} — {m.badge}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-300">
                <div className="flex justify-between">
                  <span>Bots IA ajoutés</span>
                  <span className="font-mono">{botCount}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={18}
                  value={botCount}
                  onChange={(e) => setBotCount(Number(e.target.value))}
                  className="tactical-slider w-full"
                />
              </label>

              <button
                type="button"
                disabled={busy}
                onClick={handleCreate}
                className="it-brass-btn w-full rounded-xl py-2.5 font-display text-xs font-bold uppercase tracking-wider disabled:opacity-60 cursor-pointer"
              >
                {busy ? 'Création…' : 'Ouvrir un salon'}
              </button>
            </div>

            {/* Join / Browse Lobbies */}
            <div className="it-panel md:col-span-7 rounded-2xl p-5 flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold uppercase tracking-wider text-slate-100">
                  Rejoindre
                </h2>
                <button
                  type="button"
                  onClick={() => void refreshList()}
                  className="rounded-md border border-slate-600 bg-slate-800 px-2.5 py-1 text-[10px] font-semibold text-slate-300 hover:border-[#e7b94f] cursor-pointer"
                >
                  {loadingList ? '…' : 'Actualiser'}
                </button>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={8}
                  placeholder="CODE (EX: K4M9P2)"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  className="flex-1 rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 font-mono text-xs uppercase tracking-widest text-slate-100 outline-none focus:border-sky-400"
                />
                <button
                  type="button"
                  disabled={busy || !joinCode.trim()}
                  onClick={handleJoinByCode}
                  className="rounded-lg bg-sky-500 px-4 py-2 font-display text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400 disabled:opacity-50 cursor-pointer"
                >
                  Rejoindre
                </button>
              </div>

              {error && (
                <div className="rounded-lg border border-rose-500/50 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">
                  {error}
                </div>
              )}

              <div className="flex-1 space-y-2 overflow-y-auto max-h-60 pr-1">
                {lobbies.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-700 py-8 text-center text-xs text-slate-400">
                    Aucun salon en attente pour l’instant. Créez le premier !
                  </div>
                ) : (
                  lobbies.map((l) => (
                    <div
                      key={l.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-700/80 bg-slate-900/75 px-3 py-2.5"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-100">{l.name}</span>
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-[#e7b94f]">
                            {l.code}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {MAP_PRESETS.find((m) => m.id === l.map_preset)?.label ?? l.map_preset} ·{' '}
                          {l.bot_count} IA · #{l.seed}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleJoinRow(l)}
                        className="rounded-lg border border-sky-500/50 bg-sky-500/15 px-3 py-1.5 text-[11px] font-bold text-sky-200 hover:bg-sky-500/30 cursor-pointer"
                      >
                        Entrer
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
