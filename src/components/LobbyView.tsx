import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Crosshair,
  Flag,
  LocateFixed,
  MapPin,
  Play,
  QrCode,
  Search,
  Settings2,
  Shuffle,
  Skull,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  Coordinates,
  GameMode,
  MODE_PRESETS,
  MatchSettings,
  MatchViewState,
  Team,
} from '../../shared/types';
import { TacticalMap, MapStyle } from './TacticalMap';
import { ShadowHuntLogo } from './ShadowHuntLogo';
import { getInviteBaseUrl } from '../lib/socket';
import { prepareNativePermissions, supportsNativeBackgroundHunt } from '../lib/nativeHunt';
import { distanceMeters, formatDistance } from '../lib/format';

interface LobbyViewProps {
  state: MatchViewState;
  onSwitchTeam: (team: Team) => void;
  onAssignTeam: (playerId: string, team: Team) => void;
  onAutoSplit: (hunterCount?: number) => void;
  onToggleReady: () => void;
  onUpdateSettings: (patch: Partial<MatchSettings>) => void;
  onSendLocation: (coords: Coordinates) => void;
  onStartMatch: () => void;
  onLeave: () => void;
  error: string | null;
}

interface GeoResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
}

const MODE_ORDER: GameMode[] = ['classic', 'infection', 'blitz', 'extraction'];

function modeIcon(mode: GameMode) {
  switch (mode) {
    case 'classic':
      return Crosshair;
    case 'infection':
      return Skull;
    case 'blitz':
      return Zap;
    case 'extraction':
      return Flag;
  }
}

