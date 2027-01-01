import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Building2,
  Check,
  CheckCircle2,
  CreditCard,
  Download,
  Edit3,
  Globe2,
  LayoutDashboard,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { COUNTRIES_CONFIG } from '../lib/referenceData';
import { apiFetchJson } from '../lib/apiClient';
import { downloadCsvFile, formatDateTime, formatXof, getPaymentProviderName, isAdminEmail } from '../lib/format';
import { isNewerVersion } from '../lib/dataCache';
import { APP_VERSION } from '../shared/appVersion';
import {
  computeAnnualSavingsPercent,
  computeSubscriptionMrr,
  DEFAULT_PLATFORM_SETTINGS,
  formatPlanCurrency,
  formatQuota,
} from '../lib/plans';
import {
  computeFinancialBreakdown,
  type AdminAlertEvent,
  type AdminSubscriptionsResponse,
  type FinancialBreakdown,
  type HealthResponse,
} from '../shared/apiContracts';
import type { PushSupportState } from '../lib/pushNotifications';
import { DEFAULT_COUNTRIES_CONFIG, formatMoney } from '../lib/countryEngine';
import type {
  AdminPaymentMethod,
  AuditLogEntry,
  CountryConfig,
  MobileMoneyTransaction,
  OrderRecord,
  Pharmacy,
  PharmacyPlan,
  PlatformSettings,
  ReportItem,
  SubscriptionPaymentRequest,
  SubscriptionPlan,
  UserProfile,
} from '../types';
import { AdminCountriesPanel } from './AdminCountriesPanel';
import { AdminSubscriptionPaymentsPanel } from './AdminSubscriptionPaymentsPanel';
import { SubscriptionPlanModal } from './SubscriptionPlanModal';
import { SUGGESTED_DEFAULT_PLANS } from '../lib/plans';

type AdminTab = 'overview' | 'countries' | 'plans' | 'pharmacies' | 'settings';

interface AdminConsoleViewProps {
  user: UserProfile | null;
  pharmacies: Pharmacy[];
  usersDirectory: UserProfile[];
  orders: OrderRecord[];
  transactions: MobileMoneyTransaction[];
  reports: ReportItem[];
  auditLogs: AuditLogEntry[];
  subscriptionPlans: SubscriptionPlan[];
  appSettings: PlatformSettings;
  countryConfigs?: CountryConfig[];
  onToggleVerifyPharmacy: (pharmacy: Pharmacy) => Promise<void>;
  onToggleVerifyMerchant?: (pharmacy: Pharmacy) => Promise<void>;
  onChangePharmacyPlan: (pharmacyId: string, plan: PharmacyPlan) => Promise<void>;
  onResolveReport: (reportId: string) => Promise<void>;
  onSaveSubscriptionPlan: (plan: SubscriptionPlan, isNew: boolean) => Promise<void>;
  onDeleteSubscriptionPlan: (planId: string) => Promise<void>;
  onTogglePlanActive: (plan: SubscriptionPlan) => Promise<void>;
  onSeedDefaultPlans: () => Promise<void>;
  onSaveAppSettings: (settings: PlatformSettings) => Promise<void>;
  onSaveCountryConfig?: (config: CountryConfig) => Promise<void>;
  adminAlerts?: AdminAlertEvent[];
  pushPermission?: PushSupportState;
  onEnablePush?: () => void;
  onRefreshAlerts?: () => void;
  adminPaymentMethods?: AdminPaymentMethod[];
  subscriptionRequests?: SubscriptionPaymentRequest[];
  onSaveAdminPaymentMethod?: (
    method: Omit<AdminPaymentMethod, 'createdAtIso' | 'updatedAtIso'>,
    isNew: boolean
  ) => Promise<void>;
  onToggleAdminPaymentMethodActive?: (method: AdminPaymentMethod) => Promise<void>;
  onDeleteAdminPaymentMethod?: (methodId: string) => Promise<void>;
  onApproveSubscriptionRequest?: (req: SubscriptionPaymentRequest, adminNote: string) => Promise<void>;
  onRejectSubscriptionRequest?: (req: SubscriptionPaymentRequest, adminNote: string) => Promise<void>;
}

