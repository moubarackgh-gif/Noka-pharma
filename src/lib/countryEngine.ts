import type {
  PaymentFlowType,
  TaxBreakdownSnapshot,
  TaxCategory,
} from '../shared/apiContracts';
import type {
  CartItem,
  CityName,
  CountryConfig,
  CountryTaxRule,
  DeliveryMode,
  Medication,
  MobileMoneyProvider,
  Pharmacy,
  PharmacyPaymentConfig,
  PharmacyTaxConfig,
} from '../types';

export const TAX_CATEGORY_LABELS: Record<TaxCategory, string> = {
  standard: 'Taux standard (TVA)',
  reduced: 'Taux réduit',
  medical_essential: 'Médicament essentiel',
  exempt: 'Exonéré de taxe',
};

export const UNVERIFIED_TAX_NOTE =
  'Taux non encore vérifié : configurez les taux légaux officiels auprès de votre autorité fiscale locale avant facturation.';

export function createEmptyTaxRule(note = UNVERIFIED_TAX_NOTE): CountryTaxRule {
  return {
    enabled: false,
    standardVatPercent: 0,
    reducedVatPercent: 0,
    additionalTaxLabel: '',
    additionalTaxPercent: 0,
    applyTaxToDelivery: false,
    exemptCategories: [],
    exemptTaxCategories: ['exempt'],
    verifiedByAdmin: false,
    officialSourceNote: note,
  };
}

/**
 * Configuration multi-pays par défaut couvrant l'ensemble des 54 pays souverains d'Afrique.
 * Les 6 pays historiques (SN, CI, CM, BJ, KE, CD) restent intacts en tête de liste.
 * Aucun taux fiscal n'est inventé : chaque taux démarre à 0 % (non vérifié) afin que
 * l'administrateur et chaque pharmacie renseignent les règles officielles vérifiées.
 * Chaque pays peut être activé (disponible) ou désactivé (indisponible) depuis la console admin.
 */
function buildAfricanCountry(params: {
  code: string;
  name: string;
  city: string;
  currency: string;
  phonePrefix: string;
  providers: MobileMoneyProvider[];
  defaultDeliveryFee: number;
  regulator?: string;
  taxAuthority?: string;
}): CountryConfig {
  const apiProviders = params.providers.filter((p) => p !== 'cash_on_delivery');
  const manualProviders = apiProviders.filter(
    (p) => p !== 'card' && p !== 'fedapay' && p !== 'kkiapay'
  );
  const taxAuthority = params.taxAuthority || `Administration fiscale (${params.name})`;
  return {
    code: params.code,
    name: params.name,
    city: params.city,
    currency: params.currency,
    phonePrefix: params.phonePrefix,
    regulator: params.regulator || `Autorité sanitaire (${params.name})`,
    taxAuthority,
    providers: params.providers,
    apiProviders,
    manualProviders,
    supportsCod: params.providers.includes('cash_on_delivery'),
    defaultDeliveryFee: params.defaultDeliveryFee,
    defaultDeliveryRadiusKm: 8,
    taxRule: createEmptyTaxRule(
      `À vérifier auprès de ${taxAuthority} (régime TVA et exonérations santé).`
    ),
    active: true,
  };
}