export const LobbyView: React.FC<LobbyViewProps> = ({
  state,
  onSwitchTeam,
  onAssignTeam,
  onAutoSplit,
  onToggleReady,
  onUpdateSettings,
  onSendLocation,
  onStartMatch,
  onLeave,
  error,
}) => {
  const [copied, setCopied] = useState(false);
  const [locating, setLocating] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'ready' | 'denied'>('idle');
  const [myGpsCoords, setMyGpsCoords] = useState<Coordinates | null>(null);

  const requestPlayerGps = () => {
    if (supportsNativeBackgroundHunt()) {
      prepareNativePermissions().catch(() => {});
    }
    if (!navigator.geolocation) {
      setGpsStatus('denied');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setGpsStatus('ready');
        setMyGpsCoords(coords);
        onSendLocation(coords);
      },
      () => setGpsStatus('denied'),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  useEffect(() => {
    // Warm up native permissions / browser GPS status in lobby before match starts
    if (supportsNativeBackgroundHunt()) {
      prepareNativePermissions().catch(() => {});
    }
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((res) => {
          if (res.state === 'granted') {
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
                setGpsStatus('ready');
                setMyGpsCoords(coords);
                onSendLocation(coords);
              },
              () => {},
              { enableHighAccuracy: true, timeout: 6000 },
            );
          }
        })
        .catch(() => {});
    }
  }, []);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<GeoResult[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [mapStyle, setMapStyle] = useState<MapStyle>('satellite');

  const inviteUrl = `${getInviteBaseUrl()}/?code=${state.code}`;

  useEffect(() => {
    if (!showQr) return;
    QRCode.toDataURL(inviteUrl, {
      width: 260,
      margin: 2,
      color: { dark: '#0B0914', light: '#FFFFFF' },
    })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(null));
  }, [showQr, inviteUrl]);

  const you = state.players.find((p) => p.id === state.youId);
  const isHost = Boolean(you?.isHost);
  const hunters = state.players.filter((p) => p.team === 'hunter');
  const shadows = state.players.filter((p) => p.team === 'shadow');
  const hunterSlotsFull =
    state.settings.maxHunters > 0 && hunters.length >= state.settings.maxHunters;
  const distFromArena = myGpsCoords ? distanceMeters(myGpsCoords, state.zone.center) : 0;

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
    } catch {
      // ignore
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const useMyLocation = () => {
    if (!navigator.geolocation || !isHost) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onUpdateSettings({
          center: { lat: pos.coords.latitude, lng: pos.coords.longitude },
          locationLabel: 'My Current GPS',
        });
        setLocating(false);
      },
      () => setLocating(false),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  const handleSearchLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q || !isHost) return;
    setSearching(true);
    setSearchError(null);
    try {
      // Photon handles campus/landmark names well; fall back to Nominatim if empty
      const photonResp = await fetch(
        `https://photon.komoot.io/api/?limit=5&q=${encodeURIComponent(q)}`,
      );
      if (photonResp.ok) {
        const photonData = (await photonResp.json()) as {
          features?: Array<{
            geometry: { coordinates: [number, number] };
            properties: { name?: string; city?: string; state?: string; country?: string };
          }>;
        };
        const mapped: GeoResult[] = (photonData.features ?? []).map((f, idx) => {
          const parts = [
            f.properties.name,
            f.properties.city,
            f.properties.state,
            f.properties.country,
          ].filter(Boolean);
          return {
            place_id: idx + 1,
            display_name: parts.join(', ') || q,
            lat: String(f.geometry.coordinates[1]),
            lon: String(f.geometry.coordinates[0]),
          };
        });
        if (mapped.length > 0) {
          setSearchResults(mapped);
          return;
        }
      }

      const resp = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`,
      );
      if (!resp.ok) throw new Error('Search unavailable');
      const data = (await resp.json()) as GeoResult[];
      setSearchResults(data);
      if (data.length === 0) {
        setSearchError('No places found. Try a broader city, park, or address.');
      }
    } catch {
      setSearchError('Location search failed. You can still click the map directly.');
    } finally {
      setSearching(false);
    }
  };

  const selectGeoResult = (item: GeoResult) => {
    const lat = Number(item.lat);
    const lng = Number(item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const shortLabel = item.display_name.split(',').slice(0, 2).join(', ');
    onUpdateSettings({
      center: { lat, lng },
      locationLabel: shortLabel,
    });
    setSearchResults([]);
    setSearchQuery(shortLabel);
  };

  const selectMode = (mode: GameMode) => {
    if (!isHost) return;
    onUpdateSettings({ ...MODE_PRESETS[mode].patch });
  };

  return (
    <div className="min-h-screen bg-[#0B0914] text-[#F4F1FF]">
      {/* Top Bar */}
      <header className="border-b border-[#B39DFF]/18 bg-[#0B0914]/92 backdrop-blur-md sticky top-0 z-20">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <ShadowHuntLogo size={30} />
            <span className="font-display text-lg font-bold tracking-[-0.02em] text-white">
              ShadowHunt
            </span>
            <div className="sh-cut-sm flex items-center gap-2 border border-[#B39DFF]/25 bg-[#140E26] px-3 py-1">
              <span className="font-mono-num text-[10px] uppercase tracking-[0.14em] text-[#BDB3E6]">
                Room
              </span>
              <span className="font-mono-num text-sm font-bold tracking-[0.18em] text-white">
                {state.code}
              </span>
              <button
                type="button"
                onClick={copyInvite}
                className="ml-1 text-[#BDB3E6] hover:text-white transition-colors cursor-pointer"
                title="Copy invite link"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[#E9E2FF]" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setShowQr(true)}
                className="text-[#BDB3E6] hover:text-white transition-colors cursor-pointer"
                title="Show QR code for friends"
              >
                <QrCode className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={requestPlayerGps}
              className={`sh-cut-sm inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                gpsStatus === 'ready'
                  ? 'border-white/40 bg-[#1D1438] text-white'
                  : gpsStatus === 'denied'
                    ? 'border-[#B39DFF]/40 bg-[#2A1670] text-[#E9E2FF]'
                    : 'border-[#B39DFF]/30 bg-[#140E26] text-[#E9E2FF] hover:bg-[#1D1438]'
              }`}
              title="Grant GPS & notification permissions before the match starts"
            >
              <LocateFixed className="h-3.5 w-3.5 text-[#B39DFF]" />
              {gpsStatus === 'ready'
                ? 'GPS Ready ✓'
                : gpsStatus === 'denied'
                  ? 'Allow GPS'
                  : 'Enable GPS'}
            </button>
            <button
              type="button"
              onClick={onLeave}
              className="sh-cut-sm border border-[#B39DFF]/25 px-3 py-1.5 text-xs font-medium text-[#BDB3E6] hover:text-white hover:border-[#B39DFF]/50 cursor-pointer"
            >
              Leave
            </button>
            {isHost && (
              <button
                type="button"
                onClick={onStartMatch}
                disabled={hunters.length === 0 || shadows.length === 0}
                className="sh-btn sh-cut inline-flex items-center gap-2 bg-white px-4 py-2 text-xs sm:text-sm font-bold text-[#0B0914] hover:bg-[#E9E2FF] disabled:opacity-40 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Start Match
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {error && (
          <div className="sh-cut-sm mb-4 border border-white/30 bg-[#2A1670] px-4 py-3 text-sm text-white">
            {error}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Column */}
          <div className="lg:col-span-5 space-y-5">
            {/* Game Mode Selector */}
            <div className="sh-cut border border-[#B39DFF]/18 bg-[#140E26] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-white">Game Mode</h2>
                <span className="font-mono-num text-[11px] font-bold uppercase tracking-[0.14em] text-[#B39DFF]">
                  {MODE_PRESETS[state.settings.mode].label}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {MODE_ORDER.map((m) => {
                  const meta = MODE_PRESETS[m];
                  const Icon = modeIcon(m);
                  const active = state.settings.mode === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      disabled={!isHost}
                      onClick={() => selectMode(m)}
                      className={`sh-cut-sm border p-3 text-left transition-all ${
                        isHost ? 'cursor-pointer' : 'cursor-default opacity-80'
                      } ${
                        active
                          ? 'border-[#B39DFF] bg-[#7C4DFF] text-white'
                          : 'border-[#B39DFF]/18 bg-[#0B0914] text-[#F4F1FF] hover:border-[#7C4DFF]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Icon className="h-4 w-4 text-white" />
                        <span className="text-xs font-bold">{meta.label}</span>
                      </div>
                      <div
                        className={`mt-1 text-[11px] leading-snug ${
                          active ? 'text-[#E9E2FF]' : 'text-[#BDB3E6]'
                        }`}
                      >
                        {meta.tagline}
                      </div>
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-[#BDB3E6] leading-relaxed">
                {MODE_PRESETS[state.settings.mode].description}
              </p>
            </div>

            {/* Teams & Custom Hunter Count */}
            <div className="sh-cut border border-[#B39DFF]/18 bg-[#140E26] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                  <Users className="h-4 w-4 text-[#B39DFF]" />
                  Players &amp; Factions
                </h2>
                <div className="flex items-center gap-2">
                  {isHost && state.players.length >= 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        onAutoSplit(
                          state.settings.maxHunters > 0 ? state.settings.maxHunters : undefined,
                        )
                      }
                      className="sh-cut-sm inline-flex items-center gap-1 border border-[#B39DFF]/25 bg-[#1D1438] px-2.5 py-1 text-[11px] font-semibold text-[#E9E2FF] hover:bg-[#2A1670] cursor-pointer"
                    >
                      <Shuffle className="h-3 w-3" />
                      Auto-Split
                    </button>
                  )}
                  {you && (
                    <button
                      type="button"
                      onClick={onToggleReady}
                      className={`sh-cut-sm px-2.5 py-1 text-[11px] font-bold font-mono-num border transition-all cursor-pointer ${
                        you.isReady
                          ? 'border-white bg-white text-[#0B0914]'
                          : 'border-[#B39DFF]/25 bg-[#0B0914] text-[#BDB3E6] hover:text-white'
                      }`}
                    >
                      {you.isReady ? 'READY ✓' : 'READY?'}
                    </button>
                  )}
                </div>
              </div>

              {/* Custom Hunter Count Setting */}
              <div className="sh-cut-sm flex items-center justify-between gap-3 border border-[#B39DFF]/18 bg-[#0B0914] px-3 py-2.5 text-xs">
                <div>
                  <div className="font-semibold text-white">Custom Hunter Count</div>
                  <div className="text-[11px] text-[#BDB3E6]">
                    {state.settings.maxHunters === 0
                      ? 'Unlimited Hunters allowed'
                      : `Capped at ${state.settings.maxHunters} Hunter${state.settings.maxHunters === 1 ? '' : 's'}`}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!isHost}
                    onClick={() => onUpdateSettings({ maxHunters: 0 })}
                    className={`sh-cut-sm px-2.5 py-1 text-[11px] font-bold border cursor-pointer disabled:opacity-50 ${
                      state.settings.maxHunters === 0
                        ? 'border-[#B39DFF] bg-[#7C4DFF] text-white'
                        : 'border-[#B39DFF]/25 text-[#BDB3E6]'
                    }`}
                  >
                    Any
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    disabled={!isHost}
                    value={state.settings.maxHunters === 0 ? '' : state.settings.maxHunters}
                    placeholder="#"
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      onUpdateSettings({
                        maxHunters: Number.isFinite(val) && val > 0 ? val : 1,
                      });
                    }}
                    className="w-14 sh-cut-sm border border-[#B39DFF]/25 bg-[#140E26] px-2 py-1 text-center font-mono-num text-xs text-white disabled:opacity-50"
                  />
                </div>
              </div>

              {/* Faction Cards: White Hunters vs Violet Shadows */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={hunterSlotsFull && you?.team !== 'hunter'}
                  onClick={() => onSwitchTeam('hunter')}
                  className={`sh-cut p-3.5 text-left transition-all cursor-pointer disabled:opacity-45 border ${
                    you?.team === 'hunter'
                      ? 'bg-white text-[#0B0914] border-white'
                      : 'bg-[#0B0914] text-white border-[#B39DFF]/20 hover:border-white/50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`inline-block h-3.5 w-3.5 ${
                        you?.team === 'hunter' ? 'bg-[#4A26C9]' : 'bg-white'
                      }`}
                      style={{ clipPath: 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)' }}
                    />
                    <span
                      className={`font-mono-num text-xs font-bold ${
                        you?.team === 'hunter' ? 'text-[#4A26C9]' : 'text-[#BDB3E6]'
                      }`}
                    >
                      {hunters.length}
                      {state.settings.maxHunters > 0 ? `/${state.settings.maxHunters}` : ''}
                    </span>
                  </div>
                  <div className="mt-2 font-display text-sm font-bold">Hunters</div>
                  <div
                    className={`text-[11px] ${
                      you?.team === 'hunter' ? 'text-[#3D3560]' : 'text-[#BDB3E6]'
                    }`}
                  >
                    Track pings &amp; tag
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onSwitchTeam('shadow')}
                  className={`sh-cut p-3.5 text-left transition-all cursor-pointer border ${
                    you?.team === 'shadow'
                      ? 'border-[#B39DFF] text-white'
                      : 'bg-[#0B0914] text-white border-[#B39DFF]/20 hover:border-[#7C4DFF]'
                  }`}
                  style={
                    you?.team === 'shadow'
                      ? { background: 'linear-gradient(150deg, #7C4DFF, #5B2EE6 60%, #2A1670)' }
                      : undefined
                  }
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-white" />
                    <span className="font-mono-num text-xs font-bold text-[#E9E2FF]">
                      {shadows.length}
                    </span>
                  </div>
                  <div className="mt-2 font-display text-sm font-bold">Shadows</div>
                  <div className="text-[11px] text-[#E9E2FF]/90">Hide &amp; outlast</div>
                </button>
              </div>

              {/* Roster Lists */}
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="space-y-1.5">
                  <div className="font-mono-num text-[10px] font-bold uppercase tracking-[0.14em] text-white">
                    Hunters ({hunters.length})
                  </div>
                  {hunters.length === 0 ? (
                    <div className="sh-cut-sm border border-dashed border-[#B39DFF]/20 p-2.5 text-xs text-[#BDB3E6]/60">
                      Waiting for Hunters...
                    </div>
                  ) : (
                    hunters.map((p) => (
                      <div
                        key={p.id}
                        className="sh-cut-sm flex items-center justify-between gap-1 border border-[#B39DFF]/18 bg-[#0B0914] px-2.5 py-1.5 text-xs"
                      >
                        <span className="truncate font-medium text-white">
                          {p.name}
                          {p.id === state.youId ? ' (You)' : ''}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="font-mono-num text-[10px] text-[#BDB3E6]">
                            {p.isHost ? 'HOST' : p.isReady ? '✓' : '...'}
                          </span>
                          {isHost && (
                            <button
                              type="button"
                              onClick={() => onAssignTeam(p.id, 'shadow')}
                              title="Move to Shadows"
                              className="text-[#BDB3E6] hover:text-white cursor-pointer"
                            >
                              <ArrowLeftRight className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="font-mono-num text-[10px] font-bold uppercase tracking-[0.14em] text-[#B39DFF]">
                    Shadows ({shadows.length})
                  </div>
                  {shadows.length === 0 ? (
                    <div className="sh-cut-sm border border-dashed border-[#B39DFF]/20 p-2.5 text-xs text-[#BDB3E6]/60">
                      Share code {state.code}
                    </div>
                  ) : (
                    shadows.map((p) => (
                      <div
                        key={p.id}
                        className="sh-cut-sm flex items-center justify-between gap-1 border border-[#B39DFF]/18 bg-[#0B0914] px-2.5 py-1.5 text-xs"
                      >
                        <span className="truncate font-medium text-white">
                          {p.name}
                          {p.id === state.youId ? ' (You)' : ''}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="font-mono-num text-[10px] text-[#BDB3E6]">
                            {p.isHost ? 'HOST' : p.isReady ? '✓' : '...'}
                          </span>
                          {isHost && (
                            <button
                              type="button"
                              onClick={() => onAssignTeam(p.id, 'hunter')}
                              title="Move to Hunters"
                              className="text-[#BDB3E6] hover:text-white cursor-pointer"
                            >
                              <ArrowLeftRight className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Custom Timers & Zone Rules */}
            <div className="sh-cut border border-[#B39DFF]/18 bg-[#140E26] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                  <Settings2 className="h-4 w-4 text-[#B39DFF]" />
                  Custom Timers &amp; Zone Rules
                </h2>
                {!isHost && <span className="text-[11px] text-[#BDB3E6]">Host controls</span>}
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-[#BDB3E6]">Hunt Duration (min)</span>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    disabled={!isHost}
                    value={Math.round(state.settings.durationSec / 60)}
                    onChange={(e) =>
                      onUpdateSettings({
                        durationSec: Math.max(1, Number(e.target.value) || 1) * 60,
                      })
                    }
                    className="w-full sh-cut-sm border border-[#B39DFF]/25 bg-[#0B0914] px-2.5 py-2 font-mono-num text-white disabled:opacity-60"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[#BDB3E6]">Head Start (sec)</span>
                  <input
                    type="number"
                    min={0}
                    max={1800}
                    step={5}
                    disabled={!isHost}
                    value={state.settings.headstartSec}
                    onChange={(e) =>
                      onUpdateSettings({
                        headstartSec: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full sh-cut-sm border border-[#B39DFF]/25 bg-[#0B0914] px-2.5 py-2 font-mono-num text-white disabled:opacity-60"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[#BDB3E6]">Ping Interval (sec)</span>
                  <input
                    type="number"
                    min={10}
                    max={1800}
                    step={5}
                    disabled={!isHost}
                    value={state.settings.pingIntervalSec}
                    onChange={(e) =>
                      onUpdateSettings({
                        pingIntervalSec: Math.max(10, Number(e.target.value) || 10),
                      })
                    }
                    className="w-full sh-cut-sm border border-[#B39DFF]/25 bg-[#0B0914] px-2.5 py-2 font-mono-num text-white disabled:opacity-60"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[#BDB3E6]">Ping Visible (sec)</span>
                  <input
                    type="number"
                    min={3}
                    max={120}
                    disabled={!isHost}
                    value={state.settings.pingDurationSec}
                    onChange={(e) =>
                      onUpdateSettings({
                        pingDurationSec: Math.max(3, Number(e.target.value) || 3),
                      })
                    }
                    className="w-full sh-cut-sm border border-[#B39DFF]/25 bg-[#0B0914] px-2.5 py-2 font-mono-num text-white disabled:opacity-60"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[#BDB3E6]">Shadows Per Ping (0 = All)</span>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    disabled={!isHost}
                    value={state.settings.pingsPerWave}
                    onChange={(e) =>
                      onUpdateSettings({
                        pingsPerWave: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full sh-cut-sm border border-[#B39DFF]/25 bg-[#0B0914] px-2.5 py-2 font-mono-num text-white disabled:opacity-60"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[#BDB3E6]">Zone Shrink Every (sec)</span>
                  <input
                    type="number"
                    min={15}
                    max={3600}
                    step={15}
                    disabled={!isHost}
                    value={state.settings.shrinkIntervalSec}
                    onChange={(e) =>
                      onUpdateSettings({
                        shrinkIntervalSec: Math.max(15, Number(e.target.value) || 15),
                      })
                    }
                    className="w-full sh-cut-sm border border-[#B39DFF]/25 bg-[#0B0914] px-2.5 py-2 font-mono-num text-white disabled:opacity-60"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[#BDB3E6]">Zone Keep % Per Shrink</span>
                  <input
                    type="number"
                    min={40}
                    max={95}
                    step={5}
                    disabled={!isHost}
                    value={Math.round(state.settings.shrinkFactor * 100)}
                    onChange={(e) =>
                      onUpdateSettings({
                        shrinkFactor: Math.min(95, Math.max(40, Number(e.target.value) || 70)) / 100,
                      })
                    }
                    className="w-full sh-cut-sm border border-[#B39DFF]/25 bg-[#0B0914] px-2.5 py-2 font-mono-num text-white disabled:opacity-60"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[#BDB3E6]">Out-of-Zone Limit (sec, 0=Off)</span>
                  <input
                    type="number"
                    min={0}
                    max={300}
                    step={5}
                    disabled={!isHost}
                    value={state.settings.outOfZoneLimitSec}
                    onChange={(e) =>
                      onUpdateSettings({
                        outOfZoneLimitSec: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full sh-cut-sm border border-[#B39DFF]/25 bg-[#0B0914] px-2.5 py-2 font-mono-num text-white disabled:opacity-60"
                  />
                </label>
              </div>

              {state.settings.mode === 'extraction' && (
                <label className="block space-y-1 text-xs">
                  <span className="text-[#E9E2FF] font-medium">
                    Extraction Point Evac Radius (meters)
                  </span>
                  <input
                    type="number"
                    min={15}
                    max={250}
                    step={5}
                    disabled={!isHost}
                    value={state.settings.extractionRadiusMeters}
                    onChange={(e) =>
                      onUpdateSettings({
                        extractionRadiusMeters: Math.max(15, Number(e.target.value) || 35),
                      })
                    }
                    className="w-full sh-cut-sm border border-[#B39DFF]/40 bg-[#0B0914] px-2.5 py-2 font-mono-num text-white disabled:opacity-60"
                  />
                </label>
              )}

              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#BDB3E6]">Initial Arena Radius (meters)</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={50}
                      max={10000}
                      step={50}
                      disabled={!isHost}
                      value={state.settings.initialRadiusMeters}
                      onChange={(e) =>
                        onUpdateSettings({
                          initialRadiusMeters: Math.max(50, Number(e.target.value) || 100),
                        })
                      }
                      className="w-20 sh-cut-sm border border-[#B39DFF]/25 bg-[#0B0914] px-2 py-1 text-right font-mono-num text-xs font-bold text-[#E9E2FF] disabled:opacity-60"
                    />
                    <span className="text-[#BDB3E6]">m</span>
                  </div>
                </div>
                <input
                  type="range"
                  min={100}
                  max={5000}
                  step={50}
                  disabled={!isHost}
                  value={Math.min(5000, state.settings.initialRadiusMeters)}
                  onChange={(e) =>
                    onUpdateSettings({ initialRadiusMeters: Number(e.target.value) })
                  }
                  className="w-full accent-[#7C4DFF] disabled:opacity-50"
                />
              </div>

              <label className="sh-cut-sm flex items-center justify-between border border-[#B39DFF]/18 bg-[#0B0914] px-3 py-2.5 text-xs cursor-pointer">
                <div>
                  <div className="font-medium text-white">Dynamic Shrinking Center</div>
                  <div className="text-[11px] text-[#BDB3E6]">
                    Shift safe-zone center unpredictably on each shrink
                  </div>
                </div>
                <input
                  type="checkbox"
                  disabled={!isHost}
                  checked={state.settings.driftZoneCenter}
                  onChange={(e) => onUpdateSettings({ driftZoneCenter: e.target.checked })}
                  className="h-4 w-4 accent-[#7C4DFF]"
                />
              </label>
            </div>
          </div>

          {/* Right Column: Location Search & Map */}
          <div className="lg:col-span-7 flex flex-col sh-cut-lg border border-[#B39DFF]/20 bg-[#140E26] overflow-hidden min-h-[500px] lg:min-h-[760px]">
            <div className="border-b border-[#B39DFF]/18 bg-[#140E26] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-white flex items-center gap-1.5">
                    <MapPin className="h-4 w-4 text-[#B39DFF]" />
                    Arena Location:{' '}
                    <span className="text-[#E9E2FF]">
                      {state.settings.locationLabel || 'Custom Arena'}
                    </span>
                  </div>
                  <div className="text-xs text-[#BDB3E6] font-mono-num mt-0.5">
                    {state.zone.center.lat.toFixed(5)}, {state.zone.center.lng.toFixed(5)} •{' '}
                    {state.zone.currentRadiusMeters}m radius (next: {state.zone.nextRadiusMeters}m)
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="sh-cut-sm inline-flex border border-[#B39DFF]/25 bg-[#0B0914] p-0.5 text-[11px] font-semibold">
                    {(['satellite', 'dark', 'street'] as MapStyle[]).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setMapStyle(s)}
                        className={`px-2.5 py-1 capitalize transition-colors cursor-pointer sh-cut-sm ${
                          mapStyle === s ? 'bg-[#7C4DFF] text-white' : 'text-[#BDB3E6] hover:text-white'
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                  {isHost && (
                    <button
                      type="button"
                      onClick={useMyLocation}
                      disabled={locating}
                      className="sh-cut-sm inline-flex items-center gap-1.5 border border-[#B39DFF]/35 bg-[#1D1438] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2A1670] cursor-pointer"
                    >
                      <LocateFixed className="h-3.5 w-3.5 text-[#B39DFF]" />
                      {locating ? 'Locating...' : 'Center on My GPS'}
                    </button>
                  )}
                </div>
              </div>

              {isHost && (
                <div className="relative">
                  <form onSubmit={handleSearchLocation} className="flex gap-2">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#BDB3E6]" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search any city, park, campus, or neighborhood..."
                        className="w-full sh-cut-sm border border-[#B39DFF]/25 bg-[#0B0914] pl-9 pr-3 py-2 text-xs text-white placeholder:text-[#BDB3E6]/50 focus:border-[#7C4DFF] focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={searching}
                      className="sh-cut-sm bg-[#7C4DFF] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#8C62FF] disabled:opacity-50 cursor-pointer"
                    >
                      {searching ? 'Searching...' : 'Find'}
                    </button>
                  </form>

                  {searchError && (
                    <div className="mt-1.5 text-[11px] text-[#E9E2FF]">{searchError}</div>
                  )}

                  {searchResults.length > 0 && (
                    <div className="absolute left-0 right-0 top-full z-[1100] mt-1.5 sh-cut-sm border border-[#B39DFF]/35 bg-[#0B0914] shadow-2xl divide-y divide-[#B39DFF]/15 max-h-56 overflow-y-auto">
                      {searchResults.map((item) => (
                        <button
                          key={item.place_id}
                          type="button"
                          onClick={() => selectGeoResult(item)}
                          className="w-full px-3.5 py-2.5 text-left text-xs text-[#F4F1FF] hover:bg-[#1D1438] transition-colors cursor-pointer"
                        >
                          {item.display_name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {isHost && myGpsCoords && distFromArena > 1500 && (
                <div className="sh-cut-sm flex flex-wrap items-center justify-between gap-2 border border-[#7C4DFF] bg-[#1D1438] px-3 py-2 text-xs">
                  <span className="text-[#E9E2FF]">
                    Your GPS is <strong className="text-white">{formatDistance(distFromArena)}</strong> from{' '}
                    {state.settings.locationLabel || 'this arena'}.
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSettings({ center: myGpsCoords, locationLabel: 'My Current GPS' })
                    }
                    className="sh-cut-sm bg-white px-2.5 py-1 text-[11px] font-bold text-[#0B0914] hover:bg-[#E9E2FF] cursor-pointer"
                  >
                    Move Arena Here
                  </button>
                </div>
              )}
            </div>

            <div className="relative flex-1 min-h-[420px]">
              <TacticalMap
                zone={state.zone}
                players={state.players}
                activePings={[]}
                youId={state.youId}
                mapStyle={mapStyle}
                interactiveCenterPick={isHost}
                onPickCenter={(coords: Coordinates) =>
                  onUpdateSettings({ center: coords, locationLabel: 'Pinned on Map' })
                }
              />
            </div>
          </div>
        </div>
      </main>

      {/* QR Code Join Modal */}
      {showQr && (
        <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="sh-cut-lg w-full max-w-sm border border-[#B39DFF]/35 bg-[#140E26] p-6 shadow-2xl space-y-4 text-center">
            <div className="flex items-center justify-between">
              <div className="text-left">
                <h3 className="font-display text-lg font-bold text-white">Scan to Join</h3>
                <p className="text-xs text-[#BDB3E6]">Point any phone camera at this code</p>
              </div>
              <button
                type="button"
                onClick={() => setShowQr(false)}
                className="text-[#BDB3E6] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mx-auto inline-block bg-white p-3 sh-cut">
              {qrDataUrl ? (
                <img src={qrDataUrl} alt={`Join room ${state.code}`} className="h-52 w-52" />
              ) : (
                <div className="h-52 w-52 flex items-center justify-center text-xs text-[#0B0914]">
                  Generating QR...
                </div>
              )}
            </div>

            <div className="sh-cut-sm border border-[#B39DFF]/20 bg-[#0B0914] px-4 py-2.5">
              <div className="font-mono-num text-[10px] uppercase tracking-[0.16em] text-[#BDB3E6]">
                Room Code
              </div>
              <div className="font-mono-num text-2xl font-bold tracking-[0.25em] text-white">
                {state.code}
              </div>
            </div>

            <button
              type="button"
              onClick={copyInvite}
              className="sh-btn sh-cut-sm w-full bg-white py-2.5 text-xs font-bold text-[#0B0914] hover:bg-[#E9E2FF] cursor-pointer"
            >
              {copied ? 'Link Copied ✓' : 'Copy Invite Link'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
