import express from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import {
  addEvent,
  addPlayer,
  autoSplitTeams,
  createMatch,
  generateRoomCode,
  getViewState,
  InternalMatch,
  markShadowTagged,
  resetToLobby,
  startMatch,
  switchPlayerTeam,
  tickMatch,
  triggerPingWave,
  updatePlayerLocation,
  updateSettings,
} from './engine.js';
import { Coordinates, MatchSettings, Team } from '../shared/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT ?? 3001);

const app = express();
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
});

const matches = new Map<string, InternalMatch>();

function uniqueRoomCode(): string {
  let code = generateRoomCode();
  while (matches.has(code)) {
    code = generateRoomCode();
  }
  return code;
}

function safeAck<T>(ack: unknown, payload: T): void {
  if (typeof ack === 'function') {
    (ack as (res: T) => void)(payload);
  }
}

function broadcastMatchState(match: InternalMatch, now = Date.now()): void {
  for (const player of match.players.values()) {
    if (player.socketId) {
      io.to(player.socketId).emit('match:state', getViewState(match, player.id, now));
    }
  }
}

const APK_RELEASE_URL =
  process.env.APK_DOWNLOAD_URL ||
  'https://github.com/PatelShrey123/shadowhunt/releases/latest/download/ShadowHunt.apk';

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, activeMatches: matches.size });
});

app.get('/download', (_req, res) => {
  res.redirect(302, APK_RELEASE_URL);
});

app.get('/.well-known/assetlinks.json', (_req, res) => {
  const raw = (process.env.ASSETLINKS_SHA256 || '').trim();
  const fingerprints = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  res.json([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'com.shadowhunt.app',
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ]);
});

app.get('/api/matches/:code', (req, res) => {
  const code = req.params.code.trim().toUpperCase();
  const match = matches.get(code);
  if (!match) {
    res.status(404).json({ error: 'Match not found' });
    return;
  }
  res.json({
    code: match.code,
    phase: match.phase,
    playerCount: match.players.size,
  });
});

