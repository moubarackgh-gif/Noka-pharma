import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  testFirestoreConnection,
} from './lib/firebase';
import { apiFetchJson } from './lib/apiClient';
import { computeDistanceKm, getMedicationStockState, isAdminEmail, maskPhoneNumber } from './lib/format';
import {
  isStorageUnavailableError,
  MAX_FIRESTORE_RX_DATA_URL_CHARS,
  uploadPrivatePrescription,
} from './lib/storage';
import { DEFAULT_PLATFORM_SETTINGS, getSubscriptionHealth, SUGGESTED_DEFAULT_PLANS } from './lib/plans';
import {
  DEFAULT_COUNTRIES_CONFIG,
  formatMoney,
  mergeCountryConfigs,
  resolveCountryConfig,
} from './lib/countryEngine';
import {
  getPushSupportState,
  hasPushAlertBeenSeen,
  rememberPushAlertSeen,
  requestBrowserPushPermission,
  showPushNotification,
  type PushSupportState,
} from './lib/pushNotifications';
import {
  OPEN_SYSTEM_STATUS_EVENT,
  readPublicCatalogCache,
  writePublicCatalogCache,
} from './lib/dataCache';
import type {
  AdminAlertEvent,
  AdminAlertsResponse,
  BillingCycle,
  MySubscriptionsResponse,
  TaxCategory,
} from './shared/apiContracts';
import type {
  AdminPaymentMethod,
  AppNotification,
  AppView,
  AuditLogEntry,
  CartItem,
  CityName,
  CountryConfig,
  EmployeeRecord,
  EmployeeRoleTitle,
  Medication,
  MedicationCategory,
  MobileMoneyTransaction,
  OrderRecord,
  OrderStatus,
  Pharmacy,
  PharmacyPaymentConfig,
  PharmacyPlan,
  PharmacyTaxConfig,
  PlatformSettings,
  PrescriptionPrefill,
  PrescriptionRecord,
  ReportItem,
  StockMovementRecord,
  SubscriptionPaymentRequest,
  SubscriptionPlan,
  UserProfile,
} from './types';
import { AboutServiceView } from './components/AboutServiceView';
import { AdminConsoleView } from './components/AdminConsoleView';
import { AppShell } from './components/AppShell';
import { AppUpdateBanner } from './components/AppUpdateBanner';
import { AssistantView } from './components/AssistantView';
import { BarcodeQrModal } from './components/BarcodeQrModal';
import { CareToolsView } from './components/CareToolsView';
import { CartDrawer, type SubmitOrderGroupPayload } from './components/CartDrawer';
import { CourierView } from './components/CourierView';
import { LegalView } from './components/LegalView';
import { MedicationDetailSheet } from './components/MedicationDetailSheet';
import { MedicationModal } from './components/MedicationModal';
import { NotFoundView } from './components/NotFoundView';
import { OrdersTrackingView } from './components/OrdersTrackingView';
import { PatientDiscoverView } from './components/PatientDiscoverView';
import { PharmaciesDirectoryView } from './components/PharmaciesDirectoryView';
import { PharmacistDashboard } from './components/PharmacistDashboard';
import {
  applyDocumentSeo,
  buildSeoMetadata,
  buildViewPath,
  getPublicSiteOrigin,
  parseAppRoute,
} from './lib/seo';
import { PharmacyOnboardingModal } from './components/PharmacyOnboardingModal';
import { PrescriptionsView } from './components/PrescriptionsView';
import { PricingPlansModal } from './components/PricingPlansModal';
import { SubscriptionCheckoutPanel } from './components/SubscriptionCheckoutPanel';
import { SystemStatusModal } from './components/SystemStatusModal';
import { LocateFixed, MapPin, ShoppingBag, X } from 'lucide-react';
import { projectLatLngToMap, useLiveLocation } from './hooks/useLiveLocation';

