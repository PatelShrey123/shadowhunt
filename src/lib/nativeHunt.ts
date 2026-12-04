import { Capacitor, registerPlugin } from '@capacitor/core';
import { Coordinates } from '../../shared/types';

export interface HuntNotificationPayload {
  title: string;
  subtitle: string;
  targetEpochMs: number;
  isCountdown: boolean;
}

interface HuntTrackerPlugin {
  prepare(): Promise<void>;
  start(options: HuntNotificationPayload): Promise<void>;
  update(options: HuntNotificationPayload): Promise<void>;
  stop(): Promise<void>;
  addListener(
    eventName: 'locationUpdate',
    listenerFunc: (coords: Coordinates) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

const HuntTracker = registerPlugin<HuntTrackerPlugin>('HuntTracker');

export function supportsNativeBackgroundHunt(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function prepareNativePermissions(): Promise<void> {
  if (!supportsNativeBackgroundHunt()) return;
  try {
    await HuntTracker.prepare();
  } catch {
    // ignore
  }
}

export async function startNativeHuntService(payload: HuntNotificationPayload): Promise<void> {
  if (!supportsNativeBackgroundHunt()) return;
  try {
    await HuntTracker.start(payload);
  } catch {
    // Fallback cleanly to standard WebView geolocation if native call fails
  }
}

export async function updateNativeHuntService(payload: HuntNotificationPayload): Promise<void> {
  if (!supportsNativeBackgroundHunt()) return;
  try {
    await HuntTracker.update(payload);
  } catch {
    // ignore
  }
}

export async function stopNativeHuntService(): Promise<void> {
  if (!supportsNativeBackgroundHunt()) return;
  try {
    await HuntTracker.stop();
  } catch {
    // ignore
  }
}

export async function subscribeNativeLocation(
  onCoords: (coords: Coordinates) => void,
): Promise<() => void> {
  if (!supportsNativeBackgroundHunt()) return () => {};
  try {
    const handle = await HuntTracker.addListener('locationUpdate', (coords) => {
      if (Number.isFinite(coords.lat) && Number.isFinite(coords.lng)) {
        onCoords({ lat: coords.lat, lng: coords.lng });
      }
    });
    return () => {
      handle.remove().catch(() => {});
    };
  } catch {
    return () => {};
  }
}
