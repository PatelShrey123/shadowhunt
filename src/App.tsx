import React, { useCallback, useEffect, useState } from 'react';
import { Coordinates, MatchSettings, MatchViewState, Team } from '../shared/types';
import { getSessionToken, getSocket, onMatchState } from './lib/socket';
import { subscribeNativeDeepLinks } from './lib/nativeHunt';
import { LandingPage } from './components/LandingPage';
import { LobbyView } from './components/LobbyView';
import { LiveMatchView } from './components/LiveMatchView';

export const App: React.FC = () => {
  const [matchState, setMatchState] = useState<MatchViewState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [initialCode, setInitialCode] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('code') || '').trim().toUpperCase();
  });

  useEffect(() => {
    let cleanup = () => {};
    subscribeNativeDeepLinks((code) => {
      setInitialCode(code);
    }).then((unsub) => {
      cleanup = unsub;
    });
    return () => cleanup();
  }, []);

  useEffect(() => {
    getSocket();
    return onMatchState((state) => {
      setMatchState(state as MatchViewState);
    });
  }, []);

  const handleCreateMatch = useCallback((name: string) => {
    setBusy(true);
    setError(null);
    const socket = getSocket();
    if (!socket.connected) socket.connect();
    socket
      .timeout(12000)
      .emit(
        'match:create',
        { name, sessionToken: getSessionToken() },
        (err: Error | null, res?: { ok: boolean; code?: string; state?: MatchViewState; error?: string }) => {
          setBusy(false);
          if (err || !res) {
            setError('Could not reach the server. Wait a few seconds and try again.');
            return;
          }
          if (!res.ok) {
            setError(res.error || 'Could not create match.');
          } else {
            if (res.state) setMatchState(res.state);
            if (res.code) window.history.replaceState(null, '', `/?code=${res.code}`);
          }
        },
      );
  }, []);

  const handleJoinMatch = useCallback((code: string, name: string) => {
    setBusy(true);
    setError(null);
    const socket = getSocket();
    if (!socket.connected) socket.connect();
    socket
      .timeout(12000)
      .emit(
        'match:join',
        { code, name, sessionToken: getSessionToken() },
        (err: Error | null, res?: { ok: boolean; code?: string; state?: MatchViewState; error?: string }) => {
          setBusy(false);
          if (err || !res) {
            setError('Could not reach the server. Make sure both devices use the same URL and try again.');
            return;
          }
          if (!res.ok) {
            setError(res.error || 'Could not join match.');
          } else {
            if (res.state) setMatchState(res.state);
            if (res.code) window.history.replaceState(null, '', `/?code=${res.code}`);
          }
        },
      );
  }, []);

  const handleLeave = useCallback(() => {
    window.history.replaceState(null, '', '/');
    setMatchState(null);
    setError(null);
    const socket = getSocket();
    socket.disconnect();
    socket.connect();
  }, []);

  const handleSwitchTeam = useCallback((team: Team) => {
    setError(null);
    getSocket().emit(
      'player:switchTeam',
      { team },
      (res?: { ok: boolean; error?: string }) => {
        if (res && !res.ok) setError(res.error || 'Could not switch team.');
      },
    );
  }, []);

  const handleAssignTeam = useCallback((playerId: string, team: Team) => {
    setError(null);
    getSocket().emit(
      'host:assignTeam',
      { playerId, team },
      (res?: { ok: boolean; error?: string }) => {
        if (res && !res.ok) setError(res.error || 'Could not assign team.');
      },
    );
  }, []);

  const handleAutoSplit = useCallback((hunterCount?: number) => {
    setError(null);
    getSocket().emit('host:autoSplitTeams', { hunterCount });
  }, []);

  const handleToggleReady = useCallback(() => {
    getSocket().emit('player:toggleReady');
  }, []);

  const handleUpdateSettings = useCallback((patch: Partial<MatchSettings>) => {
    setError(null);
    getSocket().emit('host:updateSettings', patch);
  }, []);

  const handleStartMatch = useCallback(() => {
    setError(null);
    getSocket().emit('host:startMatch', (res: { ok: boolean; error?: string }) => {
      if (!res?.ok) setError(res?.error || 'Could not start match.');
    });
  }, []);

  const handleSendLocation = useCallback((coords: Coordinates) => {
    getSocket().emit('player:location', { coords });
  }, []);

  const handleMarkTagged = useCallback(() => {
    getSocket().emit('player:tagged');
  }, []);

  const handleForcePing = useCallback(() => {
    getSocket().emit('host:forcePing');
  }, []);

  const handleResetLobby = useCallback(() => {
    getSocket().emit('host:resetLobby');
  }, []);

  if (!matchState) {
    return (
      <LandingPage
        initialCode={initialCode}
        onCreateMatch={handleCreateMatch}
        onJoinMatch={handleJoinMatch}
        error={error}
        busy={busy}
      />
    );
  }

  if (matchState.phase === 'lobby') {
    return (
      <LobbyView
        state={matchState}
        onSwitchTeam={handleSwitchTeam}
        onAssignTeam={handleAssignTeam}
        onAutoSplit={handleAutoSplit}
        onToggleReady={handleToggleReady}
        onUpdateSettings={handleUpdateSettings}
        onSendLocation={handleSendLocation}
        onStartMatch={handleStartMatch}
        onLeave={handleLeave}
        error={error}
      />
    );
  }

  return (
    <LiveMatchView
      state={matchState}
      onSendLocation={handleSendLocation}
      onMarkTagged={handleMarkTagged}
      onForcePing={handleForcePing}
      onResetLobby={handleResetLobby}
      onLeave={handleLeave}
    />
  );
};

export default App;
