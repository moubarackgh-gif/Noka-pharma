import type { Medication, Pharmacy, PlatformSettings, SubscriptionPlan } from '../types';
import { APP_VERSION } from '../shared/appVersion.ts';

export const PUBLIC_CATALOG_CACHE_KEY = 'nokapharma_public_catalog_cache_v1';
export const CACHE_SCHEMA_VERSION = 1;
export const DEFAULT_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes considérée « fraîche »
export const MAX_CACHE_STALE_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours utilisable hors ligne
const MAX_LOCAL_CACHE_BYTES = 3.5 * 1024 * 1024; // Garde une marge sous le quota localStorage (~5 Mo)

export const OPEN_SYSTEM_STATUS_EVENT = 'nokapharma:open-system-status';
export const CACHE_UPDATED_EVENT = 'nokapharma:cache-updated';

/**
 * Données strictement PUBLIQUES et NON-PII mises en cache localement pour
 * un démarrage instantané et une consultation hors ligne.
 * Ne JAMAIS y stocker : ordonnances, commandes, profils utilisateurs, jetons.
 */
export interface PublicCatalogCachePayload {
  schemaVersion: number;
  appVersion: string;
  savedAtIso: string;
  photosStripped?: boolean;
  pharmacies: Pharmacy[];
  medications: Medication[];
  subscriptionPlans: SubscriptionPlan[];
  appSettings: PlatformSettings | null;
}

export interface PublicCatalogCacheStats {
  exists: boolean;
  savedAtIso: string | null;
  ageMs: number | null;
  isFresh: boolean;
  bytes: number;
  pharmaciesCount: number;
  medicationsCount: number;
  plansCount: number;
  appVersion: string | null;
  photosStripped: boolean;
}

interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

function getStorage(override?: StorageLike): StorageLike | null {
  if (override) return override;
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function estimateUtf8Bytes(value: string): number {
  try {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(value).byteLength;
    }
  } catch {
    // Fallback below
  }
  return value.length * 2;
}

function stripMedicationPhotos(medications: Medication[]): Medication[] {
  return medications.map((med) => {
    if (!med.photoDataUrl) return med;
    const copy: Medication = { ...med };
    delete copy.photoDataUrl;
    return copy;
  });
}

function parseSemver(version: string): [number, number, number] | null {
  const cleaned = String(version || '').trim().replace(/^v/i, '').split('-')[0];
  if (!cleaned) return null;
  const parts = cleaned.split('.');
  if (parts.length < 1 || parts.length > 3) return null;
  const nums = [0, 0, 0];
  for (let i = 0; i < parts.length; i += 1) {
    if (!/^\d+$/.test(parts[i])) return null;
    nums[i] = Number.parseInt(parts[i], 10);
  }
  return [nums[0], nums[1], nums[2]];
}

/**
 * Compare deux versions sémantiques et retourne true uniquement si remoteVersion > currentVersion.
 */
export function isNewerVersion(remoteVersion: string, currentVersion: string = APP_VERSION): boolean {
  const remote = parseSemver(remoteVersion);
  const current = parseSemver(currentVersion);
  if (!remote || !current) return false;
  for (let i = 0; i < 3; i += 1) {
    if (remote[i] > current[i]) return true;
    if (remote[i] < current[i]) return false;
  }
  return false;
}

/**
 * Lit et valide le cache catalogue public stocké localement.
 * Retourne null si absent, corrompu, d’un ancien schéma ou trop ancien (> 7 jours).
 */
