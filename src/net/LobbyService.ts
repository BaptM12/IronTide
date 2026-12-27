import type { RealtimeChannel } from '@supabase/supabase-js';
import type { MapPresetId } from '../config/balance';
import type { MultiplayerCommand, MultiplayerPlayerConfig } from '../engine/types';
import { getClientId, supabase } from './supabaseClient';

export interface LobbyRow {
  id: string;
  code: string;
  name: string;
  host_client_id: string;
  map_preset: MapPresetId;
  seed: number;
  bot_count: number;
  max_players: number;
  status: 'waiting' | 'playing' | 'ended';
  created_at: string;
  updated_at: string;
}

export interface LobbyPlayerRow {
  id: string;
  lobby_id: string;
  client_id: string;
  player_name: string;
  color_index: number;
  faction_id: number | null;
  is_host: boolean;
  is_ready: boolean;
  joined_at: string;
}

export interface MatchStartPayload {
  lobbyId: string;
  seed: number;
  mapPreset: MapPresetId;
  botCount: number;
  players: MultiplayerPlayerConfig[];
}

export interface BroadcastCommandPayload {
  factionId: number;
  clientId: string;
  cmd: MultiplayerCommand;
}

function generateLobbyCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return code;
}

export class LobbyService {
  private channel: RealtimeChannel | null = null;
  private activeLobbyId: string | null = null;