export const DEFAULT_COUNTRIES_CONFIG: CountryConfig[] = [
  {
    code: 'SN',
    name: 'Sénégal',
    city: 'Dakar',
    currency: 'XOF',
    phonePrefix: '+221',
    regulator: 'ARP / DP Sénégal',
    taxAuthority: 'DGID Sénégal',
    providers: ['orange_money', 'wave', 'fedapay', 'kkiapay', 'card', 'cash_on_delivery'],
    apiProviders: ['orange_money', 'wave', 'fedapay', 'kkiapay', 'card'],
    manualProviders: ['orange_money', 'wave'],
    supportsCod: true,
    defaultDeliveryFee: 1000,
    defaultDeliveryRadiusKm: 8,
    taxRule: createEmptyTaxRule(
      'À vérifier auprès de la DGID Sénégal (médicaments essentiels / TVA officinale).'
    ),
    active: true,
  },
  {
    code: 'CI',
    name: 'Côte d’Ivoire',
    city: 'Abidjan',
    currency: 'XOF',
    phonePrefix: '+225',
    regulator: 'AIRP Côte d’Ivoire',
    taxAuthority: 'DGI Côte d’Ivoire',
    providers: [
      'mtn_momo',
      'moov_money',
      'orange_money',
      'wave',
      'fedapay',
      'kkiapay',
      'card',
      'cash_on_delivery',
    ],
    apiProviders: ['mtn_momo', 'moov_money', 'orange_money', 'wave', 'fedapay', 'kkiapay', 'card'],
    manualProviders: ['mtn_momo', 'moov_money', 'orange_money', 'wave'],
    supportsCod: true,
    defaultDeliveryFee: 1000,
    defaultDeliveryRadiusKm: 10,
    taxRule: createEmptyTaxRule(
      'À vérifier auprès de la DGI Côte d’Ivoire (régime TVA et exonérations santé).'
    ),
    active: true,
  },
  {
    code: 'CM',
    name: 'Cameroun',
    city: 'Douala',
    currency: 'XAF',
    phonePrefix: '+237',
    regulator: 'DPML Cameroun',
    taxAuthority: 'DGI Cameroun',
    providers: ['mtn_momo', 'orange_money', 'fedapay', 'card', 'cash_on_delivery'],
    apiProviders: ['mtn_momo', 'orange_money', 'fedapay', 'card'],
    manualProviders: ['mtn_momo', 'orange_money'],
    supportsCod: true,
    defaultDeliveryFee: 1000,
    defaultDeliveryRadiusKm: 8,
    taxRule: createEmptyTaxRule(
      'À vérifier auprès de la DGI Cameroun (TVA, centimes additionnels et exonérations).'
    ),
    active: true,
  },
  {
    code: 'BJ',
    name: 'Bénin',
    city: 'Cotonou',
    currency: 'XOF',
    phonePrefix: '+229',
    regulator: 'ABMed Bénin',
    taxAuthority: 'DGI Bénin',
    providers: ['mtn_momo', 'moov_money', 'kkiapay', 'fedapay', 'card', 'cash_on_delivery'],
    apiProviders: ['mtn_momo', 'moov_money', 'kkiapay', 'fedapay', 'card'],
    manualProviders: ['mtn_momo', 'moov_money'],
    supportsCod: true,
    defaultDeliveryFee: 1000,
    defaultDeliveryRadiusKm: 8,
    taxRule: createEmptyTaxRule(
      'À vérifier auprès de la DGI Bénin (e-MECeF / régime TVA produits pharmaceutiques).'
    ),
    active: true,
  },
  {
    code: 'KE',
    name: 'Kenya',
    city: 'Nairobi',
    currency: 'KES',
    phonePrefix: '+254',
    regulator: 'PPB Kenya',
    taxAuthority: 'KRA Kenya',
    providers: ['mpesa', 'airtel_money', 'card', 'cash_on_delivery'],
    apiProviders: ['mpesa', 'airtel_money', 'card'],
    manualProviders: ['mpesa', 'airtel_money'],
    supportsCod: true,
    defaultDeliveryFee: 250,
    defaultDeliveryRadiusKm: 10,
    taxRule: createEmptyTaxRule(
      'To verify with KRA Kenya (VAT status for prescription & essential medicines).'
    ),
    active: true,
  },
  {
    code: 'CD',
    name: 'RD Congo',
    city: 'Kinshasa',
    currency: 'CDF',
    phonePrefix: '+243',
    regulator: 'ACOREP RDC',
    taxAuthority: 'DGI RDC',
    providers: ['mpesa', 'airtel_money', 'orange_money', 'card', 'cash_on_delivery'],
    apiProviders: ['mpesa', 'airtel_money', 'orange_money', 'card'],
    manualProviders: ['mpesa', 'airtel_money', 'orange_money'],
    supportsCod: true,
    defaultDeliveryFee: 5000,
    defaultDeliveryRadiusKm: 10,
    taxRule: createEmptyTaxRule(
      'À vérifier auprès de la DGI RDC (régime TVA et exonérations médicales).'
    ),
    active: true,
  },
  buildAfricanCountry({ code: 'ZA', name: 'Afrique du Sud', city: 'Johannesburg', currency: 'ZAR', phonePrefix: '+27', providers: ['card', 'cash_on_delivery'], defaultDeliveryFee: 45, regulator: 'SAHPRA', taxAuthority: 'SARS' }),
  buildAfricanCountry({ code: 'DZ', name: 'Algérie', city: 'Alger', currency: 'DZD', phonePrefix: '+213', providers: ['card', 'cash_on_delivery'], defaultDeliveryFee: 350, regulator: 'ANPP Algérie', taxAuthority: 'DGI Algérie' }),
  buildAfricanCountry({ code: 'AO', name: 'Angola', city: 'Luanda', currency: 'AOA', phonePrefix: '+244', providers: ['card', 'cash_on_delivery'], defaultDeliveryFee: 1500, regulator: 'ARMED Angola', taxAuthority: 'AGT Angola' }),
  buildAfricanCountry({ code: 'BW', name: 'Botswana', city: 'Gaborone', currency: 'BWP', phonePrefix: '+267', providers: ['orange_money', 'card', 'cash_on_delivery'], defaultDeliveryFee: 35, regulator: 'BoMRA', taxAuthority: 'BURS' }),
  buildAfricanCountry({ code: 'BF', name: 'Burkina Faso', city: 'Ouagadougou', currency: 'XOF', phonePrefix: '+226', providers: ['orange_money', 'moov_money', 'wave', 'fedapay', 'card', 'cash_on_delivery'], defaultDeliveryFee: 1000, regulator: 'ANRP Burkina', taxAuthority: 'DGI Burkina' }),
  buildAfricanCountry({ code: 'BI', name: 'Burundi', city: 'Gitega', currency: 'BIF', phonePrefix: '+257', providers: ['card', 'cash_on_delivery'], defaultDeliveryFee: 5000, regulator: 'ABREMA', taxAuthority: 'OBR Burundi' }),
  buildAfricanCountry({ code: 'CV', name: 'Cap-Vert', city: 'Praia', currency: 'CVE', phonePrefix: '+238', providers: ['card', 'cash_on_delivery'], defaultDeliveryFee: 250, regulator: 'ERIS Cap-Vert', taxAuthority: 'DNRE Cap-Vert' }),
  buildAfricanCountry({ code: 'KM', name: 'Comores', city: 'Moroni', currency: 'KMF', phonePrefix: '+269', providers: ['card', 'cash_on_delivery'], defaultDeliveryFee: 1000, regulator: 'ANM Comores', taxAuthority: 'AGID Comores' }),
  buildAfricanCountry({ code: 'CG', name: 'Congo', city: 'Brazzaville', currency: 'XAF', phonePrefix: '+242', providers: ['mtn_momo', 'airtel_money', 'card', 'cash_on_delivery'], defaultDeliveryFee: 1000, regulator: 'DPML Congo', taxAuthority: 'DGID Congo' }),
  buildAfricanCountry({ code: 'DJ', name: 'Djibouti', city: 'Djibouti', currency: 'DJF', phonePrefix: '+253', providers: ['card', 'cash_on_delivery'], defaultDeliveryFee: 500, regulator: 'Autorité sanitaire Djibouti', taxAuthority: 'DGI Djibouti' }),
  buildAfricanCountry({ code: 'EG', name: 'Égypte', city: 'Le Caire', currency: 'EGP', phonePrefix: '+20', providers: ['card', 'cash_on_delivery'], defaultDeliveryFee: 40, regulator: 'EDA Égypte', taxAuthority: 'ETA Égypte' }),
  buildAfricanCountry({ code: 'ER', name: 'Érythrée', city: 'Asmara', currency: 'ERN', phonePrefix: '+291', providers: ['cash_on_delivery'], defaultDeliveryFee: 50 }),
  buildAfricanCountry({ code: 'SZ', name: 'Eswatini', city: 'Mbabane', currency: 'SZL', phonePrefix: '+268', providers: ['mtn_momo', 'card', 'cash_on_delivery'], defaultDeliveryFee: 40 }),
  buildAfricanCountry({ code: 'ET', name: 'Éthiopie', city: 'Addis-Abeba', currency: 'ETB', phonePrefix: '+251', providers: ['mpesa', 'card', 'cash_on_delivery'], defaultDeliveryFee: 150, regulator: 'EFDA Éthiopie', taxAuthority: 'Ministry of Revenues' }),
  buildAfricanCountry({ code: 'GA', name: 'Gabon', city: 'Libreville', currency: 'XAF', phonePrefix: '+241', providers: ['airtel_money', 'moov_money', 'card', 'cash_on_delivery'], defaultDeliveryFee: 1500, regulator: 'DPM Gabon', taxAuthority: 'DGI Gabon' }),
  buildAfricanCountry({ code: 'GM', name: 'Gambie', city: 'Banjul', currency: 'GMD', phonePrefix: '+220', providers: ['wave', 'card', 'cash_on_delivery'], defaultDeliveryFee: 150, regulator: 'MCA Gambie', taxAuthority: 'GRA Gambie' }),
  buildAfricanCountry({ code: 'GH', name: 'Ghana', city: 'Accra', currency: 'GHS', phonePrefix: '+233', providers: ['mtn_momo', 'airtel_money', 'card', 'cash_on_delivery'], defaultDeliveryFee: 25, regulator: 'FDA Ghana', taxAuthority: 'GRA Ghana' }),
  buildAfricanCountry({ code: 'GN', name: 'Guinée', city: 'Conakry', currency: 'GNF', phonePrefix: '+224', providers: ['orange_money', 'mtn_momo', 'card', 'cash_on_delivery'], defaultDeliveryFee: 15000, regulator: 'DNPM Guinée', taxAuthority: 'DGI Guinée' }),
  buildAfricanCountry({ code: 'GW', name: 'Guinée-Bissau', city: 'Bissau', currency: 'XOF', phonePrefix: '+245', providers: ['orange_money', 'mtn_momo', 'cash_on_delivery'], defaultDeliveryFee: 1000 }),
  buildAfricanCountry({ code: 'GQ', name: 'Guinée équatoriale', city: 'Malabo', currency: 'XAF', phonePrefix: '+240', providers: ['card', 'cash_on_delivery'], defaultDeliveryFee: 1500 }),
  buildAfricanCountry({ code: 'LS', name: 'Lesotho', city: 'Maseru', currency: 'LSL', phonePrefix: '+266', providers: ['mpesa', 'cash_on_delivery'], defaultDeliveryFee: 40 }),
  buildAfricanCountry({ code: 'LR', name: 'Liberia', city: 'Monrovia', currency: 'LRD', phonePrefix: '+231', providers: ['mtn_momo', 'orange_money', 'cash_on_delivery'], defaultDeliveryFee: 500 }),
  buildAfricanCountry({ code: 'LY', name: 'Libye', city: 'Tripoli', currency: 'LYD', phonePrefix: '+218', providers: ['cash_on_delivery'], defaultDeliveryFee: 15 }),
  buildAfricanCountry({ code: 'MG', name: 'Madagascar', city: 'Antananarivo', currency: 'MGA', phonePrefix: '+261', providers: ['orange_money', 'airtel_money', 'card', 'cash_on_delivery'], defaultDeliveryFee: 8000, regulator: 'AMMP Madagascar', taxAuthority: 'DGI Madagascar' }),
  buildAfricanCountry({ code: 'MW', name: 'Malawi', city: 'Lilongwe', currency: 'MWK', phonePrefix: '+265', providers: ['airtel_money', 'card', 'cash_on_delivery'], defaultDeliveryFee: 3000, regulator: 'PMRA Malawi', taxAuthority: 'MRA Malawi' }),
  buildAfricanCountry({ code: 'ML', name: 'Mali', city: 'Bamako', currency: 'XOF', phonePrefix: '+223', providers: ['orange_money', 'moov_money', 'wave', 'fedapay', 'card', 'cash_on_delivery'], defaultDeliveryFee: 1000, regulator: 'DPM Mali', taxAuthority: 'DGI Mali' }),
  buildAfricanCountry({ code: 'MA', name: 'Maroc', city: 'Rabat', currency: 'MAD', phonePrefix: '+212', providers: ['card', 'cash_on_delivery'], defaultDeliveryFee: 25, regulator: 'DMP Maroc', taxAuthority: 'DGI Maroc' }),
  buildAfricanCountry({ code: 'MU', name: 'Maurice', city: 'Port-Louis', currency: 'MUR', phonePrefix: '+230', providers: ['card', 'cash_on_delivery'], defaultDeliveryFee: 120, regulator: 'Pharmacy Board Mauritius', taxAuthority: 'MRA Maurice' }),
  buildAfricanCountry({ code: 'MR', name: 'Mauritanie', city: 'Nouakchott', currency: 'MRU', phonePrefix: '+222', providers: ['card', 'cash_on_delivery'], defaultDeliveryFee: 100, regulator: 'DPL Mauritanie', taxAuthority: 'DGI Mauritanie' }),
  buildAfricanCountry({ code: 'MZ', name: 'Mozambique', city: 'Maputo', currency: 'MZN', phonePrefix: '+258', providers: ['mpesa', 'card', 'cash_on_delivery'], defaultDeliveryFee: 150, regulator: 'ANARME', taxAuthority: 'AT Mozambique' }),
  buildAfricanCountry({ code: 'NA', name: 'Namibie', city: 'Windhoek', currency: 'NAD', phonePrefix: '+264', providers: ['card', 'cash_on_delivery'], defaultDeliveryFee: 45, regulator: 'NMRC Namibie', taxAuthority: 'NamRA' }),
  buildAfricanCountry({ code: 'NE', name: 'Niger', city: 'Niamey', currency: 'XOF', phonePrefix: '+227', providers: ['airtel_money', 'moov_money', 'fedapay', 'cash_on_delivery'], defaultDeliveryFee: 1000, regulator: 'DPH Niger', taxAuthority: 'DGI Niger' }),
  buildAfricanCountry({ code: 'NG', name: 'Nigeria', city: 'Lagos', currency: 'NGN', phonePrefix: '+234', providers: ['mtn_momo', 'airtel_money', 'card', 'cash_on_delivery'], defaultDeliveryFee: 2000, regulator: 'NAFDAC', taxAuthority: 'FIRS Nigeria' }),
  buildAfricanCountry({ code: 'UG', name: 'Ouganda', city: 'Kampala', currency: 'UGX', phonePrefix: '+256', providers: ['mtn_momo', 'airtel_money', 'card', 'cash_on_delivery'], defaultDeliveryFee: 7000, regulator: 'NDA Uganda', taxAuthority: 'URA Uganda' }),
  buildAfricanCountry({ code: 'CF', name: 'République centrafricaine', city: 'Bangui', currency: 'XAF', phonePrefix: '+236', providers: ['orange_money', 'cash_on_delivery'], defaultDeliveryFee: 1000 }),
  buildAfricanCountry({ code: 'RW', name: 'Rwanda', city: 'Kigali', currency: 'RWF', phonePrefix: '+250', providers: ['mtn_momo', 'airtel_money', 'card', 'cash_on_delivery'], defaultDeliveryFee: 1500, regulator: 'Rwanda FDA', taxAuthority: 'RRA Rwanda' }),
  buildAfricanCountry({ code: 'ST', name: 'Sao Tomé-et-Principe', city: 'São Tomé', currency: 'STN', phonePrefix: '+239', providers: ['cash_on_delivery'], defaultDeliveryFee: 50 }),
  buildAfricanCountry({ code: 'SC', name: 'Seychelles', city: 'Victoria', currency: 'SCR', phonePrefix: '+248', providers: ['card', 'cash_on_delivery'], defaultDeliveryFee: 60 }),
  buildAfricanCountry({ code: 'SL', name: 'Sierra Leone', city: 'Freetown', currency: 'SLE', phonePrefix: '+232', providers: ['orange_money', 'cash_on_delivery'], defaultDeliveryFee: 40 }),
  buildAfricanCountry({ code: 'SO', name: 'Somalie', city: 'Mogadiscio', currency: 'SOS', phonePrefix: '+252', providers: ['cash_on_delivery'], defaultDeliveryFee: 2000 }),
  buildAfricanCountry({ code: 'SD', name: 'Soudan', city: 'Khartoum', currency: 'SDG', phonePrefix: '+249', providers: ['cash_on_delivery'], defaultDeliveryFee: 1500 }),
  buildAfricanCountry({ code: 'SS', name: 'Soudan du Sud', city: 'Djouba', currency: 'SSP', phonePrefix: '+211', providers: ['mtn_momo', 'cash_on_delivery'], defaultDeliveryFee: 2000 }),
  buildAfricanCountry({ code: 'TZ', name: 'Tanzanie', city: 'Dar es Salaam', currency: 'TZS', phonePrefix: '+255', providers: ['mpesa', 'airtel_money', 'card', 'cash_on_delivery'], defaultDeliveryFee: 5000, regulator: 'TMDA Tanzanie', taxAuthority: 'TRA Tanzanie' }),
  buildAfricanCountry({ code: 'TD', name: 'Tchad', city: 'N’Djamena', currency: 'XAF', phonePrefix: '+235', providers: ['airtel_money', 'moov_money', 'cash_on_delivery'], defaultDeliveryFee: 1000, regulator: 'DPM Tchad', taxAuthority: 'DGI Tchad' }),
  buildAfricanCountry({ code: 'TG', name: 'Togo', city: 'Lomé', currency: 'XOF', phonePrefix: '+228', providers: ['moov_money', 'fedapay', 'kkiapay', 'card', 'cash_on_delivery'], defaultDeliveryFee: 1000, regulator: 'DPML Togo', taxAuthority: 'OTR Togo' }),
  buildAfricanCountry({ code: 'TN', name: 'Tunisie', city: 'Tunis', currency: 'TND', phonePrefix: '+216', providers: ['card', 'cash_on_delivery'], defaultDeliveryFee: 7, regulator: 'DPM Tunisie', taxAuthority: 'DGI Tunisie' }),
  buildAfricanCountry({ code: 'ZM', name: 'Zambie', city: 'Lusaka', currency: 'ZMW', phonePrefix: '+260', providers: ['mtn_momo', 'airtel_money', 'card', 'cash_on_delivery'], defaultDeliveryFee: 60, regulator: 'ZAMRA', taxAuthority: 'ZRA Zambie' }),
  buildAfricanCountry({ code: 'ZW', name: 'Zimbabwe', city: 'Harare', currency: 'ZWG', phonePrefix: '+263', providers: ['card', 'cash_on_delivery'], defaultDeliveryFee: 4, regulator: 'MCAZ', taxAuthority: 'ZIMRA' }),
];

