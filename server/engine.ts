import {
  ActivePing,
  Coordinates,
  DEFAULT_MATCH_SETTINGS,
  MatchEvent,
  MatchPhase,
  MatchSettings,
  MatchViewState,
  PlayerPublic,
  Team,
  Winner,
  ZoneConfig,
} from '../shared/types.js';

export interface InternalPlayer extends PlayerPublic {
  sessionToken: string;
  socketId: string | null;
  lastPingedAt: number;
  lastCoordsAt: number;
}

export interface InternalMatch {
  code: string;
  phase: MatchPhase;
  winner: Winner;
  winReason: string | null;
  settings: MatchSettings;
  zone: ZoneConfig;
  extractionPoint: Coordinates | null;
  matchStartedAt: number | null;
  phaseEndsAt: number | null;
  matchEndsAt: number | null;
  nextPingAt: number | null;
  nextShrinkAt: number | null;
  activePings: ActivePing[];
  players: Map<string, InternalPlayer>;
  events: MatchEvent[];
  createdAt: number;
}

const EARTH_RADIUS_METERS = 6_371_000;

export function distanceMeters(a: Coordinates, b: Coordinates): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function moveMeters(origin: Coordinates, bearingRad: number, distMeters: number): Coordinates {
  const angularDist = distMeters / EARTH_RADIUS_METERS;
  const lat1 = (origin.lat * Math.PI) / 180;
  const lng1 = (origin.lng * Math.PI) / 180;

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angularDist) +
      Math.cos(lat1) * Math.sin(angularDist) * Math.cos(bearingRad),
  );
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(bearingRad) * Math.sin(angularDist) * Math.cos(lat1),
      Math.cos(angularDist) - Math.sin(lat1) * Math.sin(lat2),
    );

  return {
    lat: (lat2 * 180) / Math.PI,
    lng: (lng2 * 180) / Math.PI,
  };
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function addEvent(
  match: InternalMatch,
  type: MatchEvent['type'],
  message: string,
  timestamp = Date.now(),
): void {
  match.events.unshift({
    id: makeId('evt'),
    timestamp,
    type,
    message,
  });
  if (match.events.length > 60) {
    match.events.length = 60;
  }
}

export function createMatch(
  code: string,
  hostName: string,
  hostSessionToken: string,
  customSettings?: Partial<MatchSettings>,
  now = Date.now(),
): { match: InternalMatch; host: InternalPlayer } {
  const settings: MatchSettings = {
    ...DEFAULT_MATCH_SETTINGS,
    ...customSettings,
    center: customSettings?.center ?? { ...DEFAULT_MATCH_SETTINGS.center },
  };

  const nextRadius = Math.max(25, Math.round(settings.initialRadiusMeters * settings.shrinkFactor));
  const match: InternalMatch = {
    code: code.toUpperCase(),
    phase: 'lobby',
    winner: null,
    winReason: null,
    settings,
    zone: {
      center: { ...settings.center },
      initialRadiusMeters: settings.initialRadiusMeters,
      currentRadiusMeters: settings.initialRadiusMeters,
      nextRadiusMeters: nextRadius,
      shrinkIntervalSec: settings.shrinkIntervalSec,
      shrinkFactor: settings.shrinkFactor,
    },
    extractionPoint: null,
    matchStartedAt: null,
    phaseEndsAt: null,
    matchEndsAt: null,
    nextPingAt: null,
    nextShrinkAt: null,
    activePings: [],
    players: new Map(),
    events: [],
    createdAt: now,
  };

  const host = addPlayer(match, {
    name: hostName,
    team: 'hunter',
    isHost: true,
    sessionToken: hostSessionToken,
    coords: { ...settings.center },
  });

  addEvent(match, 'info', `${host.name} created match ${match.code}`, now);
  return { match, host };
}

