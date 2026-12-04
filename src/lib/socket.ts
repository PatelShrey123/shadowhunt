import { Capacitor } from '@capacitor/core';
import { io, Socket } from 'socket.io-client';

const SESSION_KEY = 'shadowhunt_session_token';
const SERVER_URL_KEY = 'shadowhunt_server_url';

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

export function getConfiguredServerUrl(): string {
  if (!isNativeApp()) return '';
  const stored = localStorage.getItem(SERVER_URL_KEY)?.trim();
  if (stored) return stored.replace(/\/+$/, '');
  const envUrl = (import.meta.env.VITE_SERVER_URL as string | undefined)?.trim();
  if (envUrl) return envUrl.replace(/\/+$/, '');
  return '';
}

export function setConfiguredServerUrl(url: string): void {
  const clean = url.trim().replace(/\/+$/, '');
  if (clean) {
    localStorage.setItem(SERVER_URL_KEY, clean);
  } else {
    localStorage.removeItem(SERVER_URL_KEY);
  }
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
}

export function getInviteBaseUrl(): string {
  const serverUrl = getConfiguredServerUrl();
  if (isNativeApp() && serverUrl) {
    return serverUrl;
  }
  return window.location.origin;
}

export function getSessionToken(): string {
  const store = isNativeApp() ? localStorage : sessionStorage;
  let token = store.getItem(SESSION_KEY);
  if (!token) {
    token = `sh_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
    store.setItem(SESSION_KEY, token);
  }
  return token;
}

let socketInstance: Socket | null = null;
const stateListeners = new Set<(state: unknown) => void>();

export function onMatchState(listener: (state: unknown) => void): () => void {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

export function getSocket(): Socket {
  if (!socketInstance) {
    const url = getConfiguredServerUrl();
    socketInstance = io(url || undefined, {
      autoConnect: true,
      transports: ['polling', 'websocket'],
      timeout: 15000,
    });
    socketInstance.on('match:state', (state: unknown) => {
      for (const fn of stateListeners) fn(state);
    });
  }
  return socketInstance;
}
