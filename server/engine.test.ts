import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addPlayer,
  autoSplitTeams,
  createMatch,
  distanceMeters,
  getViewState,
  markShadowTagged,
  moveMeters,
  startMatch,
  switchPlayerTeam,
  tickMatch,
  updatePlayerLocation,
} from './engine.js';

test('headstart transitions to active and triggers pings and zone shrink', () => {
  const start = 1_700_000_000_000;
  const { match, host } = createMatch(
    'TEST01',
    'Host',
    'tok-host',
    {
      headstartSec: 10,
      durationSec: 120,
      pingIntervalSec: 20,
      pingDurationSec: 5,
      shrinkIntervalSec: 30,
      shrinkFactor: 0.5,
      initialRadiusMeters: 400,
    },
    start,
  );
  const shadow = addPlayer(match, { name: 'Runner', team: 'shadow' });

  const started = startMatch(match, start);
  assert.equal(started.ok, true);
  assert.equal(match.phase, 'headstart');

  // During headstart, hunter should NOT see shadow coordinates
  const hunterView = getViewState(match, host.id, start + 1000);
  const shadowEntry = hunterView.players.find((p) => p.id === shadow.id);
  assert.equal(shadowEntry?.coords, null);

  // Advance past headstart
  tickMatch(match, start + 10_000);
  assert.equal(match.phase, 'active');
  assert.equal(match.activePings.length, 0);

  // Advance to first ping (10s headstart + 20s pingInterval)
  tickMatch(match, start + 30_000);
  assert.equal(match.activePings.length, 1);
  assert.equal(match.activePings[0].playerId, shadow.id);

  // Ping expires after 5s
  tickMatch(match, start + 35_000);
  assert.equal(match.activePings.length, 0);

  // Zone shrinks at 10s + 30s = 40s
  tickMatch(match, start + 40_000);
  assert.equal(match.zone.currentRadiusMeters, 200);
});

test('infection mode converts tagged shadow to hunter until none left', () => {
  const start = 1_700_000_000_000;
  const { match } = createMatch(
    'INF001',
    'Hunter1',
    'tok-1',
    { mode: 'infection', headstartSec: 0 },
    start,
  );
  const s1 = addPlayer(match, { name: 'S1', team: 'shadow' });
  const s2 = addPlayer(match, { name: 'S2', team: 'shadow' });

  assert.equal(startMatch(match, start).ok, true);
  assert.equal(markShadowTagged(match, s1.id, start + 2000).ok, true);

  assert.equal(s1.team, 'hunter');
  assert.equal(s1.isAlive, true);
  assert.equal(match.phase, 'active');

  assert.equal(markShadowTagged(match, s2.id, start + 4000).ok, true);
  assert.equal(match.phase, 'ended');
  assert.equal(match.winner, 'hunters');
});

test('extraction mode lets shadow win by reaching extraction point', () => {
  const start = 1_700_000_000_000;
  const { match } = createMatch(
    'EXT001',
    'Hunter1',
    'tok-1',
    { mode: 'extraction', headstartSec: 0, extractionRadiusMeters: 40 },
    start,
  );
  const s1 = addPlayer(match, { name: 'S1', team: 'shadow' });

  assert.equal(startMatch(match, start).ok, true);
  assert.ok(match.extractionPoint !== null);

  s1.coords = { ...match.extractionPoint! };
  tickMatch(match, start + 1000);
  assert.equal(match.phase, 'ended');
  assert.equal(match.winner, 'shadows');
});

test('custom maxHunters enforces hunter cap and autoSplitTeams distributes players', () => {
  const { match } = createMatch('CAP001', 'H1', 'tok-1', { maxHunters: 1 });
  const p2 = addPlayer(match, { name: 'P2' });
  const p3 = addPlayer(match, { name: 'P3' });
  assert.equal(p2.team, 'shadow');
  assert.equal(p3.team, 'shadow');

  const blocked = switchPlayerTeam(match, p2.id, 'hunter');
  assert.equal(blocked.ok, false);

  autoSplitTeams(match, 2);
  const hunters = [...match.players.values()].filter((p) => p.team === 'hunter').length;
  assert.equal(hunters, 2);
});

test('distanceMeters and moveMeters are consistent', () => {
  const origin = { lat: 12.9763, lng: 77.5929 };
  const moved = moveMeters(origin, Math.PI / 2, 500);
  const d = distanceMeters(origin, moved);
  assert.ok(Math.abs(d - 500) < 1.5, `expected ~500m, got ${d}`);
});

test('updatePlayerLocation accumulates realistic distance during active match', () => {
  const start = 1_700_000_000_000;
  const origin = { lat: 12.9763, lng: 77.5929 };
  const { match, host } = createMatch('DST001', 'H1', 'tok-1', { headstartSec: 0, center: origin }, start);
  addPlayer(match, { name: 'S1', team: 'shadow', coords: origin });
  startMatch(match, start);

  // Move 100m over 20s (5 m/s) -> should accumulate
  const step1 = moveMeters(origin, 0, 100);
  updatePlayerLocation(match, host.id, step1, start + 20_000);
  assert.ok(Math.abs(host.distanceMetersRun - 100) < 1.5);
});