export function addPlayer(
  match: InternalMatch,
  opts: {
    name: string;
    team?: Team;
    isHost?: boolean;
    sessionToken?: string;
    coords?: Coordinates | null;
  },
): InternalPlayer {
  const id = makeId('plr');
  const hunters = [...match.players.values()].filter((p) => p.team === 'hunter').length;
  const shadows = [...match.players.values()].filter((p) => p.team === 'shadow').length;

  let autoTeam: Team;
  if (opts.team) {
    autoTeam = opts.team;
  } else if (match.settings.maxHunters > 0) {
    autoTeam = hunters < match.settings.maxHunters ? 'hunter' : 'shadow';
  } else {
    autoTeam = hunters <= shadows ? 'hunter' : 'shadow';
  }

  const player: InternalPlayer = {
    id,
    name: opts.name.trim().slice(0, 24) || 'Player',
    team: autoTeam,
    originalTeam: autoTeam,
    isHost: Boolean(opts.isHost),
    isAlive: true,
    isReady: Boolean(opts.isHost),
    connected: true,
    distanceMetersRun: 0,
    outOfZoneSince: null,
    coords: opts.coords ?? { ...match.settings.center },
    sessionToken: opts.sessionToken ?? makeId('tok'),
    socketId: null,
    lastPingedAt: 0,
    lastCoordsAt: 0,
  };

  match.players.set(id, player);
  return player;
}

export function switchPlayerTeam(
  match: InternalMatch,
  playerId: string,
  team: Team,
): { ok: boolean; error?: string } {
  if (match.phase !== 'lobby') {
    return { ok: false, error: 'Cannot switch teams after match starts.' };
  }
  const player = match.players.get(playerId);
  if (!player) return { ok: false, error: 'Player not found.' };
  if (player.team === team) return { ok: true };

  if (team === 'hunter' && match.settings.maxHunters > 0) {
    const currentHunters = [...match.players.values()].filter((p) => p.team === 'hunter').length;
    if (currentHunters >= match.settings.maxHunters) {
      return {
        ok: false,
        error: `Hunter slots are full (${currentHunters}/${match.settings.maxHunters}).`,
      };
    }
  }

  player.team = team;
  player.originalTeam = team;
  return { ok: true };
}

export function autoSplitTeams(match: InternalMatch, targetHunters?: number, now = Date.now()): void {
  if (match.phase !== 'lobby') return;
  const players = [...match.players.values()];
  if (players.length === 0) return;

  const desiredHunters =
    targetHunters && targetHunters > 0
      ? Math.min(players.length - 1 || 1, targetHunters)
      : match.settings.maxHunters > 0
        ? Math.min(players.length - 1 || 1, match.settings.maxHunters)
        : Math.max(1, Math.floor(players.length / 3));

  const shuffled = [...players].sort(() => Math.random() - 0.5);
  shuffled.forEach((p, idx) => {
    const team: Team = idx < desiredHunters ? 'hunter' : 'shadow';
    p.team = team;
    p.originalTeam = team;
  });

  addEvent(
    match,
    'info',
    `Teams auto-split: ${desiredHunters} Hunter${desiredHunters === 1 ? '' : 's'} vs ${players.length - desiredHunters} Shadow${players.length - desiredHunters === 1 ? '' : 's'}.`,
    now,
  );
}

