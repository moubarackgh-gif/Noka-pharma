import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  ExternalLink,
  Mail,
  Phone,
  RefreshCw,
  Share,
  ShieldCheck,
  WifiOff,
  X,
} from 'lucide-react';
import { APP_VERSION, type AppVersionInfo } from './updateUtils';
import {
  clearServiceWorkerCaches,
  isNewerVersion,
  OPEN_SYSTEM_STATUS_EVENT,
} from '../lib/dataCache';
import { normalizePhoneForDial } from '../lib/format';
import type { PlatformSettings } from '../types';

const UPDATE_ATTEMPT_KEY = 'noka_update_attempted_version';

export interface ResolvedUpdatePolicy {
  targetVersion: string;
  isMandatory: boolean;
  releaseNotes: string;
  storeUrl?: string;
}

function getSafeHttpsUrl(raw?: string): string | undefined {
  const trimmed = (raw || '').trim();
  if (!trimmed) return undefined;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Évalue en temps réel la politique de mise à jour issue de Firestore (appSettings/global)
 * par rapport à la version actuellement chargée sur l'appareil.
 */
export function resolveRemoteUpdatePolicy(
  settings?: PlatformSettings | null,
  currentVersion: string = APP_VERSION
): ResolvedUpdatePolicy | null {
  if (!settings) return null;
  const minRequired = (settings.minRequiredVersion || '').trim();
  const latest = (settings.latestVersion || '').trim();

  const belowMin = Boolean(minRequired && isNewerVersion(minRequired, currentVersion));
  const belowLatest = Boolean(latest && isNewerVersion(latest, currentVersion));

  if (!belowMin && !belowLatest) return null;

  const isMandatory = belowMin || (Boolean(settings.forceUpdate) && belowLatest);
  const targetVersion =
    belowMin && (!belowLatest || isNewerVersion(minRequired, latest))
      ? minRequired
      : latest;

  return {
    targetVersion,
    isMandatory,
    releaseNotes:
      (settings.updateReleaseNotes || '').trim() ||
      (isMandatory
        ? 'Une mise à jour critique est requise pour continuer à utiliser NokaPharma en toute sécurité.'
        : 'Une nouvelle version est prête avec les dernières améliorations.'),
    storeUrl: getSafeHttpsUrl(settings.updateStoreUrl),
  };
}

export interface UpdateCheckResult {
  status: 'up_to_date' | 'update_available' | 'offline';
  currentVersion: string;
  remote?: AppVersionInfo;
  hasWaitingWorker: boolean;
}

/**
 * Vérifie manuellement ou automatiquement si une nouvelle version serveur
 * ou un Service Worker en attente est disponible.
 */
export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      status: 'offline',
      currentVersion: APP_VERSION,
      hasWaitingWorker: false,
    };
  }

  let hasWaitingWorker = false;
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration('/');
      if (reg) {
        await reg.update().catch(() => undefined);
        hasWaitingWorker = Boolean(reg.waiting);
      }
    } catch {
      // Ignore SW lookup failures
    }
  }

  try {
    const res = await fetch('/api/version', { cache: 'no-store' });
    if (res.ok) {
      const remote = (await res.json()) as AppVersionInfo;
      if (remote.version && isNewerVersion(remote.version, APP_VERSION)) {
        return {
          status: 'update_available',
          currentVersion: APP_VERSION,
          remote,
          hasWaitingWorker,
        };
      }
      if (hasWaitingWorker) {
        return {
          status: 'update_available',
          currentVersion: APP_VERSION,
          remote: {
            version: remote.version || 'Nouvelle version',
            releaseDate: remote.releaseDate,
            releaseNotes: 'Des améliorations sont prêtes à être chargées.',
          },
          hasWaitingWorker,
        };
      }
      return {
        status: 'up_to_date',
        currentVersion: APP_VERSION,
        remote,
        hasWaitingWorker: false,
      };
    }
  } catch {
    // Fall through to worker check
  }

  if (hasWaitingWorker) {
    return {
      status: 'update_available',
      currentVersion: APP_VERSION,
      remote: {
        version: 'Nouvelle version',
        releaseNotes: 'Des améliorations sont prêtes à être chargées.',
      },
      hasWaitingWorker: true,
    };
  }

  return {
    status: 'up_to_date',
    currentVersion: APP_VERSION,
    hasWaitingWorker: false,
  };
}

