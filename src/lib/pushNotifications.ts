import { apiFetchJson } from './apiClient';

export type PushSupportState = 'unsupported' | 'ios_install_required' | 'default' | 'granted' | 'denied';

const SHOWN_KEYS_STORAGE = 'nokapharma_push_shown_ids';

function readShownKeys(): Set<string> {
  try {
    const raw = localStorage.getItem(SHOWN_KEYS_STORAGE);
    const arr = raw ? (JSON.parse(raw) as string[]) : [];
    return new Set(Array.isArray(arr) ? arr.slice(-150) : []);
  } catch {
    return new Set();
  }
}

function markKeyShown(key: string): void {
  try {
    const set = readShownKeys();
    set.add(key);
    localStorage.setItem(SHOWN_KEYS_STORAGE, JSON.stringify(Array.from(set).slice(-150)));
  } catch {
    // ignore storage quota errors
  }
}

export function getPushSupportState(): PushSupportState {
  if (typeof window === 'undefined') return 'unsupported';
  const ua = window.navigator.userAgent.toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua);
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;

  if (!('Notification' in window)) {
    if (isIOS && !isStandalone) return 'ios_install_required';
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestBrowserPushPermission(syncWithServer = true): Promise<PushSupportState> {
  const state = getPushSupportState();
  if (state === 'unsupported' || state === 'ios_install_required') {
    return state;
  }

  let permission: NotificationPermission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }

  if (syncWithServer) {
    apiFetchJson('/api/push/register', {
      method: 'POST',
      auth: 'optional',
      body: { permission },
    }).catch(() => undefined);
  }

  return permission;
}

export async function showPushNotification(options: {
  id: string;
  title: string;
  body: string;
  url?: string;
  force?: boolean;
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  if (!options.force) {
    const shown = readShownKeys();
    if (shown.has(options.id)) return false;
  }

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(options.title, {
          body: options.body,
          icon: '/pwa-192x192.png',
          badge: '/icon.svg',
          tag: options.id,
          data: { url: options.url || '/' },
        });
        markKeyShown(options.id);
        return true;
      }
    }

    const notif = new Notification(options.title, {
      body: options.body,
      icon: '/pwa-192x192.png',
      tag: options.id,
    });
    notif.onclick = () => {
      window.focus();
      notif.close();
    };
    markKeyShown(options.id);
    return true;
  } catch {
    return false;
  }
}

export function rememberPushAlertSeen(id: string): void {
  markKeyShown(id);
}

export function hasPushAlertBeenSeen(id: string): boolean {
  return readShownKeys().has(id);
}