export const CURRENCY_DISPLAY_LABELS: Record<string, string> = {
  XOF: 'FCFA',
  XAF: 'FCFA',
  KES: 'KES',
  CDF: 'CDF',
  MAD: 'DH',
  DZD: 'DA',
  TND: 'DT',
  EGP: 'EGP',
  ZAR: 'R',
  NGN: '₦',
  GHS: 'GH₵',
  EUR: '€',
  USD: '$',
};

export function formatMoney(amount: number, currency = 'XOF'): string {
  const safeAmount = Number.isFinite(amount) ? Math.round(amount) : 0;
  const code = String(currency || 'XOF').toUpperCase();
  const label = CURRENCY_DISPLAY_LABELS[code] || code;
  return `${safeAmount.toLocaleString('fr-FR')} ${label}`;
}

export function mergeCountryConfigs(
  defaults: CountryConfig[] = DEFAULT_COUNTRIES_CONFIG,
  overrides: Partial<CountryConfig>[] = []
): CountryConfig[] {
  const map = new Map<string, CountryConfig>();
  for (const d of defaults) {
    map.set(d.code.toUpperCase(), {
      ...d,
      providers: [...d.providers],
      apiProviders: [...d.apiProviders],
      manualProviders: [...d.manualProviders],
      taxRule: {
        ...d.taxRule,
        exemptCategories: [...d.taxRule.exemptCategories],
        exemptTaxCategories: [...d.taxRule.exemptTaxCategories],
      },
    });
  }
  for (const ov of overrides) {
    if (!ov.code) continue;
    const key = ov.code.toUpperCase();
    const base = map.get(key);
    if (base) {
      map.set(key, {
        ...base,
        ...ov,
        code: key,
        providers: Array.isArray(ov.providers) ? [...ov.providers] : base.providers,
        apiProviders: Array.isArray(ov.apiProviders) ? [...ov.apiProviders] : base.apiProviders,
        manualProviders: Array.isArray(ov.manualProviders) ? [...ov.manualProviders] : base.manualProviders,
        taxRule: ov.taxRule
          ? {
              ...base.taxRule,
              ...ov.taxRule,
              exemptCategories: Array.isArray(ov.taxRule.exemptCategories)
                ? [...ov.taxRule.exemptCategories]
                : base.taxRule.exemptCategories,
              exemptTaxCategories: Array.isArray(ov.taxRule.exemptTaxCategories)
                ? [...ov.taxRule.exemptTaxCategories]
                : base.taxRule.exemptTaxCategories,
            }
          : base.taxRule,
      });
    } else if (ov.name && ov.city && ov.currency) {
      map.set(key, {
        code: key,
        name: ov.name,
        city: ov.city as CityName,
        currency: ov.currency,
        phonePrefix: ov.phonePrefix || '+221',
        regulator: ov.regulator || 'Autorité sanitaire locale',
        taxAuthority: ov.taxAuthority || 'Administration fiscale locale',
        providers: Array.isArray(ov.providers) ? [...ov.providers] : ['cash_on_delivery'],
        apiProviders: Array.isArray(ov.apiProviders) ? [...ov.apiProviders] : [],
        manualProviders: Array.isArray(ov.manualProviders) ? [...ov.manualProviders] : [],
        supportsCod: ov.supportsCod !== false,
        defaultDeliveryFee: Math.max(0, Number(ov.defaultDeliveryFee ?? 1000)),
        defaultDeliveryRadiusKm: Math.max(1, Number(ov.defaultDeliveryRadiusKm ?? 8)),
        taxRule: ov.taxRule ? { ...createEmptyTaxRule(), ...ov.taxRule } : createEmptyTaxRule(),
        active: ov.active !== false,
      });
    }
  }
  return Array.from(map.values());
}

