import type {
  Medication,
  MobileMoneyProvider,
  OrderStatus,
  PaymentSessionStatus,
  Pharmacy,
  StockMovementType,
} from '../types';

import { ADMIN_EMAILS, INITIAL_ADMIN_EMAIL, isAdminEmail } from '../shared/apiContracts';

export const ADMIN_EMAIL = INITIAL_ADMIN_EMAIL;
export { ADMIN_EMAILS, isAdminEmail };

export { formatMoney } from './countryEngine';

export function formatXof(amount: number): string {
  return `${Math.round(amount).toLocaleString('fr-FR')} FCFA`;
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function maskPhoneNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 6) return '•• ••• ••';
  return `${digits.slice(0, 2)} ••• ${digits.slice(-4, -2)} ${digits.slice(-2)}`;
}

export function computeDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (v: number) => (v * Math.PI) / 180;
  const r = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(r * c * 10) / 10;
}

export function isExpired(expiryDate: string): boolean {
  const target = new Date(expiryDate);
  if (Number.isNaN(target.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return target.getTime() < today.getTime();
}

export function isExpiringSoon(expiryDate: string, daysThreshold = 90): boolean {
  const target = new Date(expiryDate);
  if (Number.isNaN(target.getTime())) return false;
  const now = new Date();
  const diffDays = (target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24);
  return diffDays >= 0 && diffDays <= daysThreshold;
}

export type MedicationStockState = 'expired' | 'out' | 'low' | 'in_stock';

export function getMedicationStockState(med: Pick<Medication, 'stockQty' | 'lowStockThreshold' | 'expiryDate' | 'blockedExpired'>): MedicationStockState {
  if (med.blockedExpired || isExpired(med.expiryDate)) return 'expired';
  if (med.stockQty <= 0) return 'out';
  if (med.stockQty <= med.lowStockThreshold) return 'low';
  return 'in_stock';
}

export function getBarcodeValue(med: Pick<Medication, 'barcode' | 'batchNumber' | 'id'>): string {
  if (med.barcode && med.barcode.trim().length > 0) return med.barcode.trim();
  const cleanBatch = med.batchNumber.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8);
  return `NK-${cleanBatch || 'LOT01'}`;
}

export type PharmacyOpenState = 'open' | 'closed' | 'on_duty' | 'unmarked';

export interface PharmacyOpenStatusInfo {
  state: PharmacyOpenState;
  isOpen: boolean;
  label: string;
  shortLabel: string;
  badgeClass: string;
  dotClass: string;
}

export function getPharmacyOpenStatus(
  pharmacy: Pick<Pharmacy, 'isOpenNow' | 'isOnDuty' | 'statusChangedAt'>
): PharmacyOpenStatusInfo {
  if (pharmacy.isOpenNow === false) {
    return {
      state: 'closed',
      isOpen: false,
      label: 'Fermée',
      shortLabel: 'Fermée',
      badgeClass:
        'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300',
      dotClass: 'bg-rose-500',
    };
  }
  if (pharmacy.isOpenNow === true) {
    return {
      state: 'open',
      isOpen: true,
      label: pharmacy.isOnDuty ? 'Ouverte · De garde 24h' : 'Ouverte',
      shortLabel: 'Ouverte',
      badgeClass:
        'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300',
      dotClass: 'bg-emerald-500',
    };
  }
  if (pharmacy.isOnDuty) {
    return {
      state: 'on_duty',
      isOpen: true,
      label: 'De garde 24h/24',
      shortLabel: 'De garde',
      badgeClass:
        'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300',
      dotClass: 'bg-amber-500',
    };
  }
  return {
    state: 'unmarked',
    isOpen: false,
    label: 'Non pointée',
    shortLabel: 'Horaires',
    badgeClass:
      'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300',
    dotClass: 'bg-slate-400',
  };
}

export function formatClockTime(iso?: string): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function normalizePhoneForDial(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 6) return null;
  return hasPlus ? `+${digits}` : digits;
}

export function buildPharmacyCallUrl(phoneBusiness?: string): string | null {
  const dial = normalizePhoneForDial(phoneBusiness);
  return dial ? `tel:${dial}` : null;
}