export function readPublicCatalogCache(
  options?: { storage?: StorageLike; nowMs?: number }
): PublicCatalogCachePayload | null {
  const storage = getStorage(options?.storage);
  if (!storage) return null;

  try {
    const raw = storage.getItem(PUBLIC_CATALOG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PublicCatalogCachePayload>;
    if (
      !parsed ||
      parsed.schemaVersion !== CACHE_SCHEMA_VERSION ||
      typeof parsed.savedAtIso !== 'string' ||
      !Array.isArray(parsed.pharmacies) ||
      !Array.isArray(parsed.medications)
    ) {
      storage.removeItem(PUBLIC_CATALOG_CACHE_KEY);
      return null;
    }
    const savedMs = Date.parse(parsed.savedAtIso);
    const nowMs = options?.nowMs ?? Date.now();
    if (!Number.isFinite(savedMs) || nowMs - savedMs > MAX_CACHE_STALE_MS) {
      storage.removeItem(PUBLIC_CATALOG_CACHE_KEY);
      return null;
    }
    return {
      schemaVersion: CACHE_SCHEMA_VERSION,
      appVersion: typeof parsed.appVersion === 'string' ? parsed.appVersion : APP_VERSION,
      savedAtIso: parsed.savedAtIso,
      photosStripped: Boolean(parsed.photosStripped),
      pharmacies: parsed.pharmacies,
      medications: parsed.medications,
      subscriptionPlans: Array.isArray(parsed.subscriptionPlans) ? parsed.subscriptionPlans : [],
      appSettings: parsed.appSettings ?? null,
    };
  } catch {
    try {
      storage.removeItem(PUBLIC_CATALOG_CACHE_KEY);
    } catch {
      // Ignore cleanup errors
    }
    return null;
  }
}

/**
 * Écrit le catalogue public en cache local.
 * En cas de dépassement de quota (QuotaExceededError) ou de taille excessive,
 * retire automatiquement les miniatures base64 (photoDataUrl) afin de préserver
 * pharmacies, stocks, lots et prix en cache hors ligne.
 */
export function writePublicCatalogCache(
  input: {
    pharmacies: Pharmacy[];
    medications: Medication[];
    subscriptionPlans: SubscriptionPlan[];
    appSettings: PlatformSettings | null;
    savedAtIso?: string;
  },
  options?: { storage?: StorageLike }
): { ok: boolean; bytes: number; photosStripped: boolean } {
  const storage = getStorage(options?.storage);
  if (!storage) return { ok: false, bytes: 0, photosStripped: false };

  const savedAtIso = input.savedAtIso ?? new Date().toISOString();
  const buildSerialized = (meds: Medication[], stripped: boolean) => {
    const payload: PublicCatalogCachePayload = {
      schemaVersion: CACHE_SCHEMA_VERSION,
      appVersion: APP_VERSION,
      savedAtIso,
      ...(stripped ? { photosStripped: true } : {}),
      pharmacies: input.pharmacies,
      medications: meds,
      subscriptionPlans: input.subscriptionPlans,
      appSettings: input.appSettings,
    };
    return JSON.stringify(payload);
  };

  let stripped = false;
  let serialized = buildSerialized(input.medications, false);
  let bytes = estimateUtf8Bytes(serialized);

  if (bytes > MAX_LOCAL_CACHE_BYTES) {
    stripped = true;
    serialized = buildSerialized(stripMedicationPhotos(input.medications), true);
    bytes = estimateUtf8Bytes(serialized);
  }

  try {
    storage.setItem(PUBLIC_CATALOG_CACHE_KEY, serialized);
  } catch {
    if (!stripped) {
      try {
        stripped = true;
        serialized = buildSerialized(stripMedicationPhotos(input.medications), true);
        bytes = estimateUtf8Bytes(serialized);
        storage.setItem(PUBLIC_CATALOG_CACHE_KEY, serialized);
      } catch {
        return { ok: false, bytes: 0, photosStripped: true };
      }
    } else {
      return { ok: false, bytes: 0, photosStripped: true };
    }
  }

  if (typeof window !== 'undefined' && !options?.storage) {
    window.dispatchEvent(new CustomEvent(CACHE_UPDATED_EVENT));
  }

  return { ok: true, bytes, photosStripped: stripped };
}

/**
 * Supprime uniquement le cache catalogue public sans toucher au thème, favoris ou rappels.
 */
export function clearPublicCatalogCache(options?: { storage?: StorageLike }): void {
  const storage = getStorage(options?.storage);
  if (!storage) return;
  try {
    storage.removeItem(PUBLIC_CATALOG_CACHE_KEY);
  } catch {
    // Ignore storage errors
  }
  if (typeof window !== 'undefined' && !options?.storage) {
    window.dispatchEvent(new CustomEvent(CACHE_UPDATED_EVENT));
  }
}

/**
 * Calcule les statistiques lisibles du cache local actuel.
 */
export function getPublicCatalogCacheStats(options?: {
  storage?: StorageLike;
  nowMs?: number;
  ttlMs?: number;
}): PublicCatalogCacheStats {
  const storage = getStorage(options?.storage);
  if (!storage) {
    return {
      exists: false,
      savedAtIso: null,
      ageMs: null,
      isFresh: false,
      bytes: 0,
      pharmaciesCount: 0,
      medicationsCount: 0,
      plansCount: 0,
      appVersion: null,
      photosStripped: false,
    };
  }

  const raw = storage.getItem(PUBLIC_CATALOG_CACHE_KEY);
  const parsed = readPublicCatalogCache({ storage, nowMs: options?.nowMs });
  if (!raw || !parsed) {
    return {
      exists: false,
      savedAtIso: null,
      ageMs: null,
      isFresh: false,
      bytes: 0,
      pharmaciesCount: 0,
      medicationsCount: 0,
      plansCount: 0,
      appVersion: null,
      photosStripped: false,
    };
  }

  const nowMs = options?.nowMs ?? Date.now();
  const ttlMs = options?.ttlMs ?? DEFAULT_CACHE_TTL_MS;
  const ageMs = Math.max(0, nowMs - Date.parse(parsed.savedAtIso));

  return {
    exists: true,
    savedAtIso: parsed.savedAtIso,
    ageMs,
    isFresh: ageMs <= ttlMs,
    bytes: estimateUtf8Bytes(raw),
    pharmaciesCount: parsed.pharmacies.length,
    medicationsCount: parsed.medications.length,
    plansCount: parsed.subscriptionPlans.length,
    appVersion: parsed.appVersion,
    photosStripped: Boolean(parsed.photosStripped),
  };
}

/**
 * Formate une taille en octets de façon lisible en français (ex. « 124 Ko », « 1,2 Mo »).
 */
export function formatCacheBytes(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe < 1024) return `${Math.round(safe)} o`;
  if (safe < 1024 * 1024) {
    return `${(safe / 1024).toFixed(safe < 10 * 1024 ? 1 : 0).replace('.', ',')} Ko`;
  }
  return `${(safe / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`;
}

