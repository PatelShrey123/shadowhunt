export type Team = 'hunter' | 'shadow';
export type GameMode = 'classic' | 'infection' | 'blitz' | 'extraction';
export type MatchPhase = 'lobby' | 'headstart' | 'active' | 'ended';
export type Winner = 'hunters' | 'shadows' | null;

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface ZoneConfig {
  center: Coordinates;
  initialRadiusMeters: number;
  currentRadiusMeters: number;
  nextRadiusMeters: number;
  shrinkIntervalSec: number;
  shrinkFactor: number;
}

export interface MatchSettings {
  mode: GameMode;
  maxHunters: number; // 0 = unlimited, >=1 = exact target/cap for Hunters
  durationSec: number;
  headstartSec: number;
  pingIntervalSec: number;
  pingDurationSec: number;
  pingsPerWave: number; // 0 = reveal ALL alive Shadows per ping
  shrinkIntervalSec: number;
  shrinkFactor: number; // 0.40 - 0.95 (portion of radius kept each shrink)
  initialRadiusMeters: number;
  driftZoneCenter: boolean; // whether zone center shifts slightly inside safe ring on shrink
  outOfZoneLimitSec: number; // 0 = warning only, >0 = auto-eliminate Shadow after N seconds outside zone
  extractionRadiusMeters: number; // used in 'extraction' mode
  center: Coordinates;
  locationLabel?: string;
}

export interface PlayerPublic {
  id: string;
  name: string;
  team: Team;
  originalTeam: Team;
  isHost: boolean;
  isAlive: boolean;
  isReady: boolean;
  connected: boolean;
  distanceMetersRun: number;
  taggedAt?: number;
  infectedAt?: number;
  extractedAt?: number;
  outOfZoneSince?: number | null;
  coords?: Coordinates | null;
}

export interface ActivePing {
  playerId: string;
  playerName: string;
  coords: Coordinates;
  expiresAt: number;
}

export interface MatchEvent {
  id: string;
  timestamp: number;
  type: 'info' | 'ping' | 'zone' | 'tag' | 'phase' | 'win' | 'extract';
  message: string;
}

export interface MatchViewState {
  code: string;
  phase: MatchPhase;
  winner: Winner;
  winReason: string | null;
  settings: MatchSettings;
  zone: ZoneConfig;
  extractionPoint: Coordinates | null;
  now: number;
  matchStartedAt: number | null;
  phaseEndsAt: number | null;
  matchEndsAt: number | null;
  nextPingAt: number | null;
  nextShrinkAt: number | null;
  activePings: ActivePing[];
  players: PlayerPublic[];
  events: MatchEvent[];
  youId: string;
}

export const MODE_PRESETS: Record<
  GameMode,
  {
    label: string;
    tagline: string;
    description: string;
    patch: Partial<MatchSettings>;
  }
> = {
  classic: {
    label: 'Classic Hunt',
    tagline: '30m tactical manhunt',
    description:
      'Shadows scatter during the head start, dodge periodic GPS pings, and outlast the shrinking zone.',
    patch: {
      mode: 'classic',
      durationSec: 30 * 60,
      headstartSec: 3 * 60,
      pingIntervalSec: 3 * 60,
      pingDurationSec: 10,
      pingsPerWave: 3,
      shrinkIntervalSec: 10 * 60,
      shrinkFactor: 0.72,
      outOfZoneLimitSec: 0,
    },
  },
  infection: {
    label: 'Infection',
    tagline: 'Tagged Shadows turn Hunter',
    description:
      'Every Shadow you tag joins the Hunter team immediately. Survive the growing swarm until time runs out.',
    patch: {
      mode: 'infection',
      durationSec: 20 * 60,
      headstartSec: 2 * 60,
      pingIntervalSec: 2 * 60,
      pingDurationSec: 12,
      pingsPerWave: 0,
      shrinkIntervalSec: 5 * 60,
      shrinkFactor: 0.75,
      outOfZoneLimitSec: 45,
    },
  },
  blitz: {
    label: 'Blitz',
    tagline: 'Fast 8m high-pressure chase',
    description:
      'Short head start, frequent 45s GPS pings, and rapid zone shrinks built for parks and campuses.',
    patch: {
      mode: 'blitz',
      durationSec: 8 * 60,
      headstartSec: 45,
      pingIntervalSec: 45,
      pingDurationSec: 10,
      pingsPerWave: 0,
      shrinkIntervalSec: 2 * 60,
      shrinkFactor: 0.7,
      outOfZoneLimitSec: 30,
    },
  },
  extraction: {
    label: 'Extraction',
    tagline: 'Reach the evac zone or survive',
    description:
      'An Extraction Point drops into the arena. Shadows win by reaching the evac ring or outlasting the clock.',
    patch: {
      mode: 'extraction',
      durationSec: 15 * 60,
      headstartSec: 90,
      pingIntervalSec: 90,
      pingDurationSec: 10,
      pingsPerWave: 3,
      shrinkIntervalSec: 4 * 60,
      shrinkFactor: 0.75,
      extractionRadiusMeters: 35,
      outOfZoneLimitSec: 0,
    },
  },
};

export const DEFAULT_MATCH_SETTINGS: MatchSettings = {
  mode: 'classic',
  maxHunters: 0,
  durationSec: 30 * 60,
  headstartSec: 3 * 60,
  pingIntervalSec: 3 * 60,
  pingDurationSec: 10,
  pingsPerWave: 3,
  shrinkIntervalSec: 10 * 60,
  shrinkFactor: 0.72,
  initialRadiusMeters: 450,
  driftZoneCenter: false,
  outOfZoneLimitSec: 0,
  extractionRadiusMeters: 35,
  center: { lat: 22.6008, lng: 72.8205 },
  locationLabel: 'CHARUSAT University Campus',
};
