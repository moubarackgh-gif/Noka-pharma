import type { Pharmacy, PlatformSettings, SubscriptionPlan } from '../types';

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  id: 'global',
  appName: 'NokaPharma',
  supportEmail: 'support@nokapharma.africa',
  supportPhone: '+221 33 000 00 00',
  defaultCurrency: 'XOF',
  defaultTrialDays: 14,
  maintenanceMode: false,
  maintenanceMessage: '',
  registrationsOpen: true,
  defaultPlanId: 'pro',
  disabledProviders: [],
  zeroCommissionEnforced: true,
  providerFeeDisclaimer:
    'NokaPharma ne prélève aucune commission (0 %) sur les ventes des pharmacies. Les frais éventuels des prestataires de paiement (FedaPay, Kkiapay, opérateurs Mobile Money ou réseaux cartes) sont distincts et facturés par le prestataire choisi.',
  latestVersion: '',
  minRequiredVersion: '',
  forceUpdate: false,
  updateReleaseNotes: '',
  updateStoreUrl: '',
};

export const SUGGESTED_DEFAULT_PLANS: SubscriptionPlan[] = [
  {
    id: 'essentiel',
    name: 'Essentiel',
    description: 'Idéal pour une officine indépendante qui démarre sa digitalisation.',
    monthlyPriceXof: 19000,
    annualPriceXof: 190000,
    currency: 'XOF',
    maxMedications: 500,
    maxEmployees: 3,
    maxBranches: 1,
    commissionPercent: 0,
    features: [
      'Catalogue & stock en temps réel',
      'Alertes de stock faible et péremption',
      'Gestion des ordonnances privées',
      'Paiements locaux & 0 % commission NokaPharma',
    ],
    active: true,
    highlighted: false,
    sortOrder: 1,
  },
  {
    id: 'pro',
    name: 'Pro',
    description: 'La formule complète pour accélérer vos ventes, livraisons et analyses.',
    monthlyPriceXof: 39000,
    annualPriceXof: 390000,
    currency: 'XOF',
    maxMedications: 5000,
    maxEmployees: 15,
    maxBranches: 1,
    commissionPercent: 0,
    features: [
      'Tout le plan Essentiel (0 % commission)',
      'Avantage Pro : Ajout intelligent & scan photo IA',
      'Suivi livreurs OTP & carte en direct',
      'Codes-barres / QR & traçabilité par lots',
      'Rapports fiscaux, ventes & export CSV',
      'Assistant IA NokaPharma inclus',
    ],
    badgeLabel: 'Populaire · IA',
    active: true,
    highlighted: true,
    sortOrder: 2,
  },
  {
    id: 'gemini-max',
    name: 'Gemini IA Max',
    description: 'Exploitez Gemini à son plein potentiel : raisonnement approfondi, mémoire étendue et analyses complètes pour vos équipes et patients.',
    monthlyPriceXof: 59000,
    annualPriceXof: 590000,
    currency: 'XOF',
    maxMedications: 15000,
    maxEmployees: 30,
    maxBranches: 3,
    commissionPercent: 0,
    features: [
      'Tout le plan Pro inclus (0 % commission)',
      'Gemini plein potentiel : raisonnement approfondi',
      'Mémoire conversationnelle étendue (20 échanges)',
      'Ajout intelligent & scan photo haute précision',
      'Analyse avancée stocks, ruptures & péremptions',
      'Quotas IA prioritaires (3× plus rapides)',
      'Conseils DCI approfondis & support prioritaire',
    ],
    badgeLabel: 'IA Complète',
    active: true,
    highlighted: true,
    sortOrder: 3,
  },
  {
    id: 'reseau',
    name: 'Réseau',
    description: 'Conçu pour les groupes et chaînes multi-officines à grande échelle.',
    monthlyPriceXof: 89000,
    annualPriceXof: 890000,
    currency: 'XOF',
    maxMedications: 0,
    maxEmployees: 0,
    maxBranches: 10,
    commissionPercent: 0,
    features: [
      'Tout le plan Gemini IA Max inclus',
      'Produits & collaborateurs illimités',
      'Pilotage multi-succursales & multi-pays',
      'Commission NokaPharma : 0 % sur les ventes',
      'Support prioritaire dédié',
    ],
    badgeLabel: 'Multi-sites',
    active: true,
    highlighted: false,
    sortOrder: 4,
  },
];

/**
 * Fusionne les offres actives enregistrées dans Firestore avec les offres par défaut
 * manquantes (par exemple `gemini-max` lorsqu'un catalogue existant a été créé avant l'ajout).
 * Respecte strictement les prix/textes personnalisés par l'admin ainsi que toute désactivation
 * explicite (`active: false` dans Firestore).
 */
export function resolveVisiblePlans(subscriptionPlans: SubscriptionPlan[]): SubscriptionPlan[] {
  const knownIds = new Set<string>();
  const visible: SubscriptionPlan[] = [];

  for (const plan of subscriptionPlans) {
    const idKey = plan.id.toLowerCase();
    knownIds.add(idKey);
    if (plan.active !== false) {
      visible.push(plan);
    }
  }

  for (const def of SUGGESTED_DEFAULT_PLANS) {
    if (!knownIds.has(def.id.toLowerCase())) {
      visible.push(def);
    }
  }

  return visible.sort((a, b) => a.sortOrder - b.sortOrder || a.monthlyPriceXof - b.monthlyPriceXof);
}

