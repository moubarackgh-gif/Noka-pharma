import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Building2,
  CheckCircle2,
  CreditCard,
  Download,
  Edit3,
  FileText,
  MapPin,
  MoreVertical,
  Navigation,
  Package,
  Phone,
  Pill,
  Plus,
  Power,
  QrCode,
  Receipt,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  Trash2,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { COURIERS, MEDICATION_CATEGORIES } from '../lib/referenceData';
import {
  computeDistanceKm,
  downloadCsvFile,
  formatClockTime,
  formatDateTime,
  formatShortDate,
  formatXof,
  getMedicationStockState,
  getPharmacyOpenStatus,
  isExpiringSoon,
  getPaymentProviderName,
  normalizePhoneForDial,
  ORDER_STATUS_META,
  PAYMENT_STATUS_META,
  STOCK_MOVEMENT_META,
} from '../lib/format';
import { computeFinancialBreakdown, type BillingCycle } from '../shared/apiContracts';
import { getSubscriptionHealth } from '../lib/plans';
import type { GeoPoint } from '../hooks/useLiveLocation';
import { apiFetchJson } from '../lib/apiClient';
import { DEFAULT_COUNTRIES_CONFIG, formatMoney, resolvePharmacyCountry } from '../lib/countryEngine';
import type {
  AdminPaymentMethod,
  CountryConfig,
  DashboardSection,
  EmployeeRecord,
  EmployeeRoleTitle,
  LiveLocation,
  Medication,
  MobileMoneyProvider,
  MobileMoneyTransaction,
  OrderRecord,
  OrderStatus,
  Pharmacy,
  PharmacyPaymentConfig,
  PharmacyTaxConfig,
  PrescriptionRecord,
  StockMovementRecord,
  SubscriptionPaymentRequest,
  SubscriptionPlan,
  UserProfile,
} from '../types';
import { BarcodeQrModal } from './BarcodeQrModal';
import { LiveLocationBar } from './LiveLocationBar';
import { OrderTrackingMapModal } from './OrderTrackingMapModal';
import { PharmacyPaymentSettingsPanel } from './PharmacyPaymentSettingsPanel';
import { PharmacyTaxSettingsPanel } from './PharmacyTaxSettingsPanel';
import { ProximityMap, type DeliveryMapPin } from './ProximityMap';
import { SubscriptionCheckoutPanel } from './SubscriptionCheckoutPanel';

interface PharmacistDashboardProps {
  pharmacy: Pharmacy | null;
  medications: Medication[];
  orders: OrderRecord[];
  transactions: MobileMoneyTransaction[];
  prescriptions: PrescriptionRecord[];
  stockMovements: StockMovementRecord[];
  employees: EmployeeRecord[];
  user: UserProfile | null;
  onAddMedication: () => void;
  onAddMedicationWithAi?: () => void;
  onEditMedication: (med: Medication) => void;
  onDeleteMedication: (medId: string) => void;
  onAdjustStock: (medId: string, delta: number, reason: string) => void;
  onToggleExpiredBlock: (med: Medication) => void;
  onUpdateOrderStatus: (orderId: string, status: OrderStatus, courierName?: string) => void;
  onReviewPrescription: (id: string, decision: 'approved' | 'rejected', note: string) => Promise<void>;
  onAddEmployee: (payload: { fullName: string; roleTitle: EmployeeRoleTitle; email: string }) => Promise<void>;
  onToggleEmployee: (empId: string) => Promise<void>;
  onUpdatePharmacySettings: (updates: Partial<Pharmacy>) => void;
  onTogglePharmacyOpen?: (isOpen: boolean) => Promise<void>;
  onSignIn: () => void;
  onOpenOnboarding: () => void;
  userPosition: GeoPoint;
  isSharingLive: boolean;
  isOutsideCity: boolean;
  gpsError: string | null;
  liveParticipants: LiveLocation[];
  onToggleLiveLocation: () => void;
  onRefreshLocation?: () => void;
  onPickPharmacyPosition: (mapX: number, mapY: number) => void;
  onPickPharmacyLatLng?: (lat: number, lng: number) => void;
  onPublishOfficialPosition?: () => void;
  subscriptionPlans?: SubscriptionPlan[];
  adminPaymentMethods?: AdminPaymentMethod[];
  subscriptionRequests?: SubscriptionPaymentRequest[];
  onSubmitSubscriptionProof?: (payload: {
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
  }) => Promise<void>;
  countryConfigs?: CountryConfig[];
  disabledProviders?: MobileMoneyProvider[];
  openSubscriptionTrigger?: number;
  onSavePaymentConfig?: (config: PharmacyPaymentConfig) => Promise<void>;
  onSaveTaxConfig?: (config: PharmacyTaxConfig) => Promise<void>;
  onConfirmManualPayment?: (txId: string, orderId: string, receiptNumber: string) => Promise<void>;
  onSubscriptionActivated?: (updates: {
    planId: string;
    cycle: BillingCycle;
    endsAt: string;
    txId: string;
    paidAt: string;
    receiptNumber?: string;
  }) => Promise<void>;
}

const SECTION_TABS: { id: DashboardSection; label: string; icon: typeof Package }[] = [
  { id: 'overview', label: 'Vue globale', icon: BarChart3 },
  { id: 'inventory', label: 'Produits & Lots', icon: Package },
  { id: 'movements', label: 'Mouvements', icon: ArrowLeftRight },
  { id: 'prescriptions', label: 'Ordonnances', icon: FileText },
  { id: 'orders', label: 'Commandes', icon: TrendingUp },
  { id: 'livemap', label: 'Carte GPS', icon: MapPin },
  { id: 'customers', label: 'Clients', icon: Users },
  { id: 'employees', label: 'Équipe', icon: UserPlus },
  { id: 'payments', label: 'Paiements', icon: Wallet },
  { id: 'payment_methods', label: 'Mes moyens de paiement', icon: CreditCard },
  { id: 'taxes', label: 'Taxes & Fiscalité', icon: Receipt },
  { id: 'subscription', label: 'Abonnement', icon: Sparkles },
  { id: 'reports', label: 'Rapports', icon: Download },
  { id: 'settings', label: 'Paramètres', icon: Settings },
];