export function updateSettings(
  match: InternalMatch,
  patch: Partial<MatchSettings>,
  now = Date.now(),
): void {
  if (match.phase !== 'lobby') return;
  match.settings = {
    ...match.settings,
    ...patch,
    center: patch.center ? { ...patch.center } : match.settings.center,
  };
  match.settings.maxHunters = Math.max(0, Math.min(50, Math.round(match.settings.maxHunters)));
  match.settings.durationSec = Math.max(60, Math.min(3 * 3600, Math.round(match.settings.durationSec)));
  match.settings.headstartSec = Math.max(0, Math.min(30 * 60, Math.round(match.settings.headstartSec)));
  match.settings.pingIntervalSec = Math.max(10, Math.min(30 * 60, Math.round(match.settings.pingIntervalSec)));
  match.settings.pingDurationSec = Math.max(3, Math.min(120, Math.round(match.settings.pingDurationSec)));
  match.settings.pingsPerWave = Math.max(0, Math.min(50, Math.round(match.settings.pingsPerWave)));
  match.settings.shrinkIntervalSec = Math.max(15, Math.min(60 * 60, Math.round(match.settings.shrinkIntervalSec)));
  match.settings.shrinkFactor = Math.max(0.4, Math.min(0.95, Number(match.settings.shrinkFactor)));
  match.settings.initialRadiusMeters = Math.max(
    50,
    Math.min(10_000, Math.round(match.settings.initialRadiusMeters)),
  );
  match.settings.outOfZoneLimitSec = Math.max(
    0,
    Math.min(300, Math.round(match.settings.outOfZoneLimitSec)),
  );
  match.settings.extractionRadiusMeters = Math.max(
    15,
    Math.min(250, Math.round(match.settings.extractionRadiusMeters)),
  );

  match.zone = {
    center: { ...match.settings.center },
    initialRadiusMeters: match.settings.initialRadiusMeters,
    currentRadiusMeters: match.settings.initialRadiusMeters,
    nextRadiusMeters: Math.max(
      25,
      Math.round(match.settings.initialRadiusMeters * match.settings.shrinkFactor),
    ),
    shrinkIntervalSec: match.settings.shrinkIntervalSec,
    shrinkFactor: match.settings.shrinkFactor,
  };
  addEvent(match, 'info', 'Host updated match rules & arena.', now);
}

export function startMatch(match: InternalMatch, now = Date.now()): { ok: boolean; error?: string } {
  if (match.phase !== 'lobby') {
    return { ok: false, error: 'Match has already started.' };
  }
  const players = [...match.players.values()];
  const hunters = players.filter((p) => p.team === 'hunter');
  const shadows = players.filter((p) => p.team === 'shadow');
  if (hunters.length === 0 || shadows.length === 0) {
    return { ok: false, error: 'Need at least 1 Hunter and 1 Shadow to start.' };
  }

  for (const p of players) {
    p.originalTeam = p.team;
    p.isAlive = true;
    p.distanceMetersRun = 0;
    p.taggedAt = undefined;
    p.infectedAt = undefined;
    p.extractedAt = undefined;
    p.outOfZoneSince = null;
    p.lastPingedAt = 0;
    p.lastCoordsAt = now;
  }

  match.winner = null;
  match.winReason = null;
  match.activePings = [];
  match.extractionPoint = null;
  match.matchStartedAt = now;
  match.zone.center = { ...match.settings.center };
  match.zone.currentRadiusMeters = match.settings.initialRadiusMeters;
  match.zone.nextRadiusMeters = Math.max(
    25,
    Math.round(match.settings.initialRadiusMeters * match.settings.shrinkFactor),
  );

  if (match.settings.headstartSec > 0) {
    match.phase = 'headstart';
    match.phaseEndsAt = now + match.settings.headstartSec * 1000;
    match.matchEndsAt = match.phaseEndsAt + match.settings.durationSec * 1000;
    match.nextPingAt = null;
    match.nextShrinkAt = null;
    addEvent(
      match,
      'phase',
      `Head start begun! Shadows have ${formatDurationBrief(match.settings.headstartSec)} to scatter.`,
      now,
    );
  } else {
    beginHuntPhase(match, now);
  }

  return { ok: true };
}

function beginHuntPhase(match: InternalMatch, now: number): void {
  match.phase = 'active';
  match.phaseEndsAt = null;
  if (!match.matchEndsAt) {
    match.matchEndsAt = now + match.settings.durationSec * 1000;
  }
  match.nextPingAt = now + match.settings.pingIntervalSec * 1000;
  match.nextShrinkAt = now + match.settings.shrinkIntervalSec * 1000;

  if (match.settings.mode === 'extraction') {
    const dist = Math.max(30, match.zone.currentRadiusMeters * (0.45 + Math.random() * 0.25));
    const bearing = Math.random() * Math.PI * 2;
    match.extractionPoint = moveMeters(match.zone.center, bearing, dist);
    addEvent(
      match,
      'extract',
      `Hunters unleashed! Extraction point active (${match.settings.extractionRadiusMeters}m evac ring).`,
      now,
    );
  } else {
    addEvent(match, 'phase', 'Hunters unleashed! The hunt is now active.', now);
  }
}

