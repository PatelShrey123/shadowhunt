import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  Copy,
  Flag,
  ListOrdered,
  LocateFixed,
  MousePointerClick,
  Navigation,
  Radio,
  RotateCcw,
  Sun,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Coordinates, MODE_PRESETS, MatchViewState } from '../../shared/types';
import { MapStyle, TacticalMap } from './TacticalMap';
import { CompassTarget, HunterCompass } from './HunterCompass';
import {
  distanceMeters,
  formatCountdown,
  formatDistance,
  formatDurationMs,
} from '../lib/format';
import { triggerAlert } from '../lib/alerts';
import {
  startNativeHuntService,
  stopNativeHuntService,
  subscribeNativeLocation,
  supportsNativeBackgroundHunt,
  updateNativeHuntService,
} from '../lib/nativeHunt';

interface LiveMatchViewProps {
  state: MatchViewState;
  onSendLocation: (coords: Coordinates) => void;
  onMarkTagged: () => void;
  onForcePing: () => void;
  onResetLobby: () => void;
  onLeave: () => void;
}

export const LiveMatchView: React.FC<LiveMatchViewProps> = ({
  state,
  onSendLocation,
  onMarkTagged,
  onForcePing,
  onResetLobby,
  onLeave,
}) => {
  const [now, setNow] = useState(Date.now());
  const [gpsMode, setGpsMode] = useState<'live' | 'manual'>('live');
  const [mapStyle, setMapStyle] = useState<MapStyle>('satellite');
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [followGps, setFollowGps] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [wakeLocked, setWakeLocked] = useState(false);
  const [showFeed, setShowFeed] = useState(false);
  const [confirmTag, setConfirmTag] = useState(false);
  const [copiedSnapshot, setCopiedSnapshot] = useState(false);
  const [lastKnownPing, setLastKnownPing] = useState<CompassTarget | null>(null);
  const [panTrigger, setPanTrigger] = useState<{ coords: Coordinates; seq: number } | null>(null);

  const panToCoords = (coords: Coordinates) => {
    setFollowGps(false);
    setPanTrigger((prev) => ({ coords, seq: (prev?.seq ?? 0) + 1 }));
  };

  const prevEventIdRef = useRef<string | null>(state.events[0]?.id ?? null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  const you = state.players.find((p) => p.id === state.youId);
  const isHost = Boolean(you?.isHost);
  const aliveShadows = state.players.filter((p) => p.team === 'shadow' && p.isAlive);
  const totalShadows = state.players.filter((p) => p.team === 'shadow');
  const hunters = state.players.filter((p) => p.team === 'hunter');

  const youArePinged = Boolean(
    you && state.activePings.some((ping) => ping.playerId === you.id),
  );
  const outOfZone = Boolean(
    you?.isAlive &&
      you.coords &&
      distanceMeters(you.coords, state.zone.center) > state.zone.currentRadiusMeters,
  );

  const outOfZoneSecLeft =
    outOfZone && you?.outOfZoneSince && state.settings.outOfZoneLimitSec > 0
      ? Math.max(
          0,
          Math.ceil(
            (you.outOfZoneSince + state.settings.outOfZoneLimitSec * 1000 - now) / 1000,
          ),
        )
      : null;

  const evacDistanceMeters =
    state.settings.mode === 'extraction' &&
    state.extractionPoint &&
    you?.coords &&
    you.team === 'shadow' &&
    you.isAlive
      ? Math.round(distanceMeters(you.coords, state.extractionPoint))
      : null;

  // Track latest/nearest active ping for Hunter Compass
  const compassTarget: CompassTarget | null = useMemo(() => {
    if (state.activePings.length > 0) {
      let chosen = state.activePings[0];
      if (you?.coords) {
        let bestDist = Infinity;
        for (const p of state.activePings) {
          const d = distanceMeters(you.coords, p.coords);
          if (d < bestDist) {
            bestDist = d;
            chosen = p;
          }
        }
      }
      return {
        coords: chosen.coords,
        label: chosen.playerName,
        isLive: true,
        timestamp: state.now,
      };
    }
    if (lastKnownPing) {
      return { ...lastKnownPing, isLive: false };
    }
    return null;
  }, [state.activePings, state.now, you?.coords, lastKnownPing]);

  useEffect(() => {
    if (state.activePings.length > 0 && compassTarget?.isLive) {
      setLastKnownPing(compassTarget);
    }
  }, [state.activePings, compassTarget]);

  useEffect(() => {
    if (state.phase === 'lobby' || state.phase === 'ended') {
      setLastKnownPing(null);
    }
  }, [state.phase]);

  // 500ms clock tick
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);

  // Trigger audio + haptic vibration alerts on new match events
  useEffect(() => {
    const latest = state.events[0];
    if (!latest || latest.id === prevEventIdRef.current) return;
    prevEventIdRef.current = latest.id;

    if (latest.type === 'ping') {
      triggerAlert(youArePinged ? 'pinged_you' : 'ping', soundEnabled);
    } else if (latest.type === 'phase') {
      triggerAlert('phase', soundEnabled);
    } else if (latest.type === 'zone') {
      triggerAlert('zone', soundEnabled);
    } else if (latest.type === 'tag' || latest.type === 'extract') {
      triggerAlert('tag', soundEnabled);
    } else if (latest.type === 'win') {
      triggerAlert('win', soundEnabled);
    }
  }, [state.events, youArePinged, soundEnabled]);

  // Screen Wake Lock during active play so phones don't sleep mid-chase
  useEffect(() => {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void>; addEventListener?: (e: string, cb: () => void) => void }> };
    };
    if (!nav.wakeLock || (state.phase !== 'headstart' && state.phase !== 'active')) {
      wakeLockRef.current?.release().catch(() => {});
      wakeLockRef.current = null;
      setWakeLocked(false);
      return;
    }

    let cancelled = false;
    const requestLock = async () => {
      try {
        const sentinel = await nav.wakeLock!.request('screen');
        if (cancelled) {
          sentinel.release().catch(() => {});
          return;
        }
        wakeLockRef.current = sentinel;
        setWakeLocked(true);
        sentinel.addEventListener?.('release', () => setWakeLocked(false));
      } catch {
        setWakeLocked(false);
      }
    };

    requestLock();
    const onVis = () => {
      if (document.visibilityState === 'visible') requestLock();
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      wakeLockRef.current?.release().catch(() => {});
      wakeLockRef.current = null;
      setWakeLocked(false);
    };
  }, [state.phase]);

  // Native Android Foreground Service + Lock-Screen Countdown Notification
  useEffect(() => {
    if (!supportsNativeBackgroundHunt()) return;

    if (state.phase !== 'headstart' && state.phase !== 'active') {
      stopNativeHuntService();
      return;
    }

    const isHeadstart = state.phase === 'headstart';
    const targetEpochMs = isHeadstart
      ? state.phaseEndsAt ?? Date.now()
      : state.nextPingAt ?? state.matchEndsAt ?? Date.now();
    const title = isHeadstart
      ? 'HEAD START — HUNTERS LOCKED'
      : state.activePings.length > 0
        ? 'PING ACTIVE — RADAR LIVE'
        : 'NEXT PING IN';
    const subtitle = isHeadstart
      ? `${aliveShadows.length} Shadows scattering • Zone ${state.zone.currentRadiusMeters}m`
      : `Zone ${state.zone.currentRadiusMeters}m • ${aliveShadows.length}/${totalShadows.length} Shadows left`;

    const payload = { title, subtitle, targetEpochMs, isCountdown: true };
    startNativeHuntService(payload);
    updateNativeHuntService(payload);
  }, [
    state.phase,
    state.phaseEndsAt,
    state.nextPingAt,
    state.matchEndsAt,
    state.activePings.length,
    state.zone.currentRadiusMeters,
    aliveShadows.length,
    totalShadows.length,
  ]);

  useEffect(() => {
    return () => {
      stopNativeHuntService();
    };
  }, []);

  // Subscribe to native background GPS updates when running inside Android APK
  useEffect(() => {
    if (!supportsNativeBackgroundHunt() || gpsMode !== 'live') return;
    let cleanup = () => {};
    subscribeNativeLocation((coords) => {
      onSendLocation(coords);
    }).then((unsub) => {
      cleanup = unsub;
    });
    return () => cleanup();
  }, [gpsMode, onSendLocation]);

  // Live Device GPS watcher
  useEffect(() => {
    if (gpsMode !== 'live') {
      setGpsError(null);
      return;
    }
    if (!navigator.geolocation) {
      setGpsError('Geolocation is not supported by this browser.');
      return;
    }
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsError(null);
        onSendLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      (err) => {
        setGpsError(err.message || 'Location permission denied.');
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 10000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [gpsMode, onSendLocation]);

  const primaryTimerTarget =
    state.phase === 'headstart' ? state.phaseEndsAt : state.matchEndsAt;

  const matchDurationElapsedMs = useMemo(() => {
    if (!state.matchStartedAt) return 0;
    return Math.max(0, state.now - state.matchStartedAt);
  }, [state.matchStartedAt, state.now]);

  const leaderboardPlayers = useMemo(() => {
    return [...state.players].sort((a, b) => {
      if (a.extractedAt && !b.extractedAt) return -1;
      if (!a.extractedAt && b.extractedAt) return 1;
      if (a.isAlive !== b.isAlive) return a.isAlive ? -1 : 1;
      return b.distanceMetersRun - a.distanceMetersRun;
    });
  }, [state.players]);

  const copyMatchSnapshot = async () => {
    const lines = [
      `SHADOWHUNT — ${MODE_PRESETS[state.settings.mode].label.toUpperCase()}`,
      `Arena: ${state.settings.locationLabel || 'Custom Arena'}`,
      `Result: ${state.winner === 'hunters' ? 'Hunters Win!' : 'Shadows Win!'} (${state.winReason ?? ''})`,
      `Duration: ${formatDurationMs(matchDurationElapsedMs)}`,
      '',
      ...leaderboardPlayers.map((p) => {
        const status = p.extractedAt
          ? 'Extracted'
          : p.team === 'hunter'
            ? p.infectedAt
              ? 'Infected'
              : 'Hunter'
            : p.isAlive
              ? 'Survived'
              : 'Tagged';
        return `- ${p.name} [${status}] • ${formatDistance(p.distanceMetersRun)}`;
      }),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
    } catch {
      // ignore
    }
    setCopiedSnapshot(true);
    setTimeout(() => setCopiedSnapshot(false), 2000);
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#0B0914] text-[#F4F1FF]">
      {/* Full-bleed Map */}
      <TacticalMap
        zone={state.zone}
        players={state.players}
        activePings={state.activePings}
        lastKnownPing={you?.team === 'hunter' ? compassTarget : null}
        extractionPoint={state.extractionPoint}
        extractionRadiusMeters={state.settings.extractionRadiusMeters}
        youId={state.youId}
        mapStyle={mapStyle}
        followCoords={followGps ? you?.coords ?? null : null}
        panTrigger={panTrigger}
        onUserDrag={() => setFollowGps(false)}
        simClickMove={gpsMode === 'manual' && state.phase !== 'ended'}
        onSimMove={(coords) => onSendLocation(coords)}
        className="h-full w-full hud-map-offset"
      />

      {/* Top Tactical HUD */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-[1000] p-3 sm:p-4">
        <div className="mx-auto max-w-5xl space-y-2">
          <div className="pointer-events-auto sh-cut flex flex-wrap items-center justify-between gap-2 border border-[#B39DFF]/25 bg-[#0B0914]/92 px-3.5 py-2.5 shadow-2xl backdrop-blur-xl">
            <div className="flex items-center gap-2">
              <span
                className={`sh-cut-sm inline-flex items-center gap-1.5 px-2.5 py-1 font-mono-num text-[11px] font-bold uppercase tracking-wider ${
                  state.activePings.length > 0
                    ? 'bg-[#B39DFF] text-[#0B0914]'
                    : state.phase === 'headstart'
                      ? 'bg-[#2A1670] text-[#E9E2FF] border border-[#B39DFF]/40'
                      : state.phase === 'active'
                        ? 'bg-[#7C4DFF] text-white'
                        : 'bg-[#1D1438] text-[#BDB3E6]'
                }`}
              >
                <Radio className="h-3 w-3" />
                {state.phase === 'headstart'
                  ? 'Head Start'
                  : state.activePings.length > 0
                    ? 'Ping Active'
                    : state.phase === 'active'
                      ? 'Hunt Active'
                      : 'Ended'}
              </span>

              <span className="sh-cut-sm hidden md:inline-flex items-center border border-[#B39DFF]/25 bg-[#140E26] px-2.5 py-1 font-mono-num text-[11px] font-bold text-[#E9E2FF]">
                {MODE_PRESETS[state.settings.mode].label}
              </span>

              {you && (
                <span
                  className={`sh-cut-sm hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 font-mono-num text-[11px] font-bold ${
                    you.team === 'hunter'
                      ? 'bg-white text-[#0B0914]'
                      : 'bg-[#1D1438] text-[#E9E2FF] border border-[#7C4DFF]'
                  }`}
                >
                  {you.team === 'hunter' ? (
                    <span
                      className="inline-block h-2.5 w-2.5 bg-[#4A26C9]"
                      style={{ clipPath: 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)' }}
                    />
                  ) : (
                    <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-white" />
                  )}
                  {you.team === 'hunter'
                    ? you.infectedAt
                      ? 'Infected'
                      : 'Hunter'
                    : you.extractedAt
                      ? 'Extracted'
                      : you.isAlive
                        ? 'Shadow'
                        : 'Tagged'}
                </span>
              )}
            </div>

            {/* Timers */}
            <div className="flex items-center gap-4 sm:gap-6">
              <div className="text-center">
                <div className="font-mono-num text-[10px] uppercase tracking-wider text-[#BDB3E6]">
                  {state.phase === 'headstart' ? 'Release' : 'Time Left'}
                </div>
                <div className="font-mono-num text-base sm:text-lg font-bold text-white flex items-center gap-1">
                  <Timer className="h-3.5 w-3.5 text-[#B39DFF]" />
                  {formatCountdown(primaryTimerTarget, now)}
                </div>
              </div>

              {state.phase === 'active' && (
                <>
                  <div className="text-center">
                    <div className="font-mono-num text-[10px] uppercase tracking-wider text-[#BDB3E6]">
                      Next Ping
                    </div>
                    <div className="font-mono-num text-sm sm:text-base font-bold text-[#E9E2FF]">
                      {formatCountdown(state.nextPingAt, now)}
                    </div>
                  </div>
                  <div className="hidden sm:block text-center">
                    <div className="font-mono-num text-[10px] uppercase tracking-wider text-[#BDB3E6]">
                      Zone ({state.zone.currentRadiusMeters}m)
                    </div>
                    <div className="font-mono-num text-sm sm:text-base font-bold text-[#B39DFF]">
                      {formatCountdown(state.nextShrinkAt, now)}
                    </div>
                  </div>
                </>
              )}

              <div className="text-center">
                <div className="font-mono-num text-[10px] uppercase tracking-wider text-[#BDB3E6]">
                  Shadows
                </div>
                <div className="font-mono-num text-sm sm:text-base font-bold text-white">
                  {aliveShadows.length}/{totalShadows.length}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowFeed((v) => !v)}
              className="sh-cut-sm inline-flex items-center gap-1.5 border border-[#B39DFF]/30 bg-[#140E26] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1D1438] cursor-pointer"
            >
              <ListOrdered className="h-3.5 w-3.5 text-[#B39DFF]" />
              <span className="hidden sm:inline">Intel</span>
            </button>
          </div>

          {youArePinged && (
            <div className="pointer-events-auto sh-cut-sm flex items-center justify-center gap-2 border border-white bg-[#7C4DFF] px-4 py-2 font-mono-num text-xs sm:text-sm font-bold text-white shadow-lg animate-pulse">
              <Radio className="h-4 w-4" />
              YOUR GPS LOCATION IS PINGED TO HUNTERS — KEEP MOVING!
            </div>
          )}

          {evacDistanceMeters !== null && (
            <div className="pointer-events-auto sh-cut-sm flex items-center justify-center gap-2 border border-white/40 bg-[#1D1438]/95 px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-lg">
              <Flag className="h-4 w-4 text-[#E9E2FF]" />
              Extraction Point is {evacDistanceMeters}m away — enter the{' '}
              {state.settings.extractionRadiusMeters}m evac ring to escape!
            </div>
          )}

          {outOfZone && state.phase === 'active' && (
            <div className="pointer-events-auto sh-cut-sm flex items-center justify-center gap-2 border border-[#B39DFF] bg-[#2A1670]/95 px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-lg">
              <AlertTriangle className="h-4 w-4 text-[#E9E2FF]" />
              Outside safe zone ({state.zone.currentRadiusMeters}m)! Return inside the violet ring
              {outOfZoneSecLeft !== null ? ` (${outOfZoneSecLeft}s left!)` : '.'}
            </div>
          )}

          {gpsError && (
            <div className="pointer-events-auto sh-cut-sm flex items-center justify-between border border-[#B39DFF]/35 bg-[#140E26]/95 px-4 py-2 text-xs text-[#E9E2FF]">
              <span>Live GPS unavailable: {gpsError}</span>
              <button
                type="button"
                onClick={() => setGpsMode('manual')}
                className="underline font-bold text-white cursor-pointer"
              >
                Use Manual Map Pin
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Intel / Roster Drawer */}
      {showFeed && (
        <div className="fixed right-3 top-24 z-[1000] w-80 max-w-[calc(100vw-1.5rem)] sh-cut border border-[#B39DFF]/30 bg-[#140E26]/95 p-4 shadow-2xl backdrop-blur-xl space-y-4">
          <div className="flex items-center justify-between border-b border-[#B39DFF]/18 pb-2">
            <span className="font-display text-sm font-bold text-white flex items-center gap-1.5">
              <Activity className="h-4 w-4 text-[#B39DFF]" />
              Tactical Intel &amp; Roster
            </span>
            <button
              type="button"
              onClick={() => setShowFeed(false)}
              className="text-[#BDB3E6] hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
            {state.players.map((p) => (
              <div
                key={p.id}
                className="sh-cut-sm flex items-center justify-between bg-[#0B0914] px-2.5 py-1.5 text-xs"
              >
                <span className="flex items-center gap-2 truncate">
                  {p.team === 'hunter' ? (
                    <span
                      className="inline-block h-2.5 w-2.5 shrink-0 bg-white"
                      style={{ clipPath: 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)' }}
                    />
                  ) : (
                    <span
                      className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
                        p.isAlive || p.extractedAt
                          ? 'bg-[#7C4DFF] border border-white'
                          : 'bg-[#3D3560]'
                      }`}
                    />
                  )}
                  <span className={!p.isAlive && !p.extractedAt ? 'line-through text-[#BDB3E6]/50' : 'text-white'}>
                    {p.name}
                    {p.id === state.youId ? ' (You)' : ''}
                  </span>
                </span>
                <span className="font-mono-num text-[10px] uppercase tracking-wider text-[#BDB3E6]">
                  {formatDistance(p.distanceMetersRun)} •{' '}
                  {p.team === 'hunter'
                    ? p.infectedAt
                      ? 'Infected'
                      : 'Hunter'
                    : p.extractedAt
                      ? 'Evac'
                      : p.isAlive
                        ? 'Alive'
                        : 'Tagged'}
                </span>
              </div>
            ))}
          </div>

          <div className="border-t border-[#B39DFF]/18 pt-2.5">
            <div className="font-mono-num text-[10px] font-bold uppercase tracking-[0.14em] text-[#BDB3E6] mb-2">
              Live Feed
            </div>
            <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
              {state.events.map((evt) => (
                <div
                  key={evt.id}
                  className="sh-cut-sm border border-[#B39DFF]/15 bg-[#0B0914] px-2.5 py-1.5 text-[11px] text-[#E9E2FF]"
                >
                  {evt.message}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Hunter Compass Widget (tap to pan map to pinged Shadow) */}
      {state.phase === 'active' && you?.team === 'hunter' && (
        <div className="pointer-events-none fixed left-3 bottom-[84px] z-[1000] max-w-[calc(100vw-6rem)]">
          <div
            className={`pointer-events-auto ${compassTarget ? 'cursor-pointer' : ''}`}
            onClick={() => {
              if (compassTarget) panToCoords(compassTarget.coords);
            }}
            title={compassTarget ? 'Tap to focus map on this ping' : undefined}
          >
            <HunterCompass from={you.coords} target={compassTarget} now={now} />
          </div>
        </div>
      )}

      {/* Bottom Action Bar */}
      {state.phase !== 'ended' && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[1000] p-3 sm:p-4">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 pointer-events-auto sh-cut border border-[#B39DFF]/25 bg-[#0B0914]/92 px-3.5 py-2.5 shadow-2xl backdrop-blur-xl">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setGpsMode((m) => (m === 'live' ? 'manual' : 'live'))}
                className={`sh-cut-sm inline-flex items-center gap-1.5 border px-2.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                  gpsMode === 'live'
                    ? 'border-[#7C4DFF] bg-[#1D1438] text-white'
                    : 'border-[#B39DFF]/35 bg-[#140E26] text-[#E9E2FF]'
                }`}
              >
                {gpsMode === 'live' ? (
                  <>
                    <LocateFixed className="h-3.5 w-3.5 text-[#B39DFF]" />
                    <span className="hidden sm:inline">Live GPS</span>
                  </>
                ) : (
                  <>
                    <MousePointerClick className="h-3.5 w-3.5 text-[#B39DFF]" />
                    <span>Manual Pin</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setFollowGps((v) => !v)}
                className={`sh-cut-sm inline-flex items-center gap-1.5 border px-2.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                  followGps
                    ? 'border-[#B39DFF] bg-[#7C4DFF] text-white'
                    : 'border-[#B39DFF]/25 bg-[#140E26] text-[#BDB3E6] hover:text-white'
                }`}
                title="Auto-center map on your GPS position"
              >
                <Navigation className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Follow</span>
              </button>

              <button
                type="button"
                onClick={() => panToCoords(state.zone.center)}
                className="sh-cut-sm inline-flex items-center gap-1.5 border border-[#B39DFF]/25 bg-[#140E26] px-2.5 py-2 text-xs font-semibold text-[#BDB3E6] hover:text-white cursor-pointer"
                title="Focus map on the Arena Zone center"
              >
                <span>Zone</span>
              </button>

              <button
                type="button"
                onClick={() => setSoundEnabled((v) => !v)}
                className="sh-cut-sm inline-flex items-center justify-center border border-[#B39DFF]/25 bg-[#140E26] p-2 text-[#BDB3E6] hover:text-white cursor-pointer"
                title={soundEnabled ? 'Mute sound cues' : 'Enable sound cues'}
              >
                {soundEnabled ? (
                  <Volume2 className="h-3.5 w-3.5 text-[#B39DFF]" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" />
                )}
              </button>

              {wakeLocked && (
                <span
                  className="hidden md:inline-flex items-center gap-1 font-mono-num text-[10px] uppercase tracking-wider text-[#BDB3E6] px-1.5"
                  title="Screen Wake Lock active"
                >
                  <Sun className="h-3 w-3 text-[#B39DFF]" />
                  Awake
                </span>
              )}

              <div className="sh-cut-sm inline-flex border border-[#B39DFF]/25 bg-[#140E26] p-0.5 text-[11px] font-semibold">
                {(['satellite', 'dark', 'street'] as MapStyle[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setMapStyle(s)}
                    className={`px-2 py-1 capitalize transition-colors cursor-pointer sh-cut-sm ${
                      mapStyle === s ? 'bg-[#7C4DFF] text-white' : 'text-[#BDB3E6] hover:text-white'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {isHost && state.phase === 'active' && (
                <button
                  type="button"
                  onClick={onForcePing}
                  className="sh-cut-sm inline-flex items-center gap-1.5 border border-[#B39DFF]/30 bg-[#140E26] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1D1438] cursor-pointer"
                >
                  <Radio className="h-3.5 w-3.5 text-[#B39DFF]" />
                  Ping Now
                </button>
              )}

              {isHost && (
                <button
                  type="button"
                  onClick={onResetLobby}
                  className="sh-cut-sm inline-flex items-center gap-1.5 border border-[#B39DFF]/20 bg-[#140E26] px-3 py-2 text-xs font-medium text-[#BDB3E6] hover:text-white cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Lobby
                </button>
              )}

              {you?.team === 'shadow' && you.isAlive && (
                <button
                  type="button"
                  onClick={() => setConfirmTag(true)}
                  className="sh-btn inline-flex items-center gap-2.5 rounded-full bg-white px-5 py-2 font-mono-num text-xs sm:text-sm font-bold tracking-[0.06em] text-[#0B0914] shadow-lg hover:bg-[#E9E2FF] cursor-pointer"
                >
                  <span className="h-2.5 w-2.5 rounded-full bg-[#7C4DFF]" />
                  {state.settings.mode === 'infection' ? 'I GOT INFECTED' : 'I GOT TAGGED'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tag Confirmation Modal */}
      {confirmTag && (
        <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="sh-cut-lg w-full max-w-sm border border-[#B39DFF]/35 bg-[#140E26] p-6 shadow-2xl space-y-4">
            <h3 className="font-display text-xl font-bold text-white">
              {state.settings.mode === 'infection' ? 'Confirm Infection' : 'Confirm Tag'}
            </h3>
            <p className="text-sm text-[#BDB3E6]">
              {state.settings.mode === 'infection'
                ? 'You will immediately turn into a Hunter and help track down the remaining Shadows.'
                : 'This logs your elimination across all players in the match.'}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmTag(false)}
                className="sh-cut-sm border border-[#B39DFF]/30 px-4 py-2 text-xs font-semibold text-[#BDB3E6] hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmTag(false);
                  onMarkTagged();
                }}
                className="sh-btn sh-cut-sm bg-white px-4 py-2 text-xs font-bold text-[#0B0914] hover:bg-[#E9E2FF] cursor-pointer"
              >
                {state.settings.mode === 'infection' ? 'Join Hunters' : 'Yes, I Got Tagged'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Match Snapshot Card (Post-Match Summary) */}
      {state.phase === 'ended' && (
        <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/80 p-4 backdrop-blur-md overflow-y-auto">
          <div className="sh-cut-lg w-full max-w-lg p-[1px] bg-gradient-to-br from-[#B39DFF] via-[#7C4DFF]/35 to-[#4A26C9] shadow-2xl">
            <div className="sh-cut-lg bg-[#140E26] p-6 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div
                    className={`sh-cut-sm flex h-12 w-12 shrink-0 items-center justify-center ${
                      state.winner === 'hunters'
                        ? 'bg-white text-[#0B0914]'
                        : 'bg-[#7C4DFF] text-white'
                    }`}
                  >
                    <Trophy className="h-6 w-6" />
                  </div>
                  <div>
                    <div className="font-mono-num text-[10px] font-bold uppercase tracking-[0.16em] text-[#B39DFF]">
                      MATCH SNAPSHOT • {MODE_PRESETS[state.settings.mode].label}
                    </div>
                    <h2 className="font-display text-2xl font-bold text-white">
                      {state.winner === 'hunters' ? 'Hunters Win!' : 'Shadows Win!'}
                    </h2>
                    <p className="text-xs text-[#BDB3E6] mt-0.5">{state.winReason}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={copyMatchSnapshot}
                  className="sh-cut-sm inline-flex items-center gap-1.5 border border-[#B39DFF]/30 bg-[#0B0914] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1D1438] cursor-pointer shrink-0"
                >
                  {copiedSnapshot ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#E9E2FF]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-[#B39DFF]" />
                      Share
                    </>
                  )}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-xs">
                <div className="sh-cut-sm border border-[#B39DFF]/20 bg-[#0B0914] p-3">
                  <div className="font-mono-num text-[10px] uppercase text-[#BDB3E6]">Duration</div>
                  <div className="mt-1 font-mono-num text-sm font-bold text-white">
                    {formatDurationMs(matchDurationElapsedMs)}
                  </div>
                </div>
                <div className="sh-cut-sm border border-[#B39DFF]/20 bg-[#0B0914] p-3">
                  <div className="font-mono-num text-[10px] uppercase text-[#BDB3E6]">Your Run</div>
                  <div className="mt-1 font-mono-num text-sm font-bold text-[#B39DFF]">
                    {formatDistance(you?.distanceMetersRun ?? 0)}
                  </div>
                </div>
                <div className="sh-cut-sm border border-[#B39DFF]/20 bg-[#0B0914] p-3">
                  <div className="font-mono-num text-[10px] uppercase text-[#BDB3E6]">Hunters</div>
                  <div className="mt-1 font-mono-num text-sm font-bold text-white">
                    {hunters.length}
                  </div>
                </div>
              </div>

              {/* Player Leaderboard */}
              <div className="sh-cut-sm border border-[#B39DFF]/18 bg-[#0B0914] p-3 space-y-2 max-h-48 overflow-y-auto">
                <div className="font-mono-num text-[10px] font-bold uppercase tracking-[0.14em] text-[#BDB3E6]">
                  Match Leaderboard
                </div>
                {leaderboardPlayers.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between text-xs border-b border-[#B39DFF]/10 pb-1.5 last:border-b-0 last:pb-0"
                  >
                    <div className="flex items-center gap-2 truncate">
                      {p.team === 'hunter' ? (
                        <span
                          className="inline-block h-2.5 w-2.5 shrink-0 bg-white"
                          style={{ clipPath: 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)' }}
                        />
                      ) : (
                        <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-[#7C4DFF] border border-white" />
                      )}
                      <span className="font-medium text-white truncate">
                        {p.name}
                        {p.id === state.youId ? ' (You)' : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 font-mono-num text-[11px]">
                      <span className="text-[#B39DFF]">{formatDistance(p.distanceMetersRun)}</span>
                      <span className="text-[#BDB3E6]">
                        {p.extractedAt
                          ? 'Extracted'
                          : p.team === 'hunter'
                            ? p.infectedAt
                              ? 'Infected'
                              : 'Hunter'
                            : p.isAlive
                              ? 'Survived'
                              : 'Tagged'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onLeave}
                  className="sh-cut-sm border border-[#B39DFF]/30 px-4 py-2.5 text-xs font-semibold text-[#BDB3E6] hover:text-white cursor-pointer"
                >
                  Leave Room
                </button>
                {isHost && (
                  <button
                    type="button"
                    onClick={onResetLobby}
                    className="sh-btn sh-cut-sm inline-flex items-center gap-2 bg-white px-5 py-2.5 text-xs font-bold text-[#0B0914] hover:bg-[#E9E2FF] cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Play Again
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