/**
 * Applique la mise à jour : purge les anciens caches statiques/runtime, active le SW en attente
 * et recharge avec un paramètre cache-busting pour forcer le téléchargement de la dernière version.
 */
export async function applyAppUpdate(
  waitingWorker?: ServiceWorker | null,
  targetVersion?: string
): Promise<void> {
  if (targetVersion && typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(UPDATE_ATTEMPT_KEY, targetVersion);
    } catch {
      // Ignore storage failures
    }
  }

  await clearServiceWorkerCaches().catch(() => 0);

  let target = waitingWorker || null;
  if (!target && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration('/');
      target = reg?.waiting || null;
    } catch {
      target = null;
    }
  }

  const doHardReload = () => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('_noka_v', String(Date.now()));
      window.location.replace(url.toString());
    } catch {
      window.location.reload();
    }
  };

  if (target) {
    target.postMessage({ type: 'SKIP_WAITING' });
    window.setTimeout(doHardReload, 900);
    return;
  }

  doHardReload();
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

/**
 * In-app install prompt button for Chromium/Android/Desktop and guided iOS Safari instructions.
 * Automatically hides when already running in standalone mode.
 */
export function PWAInstallButton() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(standalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  if (isInstalled) return null;

  if (deferredPrompt) {
    return (
      <button
        type="button"
        onClick={async () => {
          await deferredPrompt.prompt();
          const { outcome } = await deferredPrompt.userChoice;
          if (outcome === 'accepted') {
            setIsInstalled(true);
            setDeferredPrompt(null);
          }
        }}
        className="flex w-full items-center justify-center gap-2 rounded-full bg-white/12 px-3 py-2 text-xs font-bold text-[#D9F976] transition hover:bg-white/20"
      >
        <Download className="h-3.5 w-3.5" />
        Installer l’app
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="flex w-full items-center justify-center gap-2 rounded-full bg-white/12 px-3 py-2 text-xs font-bold text-[#D9F976] transition hover:bg-white/20"
        >
          <Share className="h-3.5 w-3.5" />
          Installer sur iPhone
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-4 sm:items-center"
            role="dialog"
            aria-modal="true"
          >
            <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-[#0E2421] shadow-2xl dark:bg-[#0D1E1C] dark:text-[#ECF4F2]">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-base font-bold">Installer NokaPharma sur iOS</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="rounded-full p-1 text-[#6F8580] hover:bg-[#F2F6F4] dark:hover:bg-[#17312E]"
                  aria-label="Fermer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-sm text-[#4C6460] dark:text-[#A4C0BA]">
                <li>1. Appuyez sur le bouton <strong>Partager</strong> dans Safari.</li>
                <li>2. Faites défiler puis touchez <strong>Sur l’écran d’accueil</strong>.</li>
                <li>3. Confirmez pour lancer NokaPharma comme une app iOS native.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-full bg-[#052E2B] py-2.5 text-sm font-bold text-[#D9F976]"
              >
                Compris
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

interface AppUpdateBannerProps {
  appSettings?: PlatformSettings;
  isAdmin?: boolean;
}

/**
 * Listens in real time for Firestore update policies (mandatory & optional),
 * service worker updates, server version changes (/api/version), and offline status.
 */
export function AppUpdateBanner({ appSettings, isAdmin = false }: AppUpdateBannerProps) {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [updateInfo, setUpdateInfo] = useState<AppVersionInfo | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [adminBypassedVersion, setAdminBypassedVersion] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [attemptedVersion, setAttemptedVersion] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      return window.sessionStorage.getItem(UPDATE_ATTEMPT_KEY);
    } catch {
      return null;
    }
  });
  const waitingWorkerRef = useRef<ServiceWorker | null>(null);
  const reloadingRef = useRef(false);

  // Clean up cache-busting query param once fresh bundle has loaded
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('_noka_v')) {
        url.searchParams.delete('_noka_v');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    } catch {
      // Ignore URL cleanup errors
    }
  }, []);

  const remotePolicy = useMemo(
    () => resolveRemoteUpdatePolicy(appSettings, APP_VERSION),
    [appSettings]
  );

  // Clear stale attemptedVersion marker once app catches up
  useEffect(() => {
    if (attemptedVersion && !isNewerVersion(attemptedVersion, APP_VERSION)) {
      setAttemptedVersion(null);
      try {
        window.sessionStorage.removeItem(UPDATE_ATTEMPT_KEY);
      } catch {
        // Ignore storage errors
      }
    }
  }, [attemptedVersion]);

  const checkServerVersion = useCallback(async () => {
    try {
      const res = await fetch('/api/version', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as AppVersionInfo;
      if (data.version && isNewerVersion(data.version, APP_VERSION)) {
        setUpdateInfo(data);
        setDismissed(false);
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    // Register versioned static-only service worker
    let registration: ServiceWorkerRegistration | undefined;
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then((reg) => {
          registration = reg;
          if (reg.waiting) {
            waitingWorkerRef.current = reg.waiting;
            setUpdateInfo({
              version: 'Nouvelle version',
              releaseNotes: 'Des améliorations sont prêtes à être chargées.',
            });
          }
          reg.addEventListener('updatefound', () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                waitingWorkerRef.current = installing;
                setUpdateInfo({
                  version: 'Nouvelle version',
                  releaseNotes: 'Des améliorations sont prêtes à être chargées.',
                });
                setDismissed(false);
              }
            });
          });
        })
        .catch(() => undefined);

      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!reloadingRef.current) {
          reloadingRef.current = true;
          window.location.reload();
        }
      });
    }

    // Check server release version on mount, focus, tab visibility, and every 60s
    checkServerVersion();
    const interval = window.setInterval(() => {
      checkServerVersion();
      registration?.update().catch(() => undefined);
    }, 60 * 1000);
    const onFocus = () => {
      checkServerVersion();
      registration?.update().catch(() => undefined);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        onFocus();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(interval);
    };
  }, [checkServerVersion]);

  const effectiveTargetVersion = remotePolicy?.targetVersion || updateInfo?.version || null;
  const effectiveNotes =
    remotePolicy?.releaseNotes ||
    updateInfo?.releaseNotes ||
    'Rechargez pour profiter des dernières améliorations.';
  const isMandatory = Boolean(
    remotePolicy?.isMandatory && !(isAdmin && adminBypassedVersion === remotePolicy.targetVersion)
  );
  const alreadyAttemptedSameTarget = Boolean(
    remotePolicy?.isMandatory && attemptedVersion === remotePolicy.targetVersion
  );

  const handleApplyUpdate = () => {
    setApplying(true);
    reloadingRef.current = true;
    applyAppUpdate(waitingWorkerRef.current, effectiveTargetVersion || undefined).catch(() => {
      setApplying(false);
      reloadingRef.current = false;
      window.location.reload();
    });
  };

  const supportEmail = (appSettings?.supportEmail || '').trim();
  const supportDial = normalizePhoneForDial(appSettings?.supportPhone || '');

  // Mandatory full-screen blocking gate (real-time enforced for every client)
  if (isMandatory && remotePolicy) {
    return (
      <div
        className="fixed inset-0 z-[100] flex items-center justify-center bg-[#052E2B]/96 p-4 text-white backdrop-blur-md"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="mandatory-update-title"
      >
        <div className="w-full max-w-md rounded-3xl border border-[#D9F976]/35 bg-[#091F1D] p-6 shadow-2xl sm:p-7">
          <div className="mb-4 flex items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#D9F976] text-[#052E2B]">
              <RefreshCw className={`h-6 w-6 ${applying ? 'animate-spin' : ''}`} />
            </span>
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-300">
                <AlertTriangle className="h-3 w-3" />
                Mise à jour obligatoire
              </span>
              <h2 id="mandatory-update-title" className="mt-1 text-lg font-bold text-white">
                Nouvelle version requise
              </h2>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/5 px-4 py-2.5 text-xs">
            <span className="text-white/70">
              Version installée : <strong className="font-mono text-white">v{APP_VERSION}</strong>
            </span>
            <span className="text-white/40">→</span>
            <span className="text-[#D9F976]">
              Requise : <strong className="font-mono">v{remotePolicy.targetVersion}</strong>
            </span>
          </div>

          <p className="mt-4 text-sm leading-relaxed text-white/85">
            {remotePolicy.releaseNotes}
          </p>

          {alreadyAttemptedSameTarget && (
            <div className="mt-3 rounded-2xl border border-amber-400/30 bg-amber-500/15 px-3.5 py-2.5 text-xs leading-snug text-amber-100">
              La nouvelle version (<strong>v{remotePolicy.targetVersion}</strong>) est peut-être encore en cours de déploiement sur le serveur ou le store. Patientez quelques instants puis réessayez.
            </div>
          )}

          <div className="mt-5 space-y-2.5">
            <button
              type="button"
              disabled={applying}
              onClick={handleApplyUpdate}
              className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#D9F976] px-5 py-3 text-sm font-bold text-[#052E2B] transition hover:bg-[#CCF25A] disabled:opacity-70"
            >
              <RefreshCw className={`h-4 w-4 ${applying ? 'animate-spin' : ''}`} />
              {applying
                ? 'Mise à jour en cours…'
                : alreadyAttemptedSameTarget
                ? 'Réessayer la vérification'
                : 'Mettre à jour maintenant'}
            </button>

            {remotePolicy.storeUrl && (
              <a
                href={remotePolicy.storeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-white/25 bg-white/10 px-5 py-2.5 text-xs font-bold text-white transition hover:bg-white/15"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Ouvrir Google Play / App Store
              </a>
            )}
          </div>

          {(supportEmail || supportDial) && (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3 border-t border-white/10 pt-4 text-[11px] text-white/70">
              <span>Besoin d’aide ?</span>
              {supportDial && (
                <a
                  href={`tel:${supportDial}`}
                  className="inline-flex items-center gap-1 font-semibold text-[#D9F976] hover:underline"
                >
                  <Phone className="h-3 w-3" />
                  Appeler le support
                </a>
              )}
              {supportEmail && (
                <a
                  href={`mailto:${supportEmail}`}
                  className="inline-flex items-center gap-1 font-semibold text-[#D9F976] hover:underline"
                >
                  <Mail className="h-3 w-3" />
                  Email
                </a>
              )}
            </div>
          )}

          {isAdmin && (
            <div className="mt-4 border-t border-white/10 pt-3 text-center">
              <button
                type="button"
                onClick={() => setAdminBypassedVersion(remotePolicy.targetVersion)}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-white/60 transition hover:text-[#D9F976]"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Continuer en mode admin (corriger la version)
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      {!isOnline && (
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent(OPEN_SYSTEM_STATUS_EVENT))}
          className="fixed left-3 right-3 top-[calc(env(safe-area-inset-top)+60px)] z-40 mx-auto flex max-w-md items-center justify-center gap-2 rounded-full bg-amber-600 px-4 py-2 text-xs font-bold text-white shadow-lg transition hover:bg-amber-700"
          role="status"
        >
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          Mode hors ligne — données en cache affichées
        </button>
      )}

      {isAdmin && remotePolicy?.isMandatory && adminBypassedVersion === remotePolicy.targetVersion && (
        <div
          className="fixed left-3 right-3 top-[calc(env(safe-area-inset-top)+60px)] z-50 mx-auto flex max-w-lg items-center justify-between gap-2 rounded-full border border-amber-300 bg-amber-500 px-4 py-1.5 text-[11px] font-bold text-[#052E2B] shadow-lg"
          role="status"
        >
          <span>
            Verrouillage obligatoire actif pour les utilisateurs (v{APP_VERSION} &lt; v{remotePolicy.targetVersion})
          </span>
          <button
            type="button"
            onClick={() => setAdminBypassedVersion(null)}
            className="shrink-0 underline"
          >
            Aperçu
          </button>
        </div>
      )}

      {effectiveTargetVersion && !dismissed && (
        <div
          className="fixed bottom-[calc(env(safe-area-inset-bottom)+78px)] left-3 right-3 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl border border-[#D9F976]/40 bg-[#052E2B] px-4 py-3 text-white shadow-2xl lg:bottom-6 lg:left-auto lg:right-6"
          role="status"
        >
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#D9F976]">
              Mise à jour disponible ({effectiveTargetVersion})
            </p>
            <p className="mt-0.5 truncate text-[11px] text-white/75">{effectiveNotes}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              disabled={applying}
              onClick={handleApplyUpdate}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#D9F976] px-3 py-1.5 text-[11px] font-bold text-[#052E2B] transition hover:bg-[#CCF25A] disabled:opacity-70"
            >
              <RefreshCw className={`h-3 w-3 ${applying ? 'animate-spin' : ''}`} />
              Mettre à jour
            </button>
            <button
              type="button"
              onClick={() => setDismissed(true)}
              className="rounded-full p-1 text-white/60 hover:bg-white/10 hover:text-white"
              aria-label="Fermer la notification de mise à jour"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