export function buildPharmacyWhatsAppUrl(
  pharmacy: Pick<Pharmacy, 'phoneBusiness' | 'name'>,
  message: string
): string | null {
  const digits = (pharmacy.phoneBusiness || '').replace(/\D/g, '');
  if (digits.length < 8) return null;
  const text = encodeURIComponent(message.trim());
  return `https://wa.me/${digits}?text=${text}`;
}

export function buildPharmacySmsUrl(
  phoneBusiness: string | undefined,
  message: string
): string | null {
  const dial = normalizePhoneForDial(phoneBusiness);
  if (!dial) return null;
  return `sms:${dial}?body=${encodeURIComponent(message.trim())}`;
}

export function buildGoogleMapsDirectionsUrl(
  pharmacy: Pick<Pharmacy, 'lat' | 'lng' | 'name' | 'address' | 'city'>
): string {
  if (
    Number.isFinite(pharmacy.lat) &&
    Number.isFinite(pharmacy.lng) &&
    (Math.abs(pharmacy.lat) > 0.001 || Math.abs(pharmacy.lng) > 0.001)
  ) {
    return `https://www.google.com/maps/search/?api=1&query=${pharmacy.lat},${pharmacy.lng}`;
  }
  const fallback = encodeURIComponent(`${pharmacy.name} ${pharmacy.address} ${pharmacy.city}`);
  return `https://www.google.com/maps/search/?api=1&query=${fallback}`;
}

export function buildRouteDirectionsUrl(params: {
  destinationLat: number;
  destinationLng: number;
  originLat?: number;
  originLng?: number;
  travelMode?: 'driving' | 'walking';
}): string {
  const mode = params.travelMode || 'driving';
  const base = `https://www.google.com/maps/dir/?api=1&destination=${params.destinationLat},${params.destinationLng}&travelmode=${mode}`;
  if (
    typeof params.originLat === 'number' &&
    typeof params.originLng === 'number' &&
    Number.isFinite(params.originLat) &&
    Number.isFinite(params.originLng)
  ) {
    return `${base}&origin=${params.originLat},${params.originLng}`;
  }
  return base;
}

export function buildMedicationInquiryMessage(
  medication: Pick<Medication, 'name' | 'dosage' | 'priceXof'>,
  pharmacy: Pick<Pharmacy, 'name'>
): string {
  const dosage = medication.dosage ? ` (${medication.dosage})` : '';
  return `Bonjour ${pharmacy.name}, je souhaite commander / vérifier la disponibilité et une livraison pour : ${medication.name}${dosage} affiché à ${formatXof(medication.priceXof)} sur NokaPharma.`;
}

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; colorClass: string; badgeClass: string; stepIndex: number }
> = {
  pending: {
    label: 'Confirmée',
    colorClass: 'text-amber-700 dark:text-amber-300',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
    stepIndex: 0,
  },
  preparing: {
    label: 'Préparation',
    colorClass: 'text-[#052E2B] dark:text-[#D9F976]',
    badgeClass: 'bg-[#EEF6F4] text-[#052E2B] border-[#CBE0DA] dark:bg-[#0B3F3B] dark:text-[#D9F976] dark:border-[#1B5751]',
    stepIndex: 1,
  },
  in_transit: {
    label: 'Coursier en route',
    colorClass: 'text-sky-700 dark:text-sky-300',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/60',
    stepIndex: 2,
  },
  delivered: {
    label: 'Livrée',
    colorClass: 'text-emerald-700 dark:text-emerald-300',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
    stepIndex: 3,
  },
  cancelled: {
    label: 'Annulée',
    colorClass: 'text-rose-700 dark:text-rose-300',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60',
    stepIndex: -1,
  },
};

export const PAYMENT_STATUS_META: Record<
  PaymentSessionStatus,
  { label: string; badgeClass: string; isConfirmed: boolean }
