import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Crosshair,
  Download,
  ExternalLink,
  Flag,
  MapPin,
  Server,
  Shield,
  Skull,
  Timer,
  Users,
  Zap,
} from 'lucide-react';
import { ShadowHuntLogo } from './ShadowHuntLogo';
import {
  getConfiguredServerUrl,
  isNativeApp,
  setConfiguredServerUrl,
} from '../lib/socket';

interface LandingPageProps {
  initialCode?: string;
  onCreateMatch: (name: string) => void;
  onJoinMatch: (code: string, name: string) => void;
  error: string | null;
  busy: boolean;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  initialCode = '',
  onCreateMatch,
  onJoinMatch,
  error,
  busy,
}) => {
  const [name, setName] = useState(() => localStorage.getItem('shadowhunt_callsign') || '');
  const [joinCode, setJoinCode] = useState(initialCode.toUpperCase());
  const [mode, setMode] = useState<'create' | 'join'>(initialCode ? 'join' : 'create');
  const [serverUrl, setServerUrl] = useState(() => getConfiguredServerUrl());
  const showServerConfig = isNativeApp();

  useEffect(() => {
    if (initialCode) {
      setJoinCode(initialCode.toUpperCase());
      setMode('join');
    }
  }, [initialCode]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isNativeApp()) {
      setConfiguredServerUrl(serverUrl);
    }
    const cleanName = name.trim() || 'Agent';
    localStorage.setItem('shadowhunt_callsign', cleanName);
    if (mode === 'create') {
      onCreateMatch(cleanName);
    } else {
      onJoinMatch(joinCode.trim().toUpperCase(), cleanName);
    }
  };

  return (
    <div
      className="min-h-screen text-[#F4F1FF] relative overflow-hidden"
      style={{
        background:
          'linear-gradient(180deg, rgba(11,9,20,0) 60%, #0B0914 100%), radial-gradient(58% 65% at 80% 15%, rgba(124,77,255,0.42), transparent 70%), radial-gradient(48% 52% at 10% 70%, rgba(74,38,201,0.34), transparent 70%), linear-gradient(180deg, #160E33 0%, #0B0914 100%)',
      }}
    >
      {/* Navbar */}
      <header className="sticky top-0 z-30 border-b border-[#B39DFF]/15 bg-[#0B0914]/90 backdrop-blur-md">
        <div className="mx-auto flex h-[68px] max-w-[1160px] items-center justify-between px-5">
          <a href="#" className="flex items-center gap-2.5 font-display text-lg font-bold tracking-[-0.02em] text-white">
            <ShadowHuntLogo size={32} />
            <span>ShadowHunt</span>
          </a>

          <div className="flex items-center gap-6 text-sm font-medium text-[#BDB3E6]">
            <a href="#factions" className="hidden sm:inline hover:text-white transition-colors">
              Factions
            </a>
            <a href="#modes" className="hover:text-white transition-colors">
              Modes
            </a>
            <a href="#rules" className="hover:text-white transition-colors">
              Rules
            </a>
          </div>
        </div>
      </header>

      {/* Hero */}
      <main className="mx-auto max-w-[1160px] px-5 pt-14 pb-24 lg:pt-20">
        <div className="grid items-center gap-12 lg:grid-cols-12">
          {/* Left Copy */}
          <div className="lg:col-span-7 space-y-7">
            <div className="inline-flex items-center gap-2.5 sh-cut-sm border border-[#B39DFF]/25 bg-[#1D1438] px-3.5 py-1.5 font-mono-num text-[11px] font-bold uppercase tracking-[0.14em] text-[#E9E2FF]">
              <span className="h-2 w-2 rounded-full bg-[#7C4DFF]" />
              IRL GPS MANHUNT • NO DOWNLOAD
            </div>

            <h1 className="font-display text-5xl font-bold tracking-[-0.05em] text-white sm:text-7xl leading-[0.95]">
              Your city is <em className="not-italic text-[#B39DFF]">the map.</em>
            </h1>

            <p className="max-w-lg text-base sm:text-lg text-[#BDB3E6] leading-relaxed">
              Hunters chase Shadows through real streets. Search any park or neighborhood, customize
              your Hunter count and timers, and play directly in your phone&apos;s browser.
            </p>

            {/* Telemetry strip */}
            <div className="grid grid-cols-3 gap-3 max-w-md pt-1">
              <div className="sh-cut border border-[#B39DFF]/18 bg-[#140E26] p-3.5">
                <div className="font-mono-num text-lg font-bold text-white">4 MODES</div>
                <div className="text-xs text-[#BDB3E6]">Classic, Infection, Blitz, Evac</div>
              </div>
              <div className="sh-cut border border-[#B39DFF]/18 bg-[#140E26] p-3.5">
                <div className="font-mono-num text-lg font-bold text-[#B39DFF]">ANYWHERE</div>
                <div className="text-xs text-[#BDB3E6]">Search &amp; pin any zone</div>
              </div>
              <div className="sh-cut border border-[#B39DFF]/18 bg-[#140E26] p-3.5">
                <div className="font-mono-num text-lg font-bold text-white">CUSTOM</div>
                <div className="text-xs text-[#BDB3E6]">Hunters, pings &amp; shrinks</div>
              </div>
            </div>

            {!isNativeApp() && (
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <a
                  href="/download"
                  className="sh-btn sh-cut inline-flex items-center gap-2.5 border border-[#B39DFF]/40 bg-[#1D1438] px-4 py-3 text-xs sm:text-sm font-bold text-white hover:bg-[#2A1670]"
                >
                  <Download className="h-4 w-4 text-[#B39DFF]" />
                  <span>Download Android App (.apk)</span>
                </a>
                <span className="text-xs text-[#BDB3E6]">
                  Includes lock-screen ping timer &amp; background GPS
                </span>
              </div>
            )}
          </div>

          {/* Right Chamfered Deploy Card */}
          <div className="lg:col-span-5">
            <div className="drop-shadow-[0_30px_50px_rgba(42,22,112,0.72)]">
              <div className="sh-cut-lg p-[1px] bg-gradient-to-br from-[#B39DFF] via-[#7C4DFF]/30 to-[#4A26C9]">
                <div className="sh-cut-lg bg-[#140E26] p-6 sm:p-7">
                  <div className="mb-5 flex items-center justify-between border-b border-[#B39DFF]/15 pb-4">
                    <div>
                      <h2 className="font-display text-xl font-bold text-white">Start or Join</h2>
                      <p className="text-xs text-[#BDB3E6] mt-0.5">
                        Real players only • Share room code with friends
                      </p>
                    </div>
                    <ShadowHuntLogo size={36} />
                  </div>

                  {/* Mode Switch */}
                  <div className="mb-5 grid grid-cols-2 gap-1 bg-[#0B0914] p-1 border border-[#B39DFF]/15 sh-cut-sm">
                    <button
                      type="button"
                      onClick={() => setMode('create')}
                      className={`py-2.5 text-xs font-bold uppercase tracking-wider font-mono-num transition-colors cursor-pointer sh-cut-sm ${
                        mode === 'create'
                          ? 'bg-[#7C4DFF] text-white'
                          : 'text-[#BDB3E6] hover:text-white'
                      }`}
                    >
                      Create Match
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('join')}
                      className={`py-2.5 text-xs font-bold uppercase tracking-wider font-mono-num transition-colors cursor-pointer sh-cut-sm ${
                        mode === 'join'
                          ? 'bg-[#7C4DFF] text-white'
                          : 'text-[#BDB3E6] hover:text-white'
                      }`}
                    >
                      Join Match
                    </button>
                  </div>

                  <form onSubmit={handleSubmit} className="space-y-4">
                    <div>
                      <label className="mb-1.5 block font-mono-num text-[11px] font-bold uppercase tracking-[0.14em] text-[#BDB3E6]">
                        Callsign
                      </label>
                      <input
                        type="text"
                        maxLength={24}
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="e.g. Shrey"
                        className="w-full sh-cut-sm border border-[#B39DFF]/25 bg-[#0B0914] px-4 py-3 text-sm text-white placeholder:text-[#BDB3E6]/40 focus:border-[#7C4DFF] focus:outline-none"
                      />
                    </div>

                    {mode === 'join' && (
                      <div>
                        <label className="mb-1.5 block font-mono-num text-[11px] font-bold uppercase tracking-[0.14em] text-[#BDB3E6]">
                          Room Code
                        </label>
                        <input
                          type="text"
                          maxLength={6}
                          required
                          value={joinCode}
                          onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                          placeholder="SHD492"
                          className="w-full sh-cut-sm border border-[#B39DFF]/25 bg-[#0B0914] px-4 py-3 font-mono-num text-lg font-bold tracking-[0.25em] uppercase text-[#E9E2FF] placeholder:text-[#BDB3E6]/30 focus:border-[#7C4DFF] focus:outline-none"
                        />
                      </div>
                    )}

                    {error && (
                      <div className="sh-cut-sm border border-white/30 bg-[#2A1670] px-3.5 py-2.5 text-xs font-medium text-white">
                        {error}
                      </div>
                    )}

                    {showServerConfig && (
                      <div className="space-y-1.5 pt-1">
                        <label className="flex items-center gap-1.5 font-mono-num text-[10px] font-bold uppercase tracking-[0.14em] text-[#BDB3E6]">
                          <Server className="h-3 w-3 text-[#B39DFF]" />
                          Render / Server URL
                        </label>
                        <input
                          type="url"
                          value={serverUrl}
                          onChange={(e) => setServerUrl(e.target.value)}
                          placeholder="https://div2hunt.onrender.com"
                          className="w-full sh-cut-sm border border-[#B39DFF]/25 bg-[#0B0914] px-3 py-2 text-xs text-white placeholder:text-[#BDB3E6]/40 focus:border-[#7C4DFF] focus:outline-none"
                        />
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={busy}
                      className="sh-btn sh-cut w-full flex items-center justify-center gap-2 bg-white px-5 py-3.5 text-sm font-bold text-[#0B0914] hover:bg-[#E9E2FF] disabled:opacity-50 cursor-pointer"
                    >
                      <span>
                        {busy
                          ? 'Connecting...'
                          : mode === 'create'
                            ? 'Create Lobby'
                            : 'Join Match'}
                      </span>
                      <ArrowRight className="h-4 w-4" />
                    </button>

                    {!isNativeApp() && mode === 'join' && joinCode.trim().length >= 4 && (
                      <a
                        href={`intent://${window.location.host}/?code=${encodeURIComponent(
                          joinCode.trim().toUpperCase(),
                        )}#Intent;scheme=${window.location.protocol.replace(':', '')};package=com.shadowhunt.app;end`}
                        className="sh-cut-sm w-full flex items-center justify-center gap-2 border border-[#B39DFF]/35 bg-[#1D1438] px-4 py-2.5 text-xs font-semibold text-[#E9E2FF] hover:bg-[#2A1670]"
                      >
                        <ExternalLink className="h-3.5 w-3.5 text-[#B39DFF]" />
                        <span>Open Room in Android App</span>
                      </a>
                    )}
                  </form>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Two Factions (Mirrored Cut Cards matching shadowhunt.fun) */}
        <section id="factions" className="mt-24">
          <h2 className="font-display text-3xl sm:text-5xl font-bold text-white">
            Two sides. One arena.
          </h2>
          <p className="mt-3 text-[#BDB3E6] text-base max-w-md">
            Split your group into Hunters and Shadows—or customize exact Hunter slots in the lobby.
          </p>

          <div className="mt-10 grid gap-5 md:grid-cols-2">
            {/* Hunters - crisp White */}
            <div
              className="p-9 sm:p-11 flex flex-col justify-between gap-10 bg-white text-[#0B0914] transition-transform duration-300 hover:-translate-y-1"
              style={{
                clipPath: 'polygon(0 0, calc(100% - 40px) 0, 100% 40px, 100% 100%, 0 100%)',
              }}
            >
              <div className="flex items-center gap-2.5 font-mono-num text-xs font-bold uppercase tracking-[0.16em] text-[#4A26C9]">
                <span
                  className="inline-block h-3 w-3 bg-[#4A26C9]"
                  style={{ clipPath: 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)' }}
                />
                HUNTERS
              </div>
              <div>
                <h3 className="font-display text-3xl sm:text-5xl font-bold text-[#0B0914]">
                  Track the pings.
                </h3>
                <p className="mt-3 text-sm sm:text-base text-[#3D3560] max-w-xs">
                  Follow periodic GPS pings across the map, close in as the zone shrinks, and
                  corner every Shadow before the clock hits zero.
                </p>
              </div>
            </div>

            {/* Shadows - Brand Violet Gradient */}
            <div
              className="p-9 sm:p-11 flex flex-col justify-between gap-10 text-white transition-transform duration-300 hover:-translate-y-1"
              style={{
                background: 'linear-gradient(150deg, #7C4DFF, #5B2EE6 55%, #2A1670)',
                clipPath: 'polygon(0 0, 100% 0, 100% 100%, 40px 100%, 0 calc(100% - 40px))',
              }}
            >
              <div className="flex items-center gap-2.5 font-mono-num text-xs font-bold uppercase tracking-[0.16em] text-[#E9E2FF]">
                <span className="inline-block h-3 w-3 rounded-full border-2 border-white" />
                SHADOWS
              </div>
              <div>
                <h3 className="font-display text-3xl sm:text-5xl font-bold text-white">
                  Outlast the clock.
                </h3>
                <p className="mt-3 text-sm sm:text-base text-[#F4F1FF] max-w-xs">
                  Use your head start to vanish. Keep moving after each radar ping, stay inside the
                  ring, and survive—or reach Extraction.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 4 Game Modes */}
        <section id="modes" className="mt-24 space-y-8">
          <div>
            <h2 className="font-display text-3xl sm:text-5xl font-bold text-white">Four modes.</h2>
            <p className="mt-3 text-[#BDB3E6] text-base max-w-lg">
              Pick a mode in the lobby and customize every rule—duration, head start, ping cadence,
              zone shrinks, and Hunter cap.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                icon: Crosshair,
                title: 'Classic Hunt',
                tag: '30M',
                desc: 'Head start, periodic GPS pings, shrinking safe zone. Last Shadow standing wins.',
              },
              {
                icon: Skull,
                title: 'Infection',
                tag: 'SWARM',
                desc: 'Tagged Shadows flip to Hunters immediately. Survive the growing pack.',
              },
              {
                icon: Zap,
                title: 'Blitz',
                tag: 'FAST',
                desc: 'Short head start, rapid 45s pings, fast shrinks, and strict out-of-zone timer.',
              },
              {
                icon: Flag,
                title: 'Extraction',
                tag: 'EVAC',
                desc: 'An Evac Point spawns inside the zone. Reach it or outlast the timer to escape.',
              },
            ].map((m) => (
              <div
                key={m.title}
                className="sh-cut border border-[#B39DFF]/20 bg-[#140E26] p-5 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div className="sh-cut-sm flex h-9 w-9 items-center justify-center bg-[#2A1670] text-[#E9E2FF]">
                    <m.icon className="h-4 w-4" />
                  </div>
                  <span className="font-mono-num text-[11px] font-bold tracking-[0.14em] text-[#B39DFF]">
                    {m.tag}
                  </span>
                </div>
                <h3 className="font-display text-xl font-bold text-white">{m.title}</h3>
                <p className="text-xs text-[#BDB3E6] leading-relaxed">{m.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Rules Strip */}
        <section id="rules" className="mt-24">
          <div className="sh-cut-lg border border-[#B39DFF]/20 bg-[#140E26] p-7 sm:p-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                icon: Users,
                title: 'Custom Hunter Slots',
                desc: 'Cap Hunters to any exact number or auto-split.',
              },
              {
                icon: MapPin,
                title: 'Search Any Place',
                desc: 'Find any park, campus, or city block on the map.',
              },
              {
                icon: Timer,
                title: 'Full Timer Control',
                desc: 'Set exact hunt, head start, ping & shrink times.',
              },
              {
                icon: Shield,
                title: 'Honour-System Tag',
                desc: 'Caught IRL? Tap “I Got Tagged” on your phone.',
              },
            ].map((item) => (
              <div key={item.title} className="space-y-2">
                <item.icon className="h-5 w-5 text-[#B39DFF]" />
                <div className="font-display text-base font-bold text-white">{item.title}</div>
                <div className="text-xs text-[#BDB3E6]">{item.desc}</div>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-[#B39DFF]/15 py-6 text-xs text-[#BDB3E6]">
        <div className="mx-auto max-w-[1160px] px-5 flex items-center justify-between">
          <span className="font-display font-bold text-white">ShadowHunt</span>
          <span className="font-mono-num text-[11px] uppercase tracking-wider">
            Purple • White • Black
          </span>
        </div>
      </footer>
    </div>
  );
};