export function resolveCountryConfig(
  countryCodeOrCity?: string | null,
  countryConfigs: CountryConfig[] = DEFAULT_COUNTRIES_CONFIG
): CountryConfig {
  const list = countryConfigs.length > 0 ? countryConfigs : DEFAULT_COUNTRIES_CONFIG;
  if (countryCodeOrCity) {
    const clean = countryCodeOrCity.trim().toLowerCase();
    const byCode = list.find((c) => c.code.toLowerCase() === clean);
    if (byCode) return byCode;
    const byCity = list.find((c) => c.city.toLowerCase() === clean);
    if (byCity) return byCity;
    const byName = list.find((c) => c.name.toLowerCase() === clean);
    if (byName) return byName;
  }
  return list[0] || DEFAULT_COUNTRIES_CONFIG[0];
}

export function resolvePharmacyCountry(
  pharmacy: Pick<Pharmacy, 'countryCode' | 'city'> | null | undefined,
  countryConfigs: CountryConfig[] = DEFAULT_COUNTRIES_CONFIG
): CountryConfig {
  if (!pharmacy) return resolveCountryConfig('SN', countryConfigs);
  if (pharmacy.countryCode) {
    const byCode = countryConfigs.find(
      (c) => c.code.toUpperCase() === pharmacy.countryCode!.toUpperCase()
    );
    if (byCode) return byCode;
  }
  return resolveCountryConfig(pharmacy.city, countryConfigs);
}