> = {
  awaiting_provider: {
    label: 'En attente opérateur',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
    isConfirmed: false,
  },
  pending: {
    label: 'En cours',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
    isConfirmed: false,
  },
  pending_confirmation: {
    label: 'Validation opérateur',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/60',
    isConfirmed: false,
  },
  confirmed: {
    label: 'Confirmé serveur',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
    isConfirmed: true,
  },
  paid: {
    label: 'Confirmé',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
    isConfirmed: true,
  },
  failed: {
    label: 'Échoué',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60',
    isConfirmed: false,
  },
  refunded: {
    label: 'Remboursé',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800/70 dark:text-slate-200 dark:border-slate-600',
    isConfirmed: false,
  },
};

export const STOCK_MOVEMENT_META: Record<
  StockMovementType,
  { label: string; badgeClass: string }
> = {
  in: {
    label: 'Entrée lot',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
  },
  out: {
    label: 'Sortie manuelle',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/70 dark:text-slate-300 dark:border-slate-700',
  },
  sale: {
    label: 'Vente',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/60',
  },
  adjustment: {
    label: 'Ajustement',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
  },
  expired_block: {
    label: 'Blocage péremption',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60',
  },
};

export const MOBILE_MONEY_META: Record<
  MobileMoneyProvider,
  { name: string; shortLabel: string; color: string; prefix: string; note: string; isGateway?: boolean }
> = {
  fedapay: {
    name: 'FedaPay',
    shortLabel: 'FedaPay',
    color: '#2563EB',
    prefix: 'Mobile Money & Carte',
    note: 'Passerelle API sécurisée MTN, Moov, Celtiis et carte via FedaPay',
    isGateway: true,
  },
  kkiapay: {
    name: 'Kkiapay',
    shortLabel: 'Kkiapay',
    color: '#DC2626',
    prefix: 'Mobile Money & Carte',
    note: 'Passerelle API instantanée Mobile Money et carte via Kkiapay',
    isGateway: true,
  },
  mtn_momo: {
    name: 'MTN Mobile Money',
    shortLabel: 'MTN MoMo',
    color: '#EAB308',
    prefix: 'BJ · CI · CM',
    note: 'API MTN MoMo (si clés actives) ou transfert manuel vérifié par l’officine',
  },
  moov_money: {
    name: 'Moov Money',
    shortLabel: 'Moov Money',
    color: '#0284C7',
    prefix: 'BJ · CI',
    note: 'API Moov Money (si clés actives) ou transfert manuel vérifié par l’officine',
  },
  orange_money: {
    name: 'Orange Money',
    shortLabel: 'Orange Money',
    color: '#EA580C',
    prefix: 'SN · CI · CM · CD',
    note: 'API Orange Money (si clés actives) ou transfert manuel vérifié par l’officine',
  },
  wave: {
    name: 'Wave',
    shortLabel: 'Wave',
    color: '#06B6D4',
    prefix: 'SN · CI',
    note: 'API Wave Checkout (si clés actives) ou transfert manuel vérifié par l’officine',
  },
  mpesa: {
    name: 'M-Pesa',
    shortLabel: 'M-Pesa',
    color: '#16A34A',
    prefix: 'KE · CD',
    note: 'API M-Pesa STK Push (si clés actives) ou transfert manuel vérifié par l’officine',
  },
  airtel_money: {
    name: 'Airtel Money',
    shortLabel: 'Airtel Money',
    color: '#B91C1C',
    prefix: 'KE · CD',
    note: 'API Airtel Money (si clés actives) ou transfert manuel vérifié par l’officine',
  },
  card: {
    name: 'Carte bancaire',
    shortLabel: 'Carte',
    color: '#334155',
    prefix: 'Visa / Mastercard',
    note: 'Paiement par carte bancaire via passerelle autorisée',
    isGateway: true,
  },
  cash_on_delivery: {
    name: 'Paiement à la livraison',
    shortLabel: 'À la livraison',
    color: '#059669',
    prefix: 'Espèces / Mobile',
    note: 'Règlement direct au livreur ou au comptoir lors de la remise',
  },
};

export function getPaymentProviderName(provider?: string | null): string {
  if (!provider) return 'Paiement';
  if (provider in MOBILE_MONEY_META) {
    return MOBILE_MONEY_META[provider as MobileMoneyProvider].name;
  }
  return provider;
}

export function downloadCsvFile(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
  const csv = [headers.map(escapeCell).join(';'), ...rows.map((r) => r.map(escapeCell).join(';'))].join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