  async listOpenLobbies(): Promise<LobbyRow[]> {
    if (!supabase) return [];
    const { data, error } = await supabase
      .from('lobbies')
      .select('*')
      .eq('status', 'waiting')
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) throw new Error(error.message);
    return (data ?? []) as LobbyRow[];
  }

  async getLobbyPlayers(lobbyId: string): Promise<LobbyPlayerRow[]> {
    if (!supabase) return [];
    const { data, error } = await supabase
      .from('lobby_players')
      .select('*')
      .eq('lobby_id', lobbyId)
      .order('joined_at', { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []) as LobbyPlayerRow[];
  }

  async createLobby(params: {
    name: string;
    mapPreset: MapPresetId;
    seed: number;
    botCount: number;
    playerName: string;
    colorIndex: number;
  }): Promise<{ lobby: LobbyRow; players: LobbyPlayerRow[] }> {
    if (!supabase) throw new Error('Supabase non configuré.');
    const clientId = getClientId();
    const code = generateLobbyCode();

    const { data: lobbyData, error: lobbyErr } = await supabase
      .from('lobbies')
      .insert({
        code,
        name: params.name.trim().slice(0, 40) || 'Salon IronTide',
        host_client_id: clientId,
        map_preset: params.mapPreset,
        seed: Math.max(1, Math.floor(params.seed)),
        bot_count: params.botCount,
        status: 'waiting',
      })
      .select('*')
      .single();

    if (lobbyErr || !lobbyData) {
      throw new Error(lobbyErr?.message ?? 'Impossible de créer le salon.');
    }

    const lobby = lobbyData as LobbyRow;

    const { error: playerErr } = await supabase.from('lobby_players').insert({
      lobby_id: lobby.id,
      client_id: clientId,
      player_name: params.playerName.trim().slice(0, 24) || 'Commandant',
      color_index: params.colorIndex,
      is_host: true,
      is_ready: true,
    });

    if (playerErr) {
      throw new Error(playerErr.message);
    }

    const players = await this.getLobbyPlayers(lobby.id);
    return { lobby, players };
  }

  async joinLobbyByCode(params: {
    code: string;
    playerName: string;
    colorIndex: number;
  }): Promise<{ lobby: LobbyRow; players: LobbyPlayerRow[] }> {
    if (!supabase) throw new Error('Supabase non configuré.');
    const normalized = params.code.trim().toUpperCase();
    const { data, error } = await supabase
      .from('lobbies')
      .select('*')
      .eq('code', normalized)
      .single();

    if (error || !data) {
      throw new Error('Salon introuvable pour ce code.');
    }

    const lobby = data as LobbyRow;
    if (lobby.status !== 'waiting') {
      throw new Error('Cette partie est déjà lancée.');
    }

    return this.joinLobby({
      lobby,
      playerName: params.playerName,
      colorIndex: params.colorIndex,
    });
  }

  async joinLobby(params: {
    lobby: LobbyRow;
    playerName: string;
    colorIndex: number;
  }): Promise<{ lobby: LobbyRow; players: LobbyPlayerRow[] }> {
    if (!supabase) throw new Error('Supabase non configuré.');
    const clientId = getClientId();
    const existing = await this.getLobbyPlayers(params.lobby.id);
    const alreadyIn = existing.find((p) => p.client_id === clientId);

    if (!alreadyIn) {
      if (existing.length >= params.lobby.max_players) {
        throw new Error('Ce salon est complet.');
      }
      const { error } = await supabase.from('lobby_players').insert({
        lobby_id: params.lobby.id,
        client_id: clientId,
        player_name: params.playerName.trim().slice(0, 24) || 'Commandant',
        color_index: params.colorIndex,
        is_host: params.lobby.host_client_id === clientId,
        is_ready: false,
      });
      if (error) throw new Error(error.message);
    }

    const players = await this.getLobbyPlayers(params.lobby.id);
    return { lobby: params.lobby, players };
  }

  async setPlayerReady(lobbyId: string, ready: boolean): Promise<void> {
    if (!supabase) return;
    const clientId = getClientId();
    await supabase
      .from('lobby_players')
      .update({ is_ready: ready })
      .eq('lobby_id', lobbyId)
      .eq('client_id', clientId);
  }

  async updateLobbySettings(
    lobbyId: string,
    patch: Partial<Pick<LobbyRow, 'map_preset' | 'seed' | 'bot_count'>>
  ): Promise<void> {
    if (!supabase) return;
    await supabase
      .from('lobbies')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', lobbyId);
  }

  async leaveLobby(lobby: LobbyRow): Promise<void> {
    if (!supabase) return;
    const clientId = getClientId();
    await supabase
      .from('lobby_players')
      .delete()
      .eq('lobby_id', lobby.id)
      .eq('client_id', clientId);

    if (lobby.host_client_id === clientId && lobby.status === 'waiting') {
      await supabase.from('lobbies').delete().eq('id', lobby.id);
    }
    await this.unsubscribe();
  }

  async startMatch(lobby: LobbyRow, players: LobbyPlayerRow[]): Promise<MatchStartPayload> {
    if (!supabase) throw new Error('Supabase non configuré.');

    const assigned: MultiplayerPlayerConfig[] = players.map((p, idx) => ({
      clientId: p.client_id,
      factionId: idx + 1,
      name: p.player_name,
      colorIndex: p.color_index,
    }));

    for (let i = 0; i < players.length; i++) {
      await supabase
        .from('lobby_players')
        .update({ faction_id: assigned[i].factionId })
        .eq('id', players[i].id);
    }

    await supabase
      .from('lobbies')
      .update({ status: 'playing', updated_at: new Date().toISOString() })
      .eq('id', lobby.id);

    const payload: MatchStartPayload = {
      lobbyId: lobby.id,
      seed: lobby.seed,
      mapPreset: lobby.map_preset,
      botCount: lobby.bot_count,
      players: assigned,
    };

    if (this.channel && this.activeLobbyId === lobby.id) {
      await this.channel.send({
        type: 'broadcast',
        event: 'match_start',
        payload,
      });
    }

    return payload;
  }

  subscribeToLobby(
    lobbyId: string,
    handlers: {
      onLobbyUpdated: (lobby: LobbyRow) => void;
      onPlayersChanged: (players: LobbyPlayerRow[]) => void;
      onMatchStart: (payload: MatchStartPayload) => void;
      onCommand: (payload: BroadcastCommandPayload) => void;
    }
  ): void {
    if (!supabase) return;
    if (this.activeLobbyId === lobbyId && this.channel) return;

    void this.unsubscribe();
    this.activeLobbyId = lobbyId;

    const channel = supabase
      .channel(`irontide:lobby:${lobbyId}`, {
        config: { broadcast: { self: false } },
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'lobbies', filter: `id=eq.${lobbyId}` },
        (payload) => {
          if (payload.eventType === 'UPDATE' || payload.eventType === 'INSERT') {
            handlers.onLobbyUpdated(payload.new as LobbyRow);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'lobby_players', filter: `lobby_id=eq.${lobbyId}` },
        () => {
          void this.getLobbyPlayers(lobbyId).then(handlers.onPlayersChanged);
        }
      )
      .on('broadcast', { event: 'match_start' }, ({ payload }) => {
        handlers.onMatchStart(payload as MatchStartPayload);
      })
      .on('broadcast', { event: 'cmd' }, ({ payload }) => {
        handlers.onCommand(payload as BroadcastCommandPayload);
      })
      .subscribe();

    this.channel = channel;
  }

  broadcastCommand(factionId: number, cmd: MultiplayerCommand): void {
    if (!this.channel) return;
    const payload: BroadcastCommandPayload = {
      factionId,
      clientId: getClientId(),
      cmd,
    };
    void this.channel.send({
      type: 'broadcast',
      event: 'cmd',
      payload,
    });
  }

  async unsubscribe(): Promise<void> {
    if (this.channel && supabase) {
      await supabase.removeChannel(this.channel);
    }
    this.channel = null;
    this.activeLobbyId = null;
  }
}
