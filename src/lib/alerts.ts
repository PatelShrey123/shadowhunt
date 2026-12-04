export type AlertKind = 'phase' | 'ping' | 'pinged_you' | 'zone' | 'tag' | 'win';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq: number, durationMs: number, delayMs = 0, type: OscillatorType = 'sine', gainVal = 0.08): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const start = ctx.currentTime + delayMs / 1000;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(gainVal, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, start + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + durationMs / 1000 + 0.02);
  } catch {
    // Audio playback blocked before interaction
  }
}

export function triggerAlert(kind: AlertKind, soundEnabled: boolean): void {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      switch (kind) {
        case 'pinged_you':
          navigator.vibrate([180, 90, 180, 90, 260]);
          break;
        case 'ping':
          navigator.vibrate([110, 60, 110]);
          break;
        case 'phase':
          navigator.vibrate([220, 80, 220]);
          break;
        case 'zone':
          navigator.vibrate([140, 60, 140]);
          break;
        case 'tag':
          navigator.vibrate(160);
          break;
        case 'win':
          navigator.vibrate([120, 60, 120, 60, 280]);
          break;
      }
    } catch {
      // ignore
    }
  }

  if (!soundEnabled) return;

  switch (kind) {
    case 'pinged_you':
      playTone(880, 140, 0, 'triangle', 0.11);
      playTone(660, 140, 150, 'triangle', 0.11);
      playTone(880, 200, 300, 'triangle', 0.12);
      break;
    case 'ping':
      playTone(740, 110, 0, 'sine', 0.08);
      playTone(988, 150, 120, 'sine', 0.08);
      break;
    case 'phase':
      playTone(523.25, 130, 0, 'triangle', 0.09);
      playTone(659.25, 130, 130, 'triangle', 0.09);
      playTone(783.99, 210, 260, 'triangle', 0.1);
      break;
    case 'zone':
      playTone(440, 160, 0, 'sine', 0.08);
      playTone(349.23, 220, 160, 'sine', 0.08);
      break;
    case 'tag':
      playTone(587.33, 120, 0, 'triangle', 0.08);
      playTone(440, 180, 120, 'triangle', 0.08);
      break;
    case 'win':
      playTone(523.25, 120, 0, 'triangle', 0.09);
      playTone(659.25, 120, 120, 'triangle', 0.09);
      playTone(783.99, 120, 240, 'triangle', 0.09);
      playTone(1046.5, 280, 360, 'triangle', 0.11);
      break;
  }
}