export function AdminConsoleView({
  user,
  pharmacies,
  usersDirectory,
  orders,
  transactions,
  reports,
  auditLogs,
  subscriptionPlans,
  appSettings,
  countryConfigs = DEFAULT_COUNTRIES_CONFIG,
  onToggleVerifyPharmacy,
  onToggleVerifyMerchant,
  onChangePharmacyPlan,
  onResolveReport,
  onSaveSubscriptionPlan,
  onDeleteSubscriptionPlan,
  onTogglePlanActive,
  onSeedDefaultPlans,
  onSaveAppSettings,
  onSaveCountryConfig,
  adminAlerts = [],
  pushPermission,
  onEnablePush,
  onRefreshAlerts,
  adminPaymentMethods = [],
  subscriptionRequests = [],
  onSaveAdminPaymentMethod,
  onToggleAdminPaymentMethodActive,
  onDeleteAdminPaymentMethod,
  onApproveSubscriptionRequest,
  onRejectSubscriptionRequest,
}: AdminConsoleViewProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [serverBreakdown, setServerBreakdown] = useState<FinancialBreakdown | null>(null);
  const [adminSubs, setAdminSubs] = useState<AdminSubscriptionsResponse | null>(null);
  const [loadingSubs, setLoadingSubs] = useState(false);

  // Plans modal & deletion confirmation
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<SubscriptionPlan | null>(null);
  const [confirmDeletePlanId, setConfirmDeletePlanId] = useState<string | null>(null);
  const [seedingPlans, setSeedingPlans] = useState(false);

  // Pharmacies search & filter
  const [phSearch, setPhSearch] = useState('');
  const [phStatusFilter, setPhStatusFilter] = useState<'all' | 'verified' | 'pending'>('all');
  const [phPlanFilter, setPhPlanFilter] = useState<string>('all');
  const [txCountryFilter, setTxCountryFilter] = useState<string>('all');
  const [txStatusFilter, setTxStatusFilter] = useState<string>('all');
  const [auditQuery, setAuditQuery] = useState('');

  // Settings form state
  const [settingsForm, setSettingsForm] = useState<PlatformSettings>(
    appSettings || DEFAULT_PLATFORM_SETTINGS
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSavedMsg, setSettingsSavedMsg] = useState<string | null>(null);

  const isAdmin = Boolean(user && isAdminEmail(user.email));

  useEffect(() => {
    setSettingsForm(appSettings || DEFAULT_PLATFORM_SETTINGS);
  }, [appSettings]);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((d: HealthResponse) => setHealth(d))
      .catch(() => setHealth(null));
  }, []);

  const fetchAdminSubscriptions = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingSubs(true);
    try {
      const data = await apiFetchJson<AdminSubscriptionsResponse>('/api/admin/subscriptions', {
        auth: 'required',
      });
      setAdminSubs(data);
    } catch {
      // Keep previous list quietly when offline
    } finally {
      setLoadingSubs(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    apiFetchJson<{ breakdown: FinancialBreakdown }>('/api/admin/payments', { auth: 'required' })
      .then((d) => setServerBreakdown(d.breakdown))
      .catch(() => setServerBreakdown(null));
    fetchAdminSubscriptions();
  }, [isAdmin, transactions.length, adminAlerts.length, fetchAdminSubscriptions]);

  const sortedPlans = useMemo(
    () => [...subscriptionPlans].sort((a, b) => a.sortOrder - b.sortOrder || a.monthlyPriceXof - b.monthlyPriceXof),
    [subscriptionPlans]
  );

  const mrr = useMemo(
    () => computeSubscriptionMrr(pharmacies, sortedPlans),
    [pharmacies, sortedPlans]
  );

  const filteredPharmacies = useMemo(() => {
    const q = phSearch.trim().toLowerCase();
    return pharmacies.filter((ph) => {
      if (phStatusFilter === 'verified' && !ph.verified) return false;
      if (phStatusFilter === 'pending' && ph.verified) return false;
      if (phPlanFilter !== 'all' && (ph.plan || 'pro') !== phPlanFilter) return false;
      if (
        q &&
        !ph.name.toLowerCase().includes(q) &&
        !ph.city.toLowerCase().includes(q) &&
        !ph.district.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [pharmacies, phSearch, phStatusFilter, phPlanFilter]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.actorName.toLowerCase().includes(q) ||
        l.targetType.toLowerCase().includes(q) ||
        (l.detail || '').toLowerCase().includes(q)
    );
  }, [auditLogs, auditQuery]);

  if (!isAdmin) {
    return (
      <div className="rounded-3xl border border-rose-200 bg-rose-50 p-10 text-center text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
        <ShieldCheck className="mx-auto mb-3 h-10 w-10" />
        <p className="font-bold">Accès réservé à l’administration NokaPharma</p>
        <p className="mt-1 text-xs">
          Connectez-vous avec le compte administrateur vérifié pour piloter les abonnements, paramètres globaux, officines et journaux d’audit.
        </p>
      </div>
    );
  }

  const cityStats = COUNTRIES_CONFIG.map((c) => ({
    pays: c.code,
    officines: pharmacies.filter((p) => p.city === c.city).length,
    commandes: orders.filter((o) => o.city === c.city).length,
  }));

  const localBreakdown = computeFinancialBreakdown(transactions);
  const breakdown =
    serverBreakdown &&
    serverBreakdown.confirmedCount +
      serverBreakdown.pendingCount +
      serverBreakdown.failedCount +
      serverBreakdown.refundedCount >=
      localBreakdown.confirmedCount +
        localBreakdown.pendingCount +
        localBreakdown.failedCount +
        localBreakdown.refundedCount
      ? serverBreakdown
      : localBreakdown;

  const openReportsCount = reports.filter((r) => r.status === 'open').length;

  const handleSaveSettingsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsSavedMsg(null);
    const semverRe = /^[0-9]+\.[0-9]+\.[0-9]+([\-+][0-9A-Za-z.\-]+)?$/;
    const cleanLatest = (settingsForm.latestVersion || '').trim();
    const cleanMin = (settingsForm.minRequiredVersion || '').trim();
    const cleanStoreUrl = (settingsForm.updateStoreUrl || '').trim();

    if (cleanLatest && !semverRe.test(cleanLatest)) {
      setSettingsSavedMsg('Format de version invalide pour « Dernière version » (ex. 2.5.0).');
      setSavingSettings(false);
      return;
    }
    if (cleanMin && !semverRe.test(cleanMin)) {
      setSettingsSavedMsg('Format de version invalide pour « Version minimale obligatoire » (ex. 2.5.0).');
      setSavingSettings(false);
      return;
    }
    if (cleanStoreUrl && !cleanStoreUrl.startsWith('https://')) {
      setSettingsSavedMsg('Le lien du store doit commencer par https://');
      setSavingSettings(false);
      return;
    }

    try {
      await onSaveAppSettings({
        ...settingsForm,
        id: 'global',
        appName: settingsForm.appName.trim().slice(0, 80) || 'NokaPharma',
        supportEmail: settingsForm.supportEmail.trim().slice(0, 160),
        supportPhone: settingsForm.supportPhone.trim().slice(0, 40),
        defaultTrialDays: Math.min(365, Math.max(0, Math.round(Number(settingsForm.defaultTrialDays) || 0))),
        maintenanceMessage: (settingsForm.maintenanceMessage || '').trim().slice(0, 240),
        latestVersion: cleanLatest.slice(0, 32),
        minRequiredVersion: cleanMin.slice(0, 32),
        forceUpdate: Boolean(settingsForm.forceUpdate),
        updateReleaseNotes: (settingsForm.updateReleaseNotes || '').trim().slice(0, 320),
        updateStoreUrl: cleanStoreUrl.slice(0, 240),
      });
      setSettingsSavedMsg('Paramètres globaux enregistrés et diffusés en temps réel.');
    } catch {
      setSettingsSavedMsg('Erreur lors de la sauvegarde des paramètres.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleExportPharmaciesCsv = () => {
    downloadCsvFile(
      'nokapharma-officines.csv',
      ['ID', 'Nom', 'Ville', 'Quartier', 'Abonnement', 'Statut', 'Téléphone'],
      filteredPharmacies.map((p) => [
        p.id,
        p.name,
        p.city,
        p.district,
        p.plan || 'pro',
        p.verified ? 'Vérifiée' : 'En attente',
        p.phoneBusiness,
      ])
    );
  };

  const planSelectOptions =
    sortedPlans.length > 0
      ? sortedPlans.map((p) => ({ id: p.id, label: `${p.name}${p.active ? '' : ' (archivé)'}` }))
      : [
          { id: 'essentiel', label: 'Essentiel' },
          { id: 'pro', label: 'Pro' },
          { id: 'gemini-max', label: 'Gemini IA Max' },
          { id: 'reseau', label: 'Réseau' },
        ];

  const pendingSubRequestsCount = subscriptionRequests.filter((r) => r.status === 'pending').length;

  const tabs: { id: AdminTab; label: string; icon: typeof LayoutDashboard; count?: number }[] = [
    { id: 'overview', label: 'Vue d’ensemble', icon: LayoutDashboard },
    { id: 'countries', label: 'Pays, Taxes & Paiements', icon: Globe2, count: countryConfigs.length },
    {
      id: 'plans',
      label: 'Tarifs & Abonnements',
      icon: CreditCard,
      count: pendingSubRequestsCount > 0 ? pendingSubRequestsCount : sortedPlans.length,
    },
    { id: 'pharmacies', label: 'Officines & Utilisateurs', icon: Building2, count: pharmacies.length },
    { id: 'settings', label: 'Application & Audit', icon: Settings, count: openReportsCount || undefined },
  ];

  const inputClass =
    'w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2 text-sm text-[#0E2421] outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514] dark:text-[#ECF4F2]';

  return (
    <div className="space-y-6">
      {/* Header & Navigation Tabs */}
      <div className="flex min-w-0 flex-col gap-3.5 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:gap-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-[10.5px] font-bold uppercase tracking-wider text-emerald-700 sm:text-[11px] dark:text-[#D9F976]">
              Administration centrale · {appSettings.appName || 'NokaPharma'}
            </p>
            <h2 className="mt-0.5 text-lg font-bold text-[#0E2421] sm:text-xl dark:text-[#ECF4F2]">
              Pilotage SaaS, Tarifs &amp; Contrôle
            </h2>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {appSettings.maintenanceMode && (
              <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">
                Maintenance active
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setEditingPlan(null);
                setPlanModalOpen(true);
                setActiveTab('plans');
              }}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#D9F976] px-4 py-2 text-xs font-bold text-[#052E2B] transition hover:bg-[#CCF25A] active:scale-[0.98] sm:w-auto"
            >
              <Plus className="h-4 w-4 shrink-0" />
              Ajouter un tarif
            </button>
          </div>
        </div>

        <nav className="no-scrollbar flex min-w-0 max-w-full gap-2 overflow-x-auto pb-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-xs font-bold transition ${
                  active
                    ? 'bg-[#052E2B] text-[#D9F976]'
                    : 'bg-[#F4F6F5] text-[#4C6460] hover:bg-[#E7EEEC] dark:bg-[#122623] dark:text-[#B9CFCB]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
                {typeof tab.count === 'number' && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      active ? 'bg-[#D9F976]/20 text-[#D9F976]' : 'bg-white/80 text-[#052E2B] dark:bg-[#091514] dark:text-[#D9F976]'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* KPIs Strip (always visible) */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4">
        <div className="min-w-0 rounded-2xl bg-[#052E2B] p-3.5 text-white sm:p-5">
          <p className="truncate text-[11px] text-white/70 sm:text-xs">Officines référencées</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#D9F976] sm:text-3xl">{pharmacies.length}</p>
          <p className="mt-1 truncate text-[10.5px] text-white/60 sm:text-[11px]">
            {pharmacies.filter((p) => p.verified).length} vérif. · {usersDirectory.length} util.
          </p>
        </div>
        <div className="min-w-0 rounded-2xl border border-[#E3EAE6] bg-white p-3.5 sm:p-5 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <p className="truncate text-[11px] text-[#5E7470] sm:text-xs">MRR estimé</p>
          <p className="mt-1 truncate text-base font-bold tabular-nums text-[#052E2B] sm:text-xl dark:text-[#D9F976]">
            {formatXof(mrr.totalEstimatedMrrXof)}
          </p>
          <p className="mt-1 truncate text-[10.5px] text-[#5E7470] sm:text-[11px]">
            {sortedPlans.filter((p) => p.active).length} offre(s) active(s)
          </p>
        </div>
        <div className="min-w-0 rounded-2xl border border-[#E3EAE6] bg-white p-3.5 sm:p-5 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <p className="truncate text-[11px] text-[#5E7470] sm:text-xs">Revenus confirmés</p>
          <p className="mt-1 truncate text-base font-bold tabular-nums text-emerald-700 sm:text-xl dark:text-emerald-300">
            {formatXof(breakdown.netConfirmedAmount)}
          </p>
          <p className="mt-1 truncate text-[10.5px] text-[#5E7470] sm:text-[11px]">
            {breakdown.confirmedCount} conf. · {breakdown.pendingCount} att.
          </p>
        </div>
        <div className="min-w-0 rounded-2xl border border-[#E3EAE6] bg-white p-3.5 sm:p-5 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <p className="truncate text-[11px] text-[#5E7470] sm:text-xs">Signalements</p>
          <p className="mt-1 text-2xl font-bold tabular-nums sm:text-3xl">{openReportsCount}</p>
          <p className="mt-1 truncate text-[10.5px] text-[#5E7470] sm:text-[11px]">
            {breakdown.failedCount} échec(s) · {formatXof(breakdown.refundedAmount)}
          </p>
        </div>
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-4 sm:space-y-6">
          {/* Admin real-time push alerts feed */}
          <section className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="inline-flex items-center gap-2 text-base font-bold">
                  <BellRing className="h-4.5 w-4.5 shrink-0 text-[#052E2B] dark:text-[#D9F976]" />
                  <span>Alertes temps réel (Inscriptions &amp; Abonnements)</span>
                </h3>
                <p className="mt-0.5 text-xs text-[#5E7470]">
                  Surveillance instantanée des nouveaux comptes, créations d’officines, paiements et fins d’abonnement.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {pushPermission && onEnablePush && (
                  <button
                    type="button"
                    onClick={onEnablePush}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                      pushPermission === 'granted'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-[#052E2B] text-[#D9F976] hover:bg-[#0B3F3B]'
                    }`}
                  >
                    <BellRing className="h-3.5 w-3.5 shrink-0" />
                    {pushPermission === 'granted'
                      ? 'Push admin actives'
                      : pushPermission === 'denied'
                      ? 'Push bloquées'
                      : pushPermission === 'ios_install_required'
                      ? 'iOS : écran d’accueil requis'
                      : 'Activer mes alertes push'}
                  </button>
                )}
                {onRefreshAlerts && (
                  <button
                    type="button"
                    onClick={onRefreshAlerts}
                    className="inline-flex items-center gap-1 rounded-full border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-1.5 text-xs font-semibold text-[#052E2B] hover:bg-[#EEF3F0] dark:border-[#21403C] dark:bg-[#091514] dark:text-[#ECF4F2]"
                  >
                    <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                    Actualiser
                  </button>
                )}
              </div>
            </div>
            {adminAlerts.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-[#CBD7D3] bg-[#F8FAF9] px-4 py-6 text-center text-xs text-[#5E7470] dark:border-[#21403C] dark:bg-[#091514]">
                Aucune alerte enregistrée pour le moment. Les nouvelles inscriptions, officines et abonnements apparaîtront ici en temps réel.
              </p>
            ) : (
              <div className="max-h-72 divide-y divide-[#EEF3F1] overflow-y-auto rounded-2xl border border-[#E3EAE6] dark:divide-[#18302C] dark:border-[#1E3B37]">
                {adminAlerts.slice(0, 20).map((alert) => {
                  const badge =
                    alert.type === 'subscription_paid'
                      ? { label: 'Abonnement payé', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300', icon: CreditCard }
                      : alert.type === 'subscription_expiring'
                      ? { label: 'Fin proche', cls: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300', icon: AlertTriangle }
                      : alert.type === 'pharmacy_created'
                      ? { label: 'Nouvelle officine', cls: 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-300', icon: Building2 }
                      : { label: 'Inscription', cls: 'bg-[#EAF5DE] text-[#052E2B] dark:bg-[#1A3528] dark:text-[#D9F976]', icon: Users };
                  const AlertIcon = badge.icon;
                  return (
                    <div key={alert.id} className="flex flex-wrap items-start justify-between gap-2 px-3.5 py-3 text-xs sm:px-4">
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <span className={`mt-0.5 inline-flex shrink-0 items-center justify-center rounded-xl p-1.5 ${badge.cls}`}>
                          <AlertIcon className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                            <p className="break-words font-bold text-[#0E2421] dark:text-[#ECF4F2]">{alert.title}</p>
                            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                              {badge.label}
                            </span>
                          </div>
                          <p className="mt-0.5 break-words text-[#526B66] dark:text-[#96B3AD]">{alert.body}</p>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-[#7A918C]">
                        {formatDateTime(alert.createdAt)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="inline-flex items-center gap-2 text-base font-bold">
                <Wallet className="h-4.5 w-4.5 shrink-0 text-[#052E2B] dark:text-[#D9F976]" />
                <span>État des intégrations serveur</span>
              </h3>
              {health && (
                <span className="max-w-full truncate rounded-full bg-[#F4F6F5] px-3 py-1 font-mono text-[10.5px] font-semibold text-[#5E7470] sm:text-[11px] dark:bg-[#091514]">
                  {health.persistenceDriver} · Sandbox : {health.sandboxPaymentsEnabled ? 'ON' : 'OFF'}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-5 sm:gap-3">
              <div className="col-span-2 min-w-0 rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-3 sm:col-span-1 dark:border-[#1E3B37] dark:bg-[#091514]">
                <p className="truncate font-bold">Assistant Gemini</p>
                <p
                  className={`mt-1 font-semibold ${
                    health?.geminiConfigured
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {health?.geminiConfigured ? 'Configuré' : 'Clé manquante'}
                </p>
              </div>
              {(health?.providers || []).map((prov) => (
                <div
                  key={prov.id}
                  className="min-w-0 rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-3 dark:border-[#1E3B37] dark:bg-[#091514]"
                >
                  <p className="truncate font-bold">{prov.label}</p>
                  <p
                    className={`mt-1 font-semibold ${
                      prov.configured
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {prov.configured ? 'Configuré' : 'Clé manquante'}
                  </p>
                  <p className="mt-0.5 text-[10px] text-[#5E7470]">
                    Webhook : {prov.webhookSecretConfigured ? 'OK' : 'Absent'}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12">
            <section className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 lg:col-span-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
              <h3 className="mb-4 inline-flex items-center gap-2 text-base font-bold">
                <Globe2 className="h-4.5 w-4.5 shrink-0 text-[#052E2B] dark:text-[#D9F976]" />
                Pays &amp; autorités pharmaceutiques
              </h3>
              <div className="space-y-2.5 text-xs">
                {COUNTRIES_CONFIG.map((c) => (
                  <div
                    key={c.code}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E3EAE6] px-3.5 py-2.5 sm:px-4 dark:border-[#1E3B37]"
                  >
                    <div className="min-w-0">
                      <p className="font-bold">
                        {c.name} ({c.code}) — {c.currency}
                      </p>
                      <p className="text-[#5E7470]">Régulateur : {c.regulator}</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-[#EAF5DE] px-2.5 py-0.5 font-bold text-[#052E2B]">
                      {c.providers.length} opér.
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 lg:col-span-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
              <h3 className="mb-4 text-base font-bold">Répartition géographique</h3>
              <div className="h-52 sm:h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={cityStats}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.35} />
                    <XAxis dataKey="pays" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} width={36} />
                    <Tooltip />
                    <Bar dataKey="officines" name="Officines" fill="#052E2B" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="commandes" name="Commandes" fill="#A3E635" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: SUBSCRIPTION PLANS & ADMIN PAYMENT METHODS */}
      {activeTab === 'plans' && (
        <div className="space-y-4 sm:space-y-6">
          {onSaveAdminPaymentMethod &&
            onToggleAdminPaymentMethodActive &&
            onDeleteAdminPaymentMethod &&
            onApproveSubscriptionRequest &&
            onRejectSubscriptionRequest && (
              <AdminSubscriptionPaymentsPanel
                methods={adminPaymentMethods}
                requests={subscriptionRequests}
                onSaveMethod={onSaveAdminPaymentMethod}
                onToggleMethodActive={onToggleAdminPaymentMethodActive}
                onDeleteMethod={onDeleteAdminPaymentMethod}
                onApproveRequest={onApproveSubscriptionRequest}
                onRejectRequest={onRejectSubscriptionRequest}
              />
            )}

          <section className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 sm:mb-5">
              <div className="min-w-0">
                <h3 className="text-base font-bold">Catalogue des tarifs d’abonnement</h3>
                <p className="text-xs text-[#5E7470]">
                  Modifiez les prix, quotas, commissions et avantages ou créez de nouvelles formules publiées en temps réel.
                </p>
              </div>
              <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                {(() => {
                  const missingDefaults = SUGGESTED_DEFAULT_PLANS.filter(
                    (dp) => !sortedPlans.some((sp) => sp.id.toLowerCase() === dp.id.toLowerCase())
                  );
                  if (missingDefaults.length === 0) return null;
                  const label =
                    sortedPlans.length === 0
                      ? 'Initialiser les 4 offres standard'
                      : missingDefaults.length === 1
                      ? `Ajouter « ${missingDefaults[0].name} »`
                      : `Ajouter les ${missingDefaults.length} offres manquantes`;
                  return (
                    <button
                      type="button"
                      disabled={seedingPlans}
                      onClick={async () => {
                        setSeedingPlans(true);
                        try {
                          await onSeedDefaultPlans();
                        } finally {
                          setSeedingPlans(false);
                        }
                      }}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-[#DCE5E1] bg-[#F8FAF9] px-4 py-2 text-xs font-bold text-[#052E2B] sm:flex-none dark:border-[#21403C] dark:bg-[#091514] dark:text-[#D9F976]"
                    >
                      <Sparkles className="h-3.5 w-3.5 shrink-0" />
                      {seedingPlans ? 'Initialisation…' : label}
                    </button>
                  );
                })()}
                <button
                  type="button"
                  onClick={() => {
                    setEditingPlan(null);
                    setPlanModalOpen(true);
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#052E2B] px-4 py-2 text-xs font-bold text-[#D9F976] sm:flex-none"
                >
                  <Plus className="h-4 w-4 shrink-0" />
                  Nouveau tarif
                </button>
              </div>
            </div>

            {sortedPlans.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#CBD7D3] bg-[#F8FAF9] p-6 text-center sm:p-10 dark:border-[#21403C] dark:bg-[#091514]">
                <CreditCard className="mx-auto mb-3 h-9 w-9 text-[#5E7470]" />
                <p className="text-sm font-bold">Aucun tarif enregistré dans Firebase</p>
                <p className="mx-auto mt-1 max-w-md text-xs text-[#5E7470]">
                  Créez votre première formule personnalisée ou cliquez sur « Initialiser les 4 offres standard » (Essentiel, Pro, Gemini IA Max, Réseau) pour démarrer.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3.5 sm:gap-4 md:grid-cols-2 xl:grid-cols-4">
                {sortedPlans.map((plan) => {
                  const savings = computeAnnualSavingsPercent(plan.monthlyPriceXof, plan.annualPriceXof);
                  const subscribers = pharmacies.filter((p) => (p.plan || 'pro') === plan.id).length;
                  const confirmingDelete = confirmDeletePlanId === plan.id;

                  return (
                    <div
                      key={plan.id}
                      className={`relative flex min-w-0 flex-col justify-between rounded-[24px] border p-4 transition sm:rounded-3xl sm:p-5 ${
                        plan.highlighted
                          ? 'border-[#052E2B] bg-[#052E2B] text-white shadow-lg'
                          : 'border-[#DCE5E1] bg-[#F8FAF9] text-[#0E2421] dark:border-[#1E3B37] dark:bg-[#091514] dark:text-[#ECF4F2]'
                      } ${!plan.active ? 'opacity-65' : ''}`}
                    >
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <h4 className="text-base font-bold">{plan.name}</h4>
                            {plan.highlighted && <Star className="h-4 w-4 fill-[#D9F976] text-[#D9F976]" />}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {plan.badgeLabel && (
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                  plan.highlighted
                                    ? 'bg-[#D9F976] text-[#052E2B]'
                                    : 'bg-[#052E2B] text-[#D9F976]'
                                }`}
                              >
                                {plan.badgeLabel}
                              </span>
                            )}
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                plan.active
                                  ? plan.highlighted
                                    ? 'bg-emerald-400/20 text-emerald-200'
                                    : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {plan.active ? 'Actif' : 'Archivé'}
                            </span>
                          </div>
                        </div>

                        <p
                          className={`mt-1 font-mono text-[10px] ${
                            plan.highlighted ? 'text-white/60' : 'text-[#5E7470]'
                          }`}
                        >
                          slug : {plan.id} · ordre #{plan.sortOrder} · {subscribers} officine(s)
                        </p>

                        {plan.description && (
                          <p
                            className={`mt-2 text-xs ${
                              plan.highlighted ? 'text-white/80' : 'text-[#4C6460] dark:text-[#9BB5B0]'
                            }`}
                          >
                            {plan.description}
                          </p>
                        )}

                        <div className="mt-4">
                          <p className="text-2xl font-bold tabular-nums">
                            {formatPlanCurrency(plan.monthlyPriceXof, plan.currency)}
                            <span
                              className={`ml-1 text-xs font-medium ${
                                plan.highlighted ? 'text-white/70' : 'text-[#5E7470]'
                              }`}
                            >
                              / mois
                            </span>
                          </p>
                          <p
                            className={`mt-0.5 text-xs tabular-nums ${
                              plan.highlighted ? 'text-[#D9F976]' : 'text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            {formatPlanCurrency(plan.annualPriceXof, plan.currency)} / an
                            {savings > 0 ? ` (économie ${savings}%)` : ''}
                          </p>
                        </div>

                        <div
                          className={`mt-4 grid grid-cols-2 gap-2 rounded-2xl p-3 text-[11px] font-semibold ${
                            plan.highlighted ? 'bg-white/10 text-white' : 'bg-white dark:bg-[#0D1E1C]'
                          }`}
                        >
                          <span>{formatQuota(plan.maxMedications, 'produits')}</span>
                          <span>{formatQuota(plan.maxEmployees, 'employés')}</span>
                          <span>{formatQuota(plan.maxBranches, 'officines')}</span>
                          <span>Commission : {plan.commissionPercent}%</span>
                        </div>

                        {plan.features.length > 0 && (
                          <ul className="mt-4 space-y-1.5 text-xs">
                            {plan.features.map((feat, idx) => (
                              <li key={`${plan.id}-f-${idx}`} className="flex items-start gap-2">
                                <Check
                                  className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                                    plan.highlighted ? 'text-[#D9F976]' : 'text-emerald-600'
                                  }`}
                                />
                                <span>{feat}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-current/10 pt-4 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPlan(plan);
                            setPlanModalOpen(true);
                          }}
                          className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 font-bold transition ${
                            plan.highlighted
                              ? 'bg-[#D9F976] text-[#052E2B]'
                              : 'bg-[#052E2B] text-[#D9F976]'
                          }`}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Modifier
                        </button>
                        <button
                          type="button"
                          onClick={() => onTogglePlanActive(plan)}
                          className={`rounded-full px-3 py-1.5 font-semibold transition ${
                            plan.highlighted
                              ? 'bg-white/15 text-white hover:bg-white/25'
                              : 'bg-white text-[#0E2421] hover:bg-[#E7EEEC] dark:bg-[#122623] dark:text-[#ECF4F2]'
                          }`}
                        >
                          {plan.active ? 'Désactiver' : 'Activer'}
                        </button>

                        {!confirmingDelete ? (
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePlanId(plan.id)}
                            className={`ml-auto inline-flex h-8 w-8 items-center justify-center rounded-full transition ${
                              plan.highlighted
                                ? 'bg-white/15 text-rose-200 hover:bg-rose-500/40'
                                : 'bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/60 dark:text-rose-300'
                            }`}
                            aria-label={`Supprimer ${plan.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <div className="ml-auto flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteSubscriptionPlan(plan.id);
                                setConfirmDeletePlanId(null);
                              }}
                              className="rounded-full bg-rose-600 px-3 py-1 text-[11px] font-bold text-white"
                            >
                              {subscribers > 0 ? 'Supprimer ?' : 'Confirmer'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePlanId(null)}
                              className="rounded-full bg-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-800"
                            >
                              Non
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* MRR breakdown by plan */}
          <section className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
            <h3 className="mb-3 text-base font-bold">Répartition du MRR par abonnement</h3>
            <div className="space-y-2 md:hidden">
              {mrr.rows.map((row) => (
                <div key={row.planId} className="flex items-center justify-between gap-2 rounded-2xl border border-[#EEF3F1] bg-[#F8FAF9] px-3.5 py-2.5 text-xs dark:border-[#1A312E] dark:bg-[#091514]">
                  <div className="min-w-0">
                    <p className="truncate font-bold">
                      {row.name}
                      {!row.active && <span className="ml-1.5 text-[10px] font-semibold text-slate-500">(inactive)</span>}
                    </p>
                    <p className="text-[11px] text-[#5E7470] tabular-nums">
                      {formatPlanCurrency(row.monthlyPriceXof, row.currency)}/mois · {row.pharmaciesCount} officine(s)
                    </p>
                  </div>
                  <p className="shrink-0 font-mono font-bold tabular-nums text-[#052E2B] dark:text-[#D9F976]">
                    {formatPlanCurrency(row.estimatedMrrXof, row.currency)}
                  </p>
                </div>
              ))}
              {mrr.rows.length === 0 && (
                <p className="py-4 text-center text-xs text-[#5E7470]">
                  Aucune donnée d’abonnement pour le moment.
                </p>
              )}
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[540px] text-left text-xs">
                <thead>
                  <tr className="bg-[#F4F6F5] text-[11px] uppercase text-[#5E7470] dark:bg-[#122623]">
                    <th className="rounded-l-xl px-4 py-3">Formule</th>
                    <th className="px-4 py-3">Tarif mensuel</th>
                    <th className="px-4 py-3">Officines</th>
                    <th className="rounded-r-xl px-4 py-3 text-right">MRR estimé</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F1] dark:divide-[#18302C]">
                  {mrr.rows.map((row) => (
                    <tr key={row.planId}>
                      <td className="px-4 py-3 font-bold">
                        {row.name}
                        {!row.active && (
                          <span className="ml-2 text-[10px] font-semibold text-slate-500">
                            (inactive)
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {formatPlanCurrency(row.monthlyPriceXof, row.currency)}
                      </td>
                      <td className="px-4 py-3 tabular-nums font-semibold">{row.pharmaciesCount}</td>
                      <td className="px-4 py-3 text-right font-bold tabular-nums">
                        {formatPlanCurrency(row.estimatedMrrXof, row.currency)}
                      </td>
                    </tr>
                  ))}
                  {mrr.rows.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-[#5E7470]">
                        Aucune donnée d’abonnement pour le moment.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Real-time paid subscriptions & customer payments */}
          <section className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="inline-flex items-center gap-2 text-base font-bold">
                  <CreditCard className="h-4.5 w-4.5 shrink-0 text-[#052E2B] dark:text-[#D9F976]" />
                  <span>Abonnements payés &amp; clients abonnés (temps réel)</span>
                </h3>
                <p className="mt-0.5 text-xs text-[#5E7470]">
                  Historique des souscriptions activées après vérification des captures de paiement Mobile Money.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {pushPermission && onEnablePush && (
                  <button
                    type="button"
                    onClick={onEnablePush}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                      pushPermission === 'granted'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-[#052E2B] text-[#D9F976] hover:bg-[#0B3F3B]'
                    }`}
                  >
                    <BellRing className="h-3.5 w-3.5 shrink-0" />
                    {pushPermission === 'granted'
                      ? 'Push admin actives'
                      : 'Activer mes alertes push'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    fetchAdminSubscriptions();
                    onRefreshAlerts?.();
                  }}
                  disabled={loadingSubs}
                  className="inline-flex items-center gap-1 rounded-full border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-1.5 text-xs font-semibold text-[#052E2B] hover:bg-[#EEF3F0] dark:border-[#21403C] dark:bg-[#091514] dark:text-[#ECF4F2]"
                >
                  <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${loadingSubs ? 'animate-spin' : ''}`} />
                  Actualiser
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const rows = (adminSubs?.payments || []).map((p) => [
                      p.orderRef,
                      p.receiptNumber || '',
                      p.pharmacyId,
                      p.subscriptionPlanId || '',
                      p.subscriptionCycle || '',
                      String(p.amountXof),
                      p.currency,
                      getPaymentProviderName(p.provider),
                      p.mode,
                      p.status,
                      p.confirmedAt || p.createdAt,
                    ]);
                    downloadCsvFile(
                      'nokapharma-abonnements.csv',
                      ['Reference', 'Recu', 'Compte/Officine', 'Formule', 'Cycle', 'Montant', 'Devise', 'Prestataire', 'Mode', 'Statut', 'Date'],
                      rows
                    );
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-1.5 text-xs font-semibold text-[#052E2B] hover:bg-[#EEF3F0] dark:border-[#21403C] dark:bg-[#091514] dark:text-[#ECF4F2]"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" />
                  Export CSV
                </button>
              </div>
            </div>

            <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-3.5 dark:border-[#1E3B37] dark:bg-[#091514]">
                <p className="text-[11px] font-semibold text-[#5E7470]">Abonnements actifs</p>
                <p className="mt-1 font-mono text-2xl font-black text-[#052E2B] dark:text-[#D9F976]">
                  {adminSubs?.activeCount ?? 0}
                </p>
              </div>
              <div className="rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-3.5 dark:border-[#1E3B37] dark:bg-[#091514]">
                <p className="text-[11px] font-semibold text-[#5E7470]">Paiements confirmés</p>
                <p className="mt-1 font-mono text-2xl font-black text-emerald-700 dark:text-emerald-300">
                  {adminSubs?.confirmedPaymentsCount ?? 0}
                </p>
              </div>
              <div className="rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-3.5 dark:border-[#1E3B37] dark:bg-[#091514]">
                <p className="text-[11px] font-semibold text-[#5E7470]">Total encaissé (abonnements)</p>
                <p className="mt-1 font-mono text-xl font-black text-[#052E2B] dark:text-[#D9F976]">
                  {formatXof(adminSubs?.totalConfirmedRevenueXof ?? 0)}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead>
                  <tr className="bg-[#F4F6F5] text-[11px] uppercase text-[#5E7470] dark:bg-[#122623]">
                    <th className="rounded-l-xl px-3.5 py-2.5">Client / Officine</th>
                    <th className="px-3.5 py-2.5">Formule</th>
                    <th className="px-3.5 py-2.5">Prestataire</th>
                    <th className="px-3.5 py-2.5">Montant</th>
                    <th className="px-3.5 py-2.5">Statut</th>
                    <th className="px-3.5 py-2.5">Réf / Reçu</th>
                    <th className="rounded-r-xl px-3.5 py-2.5 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F1] dark:divide-[#18302C]">
                  {(adminSubs?.payments || []).map((tx) => {
                    const matchedSub = adminSubs?.subscriptions.find(
                      (s) => s.pharmacyId === tx.pharmacyId
                    );
                    const matchedPh = pharmacies.find((p) => p.id === tx.pharmacyId);
                    const matchedUser = usersDirectory.find((u) => u.uid === tx.patientUid);
                    const label =
                      matchedPh?.name ||
                      (matchedSub?.pharmacyName && matchedSub.pharmacyName !== tx.pharmacyId
                        ? matchedSub.pharmacyName
                        : matchedUser?.displayName || matchedUser?.email || tx.pharmacyId);
                    const isConfirmed = tx.status === 'confirmed';
                    const isFailed = tx.status === 'failed' || tx.status === 'refunded';
                    return (
                      <tr key={tx.txId}>
                        <td className="px-3.5 py-3">
                          <p className="font-bold text-[#0E2421] dark:text-[#ECF4F2]">{label}</p>
                          <p className="text-[10.5px] text-[#5E7470]">
                            {tx.pharmacyId.startsWith('user-') ? 'Compte client' : 'Officine'}
                            {tx.customerPhoneMasked ? ` · ${tx.customerPhoneMasked}` : ''}
                          </p>
                        </td>
                        <td className="px-3.5 py-3">
                          <span className="font-bold capitalize text-[#052E2B] dark:text-[#D9F976]">
                            {tx.subscriptionPlanId || 'pro'}
                          </span>
                          <span className="ml-1 text-[10.5px] text-[#5E7470]">
                            ({tx.subscriptionCycle === 'annual' ? 'Annuel' : 'Mensuel'})
                          </span>
                        </td>
                        <td className="px-3.5 py-3">
                          <span className="font-semibold">{getPaymentProviderName(tx.provider)}</span>
                          <span
                            className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold uppercase ${
                              tx.mode === 'live'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            {tx.mode === 'live' ? 'Live' : 'Sandbox'}
                          </span>
                        </td>
                        <td className="px-3.5 py-3 font-mono font-bold tabular-nums">
                          {formatPlanCurrency(tx.amountXof, tx.currency)}
                        </td>
                        <td className="px-3.5 py-3">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              isConfirmed
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : isFailed
                                ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                : 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            {isConfirmed
                              ? 'Confirmé'
                              : tx.status === 'refunded'
                              ? 'Remboursé'
                              : isFailed
                              ? 'Échoué'
                              : 'En attente'}
                          </span>
                        </td>
                        <td className="px-3.5 py-3 font-mono text-[10.5px] text-[#526B66] dark:text-[#96B3AD]">
                          <p>{tx.receiptNumber || tx.orderRef}</p>
                          {tx.providerReference && (
                            <p className="text-[10px] opacity-75">ID: {tx.providerReference}</p>
                          )}
                        </td>
                        <td className="px-3.5 py-3 text-right font-mono text-[10.5px] text-[#5E7470]">
                          {formatDateTime(tx.confirmedAt || tx.createdAt)}
                        </td>
                      </tr>
                    );
                  })}
                  {(adminSubs?.payments || []).length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-[#5E7470]">
                        Aucun paiement d’abonnement validé pour le moment. Dès que vous validez une capture de paiement Mobile Money dans « Tarifs &amp; Abonnements », la transaction apparaît ici automatiquement.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB: COUNTRIES, TAXES, PROVIDERS & GLOBAL TRANSACTIONS */}
      {activeTab === 'countries' && (
        <div className="space-y-5">
          <AdminCountriesPanel
            countryConfigs={countryConfigs}
            appSettings={appSettings}
            health={health}
            onSaveCountryConfig={onSaveCountryConfig || (async () => {})}
            onSaveAppSettings={onSaveAppSettings}
          />
          <section className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold">Historique global des paiements ({transactions.length})</h3>
                <p className="text-[11px] text-[#5E7470]">
                  Commission NokaPharma sur les ventes officinales : 0 % garanti.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={txCountryFilter}
                  onChange={(e) => setTxCountryFilter(e.target.value)}
                  className="rounded-full border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-1.5 text-xs font-semibold dark:border-[#21403C] dark:bg-[#091514]"
                >
                  <option value="all">Tous pays</option>
                  {countryConfigs.map((c) => (
                    <option key={c.code} value={c.code}>{c.code} — {c.name}</option>
                  ))}
                </select>
                <select
                  value={txStatusFilter}
                  onChange={(e) => setTxStatusFilter(e.target.value)}
                  className="rounded-full border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-1.5 text-xs font-semibold dark:border-[#21403C] dark:bg-[#091514]"
                >
                  <option value="all">Tous statuts</option>
                  <option value="confirmed">Confirmé</option>
                  <option value="pending">En attente</option>
                  <option value="failed">Échoué</option>
                  <option value="refunded">Remboursé</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    const filtered = transactions.filter((t) => {
                      if (txCountryFilter !== 'all' && (t.countryCode || '') !== txCountryFilter) return false;
                      if (txStatusFilter === 'confirmed' && !['confirmed', 'completed', 'paid'].includes(t.status)) return false;
                      if (txStatusFilter === 'pending' && !['pending', 'awaiting_provider', 'pending_confirmation'].includes(t.status)) return false;
                      if (txStatusFilter === 'failed' && t.status !== 'failed') return false;
                      if (txStatusFilter === 'refunded' && t.status !== 'refunded') return false;
                      return true;
                    });
                    downloadCsvFile(
                      'nokapharma-transactions.csv',
                      ['Transaction', 'Commande', 'Pays', 'Prestataire', 'Flux', 'Montant', 'Devise', 'Commission Noka', 'Statut', 'Reçu', 'Date'],
                      filtered.map((t) => [
                        t.id,
                        t.orderRef,
                        t.countryCode || '—',
                        getPaymentProviderName(t.provider),
                        t.paymentFlow || 'api_gateway',
                        t.amountXof,
                        t.currency || 'XOF',
                        0,
                        t.status,
                        t.receiptNumber || '—',
                        t.createdAtIso,
                      ])
                    );
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE5E1] px-3.5 py-1.5 text-xs font-bold text-[#052E2B] dark:border-[#21403C] dark:text-[#D9F976]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Exporter CSV
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] text-left text-xs">
                <thead>
                  <tr className="bg-[#F4F6F5] text-[10.5px] uppercase text-[#5E7470] dark:bg-[#122623]">
                    <th className="rounded-l-xl px-3.5 py-2.5">Commande / Réf.</th>
                    <th className="px-3.5 py-2.5">Pays</th>
                    <th className="px-3.5 py-2.5">Moyen / Flux</th>
                    <th className="px-3.5 py-2.5">Montant</th>
                    <th className="px-3.5 py-2.5">Comm. Noka</th>
                    <th className="px-3.5 py-2.5">Statut</th>
                    <th className="rounded-r-xl px-3.5 py-2.5 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F1] dark:divide-[#18302C]">
                  {transactions
                    .filter((t) => {
                      if (txCountryFilter !== 'all' && (t.countryCode || '') !== txCountryFilter) return false;
                      if (txStatusFilter === 'confirmed' && !['confirmed', 'completed', 'paid'].includes(t.status)) return false;
                      if (txStatusFilter === 'pending' && !['pending', 'awaiting_provider', 'pending_confirmation'].includes(t.status)) return false;
                      if (txStatusFilter === 'failed' && t.status !== 'failed') return false;
                      if (txStatusFilter === 'refunded' && t.status !== 'refunded') return false;
                      return true;
                    })
                    .slice(0, 60)
                    .map((tx) => (
                      <tr key={tx.id}>
                        <td className="px-3.5 py-2.5 font-mono">
                          <p className="font-bold">{tx.orderRef}</p>
                          <p className="text-[10px] text-[#5E7470]">{tx.receiptNumber || tx.id}</p>
                        </td>
                        <td className="px-3.5 py-2.5 font-mono font-semibold">{tx.countryCode || '—'}</td>
                        <td className="px-3.5 py-2.5">
                          <p className="font-semibold">{getPaymentProviderName(tx.provider)}</p>
                          <p className="text-[10px] text-[#5E7470]">
                            {tx.paymentFlow === 'manual_transfer'
                              ? 'Manuel (sans API)'
                              : tx.paymentFlow === 'cash_on_delivery'
                              ? 'À la livraison'
                              : 'API passerelle'}
                          </p>
                        </td>
                        <td className="px-3.5 py-2.5 font-mono font-bold">
                          {formatMoney(tx.amountXof, tx.currency || 'XOF')}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono font-bold text-emerald-700 dark:text-emerald-300">
                          0 %
                        </td>
                        <td className="px-3.5 py-2.5 font-semibold">{tx.status}</td>
                        <td className="px-3.5 py-2.5 text-right font-mono text-[10.5px] text-[#5E7470]">
                          {formatDateTime(tx.createdAtIso)}
                        </td>
                      </tr>
                    ))}
                  {transactions.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-[#5E7470]">
                        Aucune transaction enregistrée pour le moment.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: PHARMACIES & USERS */}
      {activeTab === 'pharmacies' && (
        <div className="space-y-4 sm:space-y-6">
          <section className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-bold">
                Officines ({filteredPharmacies.length}/{pharmacies.length})
              </h3>
              <button
                type="button"
                onClick={handleExportPharmaciesCsv}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE5E1] px-3.5 py-1.5 text-xs font-bold text-[#052E2B] dark:border-[#21403C] dark:text-[#D9F976]"
              >
                <Download className="h-3.5 w-3.5" />
                Exporter CSV
              </button>
            </div>

            <div className="mb-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#5E7470]" />
                <input
                  type="text"
                  value={phSearch}
                  onChange={(e) => setPhSearch(e.target.value)}
                  placeholder="Rechercher officine, ville, quartier…"
                  className={`${inputClass} pl-9`}
                />
              </div>
              <select
                value={phStatusFilter}
                onChange={(e) => setPhStatusFilter(e.target.value as 'all' | 'verified' | 'pending')}
                className={inputClass}
              >
                <option value="all">Tous les statuts</option>
                <option value="verified">Vérifiées uniquement</option>
                <option value="pending">En attente uniquement</option>
              </select>
              <select
                value={phPlanFilter}
                onChange={(e) => setPhPlanFilter(e.target.value)}
                className={inputClass}
              >
                <option value="all">Toutes les formules</option>
                {planSelectOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Mobile stacked pharmacies cards */}
            <div className="space-y-2.5 md:hidden">
              {filteredPharmacies.map((ph) => {
                const currentPlan = ph.plan || 'pro';
                const hasInOptions = planSelectOptions.some((o) => o.id === currentPlan);
                return (
                  <div key={ph.id} className="space-y-2.5 rounded-2xl border border-[#EEF3F1] bg-[#F8FAF9] p-3.5 text-xs dark:border-[#1A312E] dark:bg-[#091514]">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-bold text-[#0E2421] dark:text-[#ECF4F2]">{ph.name}</p>
                        <p className="truncate text-[11px] text-[#5E7470]">{ph.city} · {ph.district}</p>
                      </div>
                      {ph.verified ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" />
                          Vérifiée
                        </span>
                      ) : (
                        <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          En attente
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 border-t border-[#E3EAE6] pt-2.5 dark:border-[#1A312E]">
                      <select
                        value={currentPlan}
                        onChange={(e) => onChangePharmacyPlan(ph.id, e.target.value)}
                        className="min-w-0 flex-1 rounded-full border border-[#DCE5E1] bg-white px-3 py-1.5 font-semibold dark:border-[#21403C] dark:bg-[#0D1E1C]"
                      >
                        {!hasInOptions && (
                          <option value={currentPlan}>{currentPlan} (perso.)</option>
                        )}
                        {planSelectOptions.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => onToggleVerifyPharmacy(ph)}
                        className="shrink-0 whitespace-nowrap rounded-full bg-[#052E2B] px-3 py-1.5 font-bold text-[#D9F976]"
                      >
                        {ph.verified ? 'Retirer' : 'Approuver'}
                      </button>
                      {onToggleVerifyMerchant && (
                        <button
                          type="button"
                          onClick={() => onToggleVerifyMerchant(ph)}
                          className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 font-bold ${
                            ph.merchantVerified
                              ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200'
                              : 'border border-[#DCE5E1] text-[#052E2B] dark:border-[#21403C] dark:text-[#D9F976]'
                          }`}
                        >
                          {ph.merchantVerified ? 'Marchand OK' : 'Vérif. marchand'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {filteredPharmacies.length === 0 && (
                <p className="py-6 text-center text-xs text-[#5E7470]">
                  Aucune officine ne correspond à ce filtre.
                </p>
              )}
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[700px] text-left text-xs">
                <thead>
                  <tr className="bg-[#F4F6F5] text-[11px] uppercase text-[#5E7470] dark:bg-[#122623]">
                    <th className="rounded-l-xl px-4 py-3">Officine</th>
                    <th className="px-4 py-3">Ville</th>
                    <th className="px-4 py-3">Abonnement</th>
                    <th className="px-4 py-3">Statut</th>
                    <th className="rounded-r-xl px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F1] dark:divide-[#18302C]">
                  {filteredPharmacies.map((ph) => {
                    const currentPlan = ph.plan || 'pro';
                    const hasInOptions = planSelectOptions.some((o) => o.id === currentPlan);
                    return (
                      <tr key={ph.id}>
                        <td className="px-4 py-3">
                          <p className="font-bold">{ph.name}</p>
                          <p className="text-[11px] text-[#5E7470]">{ph.district}</p>
                        </td>
                        <td className="px-4 py-3">{ph.city}</td>
                        <td className="px-4 py-3">
                          <select
                            value={currentPlan}
                            onChange={(e) => onChangePharmacyPlan(ph.id, e.target.value)}
                            className="rounded-full border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-1 font-semibold dark:border-[#21403C] dark:bg-[#091514]"
                          >
                            {!hasInOptions && (
                              <option value={currentPlan}>{currentPlan} (personnalisé)</option>
                            )}
                            {planSelectOptions.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-3">
                          {ph.verified ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Vérifiée
                            </span>
                          ) : (
                            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-bold text-amber-800">
                              En attente
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {onToggleVerifyMerchant && (
                              <button
                                type="button"
                                onClick={() => onToggleVerifyMerchant(ph)}
                                className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${
                                  ph.merchantVerified
                                    ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200'
                                    : 'border border-[#DCE5E1] text-[#052E2B] dark:border-[#21403C] dark:text-[#D9F976]'
                                }`}
                              >
                                {ph.merchantVerified ? 'Marchand vérifié' : 'Vérifier marchand'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onToggleVerifyPharmacy(ph)}
                              className="rounded-full bg-[#052E2B] px-3.5 py-1.5 font-bold text-[#D9F976]"
                            >
                              {ph.verified ? 'Retirer vérif.' : 'Approuver'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredPharmacies.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-[#5E7470]">
                        Aucune officine ne correspond à ce filtre.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
            <h3 className="mb-3 inline-flex items-center gap-2 text-base font-bold">
              <Users className="h-4.5 w-4.5 shrink-0 text-[#052E2B] dark:text-[#D9F976]" />
              Comptes utilisateurs ({usersDirectory.length})
            </h3>
            <div className="space-y-2 md:hidden">
              {usersDirectory.map((u) => (
                <div key={u.uid} className="flex items-start justify-between gap-2 rounded-2xl border border-[#EEF3F1] bg-[#F8FAF9] px-3.5 py-2.5 text-xs dark:border-[#1A312E] dark:bg-[#091514]">
                  <div className="min-w-0">
                    <p className="truncate font-bold">{u.displayName}</p>
                    <p className="break-all font-mono text-[10.5px] text-[#5E7470]">{u.email}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-semibold capitalize text-[#052E2B] dark:text-[#D9F976]">{u.role}</p>
                    <p className="text-[10.5px] text-[#5E7470]">{u.city}</p>
                  </div>
                </div>
              ))}
              {usersDirectory.length === 0 && (
                <p className="py-4 text-center text-xs text-[#5E7470]">
                  Aucun profil utilisateur chargé.
                </p>
              )}
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[540px] text-left text-xs">
                <thead>
                  <tr className="bg-[#F4F6F5] text-[11px] uppercase text-[#5E7470] dark:bg-[#122623]">
                    <th className="rounded-l-xl px-4 py-3">Nom</th>
                    <th className="px-4 py-3">E-mail</th>
                    <th className="px-4 py-3">Rôle</th>
                    <th className="rounded-r-xl px-4 py-3">Ville</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F1] dark:divide-[#18302C]">
                  {usersDirectory.map((u) => (
                    <tr key={u.uid}>
                      <td className="px-4 py-2.5 font-bold">{u.displayName}</td>
                      <td className="px-4 py-2.5 font-mono text-[11px]">{u.email}</td>
                      <td className="px-4 py-2.5 capitalize">{u.role}</td>
                      <td className="px-4 py-2.5">{u.city}</td>
                    </tr>
                  ))}
                  {usersDirectory.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-[#5E7470]">
                        Aucun profil utilisateur chargé.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: GLOBAL SETTINGS, REPORTS & AUDIT */}
      {activeTab === 'settings' && (
        <div className="space-y-4 sm:space-y-6">
          <section className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
            <h3 className="mb-1 text-base font-bold">Paramètres globaux de l’application</h3>
            <p className="mb-4 text-xs text-[#5E7470]">
              Ces réglages sont enregistrés dans la base Firebase et s’appliquent immédiatement à toute la plateforme.
            </p>
            <form onSubmit={handleSaveSettingsSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold">Nom de la plateforme</label>
                  <input
                    type="text"
                    value={settingsForm.appName}
                    onChange={(e) => setSettingsForm((s) => ({ ...s, appName: e.target.value }))}
                    className={inputClass}
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">E-mail support</label>
                  <input
                    type="email"
                    value={settingsForm.supportEmail}
                    onChange={(e) => setSettingsForm((s) => ({ ...s, supportEmail: e.target.value }))}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">Téléphone support</label>
                  <input
                    type="text"
                    value={settingsForm.supportPhone}
                    onChange={(e) => setSettingsForm((s) => ({ ...s, supportPhone: e.target.value }))}
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold">Devise par défaut</label>
                  <select
                    value={settingsForm.defaultCurrency}
                    onChange={(e) => setSettingsForm((s) => ({ ...s, defaultCurrency: e.target.value }))}
                    className={inputClass}
                  >
                    <option value="XOF">XOF (FCFA UEMOA)</option>
                    <option value="XAF">XAF (FCFA CEMAC)</option>
                    <option value="KES">KES (Kenya)</option>
                    <option value="CDF">CDF (RDC)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="USD">USD ($)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">Essai gratuit (jours)</label>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    value={settingsForm.defaultTrialDays}
                    onChange={(e) =>
                      setSettingsForm((s) => ({ ...s, defaultTrialDays: Number(e.target.value) || 0 }))
                    }
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">Offre par défaut à l’inscription</label>
                  <select
                    value={settingsForm.defaultPlanId}
                    onChange={(e) => setSettingsForm((s) => ({ ...s, defaultPlanId: e.target.value }))}
                    className={inputClass}
                  >
                    {planSelectOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-4 sm:grid-cols-2 dark:border-[#1E3B37] dark:bg-[#091514]">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={settingsForm.registrationsOpen}
                    onChange={(e) =>
                      setSettingsForm((s) => ({ ...s, registrationsOpen: e.target.checked }))
                    }
                    className="accent-[#052E2B]"
                  />
                  Inscriptions de nouvelles officines ouvertes
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={settingsForm.maintenanceMode}
                    onChange={(e) =>
                      setSettingsForm((s) => ({ ...s, maintenanceMode: e.target.checked }))
                    }
                    className="accent-amber-600"
                  />
                  Activer le bandeau de maintenance
                </label>
                {settingsForm.maintenanceMode && (
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-semibold">Message de maintenance</label>
                    <input
                      type="text"
                      value={settingsForm.maintenanceMessage || ''}
                      onChange={(e) =>
                        setSettingsForm((s) => ({ ...s, maintenanceMessage: e.target.value }))
                      }
                      placeholder="Ex. Maintenance programmée jusqu’à 02h00 GMT."
                      className={inputClass}
                    />
                  </div>
                )}
              </div>

              {/* Real-time & Mandatory App Updates */}
              <div className="space-y-3 rounded-2xl border border-[#CBE2D9] bg-[#F4FBF6] p-4 dark:border-[#214640] dark:bg-[#0B211E]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="flex items-center gap-1.5 text-sm font-bold text-[#052E2B] dark:text-[#D9F976]">
                      <RefreshCw className="h-4 w-4" />
                      Mises à jour en temps réel &amp; obligatoires
                    </h4>
                    <p className="text-[11px] text-[#4C6460] dark:text-[#96B3AD]">
                      Diffusées instantanément à tous les appareils ouverts (patients, pharmacies, coursiers).
                    </p>
                  </div>
                  <span className="rounded-full bg-[#052E2B] px-3 py-1 font-mono text-[11px] font-bold text-[#D9F976]">
                    Version active : v{APP_VERSION}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold">Dernière version publiée</label>
                    <input
                      type="text"
                      value={settingsForm.latestVersion || ''}
                      onChange={(e) =>
                        setSettingsForm((s) => ({ ...s, latestVersion: e.target.value }))
                      }
                      placeholder="Ex. 2.5.0"
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">
                      Version minimale obligatoire
                    </label>
                    <input
                      type="text"
                      value={settingsForm.minRequiredVersion || ''}
                      onChange={(e) =>
                        setSettingsForm((s) => ({ ...s, minRequiredVersion: e.target.value }))
                      }
                      placeholder="Ex. 2.5.0 (bloque les plus anciennes)"
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                </div>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-[#052E2B] dark:text-[#D9F976]">
                  <input
                    type="checkbox"
                    checked={Boolean(settingsForm.forceUpdate)}
                    onChange={(e) =>
                      setSettingsForm((s) => ({ ...s, forceUpdate: e.target.checked }))
                    }
                    className="accent-[#052E2B]"
                  />
                  Forcer la mise à jour obligatoire dès qu’une nouvelle version est publiée
                </label>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold">
                      Message affiché aux utilisateurs
                    </label>
                    <input
                      type="text"
                      value={settingsForm.updateReleaseNotes || ''}
                      onChange={(e) =>
                        setSettingsForm((s) => ({ ...s, updateReleaseNotes: e.target.value }))
                      }
                      placeholder="Ex. Suivi GPS amélioré et correctifs de sécurité."
                      maxLength={320}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">
                      Lien store (Play Store / App Store, optionnel)
                    </label>
                    <input
                      type="url"
                      value={settingsForm.updateStoreUrl || ''}
                      onChange={(e) =>
                        setSettingsForm((s) => ({ ...s, updateStoreUrl: e.target.value }))
                      }
                      placeholder="https://play.google.com/store/apps/..."
                      className={inputClass}
                    />
                  </div>
                </div>

                {(() => {
                  const minV = (settingsForm.minRequiredVersion || '').trim();
                  const latV = (settingsForm.latestVersion || '').trim();
                  const blocksCurrent =
                    Boolean(minV && isNewerVersion(minV, APP_VERSION)) ||
                    Boolean(settingsForm.forceUpdate && latV && isNewerVersion(latV, APP_VERSION));
                  const showsBanner = Boolean(latV && isNewerVersion(latV, APP_VERSION));
                  if (blocksCurrent) {
                    return (
                      <p className="flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-200">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        Mode obligatoire : les appareils en v{APP_VERSION} seront bloqués sur l’écran de mise à jour (vous gardez un accès admin pour corriger si besoin).
                      </p>
                    );
                  }
                  if (showsBanner) {
                    return (
                      <p className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        Bandeau temps réel actif : les utilisateurs en v{APP_VERSION} recevront la proposition de mise à jour vers v{latV}.
                      </p>
                    );
                  }
                  return (
                    <p className="text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
                      Renseignez une version supérieure à v{APP_VERSION} (ex. 2.5.0) pour notifier ou bloquer instantanément tous les appareils.
                    </p>
                  );
                })()}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  {settingsSavedMsg}
                </span>
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="w-full rounded-full bg-[#D9F976] px-6 py-2.5 text-xs font-bold text-[#052E2B] transition hover:bg-[#CCF25A] disabled:opacity-60 sm:w-auto"
                >
                  {savingSettings ? 'Enregistrement…' : 'Enregistrer les paramètres'}
                </button>
              </div>
            </form>
          </section>

          <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12">
            <section className="min-w-0 space-y-3 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 lg:col-span-5 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
              <h3 className="text-base font-bold">Signalements ({reports.length})</h3>
              {reports.length === 0 ? (
                <p className="text-xs text-[#5E7470]">Aucun signalement pour le moment.</p>
              ) : (
                reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="rounded-2xl border border-[#E3EAE6] p-3.5 text-xs dark:border-[#1E3B37]"
                  >
                    <p className="break-words font-bold">{rep.subject}</p>
                    <p className="mt-1 break-words text-[#5E7470]">{rep.description}</p>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[11px]">{formatDateTime(rep.createdAtIso)}</span>
                      {rep.status === 'open' ? (
                        <button
                          type="button"
                          onClick={() => onResolveReport(rep.id)}
                          className="shrink-0 rounded-full bg-[#D9F976] px-3 py-1 font-bold text-[#052E2B]"
                        >
                          Marquer résolu
                        </button>
                      ) : (
                        <span className="shrink-0 font-bold text-emerald-700">Résolu</span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </section>

            <section className="min-w-0 space-y-3 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 lg:col-span-7 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold">Journal d’audit immuable</h3>
                <input
                  type="text"
                  value={auditQuery}
                  onChange={(e) => setAuditQuery(e.target.value)}
                  placeholder="Filtrer l’audit…"
                  className="w-full rounded-full border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-1.5 text-xs outline-none sm:w-auto sm:py-1 dark:border-[#21403C] dark:bg-[#091514]"
                />
              </div>
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {filteredAuditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-2xl bg-[#F4F6F5] px-3.5 py-2.5 text-xs sm:px-4 dark:bg-[#091514]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="break-words font-bold">{log.action}</span>
                      <span className="shrink-0 font-mono text-[10.5px] text-[#5E7470] sm:text-[11px]">
                        {formatDateTime(log.createdAtIso)}
                      </span>
                    </div>
                    <p className="mt-0.5 break-words text-[#5E7470]">
                      {log.actorName} · {log.targetType} #{log.targetId}
                      {log.detail ? ` — ${log.detail}` : ''}
                    </p>
                  </div>
                ))}
                {filteredAuditLogs.length === 0 && (
                  <p className="py-4 text-center text-xs text-[#5E7470]">
                    Aucune entrée d’audit correspondante.
                  </p>
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      <SubscriptionPlanModal
        open={planModalOpen}
        editing={editingPlan}
        existingIds={sortedPlans.map((p) => p.id)}
        defaultSortOrder={sortedPlans.length + 1}
        defaultCurrency={appSettings.defaultCurrency || 'XOF'}
        onClose={() => {
          setPlanModalOpen(false);
          setEditingPlan(null);
        }}
        onSave={onSaveSubscriptionPlan}
      />
    </div>
  );
}