export function triggerPingWave(match: InternalMatch, now = Date.now()): void {
  const aliveShadows = [...match.players.values()].filter(
    (p) => p.team === 'shadow' && p.isAlive && p.coords,
  );
  if (aliveShadows.length === 0) return;

  const sorted = [...aliveShadows].sort((a, b) => {
    if (a.lastPingedAt !== b.lastPingedAt) return a.lastPingedAt - b.lastPingedAt;
    return Math.random() - 0.5;
  });
  const count =
    match.settings.pingsPerWave === 0
      ? sorted.length
      : Math.min(match.settings.pingsPerWave, sorted.length);
  const selected = sorted.slice(0, count);
  const expiresAt = now + match.settings.pingDurationSec * 1000;

  for (const s of selected) {
    s.lastPingedAt = now;
    if (!s.coords) continue;
    match.activePings.push({
      playerId: s.id,
      playerName: s.name,
      coords: { ...s.coords },
      expiresAt,
    });
  }

  addEvent(
    match,
    'ping',
    `GPS Ping! ${selected.length} Shadow${selected.length > 1 ? 's' : ''} revealed for ${match.settings.pingDurationSec}s.`,
    now,
  );
}

export function markShadowTagged(
  match: InternalMatch,
  playerId: string,
  now = Date.now(),
  reasonLabel?: string,
): { ok: boolean; error?: string } {
  if (match.phase !== 'active' && match.phase !== 'headstart') {
    return { ok: false, error: 'Match is not active.' };
  }
  const player = match.players.get(playerId);
  if (!player) return { ok: false, error: 'Player not found.' };
  if (player.team !== 'shadow') return { ok: false, error: 'Only Shadows can be tagged.' };
  if (!player.isAlive) return { ok: false, error: 'Already eliminated or extracted.' };

  match.activePings = match.activePings.filter((p) => p.playerId !== player.id);

  if (match.settings.mode === 'infection') {
    player.team = 'hunter';
    player.isAlive = true;
    player.infectedAt = now;
    player.taggedAt = now;
    player.outOfZoneSince = null;

    const remainingShadows = [...match.players.values()].filter(
      (p) => p.team === 'shadow' && p.isAlive,
    );
    addEvent(
      match,
      'tag',
      `${player.name} was infected${reasonLabel ? ` (${reasonLabel})` : ''} and joined the Hunters! ${remainingShadows.length} Shadow${remainingShadows.length === 1 ? '' : 's'} left.`,
      now,
    );

    if (remainingShadows.length === 0) {
      endMatch(match, 'hunters', 'All Shadows were infected!', now);
    }
    return { ok: true };
  }

  player.isAlive = false;
  player.taggedAt = now;

  const remainingShadows = [...match.players.values()].filter(
    (p) => p.team === 'shadow' && p.isAlive,
  );
  const extractedShadows = [...match.players.values()].filter((p) => Boolean(p.extractedAt));

  addEvent(
    match,
    'tag',
    `${player.name} was ${reasonLabel ?? 'tagged'}! ${remainingShadows.length} Shadow${remainingShadows.length === 1 ? '' : 's'} remaining.`,
    now,
  );

  if (remainingShadows.length === 0) {
    if (match.settings.mode === 'extraction' && extractedShadows.length > 0) {
      endMatch(
        match,
        'shadows',
        `${extractedShadows.length} Shadow${extractedShadows.length === 1 ? '' : 's'} successfully extracted!`,
        now,
      );
    } else {
      endMatch(match, 'hunters', 'All Shadows have been captured!', now);
    }
  }
  return { ok: true };
}