export function slugifyPlanId(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base || `offre-${Date.now().toString(36).slice(-5)}`;
}

export function formatQuota(limit: number, unit: string): string {
  if (limit <= 0) return `${unit} illimités`;
  return `${limit.toLocaleString('fr-FR')} ${unit}`;
}

export function computeAnnualSavingsPercent(monthlyPrice: number, annualPrice: number): number {
  if (monthlyPrice <= 0 || annualPrice <= 0) return 0;
  const fullYear = monthlyPrice * 12;
  if (annualPrice >= fullYear) return 0;
  return Math.round(((fullYear - annualPrice) / fullYear) * 100);
}

export function formatPlanCurrency(amount: number, currency = 'XOF'): string {
  const rounded = Math.round(amount).toLocaleString('fr-FR');
  if (currency === 'XOF' || currency === 'XAF') return `${rounded} FCFA`;
  return `${rounded} ${currency}`;
}

export interface PlanMrrRow {
  planId: string;
  name: string;
  monthlyPriceXof: number;
  currency: string;
  pharmaciesCount: number;
  estimatedMrrXof: number;
  active: boolean;
}

export function computeSubscriptionMrr(
  pharmacies: Pick<Pharmacy, 'plan'>[],
  plans: SubscriptionPlan[]
): { rows: PlanMrrRow[]; totalEstimatedMrrXof: number } {
  const counts = new Map<string, number>();
  for (const ph of pharmacies) {
    const key = (ph.plan || 'pro').toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
  }

  const rows: PlanMrrRow[] = plans.map((plan) => {
    const c = counts.get(plan.id.toLowerCase()) || 0;
    counts.delete(plan.id.toLowerCase());
    return {
      planId: plan.id,
      name: plan.name,
      monthlyPriceXof: plan.monthlyPriceXof,
      currency: plan.currency,
      pharmaciesCount: c,
      estimatedMrrXof: c * plan.monthlyPriceXof,
      active: plan.active,
    };
  });

  // Inclure d'éventuelles officines dont la formule n'existe plus dans le catalogue actif
  for (const [orphanId, c] of counts.entries()) {
    rows.push({
      planId: orphanId,
      name: `${orphanId} (hors catalogue)`,
      monthlyPriceXof: 0,
      currency: 'XOF',
      pharmaciesCount: c,
      estimatedMrrXof: 0,
      active: false,
    });
  }

  const totalEstimatedMrrXof = rows.reduce((sum, r) => sum + r.estimatedMrrXof, 0);
  return { rows, totalEstimatedMrrXof };
}

export interface SubscriptionHealth {
  status: 'active' | 'expiring_soon' | 'expired' | 'trial';
  urgency: 'none' | 'warning' | 'critical' | 'expired';
  daysRemaining: number | null;
  endsAtIso: string | null;
  progressPercent: number;
  label: string;
}

export function getSubscriptionHealth(
  pharmacy: Pick<Pharmacy, 'subscriptionEndsAt' | 'subscriptionCycle' | 'subscriptionStatus' | 'plan'> | null | undefined,
  nowMs = Date.now()
): SubscriptionHealth {
  if (!pharmacy || !pharmacy.subscriptionEndsAt) {
    return {
      status: pharmacy?.subscriptionStatus === 'active' ? 'active' : 'trial',
      urgency: 'none',
      daysRemaining: null,
      endsAtIso: null,
      progressPercent: 100,
      label: pharmacy?.subscriptionStatus === 'active' ? 'Actif' : 'Actif — échéance à définir',
    };
  }

  const endMs = Date.parse(pharmacy.subscriptionEndsAt);
  if (!Number.isFinite(endMs)) {
    return {
      status: 'active',
      urgency: 'none',
      daysRemaining: null,
      endsAtIso: null,
      progressPercent: 100,
      label: 'Actif',
    };
  }

  const totalDays = pharmacy.subscriptionCycle === 'annual' ? 365 : 30;
  const diffDays = Math.ceil((endMs - nowMs) / (1000 * 60 * 60 * 24));
  const progressPercent = Math.max(0, Math.min(100, Math.round((Math.max(0, diffDays) / totalDays) * 100)));

  if (diffDays <= 0) {
    return {
      status: 'expired',
      urgency: 'expired',
      daysRemaining: diffDays,
      endsAtIso: pharmacy.subscriptionEndsAt,
      progressPercent: 0,
      label: 'Abonnement expiré',
    };
  }
  if (diffDays <= 3) {
    return {
      status: 'expiring_soon',
      urgency: 'critical',
      daysRemaining: diffDays,
      endsAtIso: pharmacy.subscriptionEndsAt,
      progressPercent,
      label: `Expire dans ${diffDays} jour${diffDays > 1 ? 's' : ''}`,
    };
  }
  if (diffDays <= 7) {
    return {
      status: 'expiring_soon',
      urgency: 'warning',
      daysRemaining: diffDays,
      endsAtIso: pharmacy.subscriptionEndsAt,
      progressPercent,
      label: `Expire dans ${diffDays} jours`,
    };
  }
  return {
    status: 'active',
    urgency: 'none',
    daysRemaining: diffDays,
    endsAtIso: pharmacy.subscriptionEndsAt,
    progressPercent,
    label: `${diffDays} jours restants`,
  };
}

