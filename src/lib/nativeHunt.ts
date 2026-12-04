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
  getLaunchUrl(): Promise<{ url?: string | null }>;
  start(options: HuntNotificationPayload): Promise<void>;
  update(options: HuntNotificationPayload): Promise<void>;
  stop(): Promise<void>;
  addListener(
    eventName: 'locationUpdate',
    listenerFunc: (coords: Coordinates) => void,
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'deepLink',
    listenerFunc: (data: { url?: string }) => void,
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

export function extractRoomCodeFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const code = parsed.searchParams.get('code') || '';
    return code.trim().toUpperCase();
  } catch {
    const match = rawUrl.match(/[?&]code=([A-Za-z0-9]{4,8})/);
    return match ? match[1].toUpperCase() : '';
  }
}

export async function subscribeNativeDeepLinks(
  onCode: (code: string) => void,
): Promise<() => void> {
  if (!supportsNativeBackgroundHunt()) return () => {};
  try {
    const initial = await HuntTracker.getLaunchUrl();
    if (initial?.url) {
      const code = extractRoomCodeFromUrl(initial.url);
      if (code) onCode(code);
    }
    const handle = await HuntTracker.addListener('deepLink', (data) => {
      if (data?.url) {
        const code = extractRoomCodeFromUrl(data.url);
        if (code) onCode(code);
      }
    });
    return () => {
      handle.remove().catch(() => {});
    };
  } catch {
    return () => {};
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