io.on('connection', (socket) => {
  let activeCode: string | null = null;
  let activePlayerId: string | null = null;

  const getContext = () => {
    if (!activeCode || !activePlayerId) return null;
    const match = matches.get(activeCode);
    if (!match) return null;
    const player = match.players.get(activePlayerId);
    if (!player) return null;
    return { match, player };
  };

  socket.on(
    'match:create',
    (
      payload: { name: string; sessionToken: string; settings?: Partial<MatchSettings> },
      ack?: (res: { ok: boolean; code?: string; playerId?: string; error?: string }) => void,
    ) => {
      const code = uniqueRoomCode();
      const { match, host } = createMatch(
        code,
        payload.name || 'Host',
        payload.sessionToken || socket.id,
        payload.settings,
      );
      host.socketId = socket.id;
      matches.set(code, match);
      activeCode = code;
      activePlayerId = host.id;
      socket.join(code);
      const hostView = getViewState(match, host.id);
      broadcastMatchState(match);
      safeAck(ack, { ok: true, code, playerId: host.id, state: hostView });
    },
  );

  socket.on(
    'match:join',
    (
      payload: { code: string; name: string; sessionToken: string },
      ack?: (res: {
        ok: boolean;
        code?: string;
        playerId?: string;
        state?: ReturnType<typeof getViewState>;
        error?: string;
      }) => void,
    ) => {
      const code = (payload.code || '').trim().toUpperCase();
      const match = matches.get(code);
      if (!match) {
        safeAck(ack, { ok: false, error: `No match found with code "${code}".` });
        return;
      }

      const existing = [...match.players.values()].find(
        (p) => p.sessionToken === payload.sessionToken,
      );
      if (existing) {
        existing.socketId = socket.id;
        existing.connected = true;
        if (payload.name?.trim()) existing.name = payload.name.trim().slice(0, 24);
        activeCode = code;
        activePlayerId = existing.id;
        socket.join(code);
        const view = getViewState(match, existing.id);
        broadcastMatchState(match);
        safeAck(ack, { ok: true, code, playerId: existing.id, state: view });
        return;
      }

      if (match.phase !== 'lobby') {
        safeAck(ack, { ok: false, error: 'Match is already in progress.' });
        return;
      }

      const player = addPlayer(match, {
        name: payload.name || 'Player',
        sessionToken: payload.sessionToken || socket.id,
      });
      player.socketId = socket.id;
      activeCode = code;
      activePlayerId = player.id;
      socket.join(code);
      addEvent(match, 'info', `${player.name} joined the match.`);
      const view = getViewState(match, player.id);
      broadcastMatchState(match);
      safeAck(ack, { ok: true, code, playerId: player.id, state: view });
    },
  );

  socket.on(
    'player:switchTeam',
    (payload: { team: Team }, ack?: (res: { ok: boolean; error?: string }) => void) => {
      const ctx = getContext();
      if (!ctx) return;
      if (payload.team !== 'hunter' && payload.team !== 'shadow') return;
      const res = switchPlayerTeam(ctx.match, ctx.player.id, payload.team);
      if (res.ok) broadcastMatchState(ctx.match);
      safeAck(ack, res);
    },
  );

  socket.on('player:toggleReady', () => {
    const ctx = getContext();
    if (!ctx || ctx.match.phase !== 'lobby') return;
    ctx.player.isReady = !ctx.player.isReady;
    broadcastMatchState(ctx.match);
  });

  socket.on('player:location', (payload: { coords: Coordinates }) => {
    const ctx = getContext();
    if (!ctx || !payload?.coords) return;
    const { lat, lng } = payload.coords;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    updatePlayerLocation(ctx.match, ctx.player.id, { lat, lng });
    if (ctx.match.phase === 'active' || ctx.match.phase === 'lobby') {
      broadcastMatchState(ctx.match);
    }
  });

  socket.on('player:tagged', (ack?: (res: { ok: boolean; error?: string }) => void) => {
    const ctx = getContext();
    if (!ctx) {
      safeAck(ack, { ok: false, error: 'Not in a match.' });
      return;
    }
    const res = markShadowTagged(ctx.match, ctx.player.id);
    broadcastMatchState(ctx.match);
    safeAck(ack, res);
  });

  socket.on('host:updateSettings', (patch: Partial<MatchSettings>) => {
    const ctx = getContext();
    if (!ctx || !ctx.player.isHost) return;
    updateSettings(ctx.match, patch);
    broadcastMatchState(ctx.match);
  });

  socket.on(
    'host:assignTeam',
    (
      payload: { playerId: string; team: Team },
      ack?: (res: { ok: boolean; error?: string }) => void,
    ) => {
      const ctx = getContext();
      if (!ctx || !ctx.player.isHost) return;
      if (payload.team !== 'hunter' && payload.team !== 'shadow') return;
      const res = switchPlayerTeam(ctx.match, payload.playerId, payload.team);
      if (res.ok) broadcastMatchState(ctx.match);
      safeAck(ack, res);
    },
  );

  socket.on('host:autoSplitTeams', (payload?: { hunterCount?: number }) => {
    const ctx = getContext();
    if (!ctx || !ctx.player.isHost) return;
    autoSplitTeams(ctx.match, payload?.hunterCount);
    broadcastMatchState(ctx.match);
  });

  socket.on('host:startMatch', (ack?: (res: { ok: boolean; error?: string }) => void) => {
    const ctx = getContext();
    if (!ctx || !ctx.player.isHost) {
      safeAck(ack, { ok: false, error: 'Only the host can start the match.' });
      return;
    }
    const res = startMatch(ctx.match);
    broadcastMatchState(ctx.match);
    safeAck(ack, res);
  });

  socket.on('host:forcePing', () => {
    const ctx = getContext();
    if (!ctx || !ctx.player.isHost || ctx.match.phase !== 'active') return;
    triggerPingWave(ctx.match);
    broadcastMatchState(ctx.match);
  });

  socket.on('host:resetLobby', () => {
    const ctx = getContext();
    if (!ctx || !ctx.player.isHost) return;
    resetToLobby(ctx.match);
    broadcastMatchState(ctx.match);
  });

  socket.on('disconnect', () => {
    const ctx = getContext();
    if (!ctx) return;
    ctx.player.socketId = null;
    ctx.player.connected = false;
    broadcastMatchState(ctx.match);
  });
});

// 1s authoritative match loop
setInterval(() => {
  const now = Date.now();
  for (const [code, match] of matches.entries()) {
    if (match.phase === 'headstart' || match.phase === 'active') {
      tickMatch(match, now);
      broadcastMatchState(match, now);
    }
    const anyConnected = [...match.players.values()].some((p) => p.connected);
    if (!anyConnected && now - match.createdAt > 6 * 3600 * 1000) {
      matches.delete(code);
    }
  }
}, 1000);

// Serve built client in production
const distClientDir = [
  path.resolve(__dirname, '../../dist'),
  path.resolve(__dirname, '../dist'),
].find((dir) => fs.existsSync(dir));
if (distClientDir) {
  app.use(express.static(distClientDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distClientDir, 'index.html'));
  });
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`ShadowHunt server listening on http://localhost:${PORT}`);
  for (const [iface, addrs] of Object.entries(os.networkInterfaces())) {
    for (const addr of addrs ?? []) {
      if (addr.family === 'IPv4' && !addr.internal) {
        console.log(`  LAN (${iface}): http://${addr.address}:${PORT}`);
      }
    }
  }
});