export function createDefaultPharmacyPaymentConfig(
  country: CountryConfig
): PharmacyPaymentConfig {
  const enabled: MobileMoneyProvider[] = [];
  if (country.providers.includes('kkiapay')) enabled.push('kkiapay');
  if (country.providers.includes('fedapay')) enabled.push('fedapay');
  if (country.supportsCod && country.providers.includes('cash_on_delivery')) {
    enabled.push('cash_on_delivery');
  }
  return {
    enabledProviders: enabled,
    kkiapayEnabled: country.providers.includes('kkiapay'),
    fedapayEnabled: country.providers.includes('fedapay'),
    cardEnabled: false,
    cashOnDeliveryEnabled: country.supportsCod && country.providers.includes('cash_on_delivery'),
    manualTransferAllowed: true,
    manualNumbers: {},
    customMethods: [],
  };
}

export function createDefaultPharmacyTaxConfig(
  pharmacyId: string,
  ownerId: string,
  country: CountryConfig
): PharmacyTaxConfig {
  return {
    pharmacyId,
    ownerId,
    countryCode: country.code,
    useCountryDefaults: true,
    taxEnabled: country.taxRule.enabled,
    standardVatPercent: country.taxRule.standardVatPercent,
    reducedVatPercent: country.taxRule.reducedVatPercent,
    additionalTaxLabel: country.taxRule.additionalTaxLabel,
    additionalTaxPercent: country.taxRule.additionalTaxPercent,
    applyTaxToDelivery: country.taxRule.applyTaxToDelivery,
    exemptCategories: [...country.taxRule.exemptCategories],
    updatedAtIso: new Date().toISOString(),
  };
}