function tsToIso(value: unknown): string {
  if (value && typeof value === 'object' && 'toDate' in value) {
    return (value as Timestamp).toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

export default function App() {
  const initialParsedRoute = useMemo(
    () =>
      parseAppRoute(
        typeof window !== 'undefined' ? window.location.pathname : '/',
        DEFAULT_COUNTRIES_CONFIG
      ),
    []
  );
  const [activeView, setActiveView] = useState<AppView>(initialParsedRoute.view);
  const [selectedCity, setSelectedCity] = useState<CityName>(
    initialParsedRoute.country?.city || 'Dakar'
  );
  const [routePathname, setRoutePathname] = useState<string>(
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [globalSearch, setGlobalSearch] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      return new URLSearchParams(window.location.search).get('q') || '';
    } catch {
      return '';
    }
  });

  // Dark mode persisted in localStorage
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('nokapharma_theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('nokapharma_theme', isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [isDark]);

  // Auth state
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);

  const userProfile: UserProfile | null = useMemo(() => {
    if (!fbUser) return null;
    const isAdm = isAdminEmail(fbUser.email);
    return {
      uid: fbUser.uid,
      displayName: fbUser.displayName || fbUser.email?.split('@')[0] || 'Utilisateur',
      email: fbUser.email || '',
      role: isAdm
        ? 'pharmacist'
        : activeView === 'courier'
        ? 'courier'
        : activeView === 'dashboard'
        ? 'pharmacist'
        : 'patient',
      city: selectedCity,
    };
  }, [fbUser, activeView, selectedCity]);

  // Initial public catalog cache (strictly non-PII) for instant startup & offline mode
  const initialCacheRef = useRef<ReturnType<typeof readPublicCatalogCache> | undefined>(undefined);
  if (initialCacheRef.current === undefined) {
    initialCacheRef.current = readPublicCatalogCache();
  }
  const initialCache = initialCacheRef.current;

  // Real Firestore domain state (hydrated from local public cache when available)
  const [loadingCatalog, setLoadingCatalog] = useState(
    () => !(initialCache && (initialCache.pharmacies.length > 0 || initialCache.medications.length > 0))
  );
  const [pharmacies, setPharmacies] = useState<Pharmacy[]>(() => initialCache?.pharmacies ?? []);
  const [medications, setMedications] = useState<Medication[]>(() => initialCache?.medications ?? []);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [transactions, setTransactions] = useState<MobileMoneyTransaction[]>([]);
  const [prescriptions, setPrescriptions] = useState<PrescriptionRecord[]>([]);
  const [stockMovements, setStockMovements] = useState<StockMovementRecord[]>([]);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [subscriptionPlans, setSubscriptionPlans] = useState<SubscriptionPlan[]>(
    () => initialCache?.subscriptionPlans ?? []
  );
  const [appSettings, setAppSettings] = useState<PlatformSettings>(
    () => initialCache?.appSettings ?? DEFAULT_PLATFORM_SETTINGS
  );
  const [countryConfigs, setCountryConfigs] = useState<CountryConfig[]>(DEFAULT_COUNTRIES_CONFIG);
  const [usersDirectory, setUsersDirectory] = useState<UserProfile[]>([]);
  const [adminPaymentMethods, setAdminPaymentMethods] = useState<AdminPaymentMethod[]>([]);
  const [subscriptionRequests, setSubscriptionRequests] = useState<SubscriptionPaymentRequest[]>([]);
  const [prescriptionPrefill, setPrescriptionPrefill] = useState<PrescriptionPrefill | null>(null);

  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('nokapharma_favorites');
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [medModalOpen, setMedModalOpen] = useState(false);
  const [medModalAiMode, setMedModalAiMode] = useState(false);
  const [editingMed, setEditingMed] = useState<Medication | null>(null);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [pricingModalOpen, setPricingModalOpen] = useState(false);
  const [systemStatusOpen, setSystemStatusOpen] = useState(false);
  const [selectedMedDetail, setSelectedMedDetail] = useState<{
    medication: Medication;
    pharmacy: Pharmacy;
  } | null>(null);
  const [qrTarget, setQrTarget] = useState<{
    medication: Medication;
    pharmacyName?: string;
  } | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [subscriptionTabTrigger, setSubscriptionTabTrigger] = useState(0);
  const [pushPermission, setPushPermission] = useState<PushSupportState>(() => getPushSupportState());
  const [adminAlerts, setAdminAlerts] = useState<AdminAlertEvent[]>([]);
  const [mySubs, setMySubs] = useState<MySubscriptionsResponse | null>(null);
  const [personalSubModalOpen, setPersonalSubModalOpen] = useState(false);
  const notifInitRef = useRef(false);
  const adminAlertsInitRef = useRef(false);
  const seenOrderIdsRef = useRef<Set<string> | null>(null);
  const seenRxIdsRef = useRef<Set<string> | null>(null);
  const seenSubReqIdsRef = useRef<Set<string> | null>(null);
  const expiryCheckedRef = useRef<string | null>(null);
  const livePharmaciesLoadedRef = useRef(false);
  const liveCatalogLoadedRef = useRef(false);

  useEffect(() => {
    const onOpenSystemStatus = () => setSystemStatusOpen(true);
    window.addEventListener(OPEN_SYSTEM_STATUS_EVENT, onOpenSystemStatus);
    return () => window.removeEventListener(OPEN_SYSTEM_STATUS_EVENT, onOpenSystemStatus);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 3600);
  }, []);

  useEffect(() => {
    if (!authReady) return;
    testFirestoreConnection();
  }, [authReady]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFbUser(u);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Real-time public pharmacies listener so open/closed status updates live for everyone
  useEffect(() => {
    const q = query(
      collection(db, 'pharmacies'),
      where('verified', 'in', [true, false]),
      limit(60)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const cloudPh: Pharmacy[] = snap.docs.map((d) => {
          const raw = d.data();
          return {
            id: d.id,
            ownerId: raw.ownerId,
            name: raw.name,
            city: raw.city,
            district: raw.district,
            address: raw.address,
            phoneBusiness: raw.phoneBusiness,
            hours: raw.hours,
            isOnDuty: raw.isOnDuty,
            ...(typeof raw.isOpenNow === 'boolean' ? { isOpenNow: raw.isOpenNow } : {}),
            ...(typeof raw.statusChangedAt === 'string' ? { statusChangedAt: raw.statusChangedAt } : {}),
            deliveryFeeXof: raw.deliveryFeeXof,
            deliveryTimeMin: raw.deliveryTimeMin,
            deliveryRadiusKm: raw.deliveryRadiusKm,
            lat: raw.lat,
            lng: raw.lng,
            mapX: raw.mapX,
            mapY: raw.mapY,
            rating: raw.rating,
            verified: raw.verified,
            ...(typeof raw.merchantVerified === 'boolean' ? { merchantVerified: raw.merchantVerified } : {}),
            ...(raw.merchantVerificationStatus ? { merchantVerificationStatus: raw.merchantVerificationStatus } : {}),
            ...(raw.currency ? { currency: raw.currency } : {}),
            ...(Array.isArray(raw.enabledPaymentMethods) ? { enabledPaymentMethods: raw.enabledPaymentMethods } : {}),
            ...(raw.paymentConfig ? { paymentConfig: raw.paymentConfig } : {}),
            ...(raw.taxConfig ? { taxConfig: raw.taxConfig } : {}),
            plan: raw.plan,
            countryCode: raw.countryCode,
            subscriptionStatus: raw.subscriptionStatus,
            subscriptionCycle: raw.subscriptionCycle,
            subscriptionEndsAt: raw.subscriptionEndsAt,
            lastSubscriptionTxId: raw.lastSubscriptionTxId,
            lastSubscriptionPaidAt: raw.lastSubscriptionPaidAt,
          };
        });
        livePharmaciesLoadedRef.current = true;
        setPharmacies(cloudPh);
      },
      (err) => {
        console.warn('Live pharmacies sync:', err);
      }
    );
    return unsub;
  }, []);

  const latestCatalogRef = useRef({
    pharmacies,
    medications,
    subscriptionPlans,
    appSettings,
  });
  latestCatalogRef.current = {
    pharmacies,
    medications,
    subscriptionPlans,
    appSettings,
  };

  // Reusable public catalog fetcher (used on mount, online reconnect, and manual refresh)
  const refreshPublicCatalog = useCallback(
    async (options?: { silent?: boolean }): Promise<boolean> => {
      const current = latestCatalogRef.current;
      if (!options?.silent) {
        setLoadingCatalog(
          (prev) => prev || (current.pharmacies.length === 0 && current.medications.length === 0)
        );
      }
      try {
        const [phSnap, medSnap, plansSnap, settingsSnap, countriesSnap] = await Promise.all([
          !options?.silent
            ? getDocs(query(collection(db, 'pharmacies'), where('verified', 'in', [true, false]), limit(60))).catch(() => null)
            : Promise.resolve(null),
          getDocs(query(collection(db, 'medications'), where('stockQty', '>=', 0), limit(150))),
          getDocs(query(collection(db, 'subscriptionPlans'), limit(30))).catch(() => null),
          getDoc(doc(db, 'appSettings', 'global')).catch(() => null),
          getDocs(query(collection(db, 'countryConfigs'), limit(100))).catch(() => null),
        ]);

        let nextPharmacies = latestCatalogRef.current.pharmacies;
        if (phSnap) {
          nextPharmacies = phSnap.docs.map((d) => {
            const raw = d.data();
            return {
              id: d.id,
              ownerId: raw.ownerId,
              name: raw.name,
              city: raw.city,
              district: raw.district,
              address: raw.address,
              phoneBusiness: raw.phoneBusiness,
              hours: raw.hours,
              isOnDuty: raw.isOnDuty,
              ...(typeof raw.isOpenNow === 'boolean' ? { isOpenNow: raw.isOpenNow } : {}),
              ...(typeof raw.statusChangedAt === 'string' ? { statusChangedAt: raw.statusChangedAt } : {}),
              deliveryFeeXof: raw.deliveryFeeXof,
              deliveryTimeMin: raw.deliveryTimeMin,
              deliveryRadiusKm: raw.deliveryRadiusKm,
              lat: raw.lat,
              lng: raw.lng,
              mapX: raw.mapX,
              mapY: raw.mapY,
              rating: raw.rating,
              verified: raw.verified,
              ...(typeof raw.merchantVerified === 'boolean' ? { merchantVerified: raw.merchantVerified } : {}),
              ...(raw.merchantVerificationStatus ? { merchantVerificationStatus: raw.merchantVerificationStatus } : {}),
              ...(raw.currency ? { currency: raw.currency } : {}),
              ...(Array.isArray(raw.enabledPaymentMethods) ? { enabledPaymentMethods: raw.enabledPaymentMethods } : {}),
              ...(raw.paymentConfig ? { paymentConfig: raw.paymentConfig } : {}),
              ...(raw.taxConfig ? { taxConfig: raw.taxConfig } : {}),
              plan: raw.plan,
              countryCode: raw.countryCode,
              subscriptionStatus: raw.subscriptionStatus,
              subscriptionCycle: raw.subscriptionCycle,
              subscriptionEndsAt: raw.subscriptionEndsAt,
              lastSubscriptionTxId: raw.lastSubscriptionTxId,
              lastSubscriptionPaidAt: raw.lastSubscriptionPaidAt,
            };
          });
          livePharmaciesLoadedRef.current = true;
          setPharmacies(nextPharmacies);
        }

        let nextPlans = latestCatalogRef.current.subscriptionPlans;
        if (plansSnap) {
          nextPlans = plansSnap.docs
            .map((d) => {
              const r = d.data();
              return {
                id: d.id,
                name: String(r.name || d.id),
                description: String(r.description || ''),
                monthlyPriceXof: Number(r.monthlyPriceXof || 0),
                annualPriceXof: Number(r.annualPriceXof || 0),
                currency: String(r.currency || 'XOF'),
                maxMedications: Number(r.maxMedications ?? 0),
                maxEmployees: Number(r.maxEmployees ?? 0),
                maxBranches: Number(r.maxBranches ?? 1),
                commissionPercent: Number(r.commissionPercent ?? 0),
                features: Array.isArray(r.features) ? r.features.map(String) : [],
                ...(r.badgeLabel ? { badgeLabel: String(r.badgeLabel) } : {}),
                active: r.active !== false,
                highlighted: Boolean(r.highlighted),
                sortOrder: Number(r.sortOrder ?? 0),
                updatedAtIso: tsToIso(r.updatedAt),
              };
            })
            .sort((a, b) => a.sortOrder - b.sortOrder || a.monthlyPriceXof - b.monthlyPriceXof);
          setSubscriptionPlans(nextPlans);
        }

        let nextSettings = latestCatalogRef.current.appSettings;
        if (settingsSnap && settingsSnap.exists()) {
          const s = settingsSnap.data();
          nextSettings = {
            id: 'global',
            appName: String(s.appName || 'NokaPharma'),
            supportEmail: String(s.supportEmail || ''),
            supportPhone: String(s.supportPhone || ''),
            defaultCurrency: String(s.defaultCurrency || 'XOF'),
            defaultTrialDays: Number(s.defaultTrialDays ?? 14),
            maintenanceMode: Boolean(s.maintenanceMode),
            maintenanceMessage: typeof s.maintenanceMessage === 'string' ? s.maintenanceMessage : '',
            registrationsOpen: s.registrationsOpen !== false,
            defaultPlanId: String(s.defaultPlanId || 'pro'),
            disabledProviders: Array.isArray(s.disabledProviders) ? s.disabledProviders : [],
            zeroCommissionEnforced: s.zeroCommissionEnforced !== false,
            providerFeeDisclaimer:
              typeof s.providerFeeDisclaimer === 'string'
                ? s.providerFeeDisclaimer
                : DEFAULT_PLATFORM_SETTINGS.providerFeeDisclaimer,
            latestVersion: typeof s.latestVersion === 'string' ? s.latestVersion : '',
            minRequiredVersion:
              typeof s.minRequiredVersion === 'string' ? s.minRequiredVersion : '',
            forceUpdate: Boolean(s.forceUpdate),
            updateReleaseNotes:
              typeof s.updateReleaseNotes === 'string' ? s.updateReleaseNotes : '',
            updateStoreUrl: typeof s.updateStoreUrl === 'string' ? s.updateStoreUrl : '',
            updatedAtIso: tsToIso(s.updatedAt),
          };
          setAppSettings(nextSettings);
        }

        if (countriesSnap && !countriesSnap.empty) {
          const overrides = countriesSnap.docs.map((d) => ({
            ...d.data(),
            code: d.id,
          })) as Partial<CountryConfig>[];
          setCountryConfigs(mergeCountryConfigs(DEFAULT_COUNTRIES_CONFIG, overrides));
        } else {
          fetch('/api/countries')
            .then((r) => (r.ok ? r.json() : null))
            .then((d: { countries?: CountryConfig[] } | null) => {
              if (d?.countries && d.countries.length > 0) {
                setCountryConfigs(mergeCountryConfigs(DEFAULT_COUNTRIES_CONFIG, d.countries));
              }
            })
            .catch(() => undefined);
        }

        const cloudMeds: Medication[] = medSnap.docs.map((d) => {
          const raw = d.data();
          return {
            id: d.id,
            pharmacyId: raw.pharmacyId,
            ownerId: raw.ownerId,
            name: raw.name,
            genericName: raw.genericName,
            category: raw.category,
            dosage: raw.dosage,
            form: raw.form,
            priceXof: raw.priceXof,
            stockQty: raw.stockQty,
            lowStockThreshold: raw.lowStockThreshold,
            batchNumber: raw.batchNumber,
            expiryDate: raw.expiryDate,
            requiresPrescription: raw.requiresPrescription,
            ...(typeof raw.taxExempt === 'boolean' ? { taxExempt: raw.taxExempt } : {}),
            ...(raw.taxCategory ? { taxCategory: raw.taxCategory as TaxCategory } : {}),
            description: raw.description,
            barcode: raw.barcode,
            photoDataUrl: typeof raw.photoDataUrl === 'string' && raw.photoDataUrl ? raw.photoDataUrl : undefined,
            blockedExpired: raw.blockedExpired,
          };
        });
        liveCatalogLoadedRef.current = true;
        setMedications(cloudMeds);

        writePublicCatalogCache({
          pharmacies: nextPharmacies,
          medications: cloudMeds,
          subscriptionPlans: nextPlans,
          appSettings: nextSettings,
        });

        if (!options?.silent) {
          showToast('Catalogue actualisé et mis en cache.');
        }
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const isTransient =
          /auth\/network-request-failed|offline|unavailable|network|fetch/i.test(msg);
        console.warn('Public catalog sync:', err);
        if (!options?.silent) {
          showToast(
            isTransient
              ? 'Connexion instable — données en cache conservées.'
              : 'Impossible d’actualiser le catalogue pour le moment.'
          );
        }
        return false;
      } finally {
        setLoadingCatalog(false);
      }
    },
    [showToast]
  );

  // Load real public medications, plans & global settings on mount and reconnect
  useEffect(() => {
    let active = true;
    let retryScheduled = false;
    let retryTimer: number | undefined;

    const runInitialLoad = async () => {
      const ok = await refreshPublicCatalog({ silent: true });
      if (!ok && active && !retryScheduled && navigator.onLine) {
        retryScheduled = true;
        retryTimer = window.setTimeout(() => {
          if (active && navigator.onLine) {
            refreshPublicCatalog({ silent: true });
          }
        }, 2500);
      }
    };

    const onOnline = () => {
      if (active) {
        retryScheduled = false;
        refreshPublicCatalog({ silent: true });
      }
    };

    runInitialLoad();
    window.addEventListener('online', onOnline);
    return () => {
      active = false;
      if (retryTimer) window.clearTimeout(retryTimer);
      window.removeEventListener('online', onOnline);
    };
  }, [refreshPublicCatalog]);

  // Persist strictly non-PII public catalog whenever live Firestore snapshots update
  useEffect(() => {
    if (!livePharmaciesLoadedRef.current && !liveCatalogLoadedRef.current) return;
    if (pharmacies.length === 0 && medications.length === 0 && subscriptionPlans.length === 0) return;
    const timer = window.setTimeout(() => {
      writePublicCatalogCache({
        pharmacies,
        medications,
        subscriptionPlans,
        appSettings,
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [pharmacies, medications, subscriptionPlans, appSettings]);

  // Real-time public listeners: admin payment methods, medications, plans & global settings
  useEffect(() => {
    const unsubMethods = onSnapshot(
      query(collection(db, 'adminPaymentMethods'), limit(30)),
      (snap) => {
        const methods: AdminPaymentMethod[] = snap.docs
          .map((d) => {
            const r = d.data();
            return {
              id: d.id,
              label: String(r.label || ''),
              providerType: (r.providerType || 'other') as AdminPaymentMethod['providerType'],
              phone: String(r.phone || ''),
              accountName: String(r.accountName || ''),
              ...(typeof r.instructions === 'string' && r.instructions
                ? { instructions: r.instructions }
                : {}),
              active: r.active !== false,
              sortOrder: Number(r.sortOrder ?? 0),
              createdAtIso: tsToIso(r.createdAt),
              updatedAtIso: tsToIso(r.updatedAt),
            };
          })
          .sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label));
        setAdminPaymentMethods(methods);
      },
      (err) => console.warn('Live adminPaymentMethods sync:', err)
    );

    const unsubMeds = onSnapshot(
      query(collection(db, 'medications'), where('stockQty', '>=', 0), limit(150)),
      (snap) => {
        const cloudMeds: Medication[] = snap.docs.map((d) => {
          const raw = d.data();
          return {
            id: d.id,
            pharmacyId: raw.pharmacyId,
            ownerId: raw.ownerId,
            name: raw.name,
            genericName: raw.genericName,
            category: raw.category,
            dosage: raw.dosage,
            form: raw.form,
            priceXof: raw.priceXof,
            stockQty: raw.stockQty,
            lowStockThreshold: raw.lowStockThreshold,
            batchNumber: raw.batchNumber,
            expiryDate: raw.expiryDate,
            requiresPrescription: raw.requiresPrescription,
            ...(typeof raw.taxExempt === 'boolean' ? { taxExempt: raw.taxExempt } : {}),
            ...(raw.taxCategory ? { taxCategory: raw.taxCategory as TaxCategory } : {}),
            description: raw.description,
            barcode: raw.barcode,
            photoDataUrl:
              typeof raw.photoDataUrl === 'string' && raw.photoDataUrl ? raw.photoDataUrl : undefined,
            blockedExpired: raw.blockedExpired,
          };
        });
        liveCatalogLoadedRef.current = true;
        setMedications(cloudMeds);
        setLoadingCatalog(false);
      },
      (err) => console.warn('Live medications sync:', err)
    );

    const unsubPlans = onSnapshot(
      query(collection(db, 'subscriptionPlans'), limit(30)),
      (snap) => {
        const nextPlans: SubscriptionPlan[] = snap.docs
          .map((d) => {
            const r = d.data();
            return {
              id: d.id,
              name: String(r.name || d.id),
              description: String(r.description || ''),
              monthlyPriceXof: Number(r.monthlyPriceXof || 0),
              annualPriceXof: Number(r.annualPriceXof || 0),
              currency: String(r.currency || 'XOF'),
              maxMedications: Number(r.maxMedications ?? 0),
              maxEmployees: Number(r.maxEmployees ?? 0),
              maxBranches: Number(r.maxBranches ?? 1),
              commissionPercent: Number(r.commissionPercent ?? 0),
              features: Array.isArray(r.features) ? r.features.map(String) : [],
              ...(r.badgeLabel ? { badgeLabel: String(r.badgeLabel) } : {}),
              active: r.active !== false,
              highlighted: Boolean(r.highlighted),
              sortOrder: Number(r.sortOrder ?? 0),
              updatedAtIso: tsToIso(r.updatedAt),
            };
          })
          .sort((a, b) => a.sortOrder - b.sortOrder || a.monthlyPriceXof - b.monthlyPriceXof);
        setSubscriptionPlans(nextPlans);
      },
      (err) => console.warn('Live plans sync:', err)
    );

    const unsubSettings = onSnapshot(
      doc(db, 'appSettings', 'global'),
      (snap) => {
        if (!snap.exists()) return;
        const s = snap.data();
        setAppSettings({
          id: 'global',
          appName: String(s.appName || 'NokaPharma'),
          supportEmail: String(s.supportEmail || ''),
          supportPhone: String(s.supportPhone || ''),
          defaultCurrency: String(s.defaultCurrency || 'XOF'),
          defaultTrialDays: Number(s.defaultTrialDays ?? 14),
          maintenanceMode: Boolean(s.maintenanceMode),
          maintenanceMessage: typeof s.maintenanceMessage === 'string' ? s.maintenanceMessage : '',
          registrationsOpen: s.registrationsOpen !== false,
          defaultPlanId: String(s.defaultPlanId || 'pro'),
          disabledProviders: Array.isArray(s.disabledProviders) ? s.disabledProviders : [],
          zeroCommissionEnforced: s.zeroCommissionEnforced !== false,
          providerFeeDisclaimer:
            typeof s.providerFeeDisclaimer === 'string'
              ? s.providerFeeDisclaimer
              : DEFAULT_PLATFORM_SETTINGS.providerFeeDisclaimer,
          latestVersion: typeof s.latestVersion === 'string' ? s.latestVersion : '',
          minRequiredVersion:
            typeof s.minRequiredVersion === 'string' ? s.minRequiredVersion : '',
          forceUpdate: Boolean(s.forceUpdate),
          updateReleaseNotes:
            typeof s.updateReleaseNotes === 'string' ? s.updateReleaseNotes : '',
          updateStoreUrl: typeof s.updateStoreUrl === 'string' ? s.updateStoreUrl : '',
          updatedAtIso: tsToIso(s.updatedAt),
        });
      },
      (err) => console.warn('Live appSettings sync:', err)
    );

    return () => {
      unsubMethods();
      unsubMeds();
      unsubPlans();
      unsubSettings();
    };
  }, []);

  // Real-time authenticated user workspace (orders, prescriptions, transactions, subscription requests, stock, team, admin)
  useEffect(() => {
    if (!authReady || !fbUser) {
      setOrders([]);
      setTransactions([]);
      setPrescriptions([]);
      setStockMovements([]);
      setEmployees([]);
      setNotifications([]);
      setReports([]);
      setAuditLogs([]);
      setUsersDirectory([]);
      setSubscriptionRequests([]);
      seenOrderIdsRef.current = null;
      seenRxIdsRef.current = null;
      seenSubReqIdsRef.current = null;
      return;
    }

    const uid = fbUser.uid;
    const isAdmin = isAdminEmail(fbUser.email);
    const unsubs: Array<() => void> = [];

    const mapOrder = (id: string, r: Record<string, unknown>): OrderRecord => ({
      id,
      reference: String(r.reference || ''),
      patientId: String(r.patientId || ''),
      patientName: String(r.patientName || ''),
      patientPhone: String(r.patientPhone || ''),
      pharmacyId: String(r.pharmacyId || ''),
      pharmacyOwnerId: String(r.pharmacyOwnerId || ''),
      pharmacyName: String(r.pharmacyName || ''),
      deliveryMode: r.deliveryMode as OrderRecord['deliveryMode'],
      deliveryAddress: String(r.deliveryAddress || ''),
      city: r.city as OrderRecord['city'],
      courierName: r.courierName as string | undefined,
      assignedCourierId: (r.assignedCourierId || r.courierId) as string | undefined,
      paymentMethod: r.paymentMethod as OrderRecord['paymentMethod'],
      paymentPhone: String(r.paymentPhone || ''),
      paymentStatus: r.paymentStatus as OrderRecord['paymentStatus'],
      paymentMode: r.paymentMode as OrderRecord['paymentMode'],
      receiptNumber: r.receiptNumber as string | undefined,
      prescriptionId: r.prescriptionId as string | undefined,
      otpVerified: r.otpVerified as boolean | undefined,
      deliveryProofNote: r.deliveryProofNote as string | undefined,
      paymentTxRef: String(r.paymentTxRef || ''),
      itemsCount: Number(r.itemsCount || 0),
      itemsSummary: String(r.itemsSummary || ''),
      subtotalXof: Number(r.subtotalXof || 0),
      deliveryFeeXof: Number(r.deliveryFeeXof || 0),
      taxTotalXof: r.taxTotalXof as number | undefined,
      taxRuleSnapshot: r.taxRuleSnapshot as OrderRecord['taxRuleSnapshot'],
      countryCode: r.countryCode as string | undefined,
      currency: r.currency as string | undefined,
      paymentFlow: r.paymentFlow as OrderRecord['paymentFlow'],
      nokaCommissionXof: 0 as const,
      manualTransferRef: r.manualTransferRef as string | undefined,
      manualReceiverPhone: r.manualReceiverPhone as string | undefined,
      checkoutBatchId: r.checkoutBatchId as string | undefined,
      totalXof: Number(r.totalXof || 0),
      status: r.status as OrderRecord['status'],
      createdAtIso: tsToIso(r.createdAt),
      ...(typeof r.patientLat === 'number' ? { patientLat: r.patientLat } : {}),
      ...(typeof r.patientLng === 'number' ? { patientLng: r.patientLng } : {}),
      ...(typeof r.patientAccuracyM === 'number' ? { patientAccuracyM: r.patientAccuracyM } : {}),
      ...(typeof r.patientLocationUpdatedAt === 'string'
        ? { patientLocationUpdatedAt: r.patientLocationUpdatedAt }
        : {}),
    });

    const mapRx = (id: string, r: Record<string, unknown>): PrescriptionRecord => ({
      id,
      reference: String(r.reference || ''),
      patientId: String(r.patientId || ''),
      patientName: String(r.patientName || ''),
      pharmacyId: String(r.pharmacyId || ''),
      pharmacyOwnerId: String(r.pharmacyOwnerId || ''),
      pharmacyName: String(r.pharmacyName || ''),
      fileName: String(r.fileName || ''),
      mimeType: r.mimeType as PrescriptionRecord['mimeType'],
      storagePath: r.storagePath as string | undefined,
      filePreviewDataUrl: r.filePreviewDataUrl as string | undefined,
      medicationNames: String(r.medicationNames || ''),
      notes: r.notes as string | undefined,
      status: r.status as PrescriptionRecord['status'],
      reviewedBy: r.reviewedBy as string | undefined,
      reviewNote: r.reviewNote as string | undefined,
      createdAtIso: tsToIso(r.createdAt),
      updatedAtIso: tsToIso(r.updatedAt),
    });

    const mapTx = (id: string, r: Record<string, unknown>): MobileMoneyTransaction => ({
      id,
      orderId: String(r.orderId || ''),
      orderRef: String(r.orderRef || ''),
      pharmacyId: String(r.pharmacyId || ''),
      pharmacyOwnerId: String(r.pharmacyOwnerId || ''),
      provider: r.provider as MobileMoneyTransaction['provider'],
      paymentFlow: r.paymentFlow as MobileMoneyTransaction['paymentFlow'],
      countryCode: r.countryCode as string | undefined,
      currency: r.currency as string | undefined,
      nokaCommissionXof: 0 as const,
      manualTransferRef: r.manualTransferRef as string | undefined,
      amountXof: Number(r.amountXof || 0),
      status: r.status as MobileMoneyTransaction['status'],
      customerPhoneMasked: String(r.customerPhoneMasked || ''),
      mode: r.mode as MobileMoneyTransaction['mode'],
      receiptNumber: r.receiptNumber as string | undefined,
      createdAtIso: tsToIso(r.createdAt),
    });

    const mapSubReq = (id: string, r: Record<string, unknown>): SubscriptionPaymentRequest => {
      const req: SubscriptionPaymentRequest = {
        id,
        reference: String(r.reference || ''),
        requesterUid: String(r.requesterUid || ''),
        requesterName: String(r.requesterName || ''),
        requesterEmail: String(r.requesterEmail || ''),
        pharmacyId: String(r.pharmacyId || ''),
        pharmacyName: String(r.pharmacyName || ''),
        planId: String(r.planId || ''),
        planName: String(r.planName || ''),
        billingCycle: (r.billingCycle === 'annual' ? 'annual' : 'monthly') as BillingCycle,
        periodDays: Number(r.periodDays || 30),
        amountXof: Number(r.amountXof || 0),
        currency: String(r.currency || 'XOF'),
        paymentMethodId: String(r.paymentMethodId || ''),
        paymentMethodLabel: String(r.paymentMethodLabel || ''),
        paymentMethodPhone: String(r.paymentMethodPhone || ''),
        senderPhone: String(r.senderPhone || ''),
        proofDataUrl: String(r.proofDataUrl || ''),
        proofFileName: String(r.proofFileName || ''),
        status: (r.status === 'approved' || r.status === 'rejected' ? r.status : 'pending') as SubscriptionPaymentRequest['status'],
        createdAtIso: tsToIso(r.createdAt),
        updatedAtIso: tsToIso(r.updatedAt),
      };
      if (typeof r.transferRef === 'string' && r.transferRef) req.transferRef = r.transferRef;
      if (typeof r.note === 'string' && r.note) req.note = r.note;
      if (typeof r.adminNote === 'string' && r.adminNote) req.adminNote = r.adminNote;
      if (typeof r.reviewedBy === 'string' && r.reviewedBy) req.reviewedBy = r.reviewedBy;
      if (typeof r.approvedEndsAt === 'string' && r.approvedEndsAt) req.approvedEndsAt = r.approvedEndsAt;
      return req;
    };

    // Live orders (merged across patient / pharmacyOwner / courier / admin)
    const orderBuckets: Record<string, Map<string, OrderRecord>> = {};
    const orderBucketReady = new Set<string>();
    const expectedOrderBuckets = isAdmin ? ['admin'] : ['pat', 'pha', 'cou'];
    const flushOrders = () => {
      const merged = new Map<string, OrderRecord>();
      Object.values(orderBuckets).forEach((b) => b.forEach((v, k) => merged.set(k, v)));
      const sorted = Array.from(merged.values()).sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
      setOrders(sorted);

      if (expectedOrderBuckets.every((k) => orderBucketReady.has(k))) {
        if (!seenOrderIdsRef.current) {
          seenOrderIdsRef.current = new Set(sorted.map((o) => o.id));
        } else {
          sorted.forEach((o) => {
            if (!seenOrderIdsRef.current!.has(o.id)) {
              seenOrderIdsRef.current!.add(o.id);
              if (o.pharmacyOwnerId === uid || (isAdmin && o.patientId !== uid)) {
                const title = `Nouvelle commande ${o.reference}`;
                const body = `${o.patientName} · ${o.pharmacyName} (${o.totalXof.toLocaleString('fr-FR')} ${o.currency || 'XOF'})`;
                showToast(`${title} — ${body}`);
                showPushNotification({ id: `order:${o.id}`, title, body, url: '/' });
              }
            }
          });
        }
      }
    };

    const bindOrderQuery = (key: string, qRef: ReturnType<typeof query>) => {
      orderBuckets[key] = new Map();
      unsubs.push(
        onSnapshot(
          qRef,
          (snap) => {
            const m = new Map<string, OrderRecord>();
            snap.docs.forEach((d) => m.set(d.id, mapOrder(d.id, d.data() as Record<string, unknown>)));
            orderBuckets[key] = m;
            orderBucketReady.add(key);
            flushOrders();
          },
          (err) => console.warn(`Live orders (${key}) sync:`, err)
        )
      );
    };
    if (isAdmin) {
      bindOrderQuery('admin', query(collection(db, 'orders'), limit(120)));
    } else {
      bindOrderQuery('pat', query(collection(db, 'orders'), where('patientId', '==', uid), limit(40)));
      bindOrderQuery('pha', query(collection(db, 'orders'), where('pharmacyOwnerId', '==', uid), limit(60)));
      bindOrderQuery('cou', query(collection(db, 'orders'), where('assignedCourierId', '==', uid), limit(40)));
    }

    // Live prescriptions (merged across patient / pharmacyOwner / admin)
    const rxBuckets: Record<string, Map<string, PrescriptionRecord>> = {};
    const rxBucketReady = new Set<string>();
    const expectedRxBuckets = isAdmin ? ['admin'] : ['pat', 'pha'];
    const flushRx = () => {
      const merged = new Map<string, PrescriptionRecord>();
      Object.values(rxBuckets).forEach((b) => b.forEach((v, k) => merged.set(k, v)));
      const sorted = Array.from(merged.values()).sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
      setPrescriptions(sorted);

      if (expectedRxBuckets.every((k) => rxBucketReady.has(k))) {
        if (!seenRxIdsRef.current) {
          seenRxIdsRef.current = new Set(sorted.map((r) => r.id));
        } else {
          sorted.forEach((r) => {
            if (!seenRxIdsRef.current!.has(r.id)) {
              seenRxIdsRef.current!.add(r.id);
              if (r.pharmacyOwnerId === uid || (isAdmin && r.patientId !== uid)) {
                const title = `Nouvelle ordonnance ${r.reference}`;
                const body = `${r.patientName} → ${r.pharmacyName} : ${r.medicationNames}`;
                showToast(`${title} — ${body}`);
                showPushNotification({ id: `rx:${r.id}`, title, body, url: '/' });
              }
            }
          });
        }
      }
    };
    const bindRxQuery = (key: string, qRef: ReturnType<typeof query>) => {
      rxBuckets[key] = new Map();
      unsubs.push(
        onSnapshot(
          qRef,
          (snap) => {
            const m = new Map<string, PrescriptionRecord>();
            snap.docs.forEach((d) => m.set(d.id, mapRx(d.id, d.data() as Record<string, unknown>)));
            rxBuckets[key] = m;
            rxBucketReady.add(key);
            flushRx();
          },
          (err) => console.warn(`Live prescriptions (${key}) sync:`, err)
        )
      );
    };
    if (isAdmin) {
      bindRxQuery('admin', query(collection(db, 'prescriptions'), limit(120)));
    } else {
      bindRxQuery('pat', query(collection(db, 'prescriptions'), where('patientId', '==', uid), limit(40)));
      bindRxQuery('pha', query(collection(db, 'prescriptions'), where('pharmacyOwnerId', '==', uid), limit(60)));
    }

    // Live transactions
    unsubs.push(
      onSnapshot(
        isAdmin
          ? query(collection(db, 'transactions'), limit(120))
          : query(collection(db, 'transactions'), where('pharmacyOwnerId', '==', uid), limit(60)),
        (snap) => {
          const list = snap.docs
            .map((d) => mapTx(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
          setTransactions(list);
        },
        (err) => console.warn('Live transactions sync:', err)
      )
    );

    // Live subscription payment proof requests (admin sees all; users see their own)
    unsubs.push(
      onSnapshot(
        isAdmin
          ? query(collection(db, 'subscriptionRequests'), limit(120))
          : query(collection(db, 'subscriptionRequests'), where('requesterUid', '==', uid), limit(40)),
        (snap) => {
          const list = snap.docs
            .map((d) => mapSubReq(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
          setSubscriptionRequests(list);

          if (!seenSubReqIdsRef.current) {
            seenSubReqIdsRef.current = new Set(list.map((r) => r.id));
          } else if (isAdmin) {
            list.forEach((r) => {
              if (!seenSubReqIdsRef.current!.has(r.id) && r.status === 'pending') {
                seenSubReqIdsRef.current!.add(r.id);
                const title = `Preuve d’abonnement reçue`;
                const body = `${r.pharmacyName} · ${r.planName} (${r.amountXof.toLocaleString('fr-FR')} ${r.currency})`;
                showToast(`${title} — ${body}`);
                showPushNotification({ id: `subreq:${r.id}`, title, body, url: '/' });
              }
            });
          }
        },
        (err) => console.warn('Live subscriptionRequests sync:', err)
      )
    );

    // Live stock movements & employees (pharmacy owner)
    unsubs.push(
      onSnapshot(
        query(collection(db, 'stockMovements'), where('pharmacyOwnerId', '==', uid), limit(60)),
        (snap) => {
          setStockMovements(
            snap.docs
              .map((d) => {
                const r = d.data();
                return {
                  id: d.id,
                  pharmacyId: r.pharmacyId,
                  pharmacyOwnerId: r.pharmacyOwnerId,
                  medicationId: r.medicationId,
                  medicationName: r.medicationName,
                  batchNumber: r.batchNumber,
                  type: r.type,
                  quantityDelta: r.quantityDelta,
                  newQty: r.newQty,
                  actorName: r.actorName,
                  reason: r.reason,
                  createdAtIso: tsToIso(r.createdAt),
                } as StockMovementRecord;
              })
              .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso))
          );
        },
        (err) => console.warn('Live stockMovements sync:', err)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'employees'), where('pharmacyOwnerId', '==', uid), limit(40)),
        (snap) => {
          setEmployees(
            snap.docs
              .map((d) => {
                const r = d.data();
                return {
                  id: d.id,
                  pharmacyId: r.pharmacyId,
                  pharmacyOwnerId: r.pharmacyOwnerId,
                  fullName: r.fullName,
                  roleTitle: r.roleTitle,
                  email: r.email,
                  active: r.active,
                  createdAtIso: tsToIso(r.createdAt),
                } as EmployeeRecord;
              })
              .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso))
          );
        },
        (err) => console.warn('Live employees sync:', err)
      )
    );

    // Admin live listeners: reports, auditLogs, users
    if (isAdmin) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'reports'), limit(60)),
          (snap) => {
            setReports(
              snap.docs
                .map((d) => {
                  const r = d.data();
                  return {
                    id: d.id,
                    reporterId: r.reporterId,
                    subject: r.subject,
                    description: r.description,
                    status: r.status,
                    createdAtIso: tsToIso(r.createdAt),
                  } as ReportItem;
                })
                .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso))
            );
          },
          (err) => console.warn('Live reports sync:', err)
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'auditLogs'), limit(80)),
          (snap) => {
            setAuditLogs(
              snap.docs
                .map((d) => {
                  const r = d.data();
                  return {
                    id: d.id,
                    actorId: r.actorId,
                    actorName: r.actorName,
                    action: r.action,
                    targetType: r.targetType,
                    targetId: r.targetId,
                    detail: r.detail,
                    createdAtIso: tsToIso(r.createdAt),
                  } as AuditLogEntry;
                })
                .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso))
            );
          },
          (err) => console.warn('Live auditLogs sync:', err)
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'users'), limit(120)),
          (snap) => {
            setUsersDirectory(
              snap.docs.map((d) => {
                const r = d.data();
                return {
                  uid: d.id,
                  displayName: String(r.displayName || 'Utilisateur'),
                  email: String(r.email || ''),
                  role: r.role === 'pharmacist' || r.role === 'courier' ? r.role : 'patient',
                  city: String(r.city || ''),
                };
              })
            );
          },
          (err) => console.warn('Live users sync:', err)
        )
      );
    }

    // One-shot favorites hydration
    getDocs(query(collection(db, 'favorites', uid, 'items'), limit(80)))
      .then((favSnap) => {
        if (!favSnap.empty) {
          const cloudFavs = favSnap.docs.map((d) => d.id);
          setFavoriteIds(cloudFavs);
          try {
            localStorage.setItem('nokapharma_favorites', JSON.stringify(cloudFavs));
          } catch {
            // ignore
          }
        }
      })
      .catch(() => undefined);

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, fbUser, showToast]);

  const isAdminUser = Boolean(fbUser && isAdminEmail(fbUser.email));

  // Sync already-granted browser push status when signed in
  useEffect(() => {
    if (!authReady || !fbUser) return;
    const perm = getPushSupportState();
    setPushPermission(perm);
    if (perm === 'granted') {
      apiFetchJson('/api/push/register', {
        method: 'POST',
        auth: 'required',
        body: { permission: 'granted' },
      }).catch(() => undefined);
    }
  }, [authReady, fbUser]);

  // Real-time notifications listener + OS push delivery for every signed-in user
  useEffect(() => {
    if (!authReady || !fbUser) {
      notifInitRef.current = false;
      return;
    }
    const q = query(
      collection(db, 'notifications'),
      where('recipientId', '==', fbUser.uid),
      limit(40)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: AppNotification[] = snap.docs
          .map((d) => {
            const r = d.data();
            return {
              id: d.id,
              recipientId: r.recipientId,
              title: r.title,
              body: r.body,
              category: r.category,
              read: Boolean(r.read),
              createdAtIso: tsToIso(r.createdAt),
            };
          })
          .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));

        setNotifications(items);

        if (!notifInitRef.current) {
          items.forEach((n) => rememberPushAlertSeen(`notif:${n.id}`));
          notifInitRef.current = true;
          return;
        }

        items
          .filter((n) => !n.read && !hasPushAlertBeenSeen(`notif:${n.id}`))
          .forEach((n) => {
            showToast(`${n.title} — ${n.body}`);
            showPushNotification({
              id: `notif:${n.id}`,
              title: n.title,
              body: n.body,
              url: '/',
            });
          });
      },
      (err) => {
        console.warn('Notifications live listener:', err);
      }
    );
    return unsub;
  }, [authReady, fbUser, showToast]);

  const fetchAdminAlerts = useCallback(async () => {
    if (!fbUser || !isAdminUser) return;
    try {
      const data = await apiFetchJson<AdminAlertsResponse>('/api/admin/alerts', {
        auth: 'required',
      });
      const list = Array.isArray(data.alerts) ? data.alerts : [];
      setAdminAlerts(list);

      if (!adminAlertsInitRef.current) {
        list.forEach((a) => rememberPushAlertSeen(`admin:${a.id}`));
        adminAlertsInitRef.current = true;
        return;
      }

      list
        .filter((a) => !hasPushAlertBeenSeen(`admin:${a.id}`))
        .forEach((a) => {
          showPushNotification({
            id: `admin:${a.id}`,
            title: `[Admin] ${a.title}`,
            body: a.body,
            url: '/',
          });
          showToast(`${a.title} — ${a.body}`);
        });
    } catch (err) {
      console.warn('Admin alerts sync:', err);
    }
  }, [fbUser, isAdminUser, showToast]);

  const fetchMySubscriptions = useCallback(async () => {
    if (!fbUser) {
      setMySubs(null);
      return;
    }
    try {
      const data = await apiFetchJson<MySubscriptionsResponse>('/api/subscriptions/me', {
        method: 'GET',
        auth: 'required',
      });
      setMySubs(data);
    } catch {
      // Ignore offline errors quietly
    }
  }, [fbUser]);

  // Keep user's verified subscription entitlements synced in real time across reloads, tab focus & reconnect
  useEffect(() => {
    if (!authReady || !fbUser) {
      setMySubs(null);
      return;
    }
    fetchMySubscriptions();
    const onFocus = () => fetchMySubscriptions();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchMySubscriptions();
      }
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [authReady, fbUser, fetchMySubscriptions]);

  // Poll admin alerts every 10s + instant refresh on tab wake / reconnect
  useEffect(() => {
    if (!authReady || !fbUser || !isAdminUser) {
      adminAlertsInitRef.current = false;
      setAdminAlerts([]);
      return;
    }
    fetchAdminAlerts();
    const timer = window.setInterval(fetchAdminAlerts, 10_000);
    const onWake = () => {
      if (document.visibilityState === 'visible') {
        fetchAdminAlerts();
      }
    };
    window.addEventListener('focus', fetchAdminAlerts);
    window.addEventListener('online', fetchAdminAlerts);
    document.addEventListener('visibilitychange', onWake);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', fetchAdminAlerts);
      window.removeEventListener('online', fetchAdminAlerts);
      document.removeEventListener('visibilitychange', onWake);
    };
  }, [authReady, fbUser, isAdminUser, fetchAdminAlerts]);

  const activePharmacy = useMemo(() => {
    if (!fbUser) return null;
    const base = pharmacies.find((p) => p.ownerId === fbUser.uid) || null;
    if (!base) return null;
    const nowMs = Date.now();
    const serverSub = mySubs?.subscriptions.find(
      (s) =>
        s.pharmacyId === base.id &&
        s.status === 'active' &&
        Date.parse(s.endsAt) > nowMs
    );
    if (!serverSub) return base;
    return {
      ...base,
      plan: serverSub.planId,
      subscriptionStatus: 'active' as const,
      subscriptionCycle: serverSub.cycle,
      subscriptionEndsAt: serverSub.endsAt,
      lastSubscriptionTxId: serverSub.lastTxId,
    };
  }, [pharmacies, fbUser, mySubs]);

  const personalVirtualPharmacy = useMemo<Pharmacy | null>(() => {
    if (!fbUser || activePharmacy) return null;
    const nowMs = Date.now();
    const personalSub = mySubs?.subscriptions.find(
      (s) =>
        s.pharmacyId === `user-${fbUser.uid}` &&
        s.status === 'active' &&
        Date.parse(s.endsAt) > nowMs
    );
    return {
      id: `user-${fbUser.uid}`,
      ownerId: fbUser.uid,
      name: userProfile?.displayName || fbUser.displayName || fbUser.email || 'Mon compte NokaPharma',
      city: selectedCity,
      district: 'Compte client',
      address: '',
      phoneBusiness: userProfile?.phone || '',
      hours: '',
      isOnDuty: false,
      deliveryFeeXof: 0,
      deliveryTimeMin: 0,
      deliveryRadiusKm: 0,
      lat: 0,
      lng: 0,
      mapX: 50,
      mapY: 50,
      rating: 5,
      verified: true,
      plan: personalSub?.planId || 'essentiel',
      countryCode: 'BJ',
      subscriptionStatus: personalSub ? 'active' : 'expired',
      subscriptionCycle: personalSub?.cycle,
      subscriptionEndsAt: personalSub?.endsAt,
      lastSubscriptionTxId: personalSub?.lastTxId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }, [fbUser, activePharmacy, mySubs, userProfile, selectedCity]);

  const activeRole =
    activeView === 'dashboard'
      ? 'pharmacist'
      : activeView === 'courier'
      ? 'courier'
      : 'patient';

  const handleAutoDetectCity = useCallback(
    (detected: CityName) => {
      setSelectedCity(detected);
      showToast(`Zone détectée automatiquement : ${detected}`);
    },
    [showToast]
  );

  const liveLocation = useLiveLocation({
    user: fbUser,
    city: activeView === 'dashboard' && activePharmacy ? activePharmacy.city : selectedCity,
    activeRole,
    displayLabel:
      activeRole === 'pharmacist' && activePharmacy
        ? activePharmacy.name
        : activeRole === 'courier'
        ? `Livreur ${fbUser?.displayName?.split(' ')[0] || 'Noka'}`
        : fbUser?.displayName?.split(' ')[0] || 'Visiteur',
    pharmacyId: activeRole === 'pharmacist' && activePharmacy ? activePharmacy.id : undefined,
    autoLocateOnConnect: true,
    onAutoDetectCity: handleAutoDetectCity,
  });

  const nearestPharmacyInfo = useMemo(() => {
    const cityPharms = pharmacies.filter((p) => p.city === selectedCity);
    if (cityPharms.length === 0) return null;
    let best: { name: string; distanceKm: number } | null = null;
    for (const p of cityPharms) {
      const d = computeDistanceKm(
        liveLocation.myPosition.lat,
        liveLocation.myPosition.lng,
        p.lat,
        p.lng
      );
      if (!best || d < best.distanceKm) {
        best = { name: p.name, distanceKm: d };
      }
    }
    return best;
  }, [pharmacies, selectedCity, liveLocation.myPosition.lat, liveLocation.myPosition.lng]);

  const appendAudit = useCallback(
    async (action: string, targetType: string, targetId: string, detail?: string) => {
      if (!fbUser) return;
      const entryId = `aud-${Date.now().toString(36)}-${Math.floor(Math.random() * 999)}`;
      const entry: AuditLogEntry = {
        id: entryId,
        actorId: fbUser.uid,
        actorName: (fbUser.displayName || fbUser.email || 'Utilisateur').slice(0, 120),
        action: action.slice(0, 120),
        targetType: targetType.slice(0, 60),
        targetId: targetId.slice(0, 128),
        ...(detail ? { detail: detail.slice(0, 240) } : {}),
        createdAtIso: new Date().toISOString(),
      };
      setAuditLogs((prev) => [entry, ...prev]);
      await setDoc(doc(db, 'auditLogs', entryId), {
        id: entry.id,
        actorId: entry.actorId,
        actorName: entry.actorName,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        ...(entry.detail ? { detail: entry.detail } : {}),
        createdAt: serverTimestamp(),
      }).catch(() => {});
    },
    [fbUser]
  );

  const pushNotification = useCallback(
    async (
      recipientId: string,
      title: string,
      body: string,
      category: AppNotification['category']
    ) => {
      if (!fbUser || !recipientId) return;
      const notif: AppNotification = {
        id: `notif-${Date.now().toString(36)}-${Math.floor(Math.random() * 999)}`,
        recipientId,
        title: title.slice(0, 120),
        body: body.slice(0, 300),
        category,
        read: false,
        createdAtIso: new Date().toISOString(),
      };
      if (recipientId === fbUser.uid) {
        setNotifications((prev) => [notif, ...prev]);
      }
      await setDoc(doc(db, 'notifications', notif.id), {
        id: notif.id,
        recipientId,
        title: notif.title,
        body: notif.body,
        category,
        read: false,
        createdAt: serverTimestamp(),
      }).catch(() => {});
    },
    [fbUser]
  );

  const handleSignIn = async () => {
    setAuthLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const u = cred.user;
      const userRef = doc(db, 'users', u.uid);
      const existingSnap = await getDoc(userRef).catch(() => null);
      if (existingSnap && existingSnap.exists()) {
        await updateDoc(userRef, {
          displayName: (u.displayName || 'Utilisateur NokaPharma').slice(0, 120),
          city: selectedCity,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      } else {
        await setDoc(userRef, {
          uid: u.uid,
          displayName: (u.displayName || 'Utilisateur NokaPharma').slice(0, 120),
          email: (u.email || '').slice(0, 160),
          role: 'patient',
          city: selectedCity,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        apiFetchJson('/api/events/notify-admin', {
          method: 'POST',
          auth: 'required',
          body: {
            type: 'signup',
            eventKey: `signup:${u.uid}`,
          },
        }).catch(() => undefined);
      }
      showToast(`Connecté en tant que ${u.displayName || u.email}`);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
      if (code === 'auth/network-request-failed') {
        showToast('Réseau indisponible pour la connexion Google. Vérifiez votre connexion internet.');
      } else if (code === 'auth/popup-blocked') {
        showToast('La fenêtre de connexion a été bloquée par votre navigateur.');
      } else if (code === 'auth/unauthorized-domain') {
        showToast('Ce domaine n’est pas encore autorisé dans la configuration Firebase Auth.');
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        showToast('Connexion annulée.');
      } else {
        console.warn('Google sign-in failed:', err);
        showToast('Impossible de finaliser la connexion pour le moment.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    // Stop live GPS sharing while auth token is still valid (privacy safeguard)
    await liveLocation.stopGpsTracking(true).catch(() => {});
    await signOut(auth);
    setCart([]);
    showToast('Déconnecté.');
  };

  // Register a real pharmacy in Firestore
  const handleCreatePharmacy = async (payload: {
    name: string;
    city: CityName;
    district: string;
    address: string;
    phoneBusiness: string;
    hours: string;
    isOnDuty: boolean;
    deliveryFeeXof: number;
    deliveryTimeMin: number;
    deliveryRadiusKm: number;
    plan: PharmacyPlan;
    countryCode: string;
    lat: number;
    lng: number;
    mapX?: number;
    mapY?: number;
  }) => {
    if (!fbUser) {
      showToast('Connectez-vous pour enregistrer une officine.');
      await handleSignIn();
      throw new Error('Connexion requise');
    }
    const pharmacyId = `ph-${Date.now().toString(36)}`;
    const projected = projectLatLngToMap(payload.lat, payload.lng, payload.city);
    const safeMapX = Math.min(100, Math.max(0, Number.isFinite(payload.mapX) ? Number(payload.mapX) : projected.mapX));
    const safeMapY = Math.min(100, Math.max(0, Number.isFinite(payload.mapY) ? Number(payload.mapY) : projected.mapY));
    const record = {
      id: pharmacyId,
      ownerId: fbUser.uid,
      name: payload.name,
      city: payload.city,
      district: payload.district,
      address: payload.address,
      phoneBusiness: payload.phoneBusiness,
      hours: payload.hours,
      isOnDuty: payload.isOnDuty,
      isOpenNow: true,
      statusChangedAt: new Date().toISOString(),
      deliveryFeeXof: payload.deliveryFeeXof,
      deliveryTimeMin: payload.deliveryTimeMin,
      deliveryRadiusKm: payload.deliveryRadiusKm,
      lat: payload.lat,
      lng: payload.lng,
      mapX: safeMapX,
      mapY: safeMapY,
      rating: 5,
      verified: false,
      merchantVerified: false,
      merchantVerificationStatus: 'unverified' as const,
      plan: payload.plan,
      countryCode: payload.countryCode,
      currency: resolveCountryConfig(payload.countryCode || payload.city, countryConfigs).currency,
    };

    await setDoc(doc(db, 'pharmacies', pharmacyId), {
      ...record,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    setPharmacies((prev) => [record, ...prev]);
    setSelectedCity(payload.city);
    await appendAudit('Inscription officine', 'pharmacy', pharmacyId, payload.name);
    apiFetchJson('/api/events/notify-admin', {
      method: 'POST',
      auth: 'required',
      body: {
        type: 'pharmacy_created',
        eventKey: `ph:${pharmacyId}`,
        pharmacyId,
        pharmacyName: payload.name,
      },
    }).catch(() => undefined);
    showToast(`${payload.name} enregistrée dans NokaPharma.`);
  };

  // Submit verified report to Firestore
  const handleSubmitReport = async (subject: string, description: string) => {
    if (!fbUser) {
      showToast('Connectez-vous pour transmettre un signalement.');
      throw new Error('Connexion requise');
    }
    const reportId = `rep-${Date.now().toString(36)}`;
    const item: ReportItem = {
      id: reportId,
      reporterId: fbUser.uid,
      subject: subject.slice(0, 120),
      description: description.slice(0, 500),
      status: 'open',
      createdAtIso: new Date().toISOString(),
    };
    await setDoc(doc(db, 'reports', reportId), {
      id: item.id,
      reporterId: item.reporterId,
      subject: item.subject,
      description: item.description,
      status: 'open',
      createdAt: serverTimestamp(),
    });
    setReports((prev) => [item, ...prev]);
    await appendAudit('Nouveau signalement', 'report', reportId, item.subject);
    showToast('Signalement envoyé.');
  };

  // Favorites toggle (local for guests, synced to Firestore when signed in)
  const handleToggleFavorite = async (medId: string) => {
    const exists = favoriteIds.includes(medId);
    const next = exists ? favoriteIds.filter((id) => id !== medId) : [...favoriteIds, medId];
    setFavoriteIds(next);
    try {
      localStorage.setItem('nokapharma_favorites', JSON.stringify(next));
    } catch {
      // ignore
    }
    if (fbUser) {
      const ref = doc(db, 'favorites', fbUser.uid, 'items', medId);
      if (exists) {
        await deleteDoc(ref).catch(() => {});
      } else {
        await setDoc(ref, { medicationId: medId, createdAt: serverTimestamp() }).catch(() => {});
      }
    }
  };

  // Cart handlers (hard block expired/out items)
  const handleAddToCart = (medication: Medication, pharmacy: Pharmacy) => {
    const st = getMedicationStockState(medication);
    if (st === 'expired') {
      showToast('Ce lot est périmé et bloqué à la vente.');
      return;
    }
    if (st === 'out') {
      showToast('Ce médicament est actuellement en rupture.');
      return;
    }
    setCart((prev) => {
      const otherPharmacy = prev.some((i) => i.pharmacy.id !== pharmacy.id);
      const existing = prev.find((i) => i.medication.id === medication.id);
      if (existing) {
        showToast(`Quantité mise à jour (${medication.name}).`);
        return prev.map((i) =>
          i.medication.id === medication.id
            ? { ...i, quantity: Math.min(medication.stockQty, i.quantity + 1) }
            : i
        );
      }
      if (otherPharmacy) {
        showToast(
          `${medication.name} ajouté (${pharmacy.name}). Une commande par pharmacie sera créée.`
        );
      } else {
        showToast(`${medication.name} ajouté au panier.`);
      }
      return [...prev, { medication, pharmacy, quantity: 1 }];
    });
  };

  const handleUpdateCartQty = (medicationId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.medication.id !== medicationId) return item;
          const next = item.quantity + delta;
          return next <= 0 ? null : { ...item, quantity: Math.min(item.medication.stockQty, next) };
        })
        .filter((i): i is CartItem => i !== null)
    );
  };

  const handleRemoveCartItem = (medicationId: string) => {
    setCart((prev) => prev.filter((i) => i.medication.id !== medicationId));
  };

  // Order creation with server-initialized payment (multi-country & multi-pharmacy split)
  const handleSubmitOrder = async (payload: SubmitOrderGroupPayload) => {
    const groupItems = payload.items;
    if (!groupItems || groupItems.length === 0) return null;
    if (!fbUser) {
      showToast('Connectez-vous pour valider votre commande.');
      await handleSignIn();
      return null;
    }

    const targetPharmacy = groupItems[0].pharmacy;
    const taxSnap = payload.taxSnapshot;
    const subtotalXof = taxSnap.subtotal;
    const deliveryFeeXof = taxSnap.deliveryFee;
    const taxTotalXof = taxSnap.taxTotal;
    const totalXof = taxSnap.total;
    const orderId = payload.paymentSession.orderId;
    const reference = payload.paymentSession.orderRef;
    const maskedPhone = maskPhoneNumber(payload.patientPhone);
    const nowIso = new Date().toISOString();

    const initialPayStatus =
      payload.paymentSession.status === 'pending_confirmation'
        ? 'pending_confirmation'
        : payload.paymentSession.status === 'pending'
        ? 'pending'
        : 'awaiting_provider';

    const hasRealPatientPos =
      payload.deliveryMode === 'delivery' &&
      liveLocation.myPosition.source !== 'city' &&
      Number.isFinite(liveLocation.myPosition.lat) &&
      Number.isFinite(liveLocation.myPosition.lng);
    const patientLocationFields = hasRealPatientPos
      ? {
          patientLat: liveLocation.myPosition.lat,
          patientLng: liveLocation.myPosition.lng,
          patientAccuracyM: Math.min(100000, Math.max(0, Math.round(liveLocation.myPosition.accuracyM || 0))),
          patientLocationUpdatedAt: nowIso,
        }
      : {};

    const newOrder: OrderRecord = {
      id: orderId,
      reference,
      patientId: fbUser.uid,
      patientName: payload.patientName,
      patientPhone: payload.patientPhone,
      pharmacyId: targetPharmacy.id,
      pharmacyOwnerId: targetPharmacy.ownerId,
      pharmacyName: targetPharmacy.name,
      countryCode: payload.countryCode,
      currency: payload.currency,
      deliveryMode: payload.deliveryMode,
      deliveryAddress: payload.deliveryAddress,
      city: targetPharmacy.city,
      paymentMethod: payload.paymentMethod,
      paymentFlow: payload.paymentFlow,
      paymentPhone: maskedPhone,
      paymentStatus: initialPayStatus,
      paymentMode: payload.paymentSession.mode,
      paymentTxRef: payload.paymentSession.txId,
      manualTransferRef: payload.manualTransferRef,
      manualReceiverPhone: payload.manualReceiverPhone,
      checkoutBatchId: payload.checkoutBatchId,
      prescriptionId: payload.prescriptionId,
      itemsCount: groupItems.reduce((s, i) => s + i.quantity, 0),
      itemsSummary: groupItems.map((i) => `${i.medication.name} × ${i.quantity}`).join(', ').slice(0, 290),
      subtotalXof,
      deliveryFeeXof,
      taxTotalXof,
      taxRuleSnapshot: taxSnap,
      nokaCommissionXof: 0,
      providerFeeNote: appSettings.providerFeeDisclaimer,
      totalXof,
      status: 'pending',
      createdAtIso: nowIso,
      ...patientLocationFields,
    };

    const newTx: MobileMoneyTransaction = {
      id: payload.paymentSession.txId,
      orderId,
      orderRef: reference,
      pharmacyId: targetPharmacy.id,
      pharmacyOwnerId: targetPharmacy.ownerId,
      provider: payload.paymentMethod,
      paymentFlow: payload.paymentFlow,
      countryCode: payload.countryCode,
      currency: payload.currency,
      nokaCommissionXof: 0,
      manualTransferRef: payload.manualTransferRef,
      amountXof: totalXof,
      status: initialPayStatus,
      customerPhoneMasked: maskedPhone,
      mode: payload.paymentSession.mode,
      createdAtIso: nowIso,
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'orders', orderId), {
      id: newOrder.id,
      reference: newOrder.reference,
      patientId: fbUser.uid,
      patientName: newOrder.patientName,
      patientPhone: newOrder.patientPhone,
      pharmacyId: newOrder.pharmacyId,
      pharmacyOwnerId: newOrder.pharmacyOwnerId,
      pharmacyName: newOrder.pharmacyName,
      countryCode: payload.countryCode,
      currency: payload.currency,
      deliveryMode: newOrder.deliveryMode,
      deliveryAddress: newOrder.deliveryAddress,
      city: newOrder.city,
      paymentMethod: newOrder.paymentMethod,
      paymentFlow: payload.paymentFlow,
      paymentPhone: newOrder.paymentPhone,
      paymentStatus: initialPayStatus,
      paymentMode: payload.paymentSession.mode,
      paymentTxRef: newOrder.paymentTxRef,
      ...(payload.manualTransferRef ? { manualTransferRef: payload.manualTransferRef } : {}),
      ...(payload.manualReceiverPhone ? { manualReceiverPhone: payload.manualReceiverPhone } : {}),
      ...(payload.checkoutBatchId ? { checkoutBatchId: payload.checkoutBatchId } : {}),
      ...(payload.prescriptionId ? { prescriptionId: payload.prescriptionId } : {}),
      ...patientLocationFields,
      itemsCount: newOrder.itemsCount,
      itemsSummary: newOrder.itemsSummary,
      subtotalXof,
      deliveryFeeXof,
      taxTotalXof,
      taxRuleSnapshot: taxSnap,
      nokaCommissionXof: 0,
      totalXof,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    groupItems.forEach((item, idx) => {
      batch.set(doc(db, 'orders', orderId, 'items', `item-${idx + 1}`), {
        medicationId: item.medication.id,
        name: item.medication.name,
        dosage: item.medication.dosage,
        quantity: item.quantity,
        unitPriceXof: item.medication.priceXof,
        lineTotalXof: item.medication.priceXof * item.quantity,
      });
    });
    batch.set(doc(db, 'transactions', newTx.id), {
      id: newTx.id,
      orderId,
      orderRef: reference,
      pharmacyId: newTx.pharmacyId,
      pharmacyOwnerId: newTx.pharmacyOwnerId,
      provider: newTx.provider,
      paymentFlow: payload.paymentFlow,
      countryCode: payload.countryCode,
      currency: payload.currency,
      nokaCommissionXof: 0,
      ...(payload.manualTransferRef ? { manualTransferRef: payload.manualTransferRef } : {}),
      amountXof: totalXof,
      status: initialPayStatus,
      customerPhoneMasked: maskedPhone,
      mode: payload.paymentSession.mode,
      createdAt: serverTimestamp(),
    });
    if (seenOrderIdsRef.current) seenOrderIdsRef.current.add(orderId);
    await batch.commit();

    setOrders((prev) => [newOrder, ...prev.filter((o) => o.id !== newOrder.id)]);
    setTransactions((prev) => [newTx, ...prev.filter((t) => t.id !== newTx.id)]);
    // Remove ONLY this pharmacy's items so remaining pharmacies stay intact during split checkout
    setCart((prev) => prev.filter((item) => item.pharmacy.id !== targetPharmacy.id));
    pushNotification(
      targetPharmacy.ownerId,
      `Nouvelle commande ${reference}`,
      `${payload.patientName} · ${payload.paymentFlow === 'cash_on_delivery' ? 'Paiement à la livraison' : payload.paymentFlow === 'manual_transfer' ? 'Transfert manuel à vérifier' : 'paiement en attente de confirmation opérateur'}.`,
      'order'
    );
    apiFetchJson('/api/events/notify-admin', {
      method: 'POST',
      auth: 'required',
      body: {
        type: 'order_created',
        eventKey: `order:${orderId}`,
        pharmacyId: targetPharmacy.id,
        pharmacyName: targetPharmacy.name,
        amountXof: totalXof,
        summary: newOrder.itemsSummary,
      },
    }).catch(() => undefined);
    showToast(`Commande ${reference} enregistrée (${targetPharmacy.name}).`);
    return { orderId, reference };
  };

  const handlePaymentConfirmed = async (
    orderId: string,
    txId: string,
    receiptNumber: string,
    mode: 'live' | 'sandbox'
  ) => {
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? { ...o, paymentStatus: 'confirmed', paymentMode: mode, receiptNumber }
          : o
      )
    );
    setTransactions((prev) =>
      prev.map((t) =>
        t.id === txId ? { ...t, status: 'confirmed', mode, receiptNumber } : t
      )
    );
    await appendAudit(
      'Paiement confirmé serveur',
      'order',
      orderId,
      `Reçu ${receiptNumber} (${mode})`
    );
    showToast(`Reçu officiel émis : ${receiptNumber}`);
  };

  const handleManualTransferSubmitted = async (
    orderId: string,
    txId: string,
    transferRef: string
  ) => {
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? { ...o, paymentStatus: 'pending_confirmation', manualTransferRef: transferRef }
          : o
      )
    );
    setTransactions((prev) =>
      prev.map((t) =>
        t.id === txId
          ? { ...t, status: 'pending_confirmation', manualTransferRef: transferRef }
          : t
      )
    );
    showToast(`Référence ${transferRef} transmise à la pharmacie.`);
  };

  const handleConfirmManualPayment = async (
    txId: string,
    orderId: string,
    receiptNumber: string
  ) => {
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? { ...o, paymentStatus: 'confirmed', receiptNumber }
          : o
      )
    );
    setTransactions((prev) =>
      prev.map((t) =>
        t.id === txId ? { ...t, status: 'confirmed', receiptNumber } : t
      )
    );
    await appendAudit(
      'Paiement manuel / COD confirmé',
      'order',
      orderId,
      `Reçu ${receiptNumber}`
    );
    showToast(`Paiement confirmé — reçu ${receiptNumber}`);
  };

  // Prescriptions upload & review (private Firebase Storage)
  const handleUploadPrescription = async (payload: {
    pharmacy: Pharmacy;
    medicationNames: string;
    notes: string;
    fileName: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
    file?: File;
    filePreviewDataUrl?: string;
  }) => {
    if (!fbUser) {
      showToast('Connectez-vous pour transmettre une ordonnance sécurisée.');
      await handleSignIn();
      throw new Error('Connexion requise');
    }

    const rxId = `rx-${Date.now().toString(36)}`;
    let storagePath: string | undefined;
    let finalFileName = payload.fileName.trim().slice(0, 160) || 'ordonnance';
    let finalMimeType = payload.mimeType;
    const safePreview =
      payload.filePreviewDataUrl && payload.filePreviewDataUrl.length <= MAX_FIRESTORE_RX_DATA_URL_CHARS + 10_000
        ? payload.filePreviewDataUrl
        : undefined;

    if (payload.file) {
      try {
        const uploaded = await uploadPrivatePrescription({
          pharmacyId: payload.pharmacy.id,
          patientId: fbUser.uid,
          rxId,
          file: payload.file,
        });
        storagePath = uploaded.storagePath;
        finalFileName = uploaded.fileName.slice(0, 160) || finalFileName;
        finalMimeType = uploaded.mimeType;
      } catch (err) {
        if (isStorageUnavailableError(err)) {
          if (!safePreview) {
            if (payload.file.type === 'application/pdf') {
              throw new Error(
                'Ce PDF est trop volumineux pour le stockage privé direct. Prenez une photo nette (JPG, PNG ou WebP) de votre ordonnance.'
              );
            }
            throw new Error(
              'Impossible de compresser l’image pour le stockage privé. Essayez une photo JPG ou PNG plus cadrée.'
            );
          }
          // Transparent fallback: store compressed private copy directly in isolated Firestore doc
          storagePath = undefined;
          finalMimeType =
            safePreview.startsWith('data:application/pdf') ? 'application/pdf' : 'image/jpeg';
        } else {
          const msg = err instanceof Error ? err.message : String(err);
          throw new Error(`Échec de l’envoi sécurisé : ${msg}`);
        }
      }
    }

    const nowIso = new Date().toISOString();
    const safePatientName = (fbUser.displayName || fbUser.email?.split('@')[0] || 'Patient').trim().slice(0, 120);
    const safeMedNames = payload.medicationNames.trim().slice(0, 280);
    const safeNotes = payload.notes.trim().slice(0, 300);

    const rx: PrescriptionRecord = {
      id: rxId,
      reference: `ORD-${new Date().getFullYear()}-${String(Date.now()).slice(-3)}`,
      patientId: fbUser.uid,
      patientName: safePatientName.length >= 2 ? safePatientName : 'Patient',
      pharmacyId: payload.pharmacy.id,
      pharmacyOwnerId: payload.pharmacy.ownerId,
      pharmacyName: payload.pharmacy.name.slice(0, 120),
      fileName: finalFileName,
      mimeType: finalMimeType,
      ...(storagePath ? { storagePath } : {}),
      // Ne jamais dupliquer le contenu brut dans Firestore quand le fichier est stocké en privé
      ...(!storagePath && safePreview ? { filePreviewDataUrl: safePreview } : {}),
      medicationNames: safeMedNames,
      notes: safeNotes,
      status: 'pending',
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };

    if (seenRxIdsRef.current) seenRxIdsRef.current.add(rxId);
    await setDoc(doc(db, 'prescriptions', rxId), {
      id: rx.id,
      reference: rx.reference,
      patientId: fbUser.uid,
      patientName: rx.patientName,
      pharmacyId: rx.pharmacyId,
      pharmacyOwnerId: rx.pharmacyOwnerId,
      pharmacyName: rx.pharmacyName,
      fileName: rx.fileName,
      mimeType: rx.mimeType,
      ...(rx.storagePath ? { storagePath: rx.storagePath } : {}),
      ...(rx.filePreviewDataUrl ? { filePreviewDataUrl: rx.filePreviewDataUrl } : {}),
      medicationNames: rx.medicationNames,
      ...(rx.notes ? { notes: rx.notes } : {}),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    setPrescriptions((prev) => [rx, ...prev.filter((r) => r.id !== rx.id)]);
    await pushNotification(
      payload.pharmacy.ownerId,
      'Nouvelle ordonnance à valider',
      `${rx.reference} : ${rx.medicationNames}`,
      'prescription'
    );
    apiFetchJson('/api/events/notify-admin', {
      method: 'POST',
      auth: 'required',
      body: {
        type: 'prescription_created',
        eventKey: `rx:${rxId}`,
        pharmacyId: payload.pharmacy.id,
        pharmacyName: payload.pharmacy.name,
        summary: rx.medicationNames,
      },
    }).catch(() => undefined);
    showToast(`Ordonnance ${rx.reference} transmise en privé à ${payload.pharmacy.name}.`);
  };

  const handleReviewPrescription = async (
    id: string,
    decision: 'approved' | 'rejected',
    note: string
  ) => {
    const target = prescriptions.find((r) => r.id === id);
    if (!target || !fbUser) return;
    const isAdmin = isAdminEmail(fbUser.email);
    if (target.pharmacyOwnerId !== fbUser.uid && !isAdmin) {
      showToast('Action réservée à la pharmacie destinataire.');
      return;
    }

    const reviewer = fbUser.displayName || 'Pharmacien habilité';
    const nowIso = new Date().toISOString();
    await updateDoc(doc(db, 'prescriptions', id), {
      status: decision,
      reviewedBy: reviewer,
      reviewNote: note,
      updatedAt: serverTimestamp(),
    });

    setPrescriptions((prev) =>
      prev.map((r) =>
        r.id === id
          ? { ...r, status: decision, reviewedBy: reviewer, reviewNote: note, updatedAtIso: nowIso }
          : r
      )
    );
    await pushNotification(
      target.patientId,
      decision === 'approved' ? 'Ordonnance validée' : 'Ordonnance refusée',
      `${target.reference} : ${note}`,
      'prescription'
    );
    await appendAudit(
      decision === 'approved' ? 'Ordonnance validée' : 'Ordonnance refusée',
      'prescription',
      target.reference,
      note
    );
    showToast(`Ordonnance ${target.reference} ${decision === 'approved' ? 'validée' : 'refusée'}.`);
  };

  // Stock & Medications CRUD + immutable movements
  const recordMovement = async (
    med: Medication,
    type: StockMovementRecord['type'],
    delta: number,
    newQty: number,
    reason: string
  ) => {
    if (!fbUser || med.ownerId !== fbUser.uid) return;
    const mov: StockMovementRecord = {
      id: `mov-${Date.now().toString(36)}-${Math.floor(Math.random() * 999)}`,
      pharmacyId: med.pharmacyId,
      pharmacyOwnerId: med.ownerId,
      medicationId: med.id,
      medicationName: med.name,
      batchNumber: med.batchNumber,
      type,
      quantityDelta: delta,
      newQty,
      actorName: (fbUser.displayName || 'Pharmacien').slice(0, 120),
      reason: reason.slice(0, 200),
      createdAtIso: new Date().toISOString(),
    };
    setStockMovements((prev) => [mov, ...prev]);
    await setDoc(doc(db, 'stockMovements', mov.id), {
      id: mov.id,
      pharmacyId: mov.pharmacyId,
      pharmacyOwnerId: mov.pharmacyOwnerId,
      medicationId: mov.medicationId,
      medicationName: mov.medicationName,
      batchNumber: mov.batchNumber,
      type: mov.type,
      quantityDelta: mov.quantityDelta,
      newQty: mov.newQty,
      actorName: mov.actorName,
      reason: mov.reason,
      createdAt: serverTimestamp(),
    }).catch(() => {});
  };

  const handleSaveMedication = async (data: {
    id?: string;
    name: string;
    genericName: string;
    category: MedicationCategory;
    dosage: string;
    form: string;
    priceXof: number;
    stockQty: number;
    lowStockThreshold: number;
    batchNumber: string;
    barcode: string;
    photoDataUrl?: string;
    expiryDate: string;
    requiresPrescription: boolean;
    taxExempt?: boolean;
    taxCategory?: TaxCategory;
    blockedExpired: boolean;
    description: string;
  }) => {
    if (!fbUser || !activePharmacy) {
      showToast('Enregistrez d’abord votre officine.');
      setOnboardingOpen(true);
      return;
    }

    const medId = data.id || `med-${Date.now().toString(36)}`;
    const cleanPhoto =
      data.photoDataUrl &&
      data.photoDataUrl.length <= 180_000 &&
      (data.photoDataUrl.startsWith('data:image/') || data.photoDataUrl.startsWith('https://'))
        ? data.photoDataUrl
        : undefined;

    const taxExempt = Boolean(data.taxExempt);
    const taxCategory: TaxCategory = taxExempt ? 'exempt' : data.taxCategory || 'standard';

    const nextMed: Medication = {
      id: medId,
      pharmacyId: activePharmacy.id,
      ownerId: activePharmacy.ownerId,
      name: data.name.trim().slice(0, 120),
      genericName: data.genericName.trim().slice(0, 120),
      category: data.category,
      dosage: (data.dosage.trim() || 'Standard').slice(0, 60),
      form: (data.form.trim() || 'Boîte').slice(0, 60),
      priceXof: Math.min(2_000_000, Math.max(50, Math.round(data.priceXof))),
      stockQty: Math.min(100_000, Math.max(0, Math.round(data.stockQty))),
      lowStockThreshold: Math.min(10_000, Math.max(0, Math.round(data.lowStockThreshold))),
      batchNumber: (data.batchNumber.trim() || 'LOT-2601').slice(0, 40),
      barcode: data.barcode.trim().slice(0, 40),
      ...(cleanPhoto ? { photoDataUrl: cleanPhoto } : {}),
      expiryDate: (data.expiryDate || '2028-06-30').slice(0, 20),
      requiresPrescription: data.requiresPrescription,
      taxExempt,
      taxCategory,
      blockedExpired: data.blockedExpired,
      description: data.description.trim().slice(0, 320),
    };

    const payload: Record<string, unknown> = {
      id: nextMed.id,
      pharmacyId: nextMed.pharmacyId,
      ownerId: nextMed.ownerId,
      name: nextMed.name,
      genericName: nextMed.genericName,
      category: nextMed.category,
      dosage: nextMed.dosage,
      form: nextMed.form,
      priceXof: nextMed.priceXof,
      stockQty: nextMed.stockQty,
      lowStockThreshold: nextMed.lowStockThreshold,
      batchNumber: nextMed.batchNumber,
      expiryDate: nextMed.expiryDate,
      requiresPrescription: nextMed.requiresPrescription,
      taxExempt,
      taxCategory,
      blockedExpired: nextMed.blockedExpired,
      updatedAt: serverTimestamp(),
      ...(nextMed.description ? { description: nextMed.description } : {}),
      ...(nextMed.barcode ? { barcode: nextMed.barcode } : {}),
      ...(cleanPhoto
        ? { photoDataUrl: cleanPhoto }
        : data.id
        ? { photoDataUrl: deleteField() }
        : {}),
      ...(data.id ? {} : { createdAt: serverTimestamp() }),
    };

    await setDoc(doc(db, 'medications', medId), payload, { merge: Boolean(data.id) });

    setMedications((prev) =>
      data.id ? prev.map((m) => (m.id === data.id ? nextMed : m)) : [nextMed, ...prev]
    );
    await recordMovement(
      nextMed,
      data.id ? 'adjustment' : 'in',
      data.id ? 0 : nextMed.stockQty,
      nextMed.stockQty,
      data.id ? 'Mise à jour fiche produit/lot' : 'Création lot initial'
    );
    showToast(data.id ? `${nextMed.name} mis à jour.` : `${nextMed.name} ajouté au stock.`);
  };

  const handleAdjustStock = async (medId: string, delta: number, reason: string) => {
    const target = medications.find((m) => m.id === medId);
    if (!target || !fbUser || target.ownerId !== fbUser.uid) return;
    const newQty = Math.max(0, target.stockQty + delta);
    await updateDoc(doc(db, 'medications', medId), {
      stockQty: newQty,
      updatedAt: serverTimestamp(),
    });
    setMedications((prev) => prev.map((m) => (m.id === medId ? { ...m, stockQty: newQty } : m)));
    await recordMovement(target, delta >= 0 ? 'in' : 'out', delta, newQty, reason);
  };

  const handleToggleExpiredBlock = async (med: Medication) => {
    if (!fbUser || med.ownerId !== fbUser.uid) return;
    const nextBlocked = !med.blockedExpired;
    await updateDoc(doc(db, 'medications', med.id), {
      blockedExpired: nextBlocked,
      updatedAt: serverTimestamp(),
    });
    setMedications((prev) =>
      prev.map((m) => (m.id === med.id ? { ...m, blockedExpired: nextBlocked } : m))
    );
    await recordMovement(
      med,
      'expired_block',
      0,
      med.stockQty,
      nextBlocked ? 'Lot bloqué manuellement (péremption/quarantaine)' : 'Lot débloqué'
    );
    await appendAudit(
      nextBlocked ? 'Blocage lot périmé' : 'Déblocage lot',
      'medication',
      med.batchNumber,
      med.name
    );
    showToast(nextBlocked ? `${med.name} bloqué à la vente.` : `${med.name} débloqué.`);
  };

  const handleDeleteMedication = async (medId: string) => {
    const target = medications.find((m) => m.id === medId);
    if (!target || !fbUser || target.ownerId !== fbUser.uid) return;
    await deleteDoc(doc(db, 'medications', medId));
    setMedications((prev) => prev.filter((m) => m.id !== medId));
    showToast(`${target.name} retiré du catalogue.`);
  };

  // Order status + OTP confirmation
  const handleUpdateOrderStatus = async (
    orderId: string,
    status: OrderStatus,
    courierName?: string
  ) => {
    const target = orders.find((o) => o.id === orderId);
    if (!target || !fbUser) return;
    await updateDoc(doc(db, 'orders', orderId), {
      status,
      ...(courierName ? { courierName } : {}),
      updatedAt: serverTimestamp(),
    });
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId ? { ...o, status, ...(courierName ? { courierName } : {}) } : o
      )
    );
    showToast('Statut de commande mis à jour.');
  };

  const handleShareOrderLocation = async (orderId: string) => {
    const target = orders.find((o) => o.id === orderId);
    if (!target || !fbUser || target.patientId !== fbUser.uid) return;
    if (liveLocation.myPosition.source === 'city') {
      liveLocation.refreshLocationNow();
      showToast('Activation du GPS en cours… Réessayez dès que votre position s’affiche.');
      return;
    }
    const nowIso = new Date().toISOString();
    const locPatch = {
      patientLat: liveLocation.myPosition.lat,
      patientLng: liveLocation.myPosition.lng,
      patientAccuracyM: Math.min(100000, Math.max(0, Math.round(liveLocation.myPosition.accuracyM || 0))),
      patientLocationUpdatedAt: nowIso,
    };
    await updateDoc(doc(db, 'orders', orderId), {
      ...locPatch,
      updatedAt: serverTimestamp(),
    });
    setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, ...locPatch } : o)));
    await liveLocation.publishLocationToFirestore(liveLocation.myPosition, true, true).catch(() => {});
    showToast('Position GPS exacte transmise à la pharmacie !');
  };

  const handleConfirmOtpDelivery = async (orderId: string, proofNote: string) => {
    const target = orders.find((o) => o.id === orderId);
    if (!target || !fbUser) return;
    await updateDoc(doc(db, 'orders', orderId), {
      status: 'delivered',
      otpVerified: true,
      deliveryProofNote: proofNote,
      updatedAt: serverTimestamp(),
    });
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? { ...o, status: 'delivered', otpVerified: true, deliveryProofNote: proofNote }
          : o
      )
    );
    await appendAudit('Livraison validée OTP', 'order', orderId, proofNote);
  };

  // Employees
  const handleAddEmployee = async (payload: {
    fullName: string;
    roleTitle: EmployeeRoleTitle;
    email: string;
  }) => {
    if (!fbUser || !activePharmacy) return;
    const emp: EmployeeRecord = {
      id: `emp-${Date.now().toString(36)}`,
      pharmacyId: activePharmacy.id,
      pharmacyOwnerId: activePharmacy.ownerId,
      fullName: payload.fullName,
      roleTitle: payload.roleTitle,
      email: payload.email,
      active: true,
      createdAtIso: new Date().toISOString(),
    };
    await setDoc(doc(db, 'employees', emp.id), {
      id: emp.id,
      pharmacyId: emp.pharmacyId,
      pharmacyOwnerId: emp.pharmacyOwnerId,
      fullName: emp.fullName,
      roleTitle: emp.roleTitle,
      email: emp.email,
      active: true,
      createdAt: serverTimestamp(),
    });
    setEmployees((prev) => [emp, ...prev]);
    await appendAudit('Ajout employé', 'employee', emp.id, `${emp.fullName} (${emp.roleTitle})`);
    showToast(`${emp.fullName} ajouté à l’équipe.`);
  };

  const handleToggleEmployee = async (empId: string) => {
    const target = employees.find((e) => e.id === empId);
    if (!target || !fbUser || target.pharmacyOwnerId !== fbUser.uid) return;
    const next = !target.active;
    await updateDoc(doc(db, 'employees', empId), { active: next });
    setEmployees((prev) => prev.map((e) => (e.id === empId ? { ...e, active: next } : e)));
    await appendAudit(
      'Statut employé modifié',
      'employee',
      empId,
      `${target.fullName}: ${next ? 'Actif' : 'Suspendu'}`
    );
  };

  // Pharmacy settings update
  const handleUpdatePharmacySettings = async (updates: Partial<Pharmacy>) => {
    if (!fbUser || !activePharmacy) return;
    const allowed: Record<string, unknown> = { updatedAt: serverTimestamp() };
    const whitelist: (keyof Pharmacy)[] = [
      'name',
      'city',
      'district',
      'address',
      'phoneBusiness',
      'hours',
      'isOnDuty',
      'isOpenNow',
      'statusChangedAt',
      'deliveryFeeXof',
      'deliveryTimeMin',
      'deliveryRadiusKm',
      'lat',
      'lng',
      'mapX',
      'mapY',
      'countryCode',
      'currency',
      'enabledPaymentMethods',
      'paymentConfig',
      'taxConfig',
    ];
    whitelist.forEach((key) => {
      if (updates[key] !== undefined) {
        allowed[key] = updates[key];
      }
    });
    if (updates.countryCode && !updates.currency) {
      const resolved = resolveCountryConfig(updates.countryCode, countryConfigs);
      allowed.currency = resolved.currency;
      updates.currency = resolved.currency;
    }
    await updateDoc(doc(db, 'pharmacies', activePharmacy.id), allowed);
    setPharmacies((prev) =>
      prev.map((p) => (p.id === activePharmacy.id ? { ...p, ...updates } : p))
    );
    showToast('Paramètres enregistrés.');
  };

  const handleSavePaymentConfig = async (config: PharmacyPaymentConfig) => {
    if (!fbUser || !activePharmacy) return;
    // Strip any undefined values recursively (Firestore updateDoc rejects undefined)
    const cleanConfig = JSON.parse(JSON.stringify(config)) as PharmacyPaymentConfig;
    await apiFetchJson(`/api/pharmacy/${encodeURIComponent(activePharmacy.id)}/payment-config`, {
      method: 'PUT',
      auth: 'required',
      body: {
        ...cleanConfig,
        countryCode: activePharmacy.countryCode || 'BJ',
        currency: activePharmacy.currency || 'XOF',
      },
    }).catch(() => undefined);
    await updateDoc(doc(db, 'pharmacies', activePharmacy.id), {
      paymentConfig: cleanConfig,
      enabledPaymentMethods: cleanConfig.enabledProviders || [],
      updatedAt: serverTimestamp(),
    });
    setPharmacies((prev) =>
      prev.map((p) =>
        p.id === activePharmacy.id
          ? { ...p, paymentConfig: cleanConfig, enabledPaymentMethods: cleanConfig.enabledProviders || [] }
          : p
      )
    );
    await appendAudit('Moyens de paiement mis à jour', 'pharmacy', activePharmacy.id);
    showToast('Vos moyens de paiement ont bien été enregistrés.');
  };

  const handleSaveTaxConfig = async (config: PharmacyTaxConfig) => {
    if (!fbUser || !activePharmacy) return;
    await apiFetchJson(`/api/pharmacy/${encodeURIComponent(activePharmacy.id)}/tax-config`, {
      method: 'PUT',
      auth: 'required',
      body: config,
    });
    await updateDoc(doc(db, 'pharmacies', activePharmacy.id), {
      taxConfig: config,
      updatedAt: serverTimestamp(),
    });
    setPharmacies((prev) =>
      prev.map((p) => (p.id === activePharmacy.id ? { ...p, taxConfig: config } : p))
    );
    await appendAudit('Configuration fiscale mise à jour', 'pharmacy', activePharmacy.id);
    showToast('Configuration fiscale enregistrée.');
  };

  // Live open / closed clock-in for pharmacy owners
  const handleTogglePharmacyOpen = async (isOpen: boolean) => {
    if (!fbUser || !activePharmacy) return;
    const statusChangedAt = new Date().toISOString();
    await updateDoc(doc(db, 'pharmacies', activePharmacy.id), {
      isOpenNow: isOpen,
      statusChangedAt,
      updatedAt: serverTimestamp(),
    });
    setPharmacies((prev) =>
      prev.map((p) =>
        p.id === activePharmacy.id ? { ...p, isOpenNow: isOpen, statusChangedAt } : p
      )
    );
    showToast(
      isOpen
        ? 'Officine pointée OUVERTE — visible immédiatement par les clients.'
        : 'Officine pointée FERMÉE — visible immédiatement par les clients.'
    );
  };

  // Proactive subscription expiry prevention (daily in-app + browser push + admin alert)
  useEffect(() => {
    if (!authReady || !fbUser || !activePharmacy) return;
    const health = getSubscriptionHealth(activePharmacy);
    if (health.urgency === 'none') return;
    const today = new Date().toISOString().slice(0, 10);
    const dedupKey = `expiry:${activePharmacy.id}:${today}:${health.urgency}`;
    if (expiryCheckedRef.current === dedupKey || hasPushAlertBeenSeen(dedupKey)) return;
    expiryCheckedRef.current = dedupKey;

    const title =
      health.urgency === 'expired'
        ? 'Abonnement expiré'
        : `Fin d’abonnement proche (${health.daysRemaining ?? 0} j)`;
    const body =
      health.urgency === 'expired'
        ? `L’abonnement de ${activePharmacy.name} a expiré. Renouvelez pour réactiver l’IA Gemini et vos outils Pro.`
        : `L’abonnement de ${activePharmacy.name} arrive à échéance (${health.label}). Pensez à renouveler.`;

    pushNotification(fbUser.uid, title, body, 'subscription').catch(() => undefined);
    showPushNotification({ id: dedupKey, title, body, url: '/' });
    rememberPushAlertSeen(dedupKey);
    apiFetchJson('/api/events/notify-admin', {
      method: 'POST',
      auth: 'required',
      body: {
        type: 'subscription_expiring',
        eventKey: dedupKey,
        pharmacyId: activePharmacy.id,
        pharmacyName: activePharmacy.name,
        daysRemaining: health.daysRemaining ?? 0,
      },
    }).catch(() => undefined);
  }, [authReady, fbUser, activePharmacy, pushNotification]);

  const handleEnablePush = useCallback(async () => {
    const perm = await requestBrowserPushPermission(true);
    setPushPermission(perm);
    if (perm === 'granted') {
      showToast('Alertes push activées avec succès.');
      showPushNotification({
        id: `push-welcome-${Date.now()}`,
        title: 'Alertes NokaPharma activées',
        body: 'Vous recevrez les notifications en temps réel sur cet appareil.',
        force: true,
      });
    } else if (perm === 'denied') {
      showToast('Notifications bloquées dans les réglages du navigateur.');
    } else if (perm === 'ios_install_required') {
      showToast('Sur iPhone/iPad, ajoutez NokaPharma à l’écran d’accueil pour activer les push.');
    } else if (perm === 'unsupported') {
      showToast('Votre navigateur ne supporte pas encore les notifications push.');
    }
  }, [showToast]);

  const handleTestPush = useCallback(async () => {
    const ok = await showPushNotification({
      id: `push-test-${Date.now()}`,
      title: 'Test NokaPharma',
      body: 'Les notifications push fonctionnent parfaitement sur cet appareil.',
      force: true,
    });
    if (ok) {
      showToast('Notification de test envoyée.');
    } else {
      showToast('Activez d’abord les notifications dans votre navigateur.');
    }
  }, [showToast]);

  const handleSubscriptionActivated = useCallback(
    async (updates: {
      planId: string;
      cycle: BillingCycle;
      endsAt: string;
      txId: string;
      paidAt: string;
      receiptNumber?: string;
    }) => {
      if (!fbUser) return;
      const meta = {
        subscriptionStatus: 'active' as const,
        subscriptionCycle: updates.cycle,
        subscriptionEndsAt: updates.endsAt,
        lastSubscriptionTxId: updates.txId,
        lastSubscriptionPaidAt: updates.paidAt,
      };
      if (activePharmacy) {
        // Admins are authorized by firestore.rules to also persist plan directly
        await updateDoc(doc(db, 'pharmacies', activePharmacy.id), {
          ...(isAdminUser ? { plan: updates.planId } : {}),
          ...meta,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);

        setPharmacies((prev) =>
          prev.map((p) =>
            p.id === activePharmacy.id ? { ...p, plan: updates.planId, ...meta } : p
          )
        );
      }
      await fetchMySubscriptions();
      await pushNotification(
        fbUser.uid,
        'Abonnement activé',
        `Votre formule ${updates.planId.toUpperCase()} (${updates.cycle === 'annual' ? 'annuel' : 'mensuel'}) est active jusqu’au ${updates.endsAt.slice(0, 10)}.`,
        'subscription'
      );
      showToast(`Abonnement ${updates.planId.toUpperCase()} activé ! Mode Gemini débloqué en temps réel.`);
      setPersonalSubModalOpen(false);
      if (isAdminUser) {
        fetchAdminAlerts();
      }
    },
    [fbUser, activePharmacy, fetchMySubscriptions, pushNotification, showToast, isAdminUser, fetchAdminAlerts]
  );

  // Admin actions
  const handleToggleVerifyPharmacy = async (ph: Pharmacy) => {
    if (!fbUser) return;
    const next = !ph.verified;
    await updateDoc(doc(db, 'pharmacies', ph.id), {
      verified: next,
      updatedAt: serverTimestamp(),
    });
    setPharmacies((prev) => prev.map((p) => (p.id === ph.id ? { ...p, verified: next } : p)));
    await appendAudit(next ? 'Officine vérifiée' : 'Vérification retirée', 'pharmacy', ph.id, ph.name);
  };

  const handleToggleVerifyMerchant = async (ph: Pharmacy) => {
    if (!fbUser) return;
    const next = !ph.merchantVerified;
    const nextStatus = next ? 'verified' : 'unverified';
    await updateDoc(doc(db, 'pharmacies', ph.id), {
      merchantVerified: next,
      merchantVerificationStatus: nextStatus,
      updatedAt: serverTimestamp(),
    });
    setPharmacies((prev) =>
      prev.map((p) =>
        p.id === ph.id
          ? { ...p, merchantVerified: next, merchantVerificationStatus: nextStatus }
          : p
      )
    );
    await appendAudit(
      next ? 'Compte marchand vérifié' : 'Vérification marchand retirée',
      'pharmacy',
      ph.id,
      ph.name
    );
    showToast(
      next ? `Compte marchand de ${ph.name} vérifié.` : `Vérification marchand retirée pour ${ph.name}.`
    );
  };

  const handleSaveCountryConfig = async (cfg: CountryConfig) => {
    if (!fbUser) throw new Error('Connexion requise.');
    await apiFetchJson(`/api/admin/countries/${encodeURIComponent(cfg.code.toUpperCase())}`, {
      method: 'PUT',
      auth: 'required',
      body: cfg,
    });
    await setDoc(doc(db, 'countryConfigs', cfg.code.toUpperCase()), {
      ...cfg,
      code: cfg.code.toUpperCase(),
      updatedAt: serverTimestamp(),
    });
    setCountryConfigs((prev) => mergeCountryConfigs(prev, [cfg]));
    await appendAudit(
      'Configuration pays mise à jour',
      'countryConfig',
      cfg.code.toUpperCase(),
      `${cfg.name} (${cfg.currency})`
    );
    showToast(`Pays ${cfg.name} enregistré.`);
  };

  const handleChangePharmacyPlan = async (pharmacyId: string, plan: PharmacyPlan) => {
    if (!fbUser) return;
    await updateDoc(doc(db, 'pharmacies', pharmacyId), {
      plan,
      updatedAt: serverTimestamp(),
    });
    setPharmacies((prev) => prev.map((p) => (p.id === pharmacyId ? { ...p, plan } : p)));
    await appendAudit('Abonnement officine modifié', 'pharmacy', pharmacyId, plan);
  };

  const handleResolveReport = async (reportId: string) => {
    if (!fbUser) return;
    await updateDoc(doc(db, 'reports', reportId), { status: 'resolved' });
    setReports((prev) => prev.map((r) => (r.id === reportId ? { ...r, status: 'resolved' } : r)));
    await appendAudit('Signalement résolu', 'report', reportId);
  };

  const handleSaveSubscriptionPlan = async (plan: SubscriptionPlan, isNew: boolean) => {
    if (!fbUser) throw new Error('Connexion requise.');
    const payload: Record<string, unknown> = {
      id: plan.id,
      name: plan.name,
      description: plan.description,
      monthlyPriceXof: plan.monthlyPriceXof,
      annualPriceXof: plan.annualPriceXof,
      currency: plan.currency,
      maxMedications: plan.maxMedications,
      maxEmployees: plan.maxEmployees,
      maxBranches: plan.maxBranches,
      commissionPercent: plan.commissionPercent,
      features: plan.features,
      ...(plan.badgeLabel ? { badgeLabel: plan.badgeLabel } : {}),
      active: plan.active,
      highlighted: plan.highlighted,
      sortOrder: plan.sortOrder,
      updatedAt: serverTimestamp(),
      ...(isNew ? { createdAt: serverTimestamp() } : {}),
    };
    await setDoc(doc(db, 'subscriptionPlans', plan.id), payload, { merge: !isNew });
    const nextPlan: SubscriptionPlan = { ...plan, updatedAtIso: new Date().toISOString() };
    setSubscriptionPlans((prev) => {
      const next = isNew
        ? [...prev, nextPlan]
        : prev.map((p) => (p.id === plan.id ? nextPlan : p));
      return next.sort((a, b) => a.sortOrder - b.sortOrder || a.monthlyPriceXof - b.monthlyPriceXof);
    });
    await appendAudit(
      isNew ? 'Tarif abonnement créé' : 'Tarif abonnement modifié',
      'subscriptionPlan',
      plan.id,
      `${plan.name} · ${plan.monthlyPriceXof} ${plan.currency}/mois`
    );
    showToast(isNew ? `Offre « ${plan.name} » créée.` : `Offre « ${plan.name} » mise à jour.`);
  };

  const handleDeleteSubscriptionPlan = async (planId: string) => {
    if (!fbUser) return;
    await deleteDoc(doc(db, 'subscriptionPlans', planId));
    setSubscriptionPlans((prev) => prev.filter((p) => p.id !== planId));
    await appendAudit('Tarif abonnement supprimé', 'subscriptionPlan', planId);
    showToast('Offre d’abonnement supprimée.');
  };

  const handleTogglePlanActive = async (plan: SubscriptionPlan) => {
    await handleSaveSubscriptionPlan({ ...plan, active: !plan.active }, false);
  };

  const handleSeedDefaultPlans = async () => {
    if (!fbUser) return;
    const existingIds = new Set(subscriptionPlans.map((p) => p.id.toLowerCase()));
    const toAdd = SUGGESTED_DEFAULT_PLANS.filter((p) => !existingIds.has(p.id.toLowerCase()));
    if (toAdd.length === 0) {
      showToast('Toutes les offres standard sont déjà enregistrées.');
      return;
    }
    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();
    toAdd.forEach((plan) => {
      batch.set(doc(db, 'subscriptionPlans', plan.id), {
        id: plan.id,
        name: plan.name,
        description: plan.description,
        monthlyPriceXof: plan.monthlyPriceXof,
        annualPriceXof: plan.annualPriceXof,
        currency: plan.currency,
        maxMedications: plan.maxMedications,
        maxEmployees: plan.maxEmployees,
        maxBranches: plan.maxBranches,
        commissionPercent: plan.commissionPercent,
        features: plan.features,
        ...(plan.badgeLabel ? { badgeLabel: plan.badgeLabel } : {}),
        active: plan.active,
        highlighted: plan.highlighted,
        sortOrder: plan.sortOrder,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
    setSubscriptionPlans((prev) =>
      [...prev, ...toAdd.map((p) => ({ ...p, updatedAtIso: nowIso }))].sort(
        (a, b) => a.sortOrder - b.sortOrder
      )
    );
    await appendAudit(
      'Initialisation tarifs standard',
      'subscriptionPlan',
      'default-pack',
      toAdd.map((p) => p.name).join(', ')
    );
    showToast(
      toAdd.length === 1
        ? `Offre « ${toAdd[0].name} » ajoutée dans Firebase.`
        : `${toAdd.length} offres standard ajoutées dans Firebase.`
    );
  };

  const handleSaveAppSettings = async (settings: PlatformSettings) => {
    if (!fbUser) throw new Error('Connexion requise.');
    await setDoc(doc(db, 'appSettings', 'global'), {
      id: 'global',
      appName: settings.appName,
      supportEmail: settings.supportEmail,
      supportPhone: settings.supportPhone,
      defaultCurrency: settings.defaultCurrency,
      defaultTrialDays: settings.defaultTrialDays,
      maintenanceMode: settings.maintenanceMode,
      ...(settings.maintenanceMessage ? { maintenanceMessage: settings.maintenanceMessage } : {}),
      registrationsOpen: settings.registrationsOpen,
      defaultPlanId: settings.defaultPlanId,
      disabledProviders: settings.disabledProviders || [],
      zeroCommissionEnforced: true,
      ...(settings.providerFeeDisclaimer ? { providerFeeDisclaimer: settings.providerFeeDisclaimer } : {}),
      latestVersion: (settings.latestVersion || '').trim(),
      minRequiredVersion: (settings.minRequiredVersion || '').trim(),
      forceUpdate: Boolean(settings.forceUpdate),
      updateReleaseNotes: (settings.updateReleaseNotes || '').trim(),
      updateStoreUrl: (settings.updateStoreUrl || '').trim(),
      updatedAt: serverTimestamp(),
    });
    setAppSettings({
      ...settings,
      zeroCommissionEnforced: true,
      updatedAtIso: new Date().toISOString(),
    });
    await appendAudit('Paramètres globaux mis à jour', 'appSettings', 'global', settings.appName);
    showToast('Paramètres globaux enregistrés.');
  };

  // Admin subscription payment methods CRUD (Mobile Money numbers managed directly by admin)
  const handleSaveAdminPaymentMethod = async (
    method: Omit<AdminPaymentMethod, 'createdAtIso' | 'updatedAtIso'>,
    isNew: boolean
  ) => {
    if (!fbUser || !isAdminUser) throw new Error('Action réservée à l’administrateur.');
    const safeInstructions = (method.instructions || '').trim().slice(0, 300);
    if (isNew) {
      const id = method.id || `apm-${Date.now().toString(36)}`;
      await setDoc(doc(db, 'adminPaymentMethods', id), {
        id,
        label: method.label.trim().slice(0, 80),
        providerType: method.providerType,
        phone: method.phone.trim().slice(0, 40),
        accountName: method.accountName.trim().slice(0, 120),
        ...(safeInstructions ? { instructions: safeInstructions } : {}),
        active: method.active,
        sortOrder: Math.max(0, Math.min(999, Math.round(method.sortOrder || 0))),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await appendAudit(
        'Moyen de paiement admin ajouté',
        'adminPaymentMethod',
        id,
        `${method.label} · ${method.phone}`
      );
      showToast(`Moyen de paiement « ${method.label} » ajouté.`);
    } else {
      await updateDoc(doc(db, 'adminPaymentMethods', method.id), {
        label: method.label.trim().slice(0, 80),
        providerType: method.providerType,
        phone: method.phone.trim().slice(0, 40),
        accountName: method.accountName.trim().slice(0, 120),
        instructions: safeInstructions,
        active: method.active,
        sortOrder: Math.max(0, Math.min(999, Math.round(method.sortOrder || 0))),
        updatedAt: serverTimestamp(),
      });
      await appendAudit(
        'Moyen de paiement admin modifié',
        'adminPaymentMethod',
        method.id,
        `${method.label} · ${method.phone}`
      );
      showToast(`Moyen de paiement « ${method.label} » mis à jour.`);
    }
  };

  const handleToggleAdminPaymentMethodActive = async (method: AdminPaymentMethod) => {
    if (!fbUser || !isAdminUser) return;
    const next = !method.active;
    await updateDoc(doc(db, 'adminPaymentMethods', method.id), {
      active: next,
      updatedAt: serverTimestamp(),
    });
    await appendAudit(
      next ? 'Moyen de paiement admin activé' : 'Moyen de paiement admin désactivé',
      'adminPaymentMethod',
      method.id,
      method.label
    );
    showToast(
      next
        ? `« ${method.label} » activé et visible par les abonnés.`
        : `« ${method.label} » désactivé.`
    );
  };

  const handleDeleteAdminPaymentMethod = async (methodId: string) => {
    if (!fbUser || !isAdminUser) return;
    const target = adminPaymentMethods.find((m) => m.id === methodId);
    await deleteDoc(doc(db, 'adminPaymentMethods', methodId));
    await appendAudit(
      'Moyen de paiement admin supprimé',
      'adminPaymentMethod',
      methodId,
      target?.label || methodId
    );
    showToast(`Moyen de paiement « ${target?.label || ''} » supprimé.`);
  };

  // Manual subscription proof submission (subscribers -> admin queue)
  const handleSubmitSubscriptionProof = async (payload: {
    plan: SubscriptionPlan;
    billingCycle: BillingCycle;
    periodDays: number;
    amountXof: number;
    paymentMethod: AdminPaymentMethod;
    senderPhone: string;
    transferRef: string;
    note: string;
    proofDataUrl: string;
    proofFileName: string;
  }) => {
    if (!fbUser) {
      showToast('Connectez-vous pour envoyer votre preuve de paiement.');
      await handleSignIn();
      throw new Error('Connexion requise');
    }
    const targetPharmacy = activePharmacy || personalVirtualPharmacy;
    if (!targetPharmacy) {
      throw new Error('Compte introuvable pour l’abonnement.');
    }
    const reqId = `subreq-${Date.now().toString(36)}`;
    const reference = `ABN-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
    const safeTransferRef = payload.transferRef.trim().slice(0, 120);
    const safeNote = payload.note.trim().slice(0, 300);
    const requesterName = (fbUser.displayName || fbUser.email?.split('@')[0] || 'Abonné').trim().slice(0, 120);
    const requesterEmail = (fbUser.email || '').trim().slice(0, 160);

    if (seenSubReqIdsRef.current) seenSubReqIdsRef.current.add(reqId);
    await setDoc(doc(db, 'subscriptionRequests', reqId), {
      id: reqId,
      reference,
      requesterUid: fbUser.uid,
      requesterName: requesterName || 'Abonné',
      ...(requesterEmail ? { requesterEmail } : {}),
      pharmacyId: targetPharmacy.id,
      pharmacyName: targetPharmacy.name.slice(0, 120),
      planId: payload.plan.id,
      planName: payload.plan.name.slice(0, 80),
      billingCycle: payload.billingCycle,
      periodDays: payload.periodDays,
      amountXof: payload.amountXof,
      currency: payload.plan.currency || 'XOF',
      paymentMethodId: payload.paymentMethod.id,
      paymentMethodLabel: payload.paymentMethod.label.slice(0, 80),
      paymentMethodPhone: payload.paymentMethod.phone.slice(0, 40),
      senderPhone: payload.senderPhone.trim().slice(0, 40),
      ...(safeTransferRef ? { transferRef: safeTransferRef } : {}),
      ...(safeNote ? { note: safeNote } : {}),
      proofDataUrl: payload.proofDataUrl,
      proofFileName: payload.proofFileName.trim().slice(0, 160) || 'capture.jpg',
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    apiFetchJson('/api/events/notify-admin', {
      method: 'POST',
      auth: 'required',
      body: {
        type: 'subscription_proof_submitted',
        eventKey: `subreq:${reqId}`,
        pharmacyId: targetPharmacy.id,
        pharmacyName: targetPharmacy.name,
        amountXof: payload.amountXof,
        summary: `${payload.plan.name} (${payload.billingCycle === 'annual' ? 'annuel' : 'mensuel'}) · ${payload.paymentMethod.label}`,
      },
    }).catch(() => undefined);

    showToast(`Preuve ${reference} envoyée ! En attente de validation admin.`);
  };

  // Admin approval / rejection of subscription proof requests
  const handleApproveSubscriptionRequest = async (
    req: SubscriptionPaymentRequest,
    adminNote: string
  ) => {
    if (!fbUser || !isAdminUser) return;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const endsAtIso = new Date(nowMs + req.periodDays * 24 * 60 * 60 * 1000).toISOString();
    const txId = `manual-sub-${req.id}`;
    const reviewer = (fbUser.displayName || fbUser.email || 'Admin').slice(0, 120);
    const cleanNote = adminNote.trim().slice(0, 300);

    await updateDoc(doc(db, 'subscriptionRequests', req.id), {
      status: 'approved',
      reviewedBy: reviewer,
      approvedEndsAt: endsAtIso,
      ...(cleanNote ? { adminNote: cleanNote } : {}),
      updatedAt: serverTimestamp(),
    });

    if (!req.pharmacyId.startsWith('user-')) {
      await updateDoc(doc(db, 'pharmacies', req.pharmacyId), {
        plan: req.planId,
        subscriptionStatus: 'active',
        subscriptionCycle: req.billingCycle,
        subscriptionEndsAt: endsAtIso,
        lastSubscriptionTxId: txId,
        lastSubscriptionPaidAt: nowIso,
        updatedAt: serverTimestamp(),
      });
    }

    // Mirror activation into backend store so AI tier & admin revenue stats stay consistent
    await apiFetchJson('/api/admin/subscriptions/activate-manual', {
      method: 'POST',
      auth: 'required',
      body: {
        requestId: req.id,
        reference: req.reference,
        requesterUid: req.requesterUid,
        pharmacyId: req.pharmacyId,
        pharmacyName: req.pharmacyName,
        planId: req.planId,
        planName: req.planName,
        billingCycle: req.billingCycle,
        periodDays: req.periodDays,
        amountXof: req.amountXof,
        currency: req.currency,
        providerLabel: req.paymentMethodLabel,
        senderPhone: req.senderPhone,
      },
    }).catch(() => undefined);

    await pushNotification(
      req.requesterUid,
      'Abonnement validé et activé !',
      `Votre formule ${req.planName} (${req.reference}) est active jusqu’au ${endsAtIso.slice(0, 10)}.`,
      'subscription'
    );
    await appendAudit(
      'Preuve abonnement validée',
      'subscriptionRequest',
      req.reference,
      `${req.pharmacyName} · ${req.planName}`
    );
    fetchMySubscriptions();
    fetchAdminAlerts();
    showToast(`Abonnement ${req.planName} validé pour ${req.pharmacyName}.`);
  };

  const handleRejectSubscriptionRequest = async (
    req: SubscriptionPaymentRequest,
    adminNote: string
  ) => {
    if (!fbUser || !isAdminUser) return;
    const reviewer = (fbUser.displayName || fbUser.email || 'Admin').slice(0, 120);
    const cleanNote = adminNote.trim().slice(0, 300);

    await updateDoc(doc(db, 'subscriptionRequests', req.id), {
      status: 'rejected',
      reviewedBy: reviewer,
      ...(cleanNote ? { adminNote: cleanNote } : {}),
      updatedAt: serverTimestamp(),
    });
    await pushNotification(
      req.requesterUid,
      'Preuve de paiement refusée',
      cleanNote
        ? `${req.reference} : ${cleanNote}`
        : `${req.reference} : capture non reconnue. Veuillez vérifier votre transfert et renvoyer la preuve.`,
      'subscription'
    );
    await appendAudit(
      'Preuve abonnement refusée',
      'subscriptionRequest',
      req.reference,
      cleanNote || req.pharmacyName
    );
    showToast(`Demande ${req.reference} refusée.`);
  };

  const currentRoute = useMemo(
    () => parseAppRoute(routePathname, countryConfigs),
    [routePathname, countryConfigs]
  );

  const navigateToPath = useCallback(
    (nextPath: string, replace = false) => {
      const parsed = parseAppRoute(nextPath, countryConfigs);
      setActiveView(parsed.view);
      setRoutePathname(parsed.canonicalPath);
      if (parsed.country?.city) {
        setSelectedCity(parsed.country.city);
      }
      if (typeof window !== 'undefined' && window.location.pathname !== parsed.canonicalPath) {
        if (replace) {
          window.history.replaceState(null, '', parsed.canonicalPath);
        } else {
          window.history.pushState(null, '', parsed.canonicalPath);
        }
      }
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [countryConfigs]
  );

  const navigateToView = useCallback(
    (view: AppView) => {
      const path = buildViewPath(view);
      navigateToPath(path);
    },
    [navigateToPath]
  );

  useEffect(() => {
    const onPopState = () => {
      const nextPathname = window.location.pathname;
      const parsed = parseAppRoute(nextPathname, countryConfigs);
      setRoutePathname(nextPathname);
      setActiveView(parsed.view);
      if (parsed.country?.city) {
        setSelectedCity(parsed.country.city);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [countryConfigs]);

  // If the admin disables the currently selected country, automatically move the patient to an active one
  useEffect(() => {
    const activeList = countryConfigs.filter((c) => c.active !== false);
    if (activeList.length === 0) return;
    const isCurrentActive = activeList.some(
      (c) => c.city.toLowerCase() === selectedCity.toLowerCase()
    );
    if (!isCurrentActive) {
      setSelectedCity(activeList[0].city);
    }
  }, [countryConfigs, selectedCity]);

  // Synchronize document <title>, canonical, hreflang, OG/Twitter, robots & JSON-LD
  useEffect(() => {
    const focusedPharmacy = currentRoute.pharmacyId
      ? pharmacies.find((p) => p.id === currentRoute.pharmacyId) || null
      : null;
    const focusedMed = currentRoute.medicationId
      ? medications.find((m) => m.id === currentRoute.medicationId) || null
      : null;
    const focusedMedPharmacy = focusedMed
      ? pharmacies.find((p) => p.id === focusedMed.pharmacyId) || null
      : null;

    const seo = buildSeoMetadata({
      route: currentRoute,
      baseUrl: getPublicSiteOrigin(),
      countryConfigs,
      selectedCity,
      pharmacy: focusedPharmacy,
      medication: focusedMed,
      medicationPharmacy: focusedMedPharmacy,
    });
    applyDocumentSeo(seo);
  }, [currentRoute, countryConfigs, selectedCity, pharmacies, medications]);

  // Open medication detail modal automatically when landing on /medicament/:id
  useEffect(() => {
    if (!currentRoute.medicationId || medications.length === 0 || pharmacies.length === 0) return;
    const med = medications.find((m) => m.id === currentRoute.medicationId);
    if (!med) return;
    const ph = pharmacies.find((p) => p.id === med.pharmacyId);
    if (!ph) return;
    setSelectedMedDetail((prev) => (prev?.medication.id === med.id ? prev : { medication: med, pharmacy: ph }));
  }, [currentRoute.medicationId, medications, pharmacies]);

  const discoverSeoBanner = useMemo(() => {
    if (currentRoute.country) {
      const c = currentRoute.country;
      return {
        eyebrow: `${c.name} · ${c.city} · ${c.currency}`,
        title: `Pharmacies et médicaments disponibles à ${c.city} (${c.name})`,
        description: `Consultez les officines partenaires, les stocks disponibles et les ${c.providers.length} moyen(s) de paiement locaux (${c.currency}). Commission NokaPharma : 0 %.`,
      };
    }
    if (currentRoute.category) {
      return {
        eyebrow: `Catégorie · ${currentRoute.category}`,
        title: `${currentRoute.category} disponibles en pharmacie`,
        description: `Comparez la disponibilité en stock dans les pharmacies partenaires près de chez vous. Les médicaments sur ordonnance nécessitent une prescription validée.`,
      };
    }
    return null;
  }, [currentRoute.country, currentRoute.category]);

  const cartCount = cart.reduce((s, i) => s + i.quantity, 0);
  const cartTotalXof = cart.reduce((s, i) => s + i.medication.priceXof * i.quantity, 0);

  return (
    <>
      {(['discover', 'pharmacies'].includes(activeView) && liveLocation.myPosition.source === 'city') && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#041F1D]/75 px-5 py-8 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="location-required-title">
          <div className="w-full max-w-md rounded-[28px] border border-[#DCE9E3] bg-white p-6 shadow-2xl dark:border-[#24433D] dark:bg-[#0D1E1C]">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#D9F976] text-[#052E2B]">
              <MapPin className="h-7 w-7" />
            </div>
            <h2 id="location-required-title" className="mt-4 text-center text-xl font-extrabold text-[#052E2B] dark:text-white">Activez votre localisation</h2>
            <p className="mt-2 text-center text-sm leading-relaxed text-[#5E7470] dark:text-[#A7C0BA]">NokaPharma utilise votre position pour afficher automatiquement les pharmacies, médicaments et services disponibles autour de vous. Vous n’avez pas besoin de choisir votre pays ou votre quartier.</p>
            {liveLocation.gpsError && <p className="mt-4 rounded-xl bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">{liveLocation.gpsError}</p>}
            <button type="button" onClick={() => liveLocation.startGpsTracking({ silent: false, forceShare: false })} className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#052E2B] px-4 py-3.5 text-sm font-bold text-[#D9F976] transition hover:bg-[#0B3F3B] active:scale-[0.99]">
              <LocateFixed className="h-4 w-4" /> Activer ma localisation
            </button>
            <p className="mt-3 text-center text-[11px] leading-relaxed text-[#7B8F89] dark:text-[#8FA9A2]">Votre navigateur vous demandera l’autorisation. Votre position précise n’est pas publiée aux autres utilisateurs par cette simple activation.</p>
          </div>
        </div>
      )}
      <AppShell
        activeView={activeView}
        onNavigate={navigateToView}
        countryConfigs={countryConfigs}
        onNavigatePath={navigateToPath}
        globalSearch={globalSearch}
        onGlobalSearchChange={setGlobalSearch}
        cartCount={cartCount}
        onOpenCart={() => setCartOpen(true)}
        user={userProfile}
        authLoading={authLoading}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        notifications={notifications}
        onMarkAllNotificationsRead={() => {
          setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
          if (fbUser) {
            notifications
              .filter((n) => !n.read && n.recipientId === fbUser.uid)
              .forEach((n) => {
                updateDoc(doc(db, 'notifications', n.id), { read: true }).catch(() => {});
              });
          }
        }}
        onMarkNotificationRead={(id) => {
          setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
          if (fbUser) {
            updateDoc(doc(db, 'notifications', id), { read: true }).catch(() => {});
          }
        }}
        currentCity={selectedCity}
        userPosition={liveLocation.myPosition}
        isSharingLive={liveLocation.isSharingLive}
        isOutsideCity={liveLocation.isOutsideCity}
        activePeersCount={liveLocation.remoteLocations.length}
        nearestPharmacyInfo={nearestPharmacyInfo}
        gpsError={liveLocation.gpsError}
        lastSyncedAtIso={liveLocation.lastSyncedAtIso}
        onToggleLiveLocation={liveLocation.toggleShareCurrentPosition}
        onRefreshLocation={liveLocation.refreshLocationNow}
        pushPermission={pushPermission}
        onEnablePush={handleEnablePush}
        onTestPush={handleTestPush}
        onOpenPlans={() => setPricingModalOpen(true)}
        onOpenSystemStatus={() => setSystemStatusOpen(true)}
      >
        {activeView === 'discover' && (
          <PatientDiscoverView
            key={currentRoute.category || currentRoute.country?.code || 'discover-home'}
            pharmacies={pharmacies}
            medications={medications}
            loadingCatalog={loadingCatalog}
            selectedCity={selectedCity}
            onChangeCity={setSelectedCity}
            globalSearch={globalSearch}
            onGlobalSearchChange={setGlobalSearch}
            favoriteIds={favoriteIds}
            onToggleFavorite={handleToggleFavorite}
            cartCount={cartCount}
            cartTotalXof={cartTotalXof}
            onOpenCart={() => setCartOpen(true)}
            onOpenPrescriptions={() => navigateToView('prescriptions')}
            onOpenCareTools={() => navigateToView('care')}
            onOpenAssistant={() => navigateToView('assistant')}
            onSelectMedication={(medication, pharmacy) =>
              setSelectedMedDetail({ medication, pharmacy })
            }
            onAddToCart={handleAddToCart}
            onOpenPharmacistDashboard={() => navigateToView('dashboard')}
            userPosition={liveLocation.myPosition}
            isSharingLive={liveLocation.isSharingLive}
            isOutsideCity={liveLocation.isOutsideCity}
            gpsError={liveLocation.gpsError}
            liveParticipants={liveLocation.remoteLocations}
            isSignedIn={Boolean(fbUser)}
            onToggleLiveLocation={liveLocation.toggleShareCurrentPosition}
            onPickManualPosition={(x, y) => {
              liveLocation.setManualPositionFromMap(x, y);
              showToast('Position ajustée sur la carte.');
            }}
            onPickManualLatLng={(lat, lng) => {
              liveLocation.setManualLatLng(lat, lng);
              showToast('Position exacte ajustée sur la carte.');
            }}
            initialCategory={currentRoute.category || 'Toutes'}
            seoBanner={discoverSeoBanner}
            countryConfigs={countryConfigs}
          />
        )}

        {activeView === 'about' && (
          <AboutServiceView
            countryConfigs={countryConfigs}
            pharmaciesCount={pharmacies.length}
            onNavigatePath={navigateToPath}
          />
        )}

        {activeView === 'pharmacies' && (
          <PharmaciesDirectoryView
            pharmacies={pharmacies}
            medications={medications}
            focusedPharmacyId={currentRoute.pharmacyId || null}
            onNavigatePath={navigateToPath}
            onExplorePharmacy={(city) => {
              setSelectedCity(city);
              navigateToView('discover');
            }}
          />
        )}

        {activeView === 'care' && (
          <CareToolsView
            user={userProfile}
            onSubmitReport={handleSubmitReport}
            onSignIn={handleSignIn}
          />
        )}

        {activeView === 'prescriptions' && (
          <PrescriptionsView
            prescriptions={prescriptions}
            pharmacies={pharmacies}
            user={userProfile}
            onUploadPrescription={handleUploadPrescription}
            onReviewPrescription={handleReviewPrescription}
            onGoToDiscover={() => navigateToView('discover')}
            onSignIn={handleSignIn}
            prefill={prescriptionPrefill}
            onConsumePrefill={() => setPrescriptionPrefill(null)}
          />
        )}

        {activeView === 'orders' && (
          <OrdersTrackingView
            orders={orders}
            pharmacies={pharmacies}
            isSignedIn={Boolean(fbUser)}
            onCancelOrder={(id) => handleUpdateOrderStatus(id, 'cancelled')}
            onGoToDiscover={() => navigateToView('discover')}
            userPosition={liveLocation.myPosition}
            liveParticipants={liveLocation.remoteLocations}
            isSharingLive={liveLocation.isSharingLive}
            onToggleLiveLocation={liveLocation.toggleShareCurrentPosition}
            onRefreshLocation={liveLocation.refreshLocationNow}
            onShareOrderLocation={handleShareOrderLocation}
          />
        )}

        {activeView === 'assistant' && (
          <AssistantView
            user={userProfile}
            isAdmin={isAdminUser}
            activePharmacy={activePharmacy}
            serverAiTier={mySubs?.aiTier}
            medications={medications}
            orders={orders}
            onOpenSubscription={() => {
              navigateToView('dashboard');
              setSubscriptionTabTrigger((n) => n + 1);
            }}
            onOpenPlans={() => setPricingModalOpen(true)}
          />
        )}

        {activeView === 'dashboard' && (
          <PharmacistDashboard
            pharmacy={activePharmacy}
            medications={medications}
            orders={orders}
            transactions={transactions}
            prescriptions={prescriptions}
            stockMovements={stockMovements}
            employees={employees}
            user={userProfile}
            onAddMedication={() => {
              setEditingMed(null);
              setMedModalAiMode(false);
              setMedModalOpen(true);
            }}
            onAddMedicationWithAi={() => {
              setEditingMed(null);
              setMedModalAiMode(true);
              setMedModalOpen(true);
            }}
            onEditMedication={(med) => {
              setEditingMed(med);
              setMedModalOpen(true);
            }}
            onDeleteMedication={handleDeleteMedication}
            onAdjustStock={handleAdjustStock}
            onToggleExpiredBlock={handleToggleExpiredBlock}
            onUpdateOrderStatus={handleUpdateOrderStatus}
            onReviewPrescription={handleReviewPrescription}
            onAddEmployee={handleAddEmployee}
            onToggleEmployee={handleToggleEmployee}
            onUpdatePharmacySettings={(updates) => {
              handleUpdatePharmacySettings(updates).catch(() => {
                showToast('Impossible d’enregistrer les paramètres.');
              });
            }}
            onTogglePharmacyOpen={handleTogglePharmacyOpen}
            onSignIn={handleSignIn}
            onOpenOnboarding={() => setOnboardingOpen(true)}
            userPosition={liveLocation.myPosition}
            isSharingLive={liveLocation.isSharingLive}
            isOutsideCity={liveLocation.isOutsideCity}
            gpsError={liveLocation.gpsError}
            liveParticipants={liveLocation.remoteLocations}
            onToggleLiveLocation={liveLocation.toggleShareCurrentPosition}
            onRefreshLocation={liveLocation.refreshLocationNow}
            onPickPharmacyPosition={(x, y) => {
              liveLocation.setManualPositionFromMap(x, y);
              showToast('Repère GPS de l’officine déplacé.');
            }}
            onPickPharmacyLatLng={(lat, lng) => {
              liveLocation.setManualLatLng(lat, lng);
              showToast('Repère GPS exact de l’officine ajusté.');
            }}
            onPublishOfficialPosition={() => {
              if (!activePharmacy) return;
              const p = liveLocation.myPosition;
              const proj = projectLatLngToMap(p.lat, p.lng, activePharmacy.city);
              handleUpdatePharmacySettings({
                lat: p.lat,
                lng: p.lng,
                mapX: proj.mapX,
                mapY: proj.mapY,
              })
                .then(() => showToast('Position GPS officielle de l’officine publiée !'))
                .catch(() => showToast('Impossible de publier la position GPS.'));
            }}
            subscriptionPlans={subscriptionPlans}
            adminPaymentMethods={adminPaymentMethods}
            subscriptionRequests={subscriptionRequests.filter((r) =>
              activePharmacy ? r.pharmacyId === activePharmacy.id : r.requesterUid === fbUser?.uid
            )}
            onSubmitSubscriptionProof={handleSubmitSubscriptionProof}
            countryConfigs={countryConfigs}
            disabledProviders={appSettings.disabledProviders || []}
            openSubscriptionTrigger={subscriptionTabTrigger}
            onSavePaymentConfig={handleSavePaymentConfig}
            onSaveTaxConfig={handleSaveTaxConfig}
            onConfirmManualPayment={handleConfirmManualPayment}
            onSubscriptionActivated={handleSubscriptionActivated}
          />
        )}

        {activeView === 'courier' && (
          <CourierView
            orders={orders}
            pharmacies={pharmacies}
            user={userProfile}
            userPosition={liveLocation.myPosition}
            isSharingLive={liveLocation.isSharingLive}
            liveParticipants={liveLocation.remoteLocations}
            onToggleLiveLocation={liveLocation.toggleShareCurrentPosition}
            onStopLiveSharing={() => {
              liveLocation.stopGpsTracking();
            }}
            onUpdateOrderStatus={handleUpdateOrderStatus}
            onConfirmOtpDelivery={handleConfirmOtpDelivery}
            onSignIn={handleSignIn}
          />
        )}

        {appSettings.maintenanceMode && (
          <div className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-200">
            {appSettings.maintenanceMessage || 'Maintenance en cours sur la plateforme. Certaines opérations peuvent être momentanément ralenties.'}
          </div>
        )}

        {activeView === 'admin' && (
          <AdminConsoleView
            user={userProfile}
            pharmacies={pharmacies}
            usersDirectory={usersDirectory}
            orders={orders}
            transactions={transactions}
            reports={reports}
            auditLogs={auditLogs}
            subscriptionPlans={subscriptionPlans}
            appSettings={appSettings}
            countryConfigs={countryConfigs}
            onToggleVerifyPharmacy={handleToggleVerifyPharmacy}
            onToggleVerifyMerchant={handleToggleVerifyMerchant}
            onChangePharmacyPlan={handleChangePharmacyPlan}
            onResolveReport={handleResolveReport}
            onSaveSubscriptionPlan={handleSaveSubscriptionPlan}
            onDeleteSubscriptionPlan={handleDeleteSubscriptionPlan}
            onTogglePlanActive={handleTogglePlanActive}
            onSeedDefaultPlans={handleSeedDefaultPlans}
            onSaveAppSettings={handleSaveAppSettings}
            onSaveCountryConfig={handleSaveCountryConfig}
            adminAlerts={adminAlerts}
            pushPermission={pushPermission}
            onEnablePush={handleEnablePush}
            onRefreshAlerts={fetchAdminAlerts}
            adminPaymentMethods={adminPaymentMethods}
            subscriptionRequests={subscriptionRequests}
            onSaveAdminPaymentMethod={handleSaveAdminPaymentMethod}
            onToggleAdminPaymentMethodActive={handleToggleAdminPaymentMethodActive}
            onDeleteAdminPaymentMethod={handleDeleteAdminPaymentMethod}
            onApproveSubscriptionRequest={handleApproveSubscriptionRequest}
            onRejectSubscriptionRequest={handleRejectSubscriptionRequest}
          />
        )}

        {activeView === 'legal' && <LegalView appSettings={appSettings} />}

        {activeView === 'notfound' && (
          <NotFoundView
            countryConfigs={countryConfigs}
            onNavigatePath={navigateToPath}
          />
        )}
      </AppShell>

      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        items={cart}
        prescriptions={prescriptions}
        countryConfigs={countryConfigs}
        disabledProviders={appSettings.disabledProviders || []}
        onGoToPrescriptions={(prefill) => {
          if (prefill) {
            setPrescriptionPrefill({
              pharmacyId: prefill.pharmacyId,
              medicationNames: prefill.medicationNames,
              nonce: Date.now(),
            });
          }
          setCartOpen(false);
          navigateToView('prescriptions');
        }}
        onUpdateQty={handleUpdateCartQty}
        onRemoveItem={handleRemoveCartItem}
        onSubmitOrder={handleSubmitOrder}
        onPaymentConfirmed={handlePaymentConfirmed}
        onManualTransferSubmitted={handleManualTransferSubmitted}
        onOpenLegal={() => navigateToView('legal')}
        defaultName={fbUser?.displayName || ''}
        userPosition={liveLocation.myPosition}
        gpsError={liveLocation.gpsError}
        onCaptureLocation={liveLocation.refreshLocationNow}
      />

      <MedicationModal
        open={medModalOpen}
        onClose={() => {
          setMedModalOpen(false);
          setMedModalAiMode(false);
          setEditingMed(null);
        }}
        editing={editingMed}
        pharmacy={activePharmacy}
        isAdmin={isAdminEmail(fbUser?.email)}
        catalogMedications={medications}
        subscriptionPlans={subscriptionPlans}
        initialAiMode={medModalAiMode}
        onRequestUpgrade={() => {
          setMedModalOpen(false);
          setMedModalAiMode(false);
          navigateToView('dashboard');
          setSubscriptionTabTrigger((n) => n + 1);
          showToast('Choisissez Pro ou Gemini IA Max ci-dessous pour activer l’IA Gemini.');
        }}
        onSave={handleSaveMedication}
      />

      <MedicationDetailSheet
        medication={selectedMedDetail?.medication || null}
        pharmacy={selectedMedDetail?.pharmacy || null}
        isFavorite={
          selectedMedDetail ? favoriteIds.includes(selectedMedDetail.medication.id) : false
        }
        onToggleFavorite={handleToggleFavorite}
        onAddToCart={handleAddToCart}
        onOpenQr={(med) => {
          setQrTarget({
            medication: med,
            pharmacyName: selectedMedDetail?.pharmacy.name,
          });
          setSelectedMedDetail(null);
        }}
        onClose={() => setSelectedMedDetail(null)}
      />

      <BarcodeQrModal
        medication={qrTarget?.medication || null}
        pharmacyName={qrTarget?.pharmacyName}
        onClose={() => setQrTarget(null)}
      />

      <PharmacyOnboardingModal
        open={onboardingOpen}
        onClose={() => setOnboardingOpen(false)}
        defaultCity={selectedCity}
        subscriptionPlans={subscriptionPlans}
        defaultPlanId={appSettings.defaultPlanId}
        registrationsOpen={appSettings.registrationsOpen}
        countryConfigs={countryConfigs}
        livePosition={liveLocation.myPosition}
        isTrackingGps={liveLocation.isTrackingGps}
        onRequestLiveGps={() => liveLocation.startGpsTracking({ silent: false, forceShare: true })}
        onSubmit={handleCreatePharmacy}
      />

      <PricingPlansModal
        open={pricingModalOpen}
        onClose={() => setPricingModalOpen(false)}
        subscriptionPlans={subscriptionPlans}
        hasPharmacy={Boolean(activePharmacy)}
        currentPlanId={activePharmacy?.plan || mySubs?.primaryPlanId}
        onSelectForPharmacy={() => {
          setActiveView('dashboard');
          setSubscriptionTabTrigger((n) => n + 1);
        }}
        onSelectPersonalPlan={() => {
          if (!fbUser) {
            handleSignIn();
            showToast('Connectez-vous pour activer votre abonnement en temps réel.');
            return;
          }
          setPersonalSubModalOpen(true);
        }}
        onCreatePharmacy={() => setOnboardingOpen(true)}
      />

      {personalSubModalOpen && personalVirtualPharmacy && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Souscription abonnement personnel"
        >
          <div
            className="fixed inset-0 bg-black/55 backdrop-blur-xs"
            onClick={() => setPersonalSubModalOpen(false)}
          />
          <div className="relative z-10 flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-[28px] border border-[#DCE5E1] bg-[#F4F6F5] pb-[env(safe-area-inset-bottom)] shadow-2xl sm:rounded-3xl sm:pb-0 dark:border-[#1E3B37] dark:bg-[#071211]">
            <div className="flex items-center justify-between border-b border-[#E3EAE6] bg-white px-5 py-3.5 dark:border-[#1E3B37] dark:bg-[#0D1E1C]">
              <div>
                <h2 className="text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                  Activer mon abonnement NokaPharma
                </h2>
                <p className="text-[11px] text-[#5E7470]">
                  Transfert direct Mobile Money vers les numéros officiels + envoi de votre capture pour validation
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPersonalSubModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full text-[#5E7470] hover:bg-[#F2F6F4] dark:hover:bg-[#17312E]"
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-y-auto p-4 sm:p-6">
              <SubscriptionCheckoutPanel
                pharmacy={personalVirtualPharmacy}
                subscriptionPlans={subscriptionPlans}
                adminPaymentMethods={adminPaymentMethods}
                subscriptionRequests={subscriptionRequests.filter(
                  (r) => r.pharmacyId === personalVirtualPharmacy.id
                )}
                onSubmitProof={handleSubmitSubscriptionProof}
                onSubscriptionActivated={handleSubscriptionActivated}
              />
            </div>
          </div>
        </div>
      )}

      <SystemStatusModal
        open={systemStatusOpen}
        onClose={() => setSystemStatusOpen(false)}
        onRefreshCatalog={async () => {
          await refreshPublicCatalog({ silent: false });
        }}
        onNotify={showToast}
      />

      {cartCount > 0 &&
        !cartOpen &&
        !selectedMedDetail &&
        ['discover', 'pharmacies', 'care', 'orders', 'prescriptions'].includes(activeView) && (
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="fixed bottom-[calc(env(safe-area-inset-bottom)+70px)] left-1/2 z-30 flex min-h-[50px] w-[calc(100vw-24px)] max-w-md -translate-x-1/2 items-center justify-between gap-3 rounded-full bg-[#052E2B] px-5 py-3 text-sm font-bold text-[#D9F976] shadow-2xl transition active:scale-[0.99] hover:bg-[#0B3F3B] lg:bottom-6 lg:left-auto lg:right-6 lg:w-auto lg:translate-x-0"
          >
            <span className="inline-flex items-center gap-2">
              <ShoppingBag className="h-4.5 w-4.5 shrink-0" />
              <span>
                Voir mon panier ({cartCount})
              </span>
            </span>
            <span className="rounded-full bg-[#D9F976] px-3 py-1 font-mono text-xs font-bold tabular-nums text-[#052E2B]">
              {formatMoney(cartTotalXof, resolveCountryConfig(selectedCity, countryConfigs).currency)} · Commander
            </span>
          </button>
        )}

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(env(safe-area-inset-bottom)+130px)] left-1/2 z-50 max-w-[calc(100vw-28px)] -translate-x-1/2 truncate rounded-full bg-[#052E2B] px-4 py-2.5 text-xs font-semibold text-[#D9F976] shadow-xl sm:px-5 lg:bottom-24"
        >
          {toastMessage}
        </div>
      )}
      <AppUpdateBanner appSettings={appSettings} isAdmin={isAdminUser} />
    </>
  );
}