export function PharmacistDashboard({
  pharmacy,
  medications,
  orders,
  transactions,
  prescriptions,
  stockMovements,
  employees,
  user,
  onAddMedication,
  onAddMedicationWithAi,
  onEditMedication,
  onDeleteMedication,
  onAdjustStock,
  onToggleExpiredBlock,
  onUpdateOrderStatus,
  onReviewPrescription,
  onAddEmployee,
  onToggleEmployee,
  onUpdatePharmacySettings,
  onTogglePharmacyOpen,
  onSignIn,
  onOpenOnboarding,
  userPosition,
  isSharingLive,
  isOutsideCity,
  gpsError,
  liveParticipants,
  onToggleLiveLocation,
  onRefreshLocation,
  onPickPharmacyPosition,
  onPickPharmacyLatLng,
  onPublishOfficialPosition,
  subscriptionPlans = [],
  adminPaymentMethods = [],
  subscriptionRequests = [],
  onSubmitSubscriptionProof,
  countryConfigs = DEFAULT_COUNTRIES_CONFIG,
  disabledProviders = [],
  openSubscriptionTrigger = 0,
  onSavePaymentConfig,
  onSaveTaxConfig,
  onConfirmManualPayment,
  onSubscriptionActivated,
}: PharmacistDashboardProps) {
  const [section, setSection] = useState<DashboardSection>('overview');
  const [period, setPeriod] = useState<'7d' | '30d'>('7d');
  const [clockingStatus, setClockingStatus] = useState(false);
  const [clockError, setClockError] = useState<string | null>(null);
  const [confirmingTxId, setConfirmingTxId] = useState<string | null>(null);
  const [trackingOrderId, setTrackingOrderId] = useState<string | null>(null);
  const activeCountry = useMemo(
    () => resolvePharmacyCountry(pharmacy, countryConfigs),
    [pharmacy, countryConfigs]
  );

  useEffect(() => {
    if (openSubscriptionTrigger > 0) {
      setSection('subscription');
    }
  }, [openSubscriptionTrigger]);

  const subscriptionHealth = useMemo(() => getSubscriptionHealth(pharmacy), [pharmacy]);
  const [invSearch, setInvSearch] = useState('');
  const [invFilter, setInvFilter] = useState<'all' | 'low' | 'out' | 'expired'>('all');
  const [invPage, setInvPage] = useState(1);
  const [qrMed, setQrMed] = useState<Medication | null>(null);
  const [repositionMode, setRepositionMode] = useState(false);

  const [empName, setEmpName] = useState('');
  const [empRole, setEmpRole] = useState<EmployeeRoleTitle>('Préparateur');
  const [empEmail, setEmpEmail] = useState('');
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  const [settingsForm, setSettingsForm] = useState({
    name: pharmacy?.name || '',
    hours: pharmacy?.hours || '08h00 – 22h00',
    phoneBusiness: pharmacy?.phoneBusiness || '',
    deliveryFeeXof: pharmacy?.deliveryFeeXof || 1000,
    deliveryTimeMin: pharmacy?.deliveryTimeMin || 30,
    isOnDuty: pharmacy?.isOnDuty || false,
    countryCode: pharmacy?.countryCode || activeCountry.code,
  });

  useEffect(() => {
    if (!pharmacy) return;
    setSettingsForm({
      name: pharmacy.name,
      hours: pharmacy.hours,
      phoneBusiness: pharmacy.phoneBusiness,
      deliveryFeeXof: pharmacy.deliveryFeeXof,
      deliveryTimeMin: pharmacy.deliveryTimeMin,
      isOnDuty: pharmacy.isOnDuty,
      countryCode: pharmacy.countryCode || activeCountry.code,
    });
  }, [
    pharmacy?.id,
    pharmacy?.name,
    pharmacy?.hours,
    pharmacy?.phoneBusiness,
    pharmacy?.deliveryFeeXof,
    pharmacy?.deliveryTimeMin,
    pharmacy?.isOnDuty,
    pharmacy?.countryCode,
    activeCountry.code,
  ]);

  const pharmacyMeds = useMemo(
    () => (pharmacy ? medications.filter((m) => m.pharmacyId === pharmacy.id) : []),
    [medications, pharmacy]
  );

  const pharmacyOrders = useMemo(
    () => (pharmacy ? orders.filter((o) => o.pharmacyId === pharmacy.id) : []),
    [orders, pharmacy]
  );

  const activeDeliveryOrders = useMemo(
    () =>
      pharmacyOrders.filter(
        (o) =>
          o.deliveryMode === 'delivery' &&
          o.status !== 'cancelled' &&
          o.status !== 'delivered'
      ),
    [pharmacyOrders]
  );

  const deliveryOrderPins = useMemo<DeliveryMapPin[]>(() => {
    const pins: DeliveryMapPin[] = [];
    activeDeliveryOrders.forEach((order) => {
      const liveLoc = liveParticipants.find(
        (loc) => loc.isSharing && loc.userId === order.patientId
      );
      const hasSavedCoords =
        typeof order.patientLat === 'number' &&
        typeof order.patientLng === 'number' &&
        Number.isFinite(order.patientLat) &&
        Number.isFinite(order.patientLng);
      if (!liveLoc && !hasSavedCoords) return;
      pins.push({
        orderId: order.id,
        userId: order.patientId,
        reference: order.reference,
        patientName: order.patientName,
        address: order.deliveryAddress || order.city,
        lat: liveLoc ? liveLoc.lat : (order.patientLat as number),
        lng: liveLoc ? liveLoc.lng : (order.patientLng as number),
        isLive: Boolean(liveLoc),
        statusLabel: ORDER_STATUS_META[order.status].label,
      });
    });
    return pins;
  }, [activeDeliveryOrders, liveParticipants]);

  // Real time-series computed strictly from actual orders
  const revenueData = useMemo(() => {
    const days = period === '7d' ? 7 : 30;
    const buckets: { label: string; key: string; ca: number; commandes: number }[] = [];
    const now = new Date();
    for (let i = days - 1; i >= 0; i -= 1) {
      const d = new Date(now);
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
      buckets.push({ label, key, ca: 0, commandes: 0 });
    }
    const map = new Map(buckets.map((b) => [b.key, b]));
    pharmacyOrders.forEach((o) => {
      if (o.status === 'cancelled') return;
      const key = o.createdAtIso.slice(0, 10);
      const b = map.get(key);
      if (b) {
        b.commandes += 1;
        if (o.paymentStatus === 'confirmed' || o.paymentStatus === 'paid') {
          b.ca += o.totalXof;
        }
      }
    });
    return buckets;
  }, [pharmacyOrders, period]);

  const stats = useMemo(() => {
    const lowCount = pharmacyMeds.filter((m) => getMedicationStockState(m) === 'low').length;
    const outCount = pharmacyMeds.filter((m) => getMedicationStockState(m) === 'out').length;
    const expCount = pharmacyMeds.filter((m) => getMedicationStockState(m) === 'expired').length;
    const expSoonCount = pharmacyMeds.filter((m) => isExpiringSoon(m.expiryDate, 120)).length;
    const totalUnits = pharmacyMeds.reduce((s, m) => s + Math.max(0, m.stockQty), 0);
    const financial = computeFinancialBreakdown(transactions);
    const revenueConfirmed = financial.netConfirmedAmount;
    return {
      totalUnits,
      totalRefs: pharmacyMeds.length,
      lowCount,
      outCount,
      expCount,
      expSoonCount,
      revenueConfirmed,
      financial,
      pendingOrders: pharmacyOrders.filter((o) => o.status === 'pending' || o.status === 'preparing').length,
      pendingRx: prescriptions.filter((r) => r.status === 'pending').length,
    };
  }, [pharmacyMeds, transactions, pharmacyOrders, prescriptions]);

  const categoryCards = useMemo(() => {
    return MEDICATION_CATEGORIES.slice(0, 4).map((cat, idx) => {
      const list = pharmacyMeds.filter((m) => m.category === cat);
      const count = list.reduce((s, m) => s + m.stockQty, 0);
      return { name: cat, count, refs: list.length, highlight: idx === 0 };
    });
  }, [pharmacyMeds]);

  const filteredMeds = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    return pharmacyMeds.filter((m) => {
      const st = getMedicationStockState(m);
      if (invFilter === 'low' && st !== 'low') return false;
      if (invFilter === 'out' && st !== 'out') return false;
      if (invFilter === 'expired' && st !== 'expired') return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.genericName.toLowerCase().includes(q) ||
        m.batchNumber.toLowerCase().includes(q) ||
        (m.barcode || '').toLowerCase().includes(q)
      );
    });
  }, [pharmacyMeds, invSearch, invFilter]);

  const pageSize = 6;
  const totalPages = Math.max(1, Math.ceil(filteredMeds.length / pageSize));
  const paginatedMeds = filteredMeds.slice((invPage - 1) * pageSize, invPage * pageSize);

  const uniqueCustomers = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        phone: string;
        orders: number;
        total: number;
        latestDeliveryOrderId?: string;
        latestDeliveryAddress?: string;
      }
    >();
    pharmacyOrders.forEach((o) => {
      const key = o.patientPhone || o.patientName;
      const cur = map.get(key) || { name: o.patientName, phone: o.patientPhone, orders: 0, total: 0 };
      cur.orders += 1;
      cur.total += o.totalXof;
      if (o.deliveryMode === 'delivery' && !cur.latestDeliveryOrderId) {
        cur.latestDeliveryOrderId = o.id;
        cur.latestDeliveryAddress = o.deliveryAddress;
      }
      map.set(key, cur);
    });
    return Array.from(map.values());
  }, [pharmacyOrders]);

  // Empty onboarding state when no user or no registered pharmacy yet
  if (!user) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-[#E3EAE6] bg-white p-10 text-center dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#052E2B] text-[#D9F976]">
          <Building2 className="h-7 w-7" />
        </span>
        <h2 className="text-xl font-bold text-[#0E2421] dark:text-[#ECF4F2]">
          Espace réservé aux pharmaciens
        </h2>
        <p className="mt-2 text-sm text-[#5E7470] dark:text-[#8FB0AA]">
          Connectez-vous pour enregistrer votre officine, gérer vos lots et codes-barres, valider les ordonnances et suivre vos ventes réelles.
        </p>
        <button
          type="button"
          onClick={onSignIn}
          className="mt-6 rounded-full bg-[#D9F976] px-6 py-3 text-sm font-bold text-[#052E2B] transition active:scale-95 hover:bg-[#CCF25A]"
        >
          Se connecter avec Google
        </button>
      </div>
    );
  }

  if (!pharmacy) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-[#E3EAE6] bg-white p-10 text-center dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#052E2B] text-[#D9F976]">
          <Building2 className="h-7 w-7" />
        </span>
        <h2 className="text-xl font-bold text-[#0E2421] dark:text-[#ECF4F2]">
          Enregistrez votre première officine
        </h2>
        <p className="mt-2 text-sm text-[#5E7470] dark:text-[#8FB0AA]">
          Aucune pharmacie n’est encore rattachée à votre compte. Créez la fiche officielle de votre officine en utilisant votre position GPS en temps réel pour apparaître immédiatement sur la carte.
        </p>
        <button
          type="button"
          onClick={onOpenOnboarding}
          className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#D9F976] px-6 py-3 text-sm font-bold text-[#052E2B] transition active:scale-95 hover:bg-[#CCF25A]"
        >
          <Plus className="h-4.5 w-4.5" />
          Créer mon officine (GPS)
        </button>
      </div>
    );
  }

  const exportInventoryCsv = () => {
    downloadCsvFile(
      `stock-${pharmacy.id}.csv`,
      ['ID', 'Nom', 'DCI', 'Catégorie', 'Lot', 'Code-barres', 'Quantité', 'Prix FCFA', 'Expiration', 'Statut'],
      pharmacyMeds.map((m) => [
        m.id,
        m.name,
        m.genericName,
        m.category,
        m.batchNumber,
        m.barcode || '',
        m.stockQty,
        m.priceXof,
        m.expiryDate,
        getMedicationStockState(m),
      ])
    );
  };

  const exportSalesCsv = () => {
    downloadCsvFile(
      `ventes-${pharmacy.id}.csv`,
      ['Référence', 'Patient', 'Opérateur', 'Montant FCFA', 'Statut paiement', 'Reçu', 'Statut commande', 'Date'],
      orders.map((o) => [
        o.reference,
        o.patientName,
        getPaymentProviderName(o.paymentMethod),
        o.totalXof,
        o.paymentStatus,
        o.receiptNumber || '',
        o.status,
        o.createdAtIso,
      ])
    );
  };

  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (empName.trim().length < 2 || !empEmail.includes('@')) return;
    await onAddEmployee({ fullName: empName.trim(), roleTitle: empRole, email: empEmail.trim() });
    setEmpName('');
    setEmpEmail('');
  };

  return (
    <div className="space-y-6">
      {/* Section tabs: wrap on tablet/desktop so all tabs (incl. Mes moyens de paiement) are immediately visible */}
      <div className="flex min-w-0 max-w-full items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin] sm:flex-wrap sm:overflow-visible">
        {SECTION_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition ${
                active
                  ? 'bg-[#052E2B] text-[#D9F976] dark:bg-[#D9F976] dark:text-[#052E2B]'
                  : 'border border-[#E3EAE6] bg-white text-[#4C6460] hover:text-[#0E2421] dark:border-[#1B3431] dark:bg-[#0D1E1C] dark:text-[#9BB9B3]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
              {tab.id === 'prescriptions' && stats.pendingRx > 0 && (
                <span className="rounded-full bg-rose-500 px-1.5 text-[10px] text-white">
                  {stats.pendingRx}
                </span>
              )}
              {tab.id === 'subscription' && subscriptionHealth.urgency !== 'none' && (
                <span
                  className={`h-2 w-2 rounded-full ${
                    subscriptionHealth.urgency === 'expired' || subscriptionHealth.urgency === 'critical'
                      ? 'bg-rose-500'
                      : 'bg-amber-400'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Pointage en direct : Officine Ouverte / Fermée */}
      {onTogglePharmacyOpen && (() => {
        const openStatus = getPharmacyOpenStatus(pharmacy);
        const clockedAt = formatClockTime(pharmacy.statusChangedAt);
        const handleClock = async (nextOpen: boolean) => {
          if (clockingStatus || pharmacy.isOpenNow === nextOpen) return;
          setClockingStatus(true);
          setClockError(null);
          try {
            await onTogglePharmacyOpen(nextOpen);
          } catch {
            setClockError('Impossible de mettre à jour le statut. Vérifiez votre connexion.');
          } finally {
            setClockingStatus(false);
          }
        };
        return (
          <div
            className={`flex flex-col gap-3 rounded-2xl border p-3.5 transition sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4 ${
              openStatus.state === 'closed'
                ? 'border-rose-200 bg-rose-50/70 dark:border-rose-900/60 dark:bg-rose-950/35'
                : openStatus.isOpen
                ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/60 dark:bg-emerald-950/35'
                : 'border-[#E3EAE6] bg-white dark:border-[#1B3431] dark:bg-[#0D1E1C]'
            }`}
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                  openStatus.state === 'closed'
                    ? 'bg-rose-600 text-white'
                    : openStatus.isOpen
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#052E2B] text-[#D9F976]'
                }`}
              >
                <Power className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                    {pharmacy.name}
                  </p>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${openStatus.badgeClass}`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${openStatus.dotClass} ${
                        openStatus.isOpen ? 'animate-pulse' : ''
                      }`}
                    />
                    {openStatus.label}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-[#4C6460] dark:text-[#9BB9B3]">
                  {clockedAt
                    ? `Dernier pointage à ${clockedAt} · visible immédiatement par les clients`
                    : 'Pointez votre statut pour indiquer en direct aux patients si vous êtes ouverte ou fermée'}
                </p>
                {clockError && (
                  <p className="mt-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                    {clockError}
                  </p>
                )}
              </div>
            </div>

            <div className="grid shrink-0 grid-cols-2 gap-1.5 rounded-full border border-[#DCE5E1] bg-white p-1 sm:flex dark:border-[#21403C] dark:bg-[#091514]">
              <button
                type="button"
                disabled={clockingStatus}
                onClick={() => handleClock(true)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold transition disabled:opacity-60 sm:py-1.5 ${
                  openStatus.state === 'open'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-[#314A46] hover:bg-emerald-50 hover:text-emerald-700 dark:text-[#B8CFCA] dark:hover:bg-emerald-950/50'
                }`}
              >
                <span className="h-2 w-2 rounded-full bg-current" />
                Ouverte
              </button>
              <button
                type="button"
                disabled={clockingStatus}
                onClick={() => handleClock(false)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold transition disabled:opacity-60 sm:py-1.5 ${
                  openStatus.state === 'closed'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'text-[#314A46] hover:bg-rose-50 hover:text-rose-700 dark:text-[#B8CFCA] dark:hover:bg-rose-950/50'
                }`}
              >
                <span className="h-2 w-2 rounded-full bg-current" />
                Fermée
              </button>
            </div>
          </div>
        );
      })()}

      {/* Proactive subscription expiry prevention banner */}
      {section !== 'subscription' && subscriptionHealth.urgency !== 'none' && (
        <div
          className={`flex flex-col gap-2.5 rounded-2xl border px-3.5 py-3 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-4 ${
            subscriptionHealth.urgency === 'expired'
              ? 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200'
              : subscriptionHealth.urgency === 'critical'
              ? 'border-rose-200 bg-rose-50/80 text-rose-900 dark:border-rose-800/80 dark:bg-rose-950/50 dark:text-rose-200'
              : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200'
          }`}
        >
          <div className="flex min-w-0 items-start gap-2.5 sm:items-center">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 sm:mt-0" />
            <p className="font-semibold leading-snug">
              {subscriptionHealth.urgency === 'expired'
                ? 'Votre abonnement NokaPharma a expiré : renouvelez dès maintenant pour réactiver l’IA Gemini et tous vos services.'
                : `Prévention fin d’abonnement : ${subscriptionHealth.label}. Pensez à renouveler pour éviter toute interruption.`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSection('subscription')}
            className="w-full shrink-0 rounded-full bg-[#052E2B] px-3.5 py-2 text-[11px] font-bold text-[#D9F976] transition hover:bg-[#0B3F3B] sm:w-auto sm:py-1.5"
          >
            Renouveler maintenant
          </button>
        </div>
      )}

      {/* KPI Summary Row */}
      {section !== 'subscription' && (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
        <div className="flex min-w-0 items-center justify-between gap-2 rounded-2xl border border-[#E3EAE6] bg-white p-4 sm:p-5 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#EEF3F0] text-[#052E2B] sm:h-12 sm:w-12 dark:bg-[#17332F] dark:text-[#D9F976]">
              <Package className="h-5 w-5 sm:h-6 sm:w-6" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-[#5E7470] dark:text-[#8FB0AA]">
                Produits en stock
              </p>
              <p className="text-xl font-bold tabular-nums text-[#0E2421] sm:text-2xl dark:text-[#ECF4F2]">
                {stats.totalUnits.toLocaleString('fr-FR')}
              </p>
            </div>
          </div>
          <MoreVertical className="h-4 w-4 shrink-0 text-[#93A8A2]" />
        </div>

        <div className="flex min-w-0 items-center justify-between gap-2 rounded-2xl border border-[#E3EAE6] bg-white p-4 sm:p-5 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 sm:h-12 sm:w-12 dark:bg-amber-950/60 dark:text-amber-300">
              <AlertTriangle className="h-5 w-5 sm:h-6 sm:w-6" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-[#5E7470] dark:text-[#8FB0AA]">
                Stock faible / À surveiller
              </p>
              <p className="text-xl font-bold tabular-nums text-[#0E2421] sm:text-2xl dark:text-[#ECF4F2]">
                {stats.lowCount + stats.expSoonCount}
              </p>
            </div>
          </div>
          <MoreVertical className="h-4 w-4 shrink-0 text-[#93A8A2]" />
        </div>

        <div className="flex min-w-0 items-center justify-between gap-2 rounded-2xl border border-[#E3EAE6] bg-white p-4 sm:p-5 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 sm:h-12 sm:w-12 dark:bg-rose-950/60 dark:text-rose-300">
              <XCircle className="h-5 w-5 sm:h-6 sm:w-6" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-[#5E7470] dark:text-[#8FB0AA]">
                Ruptures &amp; lots périmés
              </p>
              <p className="text-xl font-bold tabular-nums text-[#0E2421] sm:text-2xl dark:text-[#ECF4F2]">
                {stats.outCount + stats.expCount}
              </p>
            </div>
          </div>
          <MoreVertical className="h-4 w-4 shrink-0 text-[#93A8A2]" />
        </div>
      </div>
      )}

      {/* Category Grid */}
      {(section === 'overview' || section === 'inventory') && (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          {categoryCards.map((cat) => (
            <div
              key={cat.name}
              className={`min-w-0 rounded-2xl border p-3.5 transition sm:p-5 ${
                cat.highlight
                  ? 'border-[#052E2B] bg-[#052E2B] text-white shadow-md'
                  : 'border-[#E3EAE6] bg-white text-[#0E2421] dark:border-[#1B3431] dark:bg-[#0D1E1C] dark:text-[#ECF4F2]'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <p
                  className={`truncate text-xs font-semibold sm:text-sm ${
                    cat.highlight ? 'text-white/90' : 'text-[#334B47] dark:text-[#B8CFCA]'
                  }`}
                >
                  {cat.name}
                </p>
                <MoreVertical
                  className={`hidden h-4 w-4 shrink-0 sm:block ${cat.highlight ? 'text-white/60' : 'text-[#93A8A2]'}`}
                />
              </div>
              <div className="mt-3 flex items-end justify-between gap-2 sm:mt-5">
                <div className="min-w-0">
                  <p className="text-2xl font-bold tabular-nums sm:text-3xl">{cat.count}</p>
                  <p
                    className={`mt-0.5 truncate text-[11px] sm:mt-1 sm:text-xs ${
                      cat.highlight ? 'text-[#D9F976]' : 'text-[#5E7470] dark:text-[#8FB0AA]'
                    }`}
                  >
                    {cat.refs} réf.
                  </p>
                </div>
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full sm:h-11 sm:w-11 ${
                    cat.highlight
                      ? 'bg-[#D9F976] text-[#052E2B]'
                      : 'bg-[#F1F5F3] text-[#052E2B] dark:bg-[#16312D] dark:text-[#D9F976]'
                  }`}
                >
                  <Pill className="h-4 w-4 sm:h-5 sm:w-5" />
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* OVERVIEW */}
      {section === 'overview' && (
        <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12">
          <div className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 lg:col-span-8 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                  Chiffre d’affaires réel confirmé
                </h3>
                <p className="text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                  Total confirmé : <strong className="font-mono">{formatXof(stats.revenueConfirmed)}</strong>
                </p>
              </div>
              <select
                value={period}
                onChange={(e) => setPeriod(e.target.value as '7d' | '30d')}
                className="rounded-full border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-1.5 text-xs font-semibold outline-none dark:border-[#21403C] dark:bg-[#091514]"
              >
                <option value="7d">7 derniers jours</option>
                <option value="30d">30 derniers jours</option>
              </select>
            </div>
            <div className="h-52 w-full sm:h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={revenueData}>
                  <defs>
                    <linearGradient id="caFillReal" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#052E2B" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#052E2B" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E3EAE6" opacity={0.45} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} width={46} />
                  <Tooltip formatter={(val) => formatXof(Number(val))} />
                  <Area type="monotone" dataKey="ca" stroke="#052E2B" strokeWidth={2.5} fill="url(#caFillReal)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="min-w-0 space-y-4 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 lg:col-span-4 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
            <h3 className="text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              Alertes prioritaires
            </h3>
            <div className="space-y-3 text-xs">
              <div className="flex items-start gap-2.5 rounded-2xl bg-rose-50 p-3 text-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-bold">{stats.expCount} lot(s) périmé(s) bloqué(s)</p>
                  <p className="mt-0.5 opacity-85">Vente patient désactivée automatiquement.</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5 rounded-2xl bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                <FileText className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-bold">{stats.pendingRx} ordonnance(s) à valider</p>
                  <p className="mt-0.5 opacity-85">En attente de contrôle pharmacien.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSection('orders')}
                className="flex w-full items-start gap-2.5 rounded-2xl bg-[#EEF6F4] p-3 text-left text-[#052E2B] transition hover:bg-[#DDEEE9] dark:bg-[#132C29] dark:text-[#D9F976] dark:hover:bg-[#1A3B37]"
              >
                <TrendingUp className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-bold">{stats.pendingOrders} commande(s) active(s)</p>
                  <p className="mt-0.5 opacity-85">
                    {activeDeliveryOrders.length > 0
                      ? `${activeDeliveryOrders.length} livraison(s) en cours · Voir les positions clients`
                      : 'Préparation et remise OTP.'}
                  </p>
                </div>
              </button>
              {activeDeliveryOrders.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSection('livemap')}
                  className="flex w-full items-center justify-center gap-1.5 rounded-full border border-[#052E2B] bg-white px-3.5 py-2 text-xs font-bold text-[#052E2B] transition hover:bg-[#EAF5DE] dark:border-[#D9F976] dark:bg-[#091514] dark:text-[#D9F976]"
                >
                  <Navigation className="h-3.5 w-3.5" />
                  Carte GPS des clients ({activeDeliveryOrders.length})
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-2">
              {onAddMedicationWithAi && (
                <button
                  type="button"
                  onClick={onAddMedicationWithAi}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#052E2B] py-2.5 text-xs font-bold text-[#D9F976] transition hover:bg-[#0B3F3B]"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Ajout IA Gemini (Pro)
                </button>
              )}
              <button
                type="button"
                onClick={onAddMedication}
                className="w-full rounded-full bg-[#D9F976] py-2.5 text-xs font-bold text-[#052E2B] hover:bg-[#CCF25A]"
              >
                + Ajouter un produit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* INVENTORY */}
      {(section === 'inventory' || section === 'overview') && (
        <section className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-5 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
            <div className="relative w-full sm:min-w-[220px] sm:max-w-sm sm:flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6F8580]" />
              <input
                type="search"
                value={invSearch}
                onChange={(e) => {
                  setInvSearch(e.target.value);
                  setInvPage(1);
                }}
                placeholder="Rechercher produit, DCI, lot…"
                className="w-full rounded-full border border-[#DCE5E1] bg-[#F8FAF9] py-2 pl-10 pr-4 text-xs outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
              {onAddMedicationWithAi && (
                <button
                  type="button"
                  onClick={onAddMedicationWithAi}
                  className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#052E2B] px-3 py-2 text-[11px] font-bold whitespace-nowrap text-[#D9F976] transition hover:bg-[#0B3F3B] sm:px-4 sm:text-xs"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  Ajout IA
                  <span className="rounded-full bg-[#D9F976] px-1.5 py-0.5 text-[9px] font-extrabold text-[#052E2B]">
                    PRO
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={onAddMedication}
                className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#D9F976] px-3 py-2 text-[11px] font-bold whitespace-nowrap text-[#052E2B] transition hover:bg-[#CCF25A] sm:px-4 sm:text-xs"
              >
                <Plus className="h-4 w-4 shrink-0" />
                Ajouter
              </button>
              <select
                value={invFilter}
                onChange={(e) => {
                  setInvFilter(e.target.value as 'all' | 'low' | 'out' | 'expired');
                  setInvPage(1);
                }}
                className="w-full rounded-full border border-[#DCE5E1] bg-white px-3 py-2 text-xs font-semibold outline-none sm:w-auto sm:px-3.5 dark:border-[#21403C] dark:bg-[#132926]"
              >
                <option value="all">Tous statuts</option>
                <option value="low">Stock faible</option>
                <option value="out">Rupture</option>
                <option value="expired">Périmés bloqués</option>
              </select>
              <button
                type="button"
                onClick={exportInventoryCsv}
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[#DCE5E1] bg-white px-3 py-2 text-xs font-semibold whitespace-nowrap hover:bg-[#F4F6F5] sm:px-3.5 dark:border-[#21403C] dark:bg-[#132926]"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                Export CSV
              </button>
            </div>
          </div>

          {/* Mobile stacked inventory cards */}
          <div className="space-y-2.5 md:hidden">
            {paginatedMeds.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#5E7470]">
                Aucun produit dans cette officine. Cliquez sur « Ajouter » pour commencer.
              </p>
            ) : (
              paginatedMeds.map((med) => {
                const st = getMedicationStockState(med);
                return (
                  <div
                    key={med.id}
                    className="space-y-2.5 rounded-2xl border border-[#EEF3F1] bg-[#F8FAF9] p-3.5 text-xs dark:border-[#1A312E] dark:bg-[#091514]"
                  >
                    <div className="flex items-start gap-2.5">
                      {med.photoDataUrl && (
                        <img
                          src={med.photoDataUrl}
                          alt={med.name}
                          referrerPolicy="no-referrer"
                          className="h-12 w-12 shrink-0 rounded-xl border border-[#DCE5E1] object-cover dark:border-[#21403C]"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                          {med.name}
                        </p>
                        <p className="truncate text-[11px] text-[#5E7470]">
                          {med.genericName} · {med.dosage}
                        </p>
                        <p className="mt-0.5 font-mono text-[10.5px] text-[#6B827D]">
                          Lot {med.batchNumber} · Exp. {formatShortDate(med.expiryDate)}
                        </p>
                      </div>
                      <span className="shrink-0">
                        {st === 'expired' && <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">Périmé</span>}
                        {st === 'out' && <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">Rupture</span>}
                        {st === 'low' && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">Faible</span>}
                        {st === 'in_stock' && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">En stock</span>}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[#E3EAE6] pt-2.5 dark:border-[#1A312E]">
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-sm font-bold text-[#052E2B] dark:text-[#D9F976]">
                          {formatXof(med.priceXof)}
                        </span>
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onAdjustStock(med.id, -1, 'Sortie comptoir')}
                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#DCE5E1] bg-white font-bold dark:border-[#21403C] dark:bg-[#0D1E1C]"
                          >
                            −
                          </button>
                          <span className="w-7 text-center font-mono font-bold">{med.stockQty}</span>
                          <button
                            type="button"
                            onClick={() => onAdjustStock(med.id, 5, 'Entrée lot')}
                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#DCE5E1] bg-white font-bold dark:border-[#21403C] dark:bg-[#0D1E1C]"
                          >
                            +
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5">
                        <button type="button" onClick={() => setQrMed(med)} title="Code-barres & QR" className="rounded-lg p-1.5 text-[#4C6460] hover:bg-[#EAF5DE]">
                          <QrCode className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => onToggleExpiredBlock(med)} title="Bloquer / débloquer lot" className="rounded-lg p-1.5 text-amber-600 hover:bg-amber-50">
                          <ShieldAlert className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => onEditMedication(med)} title="Modifier" className="rounded-lg p-1.5 text-[#4C6460] hover:bg-[#F2F6F4]">
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => onDeleteMedication(med.id)} title="Supprimer" className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[760px] text-left">
              <thead>
                <tr className="bg-[#F4F6F5] text-[11px] font-semibold uppercase tracking-wide text-[#5E7470] dark:bg-[#122623] dark:text-[#8FB0AA]">
                  <th className="rounded-l-xl px-4 py-3">Lot</th>
                  <th className="px-4 py-3">Médicament</th>
                  <th className="px-4 py-3">Quantité</th>
                  <th className="px-4 py-3">Prix</th>
                  <th className="px-4 py-3">Expiration</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="rounded-r-xl px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F1] text-xs dark:divide-[#18302C]">
                {paginatedMeds.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-[#5E7470]">
                      Aucun produit dans cette officine. Cliquez sur « Ajouter un produit » pour commencer.
                    </td>
                  </tr>
                ) : (
                  paginatedMeds.map((med) => {
                    const st = getMedicationStockState(med);
                    return (
                      <tr key={med.id} className="hover:bg-[#F8FAF9] dark:hover:bg-[#112422]">
                        <td className="px-4 py-3 font-mono font-semibold text-[#5E7470]">
                          {med.batchNumber}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            {med.photoDataUrl && (
                              <img
                                src={med.photoDataUrl}
                                alt={med.name}
                                referrerPolicy="no-referrer"
                                className="h-9 w-9 shrink-0 rounded-lg border border-[#DCE5E1] object-cover dark:border-[#21403C]"
                              />
                            )}
                            <div className="min-w-0">
                              <p className="font-bold text-[#0E2421] dark:text-[#ECF4F2]">{med.name}</p>
                              <p className="text-[11px] text-[#5E7470]">
                                {med.genericName} · {med.dosage}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onAdjustStock(med.id, -1, 'Sortie comptoir')}
                              className="h-6 w-6 rounded-md border border-[#DCE5E1] font-bold hover:bg-[#EEF3F1] dark:border-[#21403C]"
                            >
                              −
                            </button>
                            <span className="w-9 text-center font-mono font-bold">{med.stockQty}</span>
                            <button
                              type="button"
                              onClick={() => onAdjustStock(med.id, 5, 'Entrée lot')}
                              className="h-6 w-6 rounded-md border border-[#DCE5E1] font-bold hover:bg-[#EEF3F1] dark:border-[#21403C]"
                            >
                              +
                            </button>
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold">{formatXof(med.priceXof)}</td>
                        <td className="px-4 py-3 font-mono">{formatShortDate(med.expiryDate)}</td>
                        <td className="px-4 py-3">
                          {st === 'expired' && <span className="rounded-full bg-rose-100 px-2.5 py-0.5 font-bold text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">Périmé bloqué</span>}
                          {st === 'out' && <span className="rounded-full bg-rose-50 px-2.5 py-0.5 font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">Rupture</span>}
                          {st === 'low' && <span className="rounded-full bg-amber-50 px-2.5 py-0.5 font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">Stock faible</span>}
                          {st === 'in_stock' && <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">En stock</span>}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button type="button" onClick={() => setQrMed(med)} title="Code-barres & QR" className="rounded-lg p-1.5 text-[#4C6460] hover:bg-[#EAF5DE] hover:text-[#052E2B] dark:hover:bg-[#17332C]">
                              <QrCode className="h-4 w-4" />
                            </button>
                            <button type="button" onClick={() => onToggleExpiredBlock(med)} title="Bloquer / débloquer lot" className="rounded-lg p-1.5 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40">
                              <ShieldAlert className="h-4 w-4" />
                            </button>
                            <button type="button" onClick={() => onEditMedication(med)} title="Modifier" className="rounded-lg p-1.5 text-[#4C6460] hover:bg-[#F2F6F4] dark:hover:bg-[#17312E]">
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button type="button" onClick={() => onDeleteMedication(med.id)} title="Supprimer" className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5E7470]">
            <span>
              Affichage {paginatedMeds.length} sur {filteredMeds.length} produit(s)
            </span>
            <div className="flex items-center gap-1">
              {Array.from({ length: totalPages }).map((_, i) => {
                const p = i + 1;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setInvPage(p)}
                    className={`flex h-7 w-7 items-center justify-center rounded-lg font-semibold ${
                      invPage === p ? 'bg-[#052E2B] text-[#D9F976]' : 'hover:bg-[#F2F6F4] dark:hover:bg-[#17312E]'
                    }`}
                  >
                    {p}
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* MOVEMENTS */}
      {section === 'movements' && (
        <section className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <h3 className="mb-4 text-base font-bold">Historique immuable des mouvements</h3>
          {stockMovements.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#5E7470]">Aucun mouvement enregistré.</p>
          ) : (
            <>
              <div className="space-y-2.5 md:hidden">
                {stockMovements.map((mov) => {
                  const meta = STOCK_MOVEMENT_META[mov.type];
                  return (
                    <div key={mov.id} className="space-y-1.5 rounded-2xl border border-[#EEF3F1] bg-[#F8FAF9] p-3 text-xs dark:border-[#1A312E] dark:bg-[#091514]">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate font-bold">{mov.medicationName}</p>
                          <p className="font-mono text-[10.5px] text-[#5E7470]">{mov.batchNumber} · {formatDateTime(mov.createdAtIso)}</p>
                        </div>
                        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}>
                          {meta.label}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1 border-t border-[#E3EAE6] pt-1.5 dark:border-[#1A312E]">
                        <span className="font-mono font-bold">
                          {mov.quantityDelta > 0 ? `+${mov.quantityDelta}` : mov.quantityDelta} → {mov.newQty}
                        </span>
                        <span className="truncate text-[11px] text-[#5E7470]">{mov.actorName} · {mov.reason}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[650px] text-left text-xs">
                  <thead>
                    <tr className="bg-[#F4F6F5] text-[11px] uppercase text-[#5E7470] dark:bg-[#122623]">
                      <th className="rounded-l-xl px-4 py-3">Date</th>
                      <th className="px-4 py-3">Produit &amp; Lot</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Variation</th>
                      <th className="px-4 py-3">Auteur</th>
                      <th className="rounded-r-xl px-4 py-3">Motif</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF3F1] dark:divide-[#18302C]">
                    {stockMovements.map((mov) => {
                      const meta = STOCK_MOVEMENT_META[mov.type];
                      return (
                        <tr key={mov.id}>
                          <td className="px-4 py-3 font-mono">{formatDateTime(mov.createdAtIso)}</td>
                          <td className="px-4 py-3">
                            <p className="font-bold">{mov.medicationName}</p>
                            <p className="font-mono text-[11px] text-[#5E7470]">{mov.batchNumber}</p>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`rounded-full border px-2 py-0.5 font-semibold ${meta.badgeClass}`}>
                              {meta.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono font-bold">
                            {mov.quantityDelta > 0 ? `+${mov.quantityDelta}` : mov.quantityDelta} → {mov.newQty}
                          </td>
                          <td className="px-4 py-3">{mov.actorName}</td>
                          <td className="px-4 py-3 text-[#5E7470]">{mov.reason}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {/* PRESCRIPTIONS */}
      {section === 'prescriptions' && (
        <section className="min-w-0 space-y-3 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <h3 className="text-base font-bold">Ordonnances reçues ({prescriptions.length})</h3>
          {prescriptions.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#5E7470]">Aucune ordonnance reçue pour le moment.</p>
          ) : (
            prescriptions.map((rx) => (
              <div key={rx.id} className="min-w-0 rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-3.5 sm:p-4 dark:border-[#1E3B37] dark:bg-[#091514]">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="break-words font-mono text-xs text-[#5E7470]">{rx.reference} · {rx.patientName} · {rx.fileName}</p>
                    <p className="break-words text-sm font-bold">{rx.medicationNames}</p>
                    {rx.notes && <p className="mt-1 break-words text-xs text-[#5E7470]">{rx.notes}</p>}
                  </div>
                  <span className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${rx.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : rx.status === 'rejected' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>
                    {rx.status === 'approved' ? 'Validée' : rx.status === 'rejected' ? 'Refusée' : 'En attente'}
                  </span>
                </div>
                {rx.filePreviewDataUrl && (
                  rx.mimeType === 'application/pdf' ? (
                    <a
                      href={rx.filePreviewDataUrl}
                      download={rx.fileName || `${rx.reference}.pdf`}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#052E2B] px-3.5 py-1.5 text-xs font-bold text-[#D9F976]"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Télécharger le PDF privé
                    </a>
                  ) : (
                    <img src={rx.filePreviewDataUrl} alt={rx.reference} className="mt-3 max-h-48 rounded-xl border border-[#DCE5E1] object-contain dark:border-[#21403C]" />
                  )
                )}
                {rx.status === 'pending' && (
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      value={reviewNotes[rx.id] ?? ''}
                      onChange={(e) => setReviewNotes((p) => ({ ...p, [rx.id]: e.target.value }))}
                      placeholder="Commentaire de vérification…"
                      className="min-w-0 flex-1 rounded-xl border border-[#DCE5E1] bg-white px-3 py-2 text-xs outline-none sm:py-1.5 dark:border-[#21403C] dark:bg-[#0D1E1C]"
                    />
                    <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
                      <button type="button" onClick={() => onReviewPrescription(rx.id, 'approved', reviewNotes[rx.id] || 'Ordonnance validée.')} className="inline-flex items-center justify-center gap-1 rounded-full bg-[#052E2B] px-4 py-2 text-xs font-bold text-[#D9F976] sm:py-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Valider
                      </button>
                      <button type="button" onClick={() => onReviewPrescription(rx.id, 'rejected', reviewNotes[rx.id] || 'Document non conforme.')} className="inline-flex items-center justify-center gap-1 rounded-full bg-rose-600 px-4 py-2 text-xs font-bold text-white sm:py-1.5">
                        <XCircle className="h-3.5 w-3.5" />
                        Refuser
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </section>
      )}

      {/* ORDERS */}
      {section === 'orders' && (
        <section className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold">Commandes officine ({pharmacyOrders.length})</h3>
              {activeDeliveryOrders.length > 0 && (
                <p className="text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                  {activeDeliveryOrders.length} livraison(s) active(s) — cliquez sur une commande pour voir la position GPS du client.
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {activeDeliveryOrders.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSection('livemap')}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#052E2B] px-3.5 py-1.5 text-xs font-bold text-[#D9F976] transition hover:bg-[#0B3F3B]"
                >
                  <MapPin className="h-3.5 w-3.5" />
                  Carte livraisons ({activeDeliveryOrders.length})
                </button>
              )}
              <button type="button" onClick={exportSalesCsv} className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#DCE5E1] px-3.5 py-1.5 text-xs font-semibold dark:border-[#21403C]">
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            </div>
          </div>
          {pharmacyOrders.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#5E7470]">Aucune commande enregistrée.</p>
          ) : (
            <div className="space-y-3">
              {pharmacyOrders.map((order) => {
                const st = ORDER_STATUS_META[order.status];
                const pay = PAYMENT_STATUS_META[order.paymentStatus] || PAYMENT_STATUS_META.pending;
                const isDelivery = order.deliveryMode === 'delivery';
                const livePatient = liveParticipants.find(
                  (loc) => loc.isSharing && loc.userId === order.patientId
                );
                const hasSavedCoords =
                  typeof order.patientLat === 'number' && typeof order.patientLng === 'number';
                const hasAnyCoords = Boolean(livePatient || hasSavedCoords);
                return (
                  <div
                    key={order.id}
                    className={`flex min-w-0 flex-col justify-between gap-3 rounded-2xl border p-3.5 transition sm:p-4 lg:flex-row lg:items-center ${
                      isDelivery
                        ? 'border-[#CBE2D9] hover:border-[#052E2B] hover:bg-[#F7FCF9] dark:border-[#214640] dark:hover:border-[#D9F976]/60 dark:hover:bg-[#102623]'
                        : 'border-[#E3EAE6] dark:border-[#1E3B37]'
                    }`}
                  >
                    <div
                      className={`min-w-0 flex-1 ${isDelivery ? 'cursor-pointer' : ''}`}
                      onClick={isDelivery ? () => setTrackingOrderId(order.id) : undefined}
                      role={isDelivery ? 'button' : undefined}
                      tabIndex={isDelivery ? 0 : undefined}
                      onKeyDown={
                        isDelivery
                          ? (e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setTrackingOrderId(order.id);
                              }
                            }
                          : undefined
                      }
                    >
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        <span className="font-mono text-xs font-bold">{order.reference}</span>
                        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${st.badgeClass}`}>{st.label}</span>
                        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${pay.badgeClass}`}>{pay.label}</span>
                        <span className="shrink-0 rounded-full border border-[#DCE5E1] bg-[#F8FAF9] px-2 py-0.5 text-[10px] font-semibold text-[#3B544F] dark:border-[#21403C] dark:bg-[#091514] dark:text-[#CFE0DC]">
                          {isDelivery ? 'Livraison' : 'Retrait comptoir'}
                        </span>
                        {isDelivery && (
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              livePatient
                                ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                                : hasSavedCoords
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            {livePatient
                              ? 'GPS en direct'
                              : hasSavedCoords
                              ? 'GPS enregistré'
                              : 'Adresse texte'}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 truncate text-sm font-bold">{order.patientName}</p>
                      <p className="break-words text-xs text-[#5E7470]">{order.itemsSummary}</p>
                      {isDelivery && order.deliveryAddress && (
                        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#3B544F] dark:text-[#96B3AD]">
                          <MapPin className="h-3 w-3 shrink-0 text-[#052E2B] dark:text-[#D9F976]" />
                          <span className="truncate">{order.deliveryAddress}</span>
                        </p>
                      )}
                      {isDelivery && !hasAnyCoords && (
                        <p className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                          Le client n’a pas encore activé son GPS (adresse &amp; appel disponibles).
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-start lg:justify-end">
                      <span className="font-mono text-sm font-bold tabular-nums">{formatXof(order.totalXof)}</span>
                      {isDelivery && order.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateOrderStatus(order.id, 'preparing', order.courierName || COURIERS[0]);
                            setTrackingOrderId(order.id);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#052E2B] px-3.5 py-1.5 text-xs font-bold text-[#D9F976] transition hover:bg-[#0B3F3B]"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Valider &amp; voir position
                        </button>
                      )}
                      {isDelivery && (
                        <button
                          type="button"
                          onClick={() => setTrackingOrderId(order.id)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#052E2B] bg-[#F4FBF6] px-3 py-1.5 text-xs font-bold text-[#052E2B] transition hover:bg-[#EAF5DE] dark:border-[#D9F976] dark:bg-[#132926] dark:text-[#D9F976]"
                        >
                          <Navigation className="h-3.5 w-3.5" />
                          Position client
                        </button>
                      )}
                      <select
                        value={order.status}
                        onChange={(e) => {
                          const nextStatus = e.target.value as OrderStatus;
                          onUpdateOrderStatus(order.id, nextStatus, order.courierName || COURIERS[0]);
                          if (isDelivery && nextStatus === 'preparing') {
                            setTrackingOrderId(order.id);
                          }
                        }}
                        className="w-full rounded-full border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-1.5 text-xs font-semibold sm:w-auto dark:border-[#21403C] dark:bg-[#091514]"
                      >
                        <option value="pending">Confirmée</option>
                        <option value="preparing">Préparation</option>
                        <option value="in_transit">Coursier en route</option>
                        <option value="delivered">Livrée</option>
                        <option value="cancelled">Annulée</option>
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* LIVE MAP */}
      {section === 'livemap' && (
        <section className="space-y-4">
          <LiveLocationBar
            position={userPosition}
            isSharingLive={isSharingLive}
            isOutsideCity={isOutsideCity}
            gpsError={gpsError}
            activePeersCount={liveParticipants.length}
            repositionMode={repositionMode}
            roleLabel="pharmacist"
            isSignedIn={Boolean(user)}
            onToggleLive={onToggleLiveLocation}
            onToggleReposition={() => setRepositionMode((p) => !p)}
            onPublishOfficial={onPublishOfficialPosition}
          />
          <ProximityMap
            city={pharmacy.city}
            radiusKm={pharmacy.deliveryRadiusKm}
            items={[{ pharmacy, distanceKm: 0, inStockCount: stats.totalRefs }]}
            selectedPharmacyId={pharmacy.id}
            onSelectPharmacy={() => {}}
            userPosition={userPosition}
            userLabel="Officine"
            liveParticipants={liveParticipants}
            deliveryPins={deliveryOrderPins}
            onSelectDeliveryPin={(orderId) => setTrackingOrderId(orderId)}
            repositionMode={repositionMode}
            onPickLatLng={
              onPickPharmacyLatLng
                ? (lat, lng) => {
                    onPickPharmacyLatLng(lat, lng);
                    setRepositionMode(false);
                  }
                : undefined
            }
            onPickPosition={(x, y) => {
              onPickPharmacyPosition(x, y);
              setRepositionMode(false);
            }}
          />

          {/* Clients des commandes de livraison actives */}
          <div className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-5 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                  Clients à livrer ({activeDeliveryOrders.length})
                </h3>
                <p className="text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                  Positions GPS en direct ou enregistrées au moment de la commande.
                </p>
              </div>
              {activeDeliveryOrders.length > 0 && (
                <span className="rounded-full bg-[#EAF5DE] px-3 py-1 text-[11px] font-bold text-[#052E2B] dark:bg-[#17332C] dark:text-[#D9F976]">
                  {deliveryOrderPins.length} géolocalisé(s) sur la carte
                </span>
              )}
            </div>

            {activeDeliveryOrders.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-[#DCE5E1] px-4 py-6 text-center text-xs text-[#5E7470] dark:border-[#21403C] dark:text-[#8FB0AA]">
                Aucune commande de livraison active pour le moment. Dès qu’un client passe commande en livraison, sa localisation apparaîtra ici et sur la carte ci-dessus.
              </p>
            ) : (
              <div className="space-y-2.5">
                {activeDeliveryOrders.map((order) => {
                  const st = ORDER_STATUS_META[order.status];
                  const livePatient = liveParticipants.find(
                    (loc) => loc.isSharing && loc.userId === order.patientId
                  );
                  const hasSavedCoords =
                    typeof order.patientLat === 'number' &&
                    typeof order.patientLng === 'number' &&
                    Number.isFinite(order.patientLat) &&
                    Number.isFinite(order.patientLng);
                  const targetLat = livePatient ? livePatient.lat : hasSavedCoords ? (order.patientLat as number) : null;
                  const targetLng = livePatient ? livePatient.lng : hasSavedCoords ? (order.patientLng as number) : null;
                  const distKm =
                    targetLat !== null &&
                    targetLng !== null &&
                    Number.isFinite(pharmacy.lat) &&
                    Number.isFinite(pharmacy.lng)
                      ? computeDistanceKm(pharmacy.lat, pharmacy.lng, targetLat, targetLng)
                      : null;
                  const dialPhone = normalizePhoneForDial(order.patientPhone);
                  return (
                    <div
                      key={order.id}
                      className="flex flex-col justify-between gap-3 rounded-2xl border border-[#DCE5E1] bg-[#F8FAF9] p-3.5 sm:flex-row sm:items-center dark:border-[#21403C] dark:bg-[#091514]"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-bold">{order.reference}</span>
                          <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${st.badgeClass}`}>
                            {st.label}
                          </span>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              livePatient
                                ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                                : hasSavedCoords
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            {livePatient
                              ? 'GPS en direct'
                              : hasSavedCoords
                              ? 'GPS commande'
                              : 'Adresse texte'}
                          </span>
                          {distKm !== null && (
                            <span className="font-mono text-[11px] font-bold text-[#052E2B] dark:text-[#D9F976]">
                              · {distKm} km
                            </span>
                          )}
                        </div>
                        <p className="truncate text-sm font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                          {order.patientName}
                        </p>
                        <p className="flex items-center gap-1 text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                          <MapPin className="h-3.5 w-3.5 shrink-0 text-[#052E2B] dark:text-[#D9F976]" />
                          <span className="truncate">
                            {order.deliveryAddress || order.city}
                          </span>
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {dialPhone && (
                          <a
                            href={`tel:${dialPhone}`}
                            className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#0E2421] transition hover:bg-[#EEF3F1] dark:border-[#21403C] dark:bg-[#0D1E1C] dark:text-[#ECF4F2]"
                          >
                            <Phone className="h-3.5 w-3.5" />
                            Appeler
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => setTrackingOrderId(order.id)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#052E2B] px-3.5 py-1.5 text-xs font-bold text-[#D9F976] transition hover:bg-[#0B3F3B]"
                        >
                          <Navigation className="h-3.5 w-3.5" />
                          Localiser &amp; itinéraire
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* CUSTOMERS */}
      {section === 'customers' && (
        <section className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <h3 className="mb-4 text-base font-bold">Clients ({uniqueCustomers.length})</h3>
          {uniqueCustomers.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#5E7470]">Aucun client encore enregistré.</p>
          ) : (
            <div className="divide-y divide-[#EEF3F1] dark:divide-[#18302C]">
              {uniqueCustomers.map((c) => (
                <div key={c.phone + c.name} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold">{c.name}</p>
                    <p className="truncate font-mono text-xs text-[#5E7470]">{c.phone}</p>
                    {c.latestDeliveryAddress && (
                      <p className="mt-0.5 truncate text-[11px] text-[#3B544F] dark:text-[#96B3AD]">
                        <MapPin className="mr-1 inline h-3 w-3 text-[#052E2B] dark:text-[#D9F976]" />
                        {c.latestDeliveryAddress}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    {c.latestDeliveryOrderId && (
                      <button
                        type="button"
                        onClick={() => setTrackingOrderId(c.latestDeliveryOrderId!)}
                        className="inline-flex items-center gap-1 rounded-full border border-[#052E2B] bg-[#F4FBF6] px-2.5 py-1 text-[11px] font-bold text-[#052E2B] transition hover:bg-[#EAF5DE] dark:border-[#D9F976] dark:bg-[#132926] dark:text-[#D9F976]"
                      >
                        <Navigation className="h-3 w-3" />
                        Localisation
                      </button>
                    )}
                    <div className="text-right">
                      <p className="font-mono font-bold tabular-nums">{formatXof(c.total)}</p>
                      <p className="text-xs text-[#5E7470]">{c.orders} cmd</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* EMPLOYEES */}
      {section === 'employees' && (
        <section className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12">
          <form onSubmit={handleCreateEmployee} className="min-w-0 space-y-3 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 lg:col-span-5 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
            <h3 className="text-base font-bold">Ajouter un employé</h3>
            <input type="text" value={empName} onChange={(e) => setEmpName(e.target.value)} placeholder="Nom complet" className="w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3.5 py-2.5 text-sm outline-none dark:border-[#21403C] dark:bg-[#091514]" />
            <select value={empRole} onChange={(e) => setEmpRole(e.target.value as EmployeeRoleTitle)} className="w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3.5 py-2.5 text-sm outline-none dark:border-[#21403C] dark:bg-[#091514]">
              <option value="Pharmacien adjoint">Pharmacien adjoint</option>
              <option value="Préparateur">Préparateur</option>
              <option value="Caissier">Caissier</option>
              <option value="Livreur">Livreur</option>
            </select>
            <input type="email" value={empEmail} onChange={(e) => setEmpEmail(e.target.value)} placeholder="email@officine.sn" className="w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3.5 py-2.5 text-sm outline-none dark:border-[#21403C] dark:bg-[#091514]" />
            <button type="submit" className="w-full rounded-full bg-[#D9F976] py-2.5 text-sm font-bold text-[#052E2B]">Enregistrer l’employé</button>
          </form>

          <div className="min-w-0 space-y-3 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 lg:col-span-7 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
            <h3 className="text-base font-bold">Équipe de {pharmacy.name}</h3>
            {employees.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#5E7470]">Aucun membre ajouté pour le moment.</p>
            ) : (
              employees.map((emp) => (
                <div key={emp.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E3EAE6] px-3.5 py-3 sm:px-4 dark:border-[#1E3B37]">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold">{emp.fullName}</p>
                    <p className="break-all text-xs text-[#5E7470]">{emp.roleTitle} · {emp.email}</p>
                  </div>
                  <button type="button" onClick={() => onToggleEmployee(emp.id)} className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${emp.active ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-slate-200 text-slate-700'}`}>
                    {emp.active ? 'Actif' : 'Suspendu'}
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* PAYMENTS */}
      {section === 'payments' && (
        <section className="min-w-0 space-y-4 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold">Paiements Mobile Money ({transactions.length})</h3>
            <button
              type="button"
              onClick={() => setSection('payment_methods')}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#052E2B] px-3.5 py-2 text-xs font-bold text-[#D9F976] transition hover:bg-[#0B3F3B]"
            >
              <CreditCard className="h-3.5 w-3.5" />
              Configurer mes moyens de paiement
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
            <div className="min-w-0 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs sm:p-3.5 dark:border-emerald-900 dark:bg-emerald-950/40">
              <p className="truncate text-emerald-800 dark:text-emerald-300">Confirmés ({stats.financial.confirmedCount})</p>
              <p className="mt-1 truncate font-mono text-sm font-bold tabular-nums text-emerald-900 dark:text-emerald-200">
                {formatXof(stats.financial.confirmedAmount)}
              </p>
            </div>
            <div className="min-w-0 rounded-2xl border border-amber-200 bg-amber-50/70 p-3 text-xs sm:p-3.5 dark:border-amber-900 dark:bg-amber-950/40">
              <p className="truncate text-amber-800 dark:text-amber-300">En attente ({stats.financial.pendingCount})</p>
              <p className="mt-1 truncate font-mono text-sm font-bold tabular-nums text-amber-900 dark:text-amber-200">
                {formatXof(stats.financial.pendingAmount)}
              </p>
            </div>
            <div className="min-w-0 rounded-2xl border border-rose-200 bg-rose-50/70 p-3 text-xs sm:p-3.5 dark:border-rose-900 dark:bg-rose-950/40">
              <p className="truncate text-rose-800 dark:text-rose-300">Échoués ({stats.financial.failedCount})</p>
              <p className="mt-1 truncate font-mono text-sm font-bold tabular-nums text-rose-900 dark:text-rose-200">
                {formatXof(stats.financial.failedAmount)}
              </p>
            </div>
            <div className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs sm:p-3.5 dark:border-slate-700 dark:bg-slate-900/50">
              <p className="truncate text-slate-700 dark:text-slate-300">Remboursés ({stats.financial.refundedCount})</p>
              <p className="mt-1 truncate font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {formatXof(stats.financial.refundedAmount)}
              </p>
            </div>
          </div>
          {transactions.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#5E7470]">Aucune transaction enregistrée.</p>
          ) : (
            <>
              <div className="space-y-2.5 md:hidden">
                {transactions.map((tx) => {
                  const statusKey = tx.status === 'completed' ? 'confirmed' : tx.status;
                  const meta = PAYMENT_STATUS_META[statusKey] || PAYMENT_STATUS_META.pending;
                  return (
                    <div key={tx.id} className="space-y-1.5 rounded-2xl border border-[#EEF3F1] bg-[#F8FAF9] p-3 text-xs dark:border-[#1A312E] dark:bg-[#091514]">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="break-all font-mono font-bold">{tx.orderRef}</p>
                          <p className="text-[11px] text-[#5E7470]">
                            {getPaymentProviderName(tx.provider)} · {tx.customerPhoneMasked}
                          </p>
                        </div>
                        <span className={`inline-flex shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}>
                          {meta.label}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t border-[#E3EAE6] pt-1.5 dark:border-[#1A312E]">
                        <span className="font-mono font-bold tabular-nums text-[#052E2B] dark:text-[#D9F976]">
                          {formatMoney(tx.amountXof, tx.currency || activeCountry.currency)}
                        </span>
                        <span className="text-[11px] text-[#5E7470]">
                          {tx.paymentFlow === 'manual_transfer'
                            ? 'Manuel'
                            : tx.paymentFlow === 'cash_on_delivery'
                            ? 'Livraison'
                            : tx.mode === 'live'
                            ? 'Réel'
                            : 'Sandbox'}
                          {tx.receiptNumber ? ` · ${tx.receiptNumber}` : ''}
                        </span>
                      </div>
                      {(tx.paymentFlow === 'manual_transfer' || tx.paymentFlow === 'cash_on_delivery') &&
                        tx.status !== 'confirmed' &&
                        tx.status !== 'completed' && (
                          <button
                            type="button"
                            disabled={confirmingTxId === tx.id}
                            onClick={async () => {
                              setConfirmingTxId(tx.id);
                              try {
                                const res = await apiFetchJson<{
                                  payment: { receiptNumber?: string; receipt?: { receiptNumber: string } };
                                }>(`/api/payments/${encodeURIComponent(tx.id)}/confirm-manual`, {
                                  method: 'POST',
                                  auth: 'required',
                                  body: { note: 'Réception vérifiée par le pharmacien.' },
                                });
                                const recNo =
                                  res.payment.receipt?.receiptNumber || res.payment.receiptNumber || `REC-${tx.orderRef}`;
                                if (onConfirmManualPayment) {
                                  await onConfirmManualPayment(tx.id, tx.orderId, recNo);
                                }
                              } finally {
                                setConfirmingTxId(null);
                              }
                            }}
                            className="w-full rounded-full bg-[#D9F976] py-1.5 text-[11px] font-bold text-[#052E2B] disabled:opacity-60"
                          >
                            {confirmingTxId === tx.id ? 'Confirmation…' : 'Confirmer réception'}
                          </button>
                        )}
                    </div>
                  );
                })}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[700px] text-left text-xs">
                  <thead>
                    <tr className="bg-[#F4F6F5] text-[11px] uppercase text-[#5E7470] dark:bg-[#122623]">
                      <th className="rounded-l-xl px-4 py-3">Commande</th>
                      <th className="px-4 py-3">Opérateur</th>
                      <th className="px-4 py-3">Numéro / Réf.</th>
                      <th className="px-4 py-3">Montant</th>
                      <th className="px-4 py-3">Flux</th>
                      <th className="px-4 py-3">Reçu</th>
                      <th className="rounded-r-xl px-4 py-3">Statut / Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF3F1] dark:divide-[#18302C]">
                    {transactions.map((tx) => {
                      const statusKey =
                        tx.status === 'completed' ? 'confirmed' : tx.status;
                      const meta = PAYMENT_STATUS_META[statusKey] || PAYMENT_STATUS_META.pending;
                      const canManualConfirm =
                        (tx.paymentFlow === 'manual_transfer' || tx.paymentFlow === 'cash_on_delivery') &&
                        tx.status !== 'confirmed' &&
                        tx.status !== 'completed';
                      return (
                        <tr key={tx.id}>
                          <td className="px-4 py-3 font-mono font-bold">{tx.orderRef}</td>
                          <td className="px-4 py-3">{getPaymentProviderName(tx.provider)}</td>
                          <td className="px-4 py-3 font-mono">
                            {tx.customerPhoneMasked}
                            {tx.manualTransferRef ? (
                              <span className="block text-[10px] text-[#5E7470]">Réf: {tx.manualTransferRef}</span>
                            ) : null}
                          </td>
                          <td className="px-4 py-3 font-mono font-bold">
                            {formatMoney(tx.amountXof, tx.currency || activeCountry.currency)}
                          </td>
                          <td className="px-4 py-3 uppercase text-[11px] text-[#5E7470]">
                            {tx.paymentFlow === 'manual_transfer'
                              ? 'Manuel'
                              : tx.paymentFlow === 'cash_on_delivery'
                              ? 'Livraison'
                              : tx.mode === 'live'
                              ? 'API Réel'
                              : 'Sandbox'}
                          </td>
                          <td className="px-4 py-3 font-mono">{tx.receiptNumber || '—'}</td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}>
                                {meta.label}
                              </span>
                              {canManualConfirm && (
                                <button
                                  type="button"
                                  disabled={confirmingTxId === tx.id}
                                  onClick={async () => {
                                    setConfirmingTxId(tx.id);
                                    try {
                                      const res = await apiFetchJson<{
                                        payment: { receiptNumber?: string; receipt?: { receiptNumber: string } };
                                      }>(`/api/payments/${encodeURIComponent(tx.id)}/confirm-manual`, {
                                        method: 'POST',
                                        auth: 'required',
                                        body: { note: 'Réception vérifiée par le pharmacien.' },
                                      });
                                      const recNo =
                                        res.payment.receipt?.receiptNumber || res.payment.receiptNumber || `REC-${tx.orderRef}`;
                                      if (onConfirmManualPayment) {
                                        await onConfirmManualPayment(tx.id, tx.orderId, recNo);
                                      }
                                    } finally {
                                      setConfirmingTxId(null);
                                    }
                                  }}
                                  className="rounded-full bg-[#D9F976] px-2.5 py-0.5 text-[10px] font-bold text-[#052E2B]"
                                >
                                  Valider
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {/* PAYMENT METHODS CONFIG */}
      {section === 'payment_methods' && (
        <PharmacyPaymentSettingsPanel
          pharmacy={pharmacy}
          countryConfigs={countryConfigs}
          disabledProviders={disabledProviders}
          onSavePaymentConfig={async (cfg) => {
            if (onSavePaymentConfig) await onSavePaymentConfig(cfg);
            else onUpdatePharmacySettings({ paymentConfig: cfg, enabledPaymentMethods: cfg.enabledProviders });
          }}
        />
      )}

      {/* TAXES & FISCALITY */}
      {section === 'taxes' && (
        <PharmacyTaxSettingsPanel
          pharmacy={pharmacy}
          countryConfigs={countryConfigs}
          orders={orders}
          onSaveTaxConfig={async (cfg) => {
            if (onSaveTaxConfig) await onSaveTaxConfig(cfg);
            else onUpdatePharmacySettings({ taxConfig: cfg });
          }}
        />
      )}

      {/* SUBSCRIPTION */}
      {section === 'subscription' && (
        <SubscriptionCheckoutPanel
          pharmacy={pharmacy}
          subscriptionPlans={subscriptionPlans}
          adminPaymentMethods={adminPaymentMethods}
          subscriptionRequests={subscriptionRequests}
          onSubmitProof={onSubmitSubscriptionProof}
          onSubscriptionActivated={async (updates) => {
            if (onSubscriptionActivated) {
              await onSubscriptionActivated(updates);
            }
          }}
        />
      )}

      {/* REPORTS */}
      {section === 'reports' && (
        <section className="min-w-0 space-y-4 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:space-y-5 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold">Rapports &amp; exports</h3>
              <p className="text-xs text-[#5E7470]">Volume réel des commandes sur {period === '7d' ? '7 jours' : '30 jours'}</p>
            </div>
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
              <button type="button" onClick={exportInventoryCsv} className="rounded-full bg-[#D9F976] px-3 py-2 text-xs font-bold whitespace-nowrap text-[#052E2B] sm:px-4">Export Stock CSV</button>
              <button type="button" onClick={exportSalesCsv} className="rounded-full bg-[#052E2B] px-3 py-2 text-xs font-bold whitespace-nowrap text-white sm:px-4">Export Ventes CSV</button>
            </div>
          </div>
          <div className="h-52 w-full sm:h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={revenueData}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.35} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} allowDecimals={false} width={36} />
                <Tooltip />
                <Bar dataKey="commandes" fill="#052E2B" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* SETTINGS */}
      {section === 'settings' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const targetC = resolvePharmacyCountry(
              { countryCode: settingsForm.countryCode, city: pharmacy.city },
              countryConfigs
            );
            onUpdatePharmacySettings({
              ...settingsForm,
              countryCode: targetC.code,
              currency: targetC.currency,
            });
          }}
          className="w-full min-w-0 max-w-xl space-y-4 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold">Paramètres de l’officine</h3>
            <button
              type="button"
              onClick={() => setSection('payment_methods')}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-1.5 text-[11px] font-bold text-[#052E2B] transition hover:bg-[#EAF5DE] dark:border-[#21403C] dark:bg-[#091514] dark:text-[#D9F976]"
            >
              <CreditCard className="h-3.5 w-3.5" />
              Mes moyens de paiement
            </button>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#5E7470] dark:text-[#8FB0AA]">
              Nom de la pharmacie
            </label>
            <input
              type="text"
              required
              minLength={2}
              value={settingsForm.name}
              onChange={(e) => setSettingsForm((p) => ({ ...p, name: e.target.value }))}
              className="w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3.5 py-2.5 text-sm outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#5E7470] dark:text-[#8FB0AA]">
              Téléphone / WhatsApp (utilisé pour les commandes clients)
            </label>
            <input
              type="tel"
              required
              minLength={6}
              value={settingsForm.phoneBusiness}
              onChange={(e) => setSettingsForm((p) => ({ ...p, phoneBusiness: e.target.value }))}
              placeholder="+229 01 97 00 00 00"
              className="w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3.5 py-2.5 font-mono text-sm outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#5E7470] dark:text-[#8FB0AA]">
              Horaires d’ouverture
            </label>
            <input
              type="text"
              required
              minLength={3}
              value={settingsForm.hours}
              onChange={(e) => setSettingsForm((p) => ({ ...p, hours: e.target.value }))}
              className="w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3.5 py-2.5 text-sm outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#5E7470] dark:text-[#8FB0AA]">
                Frais de livraison (FCFA)
              </label>
              <input
                type="number"
                min={0}
                value={settingsForm.deliveryFeeXof}
                onChange={(e) => setSettingsForm((p) => ({ ...p, deliveryFeeXof: Math.max(0, Number(e.target.value) || 0) }))}
                className="w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3.5 py-2.5 font-mono text-sm outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#5E7470] dark:text-[#8FB0AA]">
                Délai moyen (min)
              </label>
              <input
                type="number"
                min={5}
                value={settingsForm.deliveryTimeMin}
                onChange={(e) => setSettingsForm((p) => ({ ...p, deliveryTimeMin: Math.max(5, Number(e.target.value) || 5) }))}
                className="w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3.5 py-2.5 font-mono text-sm outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514]"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#5E7470] dark:text-[#8FB0AA]">
                Pays d’exploitation (détermine devise, taxes &amp; paiements)
              </label>
              <select
                value={settingsForm.countryCode}
                onChange={(e) => setSettingsForm((p) => ({ ...p, countryCode: e.target.value }))}
                className="w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3.5 py-2.5 text-sm outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514]"
              >
                {countryConfigs.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.currency}) — {c.code}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#5E7470] dark:text-[#8FB0AA]">
                Devise active
              </label>
              <div className="flex h-[42px] items-center rounded-xl border border-[#DCE5E1] bg-[#F2F6F4] px-3.5 font-mono text-sm font-bold text-[#052E2B] dark:border-[#21403C] dark:bg-[#0A1A18] dark:text-[#D9F976]">
                {resolvePharmacyCountry({ countryCode: settingsForm.countryCode, city: pharmacy.city }, countryConfigs).currency}
              </div>
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={settingsForm.isOnDuty} onChange={(e) => setSettingsForm((p) => ({ ...p, isOnDuty: e.target.checked }))} />
            Officine de garde 24h/24
          </label>
          <button
            type="submit"
            className="w-full rounded-full bg-[#D9F976] px-6 py-2.5 text-sm font-bold text-[#052E2B] sm:w-auto"
          >
            Enregistrer
          </button>
        </form>
      )}

      <OrderTrackingMapModal
        open={Boolean(trackingOrderId)}
        mode="patient_for_pharmacy"
        order={pharmacyOrders.find((o) => o.id === trackingOrderId) || null}
        pharmacy={pharmacy}
        userPosition={userPosition}
        liveParticipants={liveParticipants}
        onClose={() => setTrackingOrderId(null)}
        onRefreshLocation={onRefreshLocation}
      />
      <BarcodeQrModal medication={qrMed} pharmacyName={pharmacy.name} onClose={() => setQrMed(null)} />
    </div>
  );
}