export interface ComputeTaxLineItem {
  priceXof: number;
  quantity: number;
  category?: string;
  taxExempt?: boolean;
  taxCategory?: TaxCategory;
}

export function computeOrderTaxes(params: {
  items: ComputeTaxLineItem[];
  deliveryFee: number;
  deliveryMode: DeliveryMode;
  country: CountryConfig;
  pharmacyTaxConfig?: PharmacyTaxConfig | null;
  currency?: string;
}): TaxBreakdownSnapshot {
  const { items, deliveryFee, deliveryMode, country, pharmacyTaxConfig } = params;
  const currency = (params.currency || country.currency || 'XOF').toUpperCase();
  const useOverride = Boolean(pharmacyTaxConfig && !pharmacyTaxConfig.useCountryDefaults);
  const rule = useOverride && pharmacyTaxConfig
    ? {
        enabled: pharmacyTaxConfig.taxEnabled,
        standardVatPercent: Math.max(0, Math.min(40, Number(pharmacyTaxConfig.standardVatPercent) || 0)),
        reducedVatPercent: Math.max(0, Math.min(40, Number(pharmacyTaxConfig.reducedVatPercent) || 0)),
        additionalTaxLabel: (pharmacyTaxConfig.additionalTaxLabel || '').trim().slice(0, 60),
        additionalTaxPercent: Math.max(0, Math.min(25, Number(pharmacyTaxConfig.additionalTaxPercent) || 0)),
        applyTaxToDelivery: Boolean(pharmacyTaxConfig.applyTaxToDelivery),
        exemptCategories: pharmacyTaxConfig.exemptCategories || [],
        exemptTaxCategories: country.taxRule.exemptTaxCategories || ['exempt'],
      }
    : {
        enabled: country.taxRule.enabled,
        standardVatPercent: Math.max(0, Math.min(40, Number(country.taxRule.standardVatPercent) || 0)),
        reducedVatPercent: Math.max(0, Math.min(40, Number(country.taxRule.reducedVatPercent) || 0)),
        additionalTaxLabel: (country.taxRule.additionalTaxLabel || '').trim().slice(0, 60),
        additionalTaxPercent: Math.max(0, Math.min(25, Number(country.taxRule.additionalTaxPercent) || 0)),
        applyTaxToDelivery: Boolean(country.taxRule.applyTaxToDelivery),
        exemptCategories: country.taxRule.exemptCategories || [],
        exemptTaxCategories: country.taxRule.exemptTaxCategories || ['exempt'],
      };

  const safeDeliveryFee = deliveryMode === 'delivery' ? Math.max(0, Math.round(deliveryFee)) : 0;

  let subtotal = 0;
  let taxableSubtotal = 0;
  let exemptSubtotal = 0;
  let vatAmount = 0;
  let additionalTaxAmount = 0;

  for (const item of items) {
    const qty = Math.max(0, Math.round(item.quantity));
    const unit = Math.max(0, Math.round(item.priceXof));
    const lineTotal = unit * qty;
    subtotal += lineTotal;

    const taxCat: TaxCategory = item.taxExempt
      ? 'exempt'
      : item.taxCategory || 'standard';
    const isExemptByCat =
      Boolean(item.taxExempt) ||
      taxCat === 'exempt' ||
      rule.exemptTaxCategories.includes(taxCat) ||
      (item.category ? (rule.exemptCategories as string[]).includes(item.category) : false);

    if (!rule.enabled || isExemptByCat) {
      exemptSubtotal += lineTotal;
      continue;
    }

    taxableSubtotal += lineTotal;
    const rate =
      taxCat === 'reduced' || taxCat === 'medical_essential'
        ? rule.reducedVatPercent
        : rule.standardVatPercent;
    vatAmount += (lineTotal * rate) / 100;
    if (rule.additionalTaxPercent > 0) {
      additionalTaxAmount += (lineTotal * rule.additionalTaxPercent) / 100;
    }
  }

  const deliveryTaxApplied = Boolean(
    rule.enabled && rule.applyTaxToDelivery && safeDeliveryFee > 0 && rule.standardVatPercent > 0
  );
  const deliveryTaxAmount = deliveryTaxApplied
    ? Math.round((safeDeliveryFee * rule.standardVatPercent) / 100)
    : 0;

  const roundedVat = Math.round(vatAmount);
  const roundedAdditional = Math.round(additionalTaxAmount);
  const taxTotal = roundedVat + roundedAdditional + deliveryTaxAmount;
  const total = subtotal + safeDeliveryFee + taxTotal;

  return {
    countryCode: country.code,
    currency,
    subtotal,
    taxableSubtotal,
    exemptSubtotal,
    vatRatePercent: rule.enabled ? rule.standardVatPercent : 0,
    reducedVatRatePercent: rule.enabled ? rule.reducedVatPercent : 0,
    vatAmount: roundedVat,
    additionalTaxLabel: rule.additionalTaxLabel || 'Taxe additionnelle',
    additionalTaxRatePercent: rule.enabled ? rule.additionalTaxPercent : 0,
    additionalTaxAmount: roundedAdditional,
    deliveryFee: safeDeliveryFee,
    deliveryTaxApplied,
    deliveryTaxAmount,
    taxTotal,
    total,
    nokaCommissionPercent: 0,
    nokaCommissionAmount: 0,
    source: useOverride ? 'pharmacy_override' : 'country_default',
    verifiedByAdmin: country.taxRule.verifiedByAdmin,
    officialSourceNote: country.taxRule.officialSourceNote,
    appliedAtIso: new Date().toISOString(),
  };
}