/**
 * Formate l’ancienneté d’une sauvegarde en cache en français.
 */
export function formatCacheAge(ageMs: number | null): string {
  if (ageMs === null || !Number.isFinite(ageMs)) return 'Jamais';
  const seconds = Math.floor(ageMs / 1000);
  if (seconds < 45) return 'À l’instant';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `Il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  return `Il y a ${days} j`;
}

/**
 * Purge uniquement les caches versionnés NokaPharma du Service Worker (sans supprimer IndexedDB Auth).
 */
export async function clearServiceWorkerCaches(): Promise<number> {
  let deleted = 0;

  if (typeof caches !== 'undefined') {
    try {
      const keys = await caches.keys();
      const targets = keys.filter((k) => k.startsWith('nokapharma-'));
      const results = await Promise.all(targets.map((k) => caches.delete(k)));
      deleted = results.filter(Boolean).length;
    } catch {
      // Ignore cache API errors in restricted contexts
    }
  }

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && navigator.serviceWorker.controller) {
    try {
      await new Promise<void>((resolve) => {
        const channel = new MessageChannel();
        const timer = window.setTimeout(resolve, 600);
        channel.port1.onmessage = () => {
          window.clearTimeout(timer);
          resolve();
        };
        navigator.serviceWorker.controller?.postMessage({ type: 'CLEAR_CACHES' }, [channel.port2]);
      });
    } catch {
      // Ignore messaging errors
    }
  }

  return deleted;
}