export function checkExtraction(match: InternalMatch, player: InternalPlayer, now: number): void {
  if (
    match.settings.mode !== 'extraction' ||
    match.phase !== 'active' ||
    !match.extractionPoint ||
    player.team !== 'shadow' ||
    !player.isAlive ||
    !player.coords
  ) {
    return;
  }

  const dist = distanceMeters(player.coords, match.extractionPoint);
  if (dist <= match.settings.extractionRadiusMeters) {
    player.isAlive = false;
    player.extractedAt = now;
    match.activePings = match.activePings.filter((p) => p.playerId !== player.id);

    const remainingShadows = [...match.players.values()].filter(
      (p) => p.team === 'shadow' && p.isAlive,
    );
    const extractedCount = [...match.players.values()].filter((p) => Boolean(p.extractedAt)).length;

    addEvent(match, 'extract', `${player.name} reached the Extraction Point!`, now);

    if (remainingShadows.length === 0) {
      endMatch(
        match,
        'shadows',
        `${extractedCount} Shadow${extractedCount === 1 ? '' : 's'} successfully extracted!`,
        now,
      );
    }
  }
}

export function endMatch(
  match: InternalMatch,
  winner: Exclude<Winner, null>,
  reason: string,
  now = Date.now(),
): void {
  if (match.phase === 'ended') return;
  match.phase = 'ended';
  match.winner = winner;
  match.winReason = reason;
  match.activePings = [];
  match.phaseEndsAt = null;
  match.nextPingAt = null;
  match.nextShrinkAt = null;
  addEvent(match, 'win', `${winner === 'hunters' ? 'Hunters' : 'Shadows'} win! ${reason}`, now);
}

export function resetToLobby(match: InternalMatch, now = Date.now()): void {
  match.phase = 'lobby';
  match.winner = null;
  match.winReason = null;
  match.matchStartedAt = null;
  match.phaseEndsAt = null;
  match.matchEndsAt = null;
  match.nextPingAt = null;
  match.nextShrinkAt = null;
  match.activePings = [];
  match.extractionPoint = null;
  match.zone.center = { ...match.settings.center };
  match.zone.currentRadiusMeters = match.settings.initialRadiusMeters;
  match.zone.nextRadiusMeters = Math.max(
    25,
    Math.round(match.settings.initialRadiusMeters * match.settings.shrinkFactor),
  );
  for (const p of match.players.values()) {
    p.team = p.originalTeam;
    p.isAlive = true;
    p.distanceMetersRun = 0;
    p.taggedAt = undefined;
    p.infectedAt = undefined;
    p.extractedAt = undefined;
    p.outOfZoneSince = null;
    p.lastPingedAt = 0;
    p.lastCoordsAt = 0;
  }
  addEvent(match, 'info', 'Match reset to lobby.', now);
}

export function updatePlayerLocation(
  match: InternalMatch,
  playerId: string,
  coords: Coordinates,
  now = Date.now(),
): void {
  const player = match.players.get(playerId);
  if (!player) return;

  if (
    (match.phase === 'headstart' || match.phase === 'active') &&
    player.isAlive &&
    player.coords &&
    player.lastCoordsAt > 0
  ) {
    const moved = distanceMeters(player.coords, coords);
    const dtSec = Math.max(0.5, (now - player.lastCoordsAt) / 1000);
    // Filter out tiny GPS jitter (<2m) and wild GPS teleports (>35 m/s)
    if (moved >= 2 && moved / dtSec <= 35) {
      player.distanceMetersRun += moved;
    }
  }

  player.coords = { lat: coords.lat, lng: coords.lng };
  player.lastCoordsAt = now;

  if (match.phase === 'active') {
    checkExtraction(match, player, now);
  }
}