export interface ResolvedCheckoutPaymentOption {
  id?: string;
  provider: MobileMoneyProvider;
  flow: PaymentFlowType;
  label: string;
  customMethodLabel?: string;
  apiConfigured: boolean;
  sandbox: boolean;
  manualPhone?: string;
  manualAccountName?: string;
  manualInstructions?: string;
  requiresPhoneInput: boolean;
  honestNotice: string;
}

export function resolveAvailablePaymentMethods(params: {
  country: CountryConfig;
  pharmacy?: Pick<Pharmacy, 'paymentConfig' | 'enabledPaymentMethods'> | null;
  platformDisabledProviders?: MobileMoneyProvider[];
  serverProviders?: Partial<
    Record<
      MobileMoneyProvider,
      {
        enabled: boolean;
        sandbox: boolean;
        integrationMode: PaymentFlowType;
      }
    >
  >;
}): ResolvedCheckoutPaymentOption[] {
  const { country, pharmacy, platformDisabledProviders = [], serverProviders = {} } = params;
  const disabledSet = new Set<MobileMoneyProvider>(platformDisabledProviders);
  const pCfg = pharmacy?.paymentConfig;

  const options: ResolvedCheckoutPaymentOption[] = [];

  for (const prov of country.providers) {
    if (disabledSet.has(prov)) continue;

    // Cash on delivery
    if (prov === 'cash_on_delivery') {
      if (!country.supportsCod) continue;
      const codEnabled = pCfg ? pCfg.cashOnDeliveryEnabled : true;
      if (!codEnabled) continue;
      options.push({
        provider: 'cash_on_delivery',
        flow: 'cash_on_delivery',
        label: 'Paiement à la livraison',
        apiConfigured: false,
        sandbox: false,
        requiresPhoneInput: true,
        honestNotice: 'Règlement en espèces ou Mobile Money directement auprès du livreur/comptoir.',
      });
      continue;
    }

    const serverInfo = serverProviders[prov];
    const apiEnabled = Boolean(serverInfo?.enabled);
    const isSandbox = Boolean(serverInfo?.sandbox);

    // Kkiapay / FedaPay gateways
    if (prov === 'kkiapay' || prov === 'fedapay') {
      const phEnabled = pCfg
        ? prov === 'kkiapay'
          ? pCfg.kkiapayEnabled
          : pCfg.fedapayEnabled
        : true;
      if (!phEnabled) continue;
      options.push({
        provider: prov,
        flow: 'api_gateway',
        label: prov === 'kkiapay' ? 'Kkiapay' : 'FedaPay',
        apiConfigured: apiEnabled,
        sandbox: isSandbox,
        requiresPhoneInput: true,
        honestNotice: apiEnabled
          ? isSandbox
            ? `Passerelle ${prov === 'kkiapay' ? 'Kkiapay' : 'FedaPay'} en mode test sandbox.`
            : `Paiement direct sécurisé via ${prov === 'kkiapay' ? 'Kkiapay' : 'FedaPay'}.`
          : `Clés API ${prov === 'kkiapay' ? 'Kkiapay' : 'FedaPay'} non configurées sur le serveur.`,
      });
      continue;
    }

    // Bank card (API gateway only)
    if (prov === 'card') {
      const cardEnabled = pCfg ? pCfg.cardEnabled : false;
      if (!cardEnabled) continue;
      options.push({
        provider: 'card',
        flow: 'api_gateway',
        label: 'Carte bancaire',
        apiConfigured: apiEnabled,
        sandbox: isSandbox,
        requiresPhoneInput: false,
        honestNotice: apiEnabled
          ? 'Paiement par carte bancaire via passerelle sécurisée.'
          : 'Passerelle carte bancaire en attente de configuration des clés marchands.',
      });
      continue;
    }

    // Local Mobile Money operators (MTN, Moov, Orange, Wave, M-Pesa, Airtel)
    const manualAcc = pCfg?.manualNumbers?.[prov];
    const hasManualPhone = Boolean(
      pCfg?.manualTransferAllowed !== false &&
        manualAcc &&
        manualAcc.enabled &&
        manualAcc.phone.replace(/\D/g, '').length >= 7
    );

    if (apiEnabled && (!pCfg || pCfg.enabledProviders.includes(prov))) {
      options.push({
        provider: prov,
        flow: 'api_gateway',
        label: prov,
        apiConfigured: true,
        sandbox: isSandbox,
        requiresPhoneInput: true,
        honestNotice: isSandbox
          ? 'API Mobile Money configurée en mode test sandbox.'
          : 'API officielle Mobile Money connectée.',
      });
    } else if (hasManualPhone && manualAcc) {
      // Strictly honest: NEVER present a manual phone number as an automatic API!
      options.push({
        provider: prov,
        flow: 'manual_transfer',
        label: prov,
        apiConfigured: false,
        sandbox: false,
        manualPhone: manualAcc.phone,
        manualAccountName: manualAcc.accountName,
        manualInstructions: manualAcc.instructions,
        requiresPhoneInput: true,
        honestNotice:
          'Paiement manuel (sans API automatique) : envoyez le montant au numéro de l’officine puis saisissez la référence de transfert.',
      });
    }
  }

  // Also expose any extra operators explicitly configured & enabled by the pharmacist
  const seenProviders = new Set(options.map((o) => o.provider));
  const extraManualOps: MobileMoneyProvider[] = [
    'mtn_momo',
    'moov_money',
    'orange_money',
    'wave',
    'mpesa',
    'airtel_money',
  ];
  if (pCfg?.manualTransferAllowed !== false && pCfg?.manualNumbers) {
    for (const prov of extraManualOps) {
      if (seenProviders.has(prov) || disabledSet.has(prov)) continue;
      const manualAcc = pCfg.manualNumbers[prov];
      if (!manualAcc || !manualAcc.enabled || manualAcc.phone.replace(/\D/g, '').length < 7) {
        continue;
      }
      options.push({
        provider: prov,
        flow: 'manual_transfer',
        label: prov,
        apiConfigured: false,
        sandbox: false,
        manualPhone: manualAcc.phone,
        manualAccountName: manualAcc.accountName,
        manualInstructions: manualAcc.instructions,
        requiresPhoneInput: true,
        honestNotice:
          'Paiement manuel (sans API automatique) : envoyez le montant au numéro de l’officine puis saisissez la référence de transfert.',
      });
      seenProviders.add(prov);
    }
  }
  for (const gw of ['kkiapay', 'fedapay'] as const) {
    if (seenProviders.has(gw) || disabledSet.has(gw)) continue;
    const enabled = gw === 'kkiapay' ? pCfg?.kkiapayEnabled : pCfg?.fedapayEnabled;
    if (!enabled) continue;
    const serverInfo = serverProviders[gw];
    const apiEnabled = Boolean(serverInfo?.enabled);
    const isSandbox = Boolean(serverInfo?.sandbox);
    options.push({
      provider: gw,
      flow: 'api_gateway',
      label: gw === 'kkiapay' ? 'Kkiapay' : 'FedaPay',
      apiConfigured: apiEnabled,
      sandbox: isSandbox,
      requiresPhoneInput: true,
      honestNotice: apiEnabled
        ? isSandbox
          ? `Passerelle ${gw === 'kkiapay' ? 'Kkiapay' : 'FedaPay'} en mode test sandbox.`
          : `Paiement direct sécurisé via ${gw === 'kkiapay' ? 'Kkiapay' : 'FedaPay'}.`
        : `Clés API ${gw === 'kkiapay' ? 'Kkiapay' : 'FedaPay'} non configurées sur le serveur.`,
    });
  }

  // Expose pharmacist-added custom payment methods (extra MoMo numbers, Celtiis, Mixx/TMoney, Bank/RIB, etc.)
  if (pCfg?.manualTransferAllowed !== false && Array.isArray(pCfg?.customMethods)) {
    for (const cm of pCfg.customMethods) {
      if (!cm || !cm.enabled || !cm.label?.trim() || !cm.accountValue?.trim()) continue;
      if (cm.accountValue.trim().length < 4) continue;
      const backing: MobileMoneyProvider = cm.backingProvider || 'mtn_momo';
      options.push({
        id: cm.id,
        provider: backing,
        flow: 'manual_transfer',
        label: cm.label.trim(),
        customMethodLabel: cm.label.trim(),
        apiConfigured: false,
        sandbox: false,
        manualPhone: cm.accountValue.trim(),
        manualAccountName: (cm.accountName || '').trim(),
        manualInstructions: (cm.instructions || '').trim(),
        requiresPhoneInput: true,
        honestNotice:
          cm.category === 'bank'
            ? 'Virement bancaire manuel : transférez le montant sur le compte indiqué puis renseignez la référence.'
            : 'Paiement manuel (sans API automatique) : envoyez le montant sur le compte de l’officine puis saisissez la référence de transfert.',
      });
    }
  }

  return options;
}

