import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  HardDrive,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  APP_RELEASE_DATE,
  APP_RELEASE_NOTES,
  APP_VERSION,
  type AppVersionInfo,
} from './updateUtils';
import {
  CACHE_UPDATED_EVENT,
  clearPublicCatalogCache,
  clearServiceWorkerCaches,
  formatCacheAge,
  formatCacheBytes,
  getPublicCatalogCacheStats,
  type PublicCatalogCacheStats,
} from '../lib/dataCache';
import { isFirestorePersistentCacheEnabled } from '../lib/firebase';
import { formatDateTime } from '../lib/format';
import { applyAppUpdate, checkForAppUpdate } from './AppUpdateBanner';

interface SystemStatusModalProps {
  open: boolean;
  onClose: () => void;
  onRefreshCatalog: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export function SystemStatusModal({
  open,
  onClose,
  onRefreshCatalog,
  onNotify,
}: SystemStatusModalProps) {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [cacheStats, setCacheStats] = useState<PublicCatalogCacheStats>(() =>
    getPublicCatalogCacheStats()
  );
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateState, setUpdateState] = useState<
    'idle' | 'up_to_date' | 'update_available' | 'offline'
  >('idle');
  const [remoteUpdate, setRemoteUpdate] = useState<AppVersionInfo | null>(null);
  const [lastCheckedIso, setLastCheckedIso] = useState<string | null>(null);
  const [refreshingData, setRefreshingData] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);

  const reloadStats = useCallback(() => {
    setCacheStats(getPublicCatalogCacheStats());
  }, []);

  useEffect(() => {
    if (!open) return;
    reloadStats();
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    const onCacheUpdated = () => reloadStats();
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener(CACHE_UPDATED_EVENT, onCacheUpdated);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener(CACHE_UPDATED_EVENT, onCacheUpdated);
    };
  }, [open, reloadStats]);

  if (!open) return null;

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const result = await checkForAppUpdate();
      setLastCheckedIso(new Date().toISOString());
      setUpdateState(result.status);
      setRemoteUpdate(result.remote || null);
      if (result.status === 'update_available') {
        onNotify(`Nouvelle version disponible (${result.remote?.version || 'mise à jour'}).`);
      } else if (result.status === 'offline') {
        onNotify('Hors ligne — impossible de vérifier les mises à jour pour le moment.');
      } else {
        onNotify(`NokaPharma v${APP_VERSION} est bien à jour.`);
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleApplyUpdate = async () => {
    setApplyingUpdate(true);
    onNotify('Installation de la mise à jour…');
    await applyAppUpdate();
  };

  const handleRefreshData = async () => {
    if (!navigator.onLine) {
      onNotify('Vous êtes hors ligne — les données en cache restent affichées.');
      return;
    }
    setRefreshingData(true);
    try {
      await onRefreshCatalog();
      reloadStats();
    } finally {
      setRefreshingData(false);
    }
  };

  const handleClearCache = async () => {
    setClearingCache(true);
    try {
      clearPublicCatalogCache();
      await clearServiceWorkerCaches();
      reloadStats();
      if (navigator.onLine) {
        await onRefreshCatalog();
        reloadStats();
        onNotify('Cache vidé puis catalogue re-synchronisé.');
      } else {
        onNotify('Cache local vidé. Reconnectez-vous pour recharger le catalogue.');
      }
    } finally {
      setClearingCache(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="system-status-title"
    >
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-3xl border border-[#DCE5E1] bg-white p-5 text-[#0E2421] shadow-2xl sm:p-6 dark:border-[#1E3B37] dark:bg-[#0D1E1C] dark:text-[#ECF4F2]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="system-status-title" className="text-base font-bold tracking-tight sm:text-lg">
              Mises à jour &amp; Cache
            </h2>
            <p className="mt-0.5 text-xs text-[#5E7470] dark:text-[#8FB0AA]">
              Gestion des versions de l’app et des données hors ligne
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#6F8580] transition hover:bg-[#F2F6F4] dark:hover:bg-[#17312E]"
            aria-label="Fermer"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Network & Version status row */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold ${
              isOnline
                ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
            }`}
          >
            {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {isOnline ? 'En ligne' : 'Hors ligne'}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF3F1] px-3 py-1 text-[11px] font-bold text-[#052E2B] dark:bg-[#16332D] dark:text-[#D9F976]">
            Version v{APP_VERSION}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F4F6F5] px-3 py-1 text-[11px] font-semibold text-[#4C6460] dark:bg-[#091514] dark:text-[#9CBAB4]">
            <Database className="h-3.5 w-3.5" />
            {isFirestorePersistentCacheEnabled
              ? 'Cache Firestore IndexedDB actif'
              : 'Cache mémoire actif'}
          </span>
        </div>

        {/* Updates section */}
        <section className="mt-4 rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-4 dark:border-[#1E3B37] dark:bg-[#091614]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#5E7470] dark:text-[#8FB0AA]">
                Mises à jour
              </p>
              <p className="mt-1 text-sm font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                NokaPharma v{APP_VERSION}
              </p>
              <p className="mt-0.5 text-[11px] text-[#68807B] dark:text-[#8FB0AA]">
                Publiée le {APP_RELEASE_DATE}
              </p>
            </div>
            {updateState === 'up_to_date' && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                À jour
              </span>
            )}
            {updateState === 'update_available' && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#D9F976] px-2.5 py-1 text-[11px] font-bold text-[#052E2B]">
                Nouvelle version
              </span>
            )}
          </div>

          <p className="mt-2.5 text-xs leading-relaxed text-[#4C6460] dark:text-[#A4C0BA]">
            {updateState === 'update_available' && remoteUpdate?.releaseNotes
              ? remoteUpdate.releaseNotes
              : APP_RELEASE_NOTES}
          </p>

          {lastCheckedIso && (
            <p className="mt-2 text-[11px] text-[#7A918C]">
              Dernière vérification : {formatDateTime(lastCheckedIso)}
            </p>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={checkingUpdate || applyingUpdate}
              onClick={handleCheckUpdate}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-[#DCE5E1] bg-white px-4 py-2 text-xs font-bold text-[#052E2B] transition hover:bg-[#EEF3F1] disabled:opacity-60 dark:border-[#24443F] dark:bg-[#0E201D] dark:text-[#ECF4F2] dark:hover:bg-[#17312E]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
              {checkingUpdate ? 'Vérification…' : 'Vérifier les mises à jour'}
            </button>

            {updateState === 'update_available' && (
              <button
                type="button"
                disabled={applyingUpdate}
                onClick={handleApplyUpdate}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#052E2B] px-4 py-2 text-xs font-bold text-[#D9F976] transition hover:bg-[#0B3F3B] disabled:opacity-60 dark:bg-[#D9F976] dark:text-[#052E2B]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${applyingUpdate ? 'animate-spin' : ''}`} />
                {applyingUpdate ? 'Mise à jour…' : 'Installer maintenant'}
              </button>
            )}
          </div>
        </section>

        {/* Data cache section */}
        <section className="mt-3 rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-4 dark:border-[#1E3B37] dark:bg-[#091614]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EAF5DE] text-[#052E2B] dark:bg-[#16332D] dark:text-[#D9F976]">
                <HardDrive className="h-4 w-4" />
              </span>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#5E7470] dark:text-[#8FB0AA]">
                  Cache de données local
                </p>
                <p className="text-xs font-semibold text-[#0E2421] dark:text-[#ECF4F2]">
                  {cacheStats.exists
                    ? `${formatCacheBytes(cacheStats.bytes)} · ${
                        cacheStats.isFresh ? 'Données fraîches' : 'Données à actualiser'
                      }`
                    : 'Vide pour le moment'}
                </p>
              </div>
            </div>
            {cacheStats.exists && (
              <span className="text-[11px] font-medium text-[#68807B] dark:text-[#8FB0AA]">
                {formatCacheAge(cacheStats.ageMs)}
              </span>
            )}
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-white p-2.5 dark:bg-[#0E201D]">
              <p className="text-sm font-bold text-[#052E2B] dark:text-[#D9F976]">
                {cacheStats.pharmaciesCount}
              </p>
              <p className="text-[10.5px] text-[#68807B] dark:text-[#8FB0AA]">Officines</p>
            </div>
            <div className="rounded-xl bg-white p-2.5 dark:bg-[#0E201D]">
              <p className="text-sm font-bold text-[#052E2B] dark:text-[#D9F976]">
                {cacheStats.medicationsCount}
              </p>
              <p className="text-[10.5px] text-[#68807B] dark:text-[#8FB0AA]">Médicaments</p>
            </div>
            <div className="rounded-xl bg-white p-2.5 dark:bg-[#0E201D]">
              <p className="text-sm font-bold text-[#052E2B] dark:text-[#D9F976]">
                {cacheStats.plansCount}
              </p>
              <p className="text-[10.5px] text-[#68807B] dark:text-[#8FB0AA]">Offres</p>
            </div>
          </div>

          <p className="mt-2.5 text-[11px] leading-relaxed text-[#5E7470] dark:text-[#8FB0AA]">
            Seul le catalogue public (officines, stocks, prix, tarifs) est mis en cache pour
            un affichage instantané et hors ligne. Vos ordonnances, commandes et comptes ne
            sont jamais stockés dans ce cache local.
          </p>

          {cacheStats.photosStripped && (
            <p className="mt-2 rounded-xl bg-amber-50 px-3 py-1.5 text-[11px] text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
              Optimisation automatique active : les photos volumineuses ne sont pas dupliquées
              dans le cache local pour préserver l’espace de votre appareil.
            </p>
          )}

          {cacheStats.savedAtIso && (
            <p className="mt-2 text-[11px] text-[#7A918C]">
              Dernière synchronisation : {formatDateTime(cacheStats.savedAtIso)}
            </p>
          )}

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={refreshingData || clearingCache}
              onClick={handleRefreshData}
              className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#052E2B] px-4 py-2 text-xs font-bold text-[#D9F976] transition hover:bg-[#0B3F3B] disabled:opacity-60 dark:bg-[#D9F976] dark:text-[#052E2B]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshingData ? 'animate-spin' : ''}`} />
              {refreshingData ? 'Synchronisation…' : 'Actualiser les données'}
            </button>

            <button
              type="button"
              disabled={clearingCache || refreshingData}
              onClick={handleClearCache}
              className="inline-flex items-center justify-center gap-1.5 rounded-full border border-rose-200 bg-white px-4 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-50 disabled:opacity-60 dark:border-rose-900/60 dark:bg-[#0E201D] dark:text-rose-300 dark:hover:bg-rose-950/40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {clearingCache ? 'Nettoyage…' : 'Vider le cache'}
            </button>
          </div>
        </section>

        <button
          type="button"
          onClick={onClose}
          className="mt-4 w-full rounded-full border border-[#DCE5E1] py-2.5 text-xs font-bold text-[#36514C] transition hover:bg-[#F2F6F4] dark:border-[#22423D] dark:text-[#A4C0BA] dark:hover:bg-[#17312E]"
        >
          Fermer
        </button>
      </div>
    </div>
  );
}