export function tickMatch(match: InternalMatch, now = Date.now()): void {
  if (match.phase !== 'headstart' && match.phase !== 'active') return;

  match.activePings = match.activePings.filter((p) => p.expiresAt > now);

  if (match.phase === 'headstart' && match.phaseEndsAt && now >= match.phaseEndsAt) {
    beginHuntPhase(match, now);
  }

  if (match.phase === 'active') {
    if (match.nextPingAt && now >= match.nextPingAt) {
      triggerPingWave(match, now);
      match.nextPingAt += match.settings.pingIntervalSec * 1000;
    }

    if (match.nextShrinkAt && now >= match.nextShrinkAt) {
      const oldRadius = match.zone.currentRadiusMeters;
      const newRadius = match.zone.nextRadiusMeters;
      if (match.settings.driftZoneCenter && oldRadius > newRadius) {
        const maxShift = (oldRadius - newRadius) * 0.6;
        match.zone.center = moveMeters(
          match.zone.center,
          Math.random() * Math.PI * 2,
          Math.random() * maxShift,
        );
      }
      match.zone.currentRadiusMeters = newRadius;
      match.zone.nextRadiusMeters = Math.max(
        25,
        Math.round(newRadius * match.settings.shrinkFactor),
      );
      match.nextShrinkAt += match.settings.shrinkIntervalSec * 1000;
      addEvent(
        match,
        'zone',
        `Safe zone shrank to ${match.zone.currentRadiusMeters}m radius!`,
        now,
      );
    }

    for (const p of match.players.values()) {
      if (!p.isAlive || !p.coords) {
        p.outOfZoneSince = null;
        continue;
      }
      checkExtraction(match, p, now);
      if (match.phase !== 'active') return;

      const dist = distanceMeters(p.coords, match.zone.center);
      if (dist > match.zone.currentRadiusMeters) {
        if (!p.outOfZoneSince) p.outOfZoneSince = now;
        if (
          p.team === 'shadow' &&
          match.settings.outOfZoneLimitSec > 0 &&
          now - p.outOfZoneSince >= match.settings.outOfZoneLimitSec * 1000
        ) {
          markShadowTagged(match, p.id, now, 'eliminated outside zone');
          if (match.phase !== 'active') return;
        }
      } else {
        p.outOfZoneSince = null;
      }
    }

    if (match.matchEndsAt && now >= match.matchEndsAt) {
      const aliveCount = [...match.players.values()].filter(
        (p) => p.team === 'shadow' && p.isAlive,
      ).length;
      const extractedCount = [...match.players.values()].filter((p) => Boolean(p.extractedAt)).length;
      if (aliveCount > 0 || extractedCount > 0) {
        endMatch(
          match,
          'shadows',
          `Time expired with ${aliveCount} Shadow${aliveCount === 1 ? '' : 's'} still free${
            extractedCount > 0 ? ` and ${extractedCount} extracted` : ''
          }!`,
          now,
        );
      } else {
        endMatch(match, 'hunters', 'No Shadows survived the match.', now);
      }
    }
  }
}

export function getViewState(
  match: InternalMatch,
  viewerId: string,
  now = Date.now(),
): MatchViewState {
  const viewer = match.players.get(viewerId);
  const hideOpponents = match.phase === 'headstart' || match.phase === 'active';

  const players: PlayerPublic[] = [...match.players.values()].map((p) => {
    const canSeeCoords =
      !hideOpponents || !viewer || p.id === viewer.id || p.team === viewer.team || !p.isAlive;
    return {
      id: p.id,
      name: p.name,
      team: p.team,
      originalTeam: p.originalTeam,
      isHost: p.isHost,
      isAlive: p.isAlive,
      isReady: p.isReady,
      connected: p.connected,
      distanceMetersRun: Math.round(p.distanceMetersRun),
      taggedAt: p.taggedAt,
      infectedAt: p.infectedAt,
      extractedAt: p.extractedAt,
      outOfZoneSince: p.outOfZoneSince,
      coords: canSeeCoords ? p.coords : null,
    };
  });

  return {
    code: match.code,
    phase: match.phase,
    winner: match.winner,
    winReason: match.winReason,
    settings: match.settings,
    zone: match.zone,
    extractionPoint: match.extractionPoint,
    now,
    matchStartedAt: match.matchStartedAt,
    phaseEndsAt: match.phaseEndsAt,
    matchEndsAt: match.matchEndsAt,
    nextPingAt: match.nextPingAt,
    nextShrinkAt: match.nextShrinkAt,
    activePings: match.activePings.filter((p) => p.expiresAt > now),
    players,
    events: match.events,
    youId: viewerId,
  };
}

function formatDurationBrief(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return rem === 0 ? `${mins}m` : `${mins}m ${rem}s`;
}