export interface CartPharmacyGroup {
  pharmacyId: string;
  pharmacy: Pharmacy;
  items: CartItem[];
  subtotal: number;
  requiresPrescription: boolean;
  expiredItems: CartItem[];
}

export function groupCartItemsByPharmacy(items: CartItem[]): CartPharmacyGroup[] {
  const map = new Map<string, CartPharmacyGroup>();
  const todayIso = new Date().toISOString().slice(0, 10);

  for (const item of items) {
    const phId = item.pharmacy.id;
    let group = map.get(phId);
    if (!group) {
      group = {
        pharmacyId: phId,
        pharmacy: item.pharmacy,
        items: [],
        subtotal: 0,
        requiresPrescription: false,
        expiredItems: [],
      };
      map.set(phId, group);
    }
    group.items.push(item);
    group.subtotal += item.medication.priceXof * item.quantity;
    if (item.medication.requiresPrescription) {
      group.requiresPrescription = true;
    }
    if (
      item.medication.blockedExpired ||
      (item.medication.expiryDate && item.medication.expiryDate.slice(0, 10) < todayIso)
    ) {
      group.expiredItems.push(item);
    }
  }

  return Array.from(map.values());
}

export function getMedicationTaxCategory(
  med: Pick<Medication, 'taxExempt' | 'taxCategory'>
): TaxCategory {
  if (med.taxExempt) return 'exempt';
  return med.taxCategory || 'standard';
}
