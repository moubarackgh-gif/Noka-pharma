import { DEFAULT_COUNTRIES_CONFIG, formatMoney, mergeCountryConfigs } from './countryEngine.ts';
import { ALLOWED_MEDICATION_CATEGORIES } from '../shared/apiContracts.ts';
import type {
  AppView,
  CityName,
  CountryConfig,
  Medication,
  MedicationCategory,
  Pharmacy,
} from '../types.ts';

const MEDICATION_CATEGORIES = ALLOWED_MEDICATION_CATEGORIES as readonly MedicationCategory[];

export const DEFAULT_SITE_URL = 'https://ais-pre-tdtosmtj5zsopxb5ekmhqn-281020889228.europe-west1.run.app';
export const SITE_NAME = 'NokaPharma';
export const OG_IMAGE_PATH = '/og-nokapharma.jpg';

/**
 * Private / authenticated routes that MUST NEVER be indexed by search engines.
 */
export const PRIVATE_DISALLOW_PATHS = [
  '/admin',
  '/dashboard',
  '/ordonnances',
  '/commandes',
  '/livreur',
  '/assistant',
  '/api/',
] as const;

export const PRIVATE_VIEWS: ReadonlySet<AppView> = new Set<AppView>([
  'prescriptions',
  'orders',
  'assistant',
  'dashboard',
  'courier',
  'admin',
]);

export function slugifyFr(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, '-')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const COUNTRY_SLUG_OVERRIDES: Record<string, string> = {
  SN: 'senegal',
  CI: 'cote-divoire',
  CM: 'cameroun',
  BJ: 'benin',
  KE: 'kenya',
  CD: 'rd-congo',
};

const COUNTRY_HREFLANG_MAP: Record<string, string> = {
  SN: 'fr-SN',
  CI: 'fr-CI',
  CM: 'fr-CM',
  BJ: 'fr-BJ',
  KE: 'fr-KE',
  CD: 'fr-CD',
};

export function getCountrySlug(country: Pick<CountryConfig, 'code' | 'name'>): string {
  const code = String(country.code || '').toUpperCase();
  if (COUNTRY_SLUG_OVERRIDES[code]) return COUNTRY_SLUG_OVERRIDES[code];
  return slugifyFr(country.name) || code.toLowerCase();
}

export function getCountryHreflang(countryCode: string): string {
  const code = String(countryCode || '').toUpperCase();
  return COUNTRY_HREFLANG_MAP[code] || `fr-${code}`;
}

export function getCategorySlug(category: MedicationCategory): string {
  return slugifyFr(category);
}

export function findCategoryBySlug(slug: string): MedicationCategory | null {
  const clean = slugifyFr(slug);
  return MEDICATION_CATEGORIES.find((cat) => getCategorySlug(cat) === clean) || null;
}

export function findCountryBySlug(
  slug: string,
  countryConfigs: CountryConfig[] = DEFAULT_COUNTRIES_CONFIG
): CountryConfig | null {
  const clean = slugifyFr(slug);
  return (
    countryConfigs.find(
      (c) =>
        c.active !== false &&
        (getCountrySlug(c) === clean || c.code.toLowerCase() === clean)
    ) || null
  );
}

export function buildViewPath(
  view: AppView,
  opts?: {
    countrySlug?: string;
    categorySlug?: string;
    pharmacyId?: string;
    medicationId?: string;
  }
): string {
  if (opts?.countrySlug) return `/pays/${slugifyFr(opts.countrySlug)}`;
  if (opts?.categorySlug) return `/categories/${slugifyFr(opts.categorySlug)}`;
  if (opts?.pharmacyId) return `/pharmacie/${encodeURIComponent(opts.pharmacyId)}`;
  if (opts?.medicationId) return `/medicament/${encodeURIComponent(opts.medicationId)}`;

  switch (view) {
    case 'discover':
      return '/';
    case 'about':
      return '/a-propos';
    case 'pharmacies':
      return '/pharmacies';
    case 'care':
      return '/sante';
    case 'legal':
      return '/mentions-legales';
    case 'prescriptions':
      return '/ordonnances';
    case 'orders':
      return '/commandes';
    case 'assistant':
      return '/assistant';
    case 'dashboard':
      return '/dashboard';
    case 'courier':
      return '/livreur';
    case 'admin':
      return '/admin';
    case 'notfound':
      return '/404';
    default:
      return '/';
  }
}

export interface ParsedAppRoute {
  view: AppView;
  canonicalPath: string;
  isPublicIndexable: boolean;
  isNotFound: boolean;
  country?: CountryConfig;
  category?: MedicationCategory;
  pharmacyId?: string;
  medicationId?: string;
}

function normalizePathname(rawPathname: string): string {
  const onlyPath = String(rawPathname || '/').split(/[?#]/)[0] || '/';
  const collapsed = onlyPath.replace(/\/{2,}/g, '/');
  if (collapsed.length > 1 && collapsed.endsWith('/')) {
    return collapsed.slice(0, -1);
  }
  return collapsed || '/';
}

export function parseAppRoute(
  rawPathname: string,
  rawCountryConfigs: CountryConfig[] = DEFAULT_COUNTRIES_CONFIG
): ParsedAppRoute {
  const pathname = normalizePathname(rawPathname);
  const countries = mergeCountryConfigs(DEFAULT_COUNTRIES_CONFIG, rawCountryConfigs).filter(
    (c) => c.active !== false
  );

  // Core public routes
  if (pathname === '/' || pathname === '/index.html') {
    return {
      view: 'discover',
      canonicalPath: '/',
      isPublicIndexable: true,
      isNotFound: false,
    };
  }
  if (pathname === '/a-propos' || pathname === '/presentation') {
    return {
      view: 'about',
      canonicalPath: '/a-propos',
      isPublicIndexable: true,
      isNotFound: false,
    };
  }
  if (pathname === '/pharmacies' || pathname === '/officines') {
    return {
      view: 'pharmacies',
      canonicalPath: '/pharmacies',
      isPublicIndexable: true,
      isNotFound: false,
    };
  }
  if (pathname === '/sante' || pathname === '/urgences') {
    return {
      view: 'care',
      canonicalPath: '/sante',
      isPublicIndexable: true,
      isNotFound: false,
    };
  }
  if (
    pathname === '/mentions-legales' ||
    pathname === '/confidentialite' ||
    pathname === '/cgu' ||
    pathname === '/legal'
  ) {
    return {
      view: 'legal',
      canonicalPath: '/mentions-legales',
      isPublicIndexable: true,
      isNotFound: false,
    };
  }

  // Country landing pages (/pays/:slug) — ONLY active configured countries
  const countryMatch = pathname.match(/^\/pays\/([a-z0-9-]+)$/i);
  if (countryMatch) {
    const matchedCountry = findCountryBySlug(countryMatch[1], countries);
    if (matchedCountry) {
      return {
        view: 'discover',
        canonicalPath: `/pays/${getCountrySlug(matchedCountry)}`,
        isPublicIndexable: true,
        isNotFound: false,
        country: matchedCountry,
      };
    }
    return {
      view: 'notfound',
      canonicalPath: pathname,
      isPublicIndexable: false,
      isNotFound: true,
    };
  }

  // Category landing pages (/categories/:slug)
  const categoryMatch = pathname.match(/^\/categories\/([a-z0-9-]+)$/i);
  if (categoryMatch) {
    const matchedCategory = findCategoryBySlug(categoryMatch[1]);
    if (matchedCategory) {
      return {
        view: 'discover',
        canonicalPath: `/categories/${getCategorySlug(matchedCategory)}`,
        isPublicIndexable: true,
        isNotFound: false,
        category: matchedCategory,
      };
    }
    return {
      view: 'notfound',
      canonicalPath: pathname,
      isPublicIndexable: false,
      isNotFound: true,
    };
  }

  // Public pharmacy profile (/pharmacie/:id)
  const pharmacyMatch = pathname.match(/^\/pharmacie\/([a-zA-Z0-9_-]{2,128})$/);
  if (pharmacyMatch) {
    return {
      view: 'pharmacies',
      canonicalPath: `/pharmacie/${pharmacyMatch[1]}`,
      isPublicIndexable: true,
      isNotFound: false,
      pharmacyId: pharmacyMatch[1],
    };
  }

  // Public medication detail (/medicament/:id)
  const medMatch = pathname.match(/^\/medicament\/([a-zA-Z0-9_-]{2,128})$/);
  if (medMatch) {
    return {
      view: 'discover',
      canonicalPath: `/medicament/${medMatch[1]}`,
      isPublicIndexable: true,
      isNotFound: false,
      medicationId: medMatch[1],
    };
  }

  // Private non-indexable app routes
  if (pathname === '/ordonnances' || pathname.startsWith('/ordonnances/')) {
    return { view: 'prescriptions', canonicalPath: '/ordonnances', isPublicIndexable: false, isNotFound: false };
  }
  if (pathname === '/commandes' || pathname.startsWith('/commandes/')) {
    return { view: 'orders', canonicalPath: '/commandes', isPublicIndexable: false, isNotFound: false };
  }
  if (pathname === '/assistant' || pathname.startsWith('/assistant/')) {
    return { view: 'assistant', canonicalPath: '/assistant', isPublicIndexable: false, isNotFound: false };
  }
  if (pathname === '/dashboard' || pathname.startsWith('/dashboard/')) {
    return { view: 'dashboard', canonicalPath: '/dashboard', isPublicIndexable: false, isNotFound: false };
  }
  if (pathname === '/livreur' || pathname.startsWith('/livreur/')) {
    return { view: 'courier', canonicalPath: '/livreur', isPublicIndexable: false, isNotFound: false };
  }
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return { view: 'admin', canonicalPath: '/admin', isPublicIndexable: false, isNotFound: false };
  }

  // Unknown route -> Real 404
  return {
    view: 'notfound',
    canonicalPath: pathname,
    isPublicIndexable: false,
    isNotFound: true,
  };
}

export interface HreflangAlternate {
  hreflang: string;
  href: string;
}

export interface SeoMetadataPayload {
  title: string;
  description: string;
  robots: string;
  canonicalUrl: string;
  ogType: 'website' | 'article' | 'product';
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  ogUrl: string;
  ogLocale: string;
  hreflangs: HreflangAlternate[];
  jsonLd: Record<string, unknown>[];
  isNotFound: boolean;
}

const CATEGORY_SEO_DESCRIPTIONS: Record<MedicationCategory, string> = {
  Antibiotiques:
    'Consultez les antibiotiques disponibles dans les pharmacies partenaires NokaPharma. Délivrance encadrée avec ordonnance médicale validée.',
  Antipaludiques:
    'Recherchez la disponibilité des antipaludiques en pharmacie près de chez vous avec NokaPharma. Retrait ou livraison rapide avec conseil officinal.',
  Antalgiques:
    'Trouvez les antalgiques et antipyrétiques disponibles dans les officines locales vérifiées sur NokaPharma. Stock actualisé en temps réel.',
  'Diabète & Cardio':
    'Localisez vos traitements pour le diabète et la santé cardiovasculaire auprès des pharmacies partenaires NokaPharma.',
  Pédiatrie:
    'Vérifiez la disponibilité des produits et médicaments pédiatriques en pharmacie proche de vous via NokaPharma.',
  'Hydratation & Vitamines':
    'Découvrez les solutions de réhydratation orale (SRO) et vitamines disponibles dans les officines partenaires NokaPharma.',
  Respiratoire:
    'Recherchez les traitements respiratoires disponibles dans les pharmacies de proximité connectées à NokaPharma.',
};

function sanitizePublicBaseUrl(rawBaseUrl?: string): string {
  const clean = String(rawBaseUrl || DEFAULT_SITE_URL).trim().replace(/\/$/, '');
  if (/^https?:\/\//i.test(clean)) return clean;
  return DEFAULT_SITE_URL;
}

export function buildOrganizationJsonLd(baseUrl: string, activeCountries: CountryConfig[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: SITE_NAME,
    url: `${baseUrl}/`,
    logo: {
      '@type': 'ImageObject',
      url: `${baseUrl}/pwa-512x512.png`,
      width: 512,
      height: 512,
      caption: SITE_NAME,
    },
    image: `${baseUrl}${OG_IMAGE_PATH}`,
    description:
      'Plateforme multi-pays mettant en relation les patients et les pharmacies partenaires en Afrique avec 0 % de commission sur les ventes.',
    areaServed: activeCountries.map((c) => ({
      '@type': 'Country',
      name: c.name,
    })),
  };
}

export function buildSeoMetadata(params: {
  route: ParsedAppRoute;
  baseUrl?: string;
  countryConfigs?: CountryConfig[];
  selectedCity?: CityName;
  pharmacy?: Pharmacy | null;
  medication?: Medication | null;
  medicationPharmacy?: Pharmacy | null;
}): SeoMetadataPayload {
  const baseUrl = sanitizePublicBaseUrl(params.baseUrl);
  const countries = mergeCountryConfigs(
    DEFAULT_COUNTRIES_CONFIG,
    params.countryConfigs || []
  ).filter((c) => c.active !== false);
  const { route } = params;
  const canonicalUrl = `${baseUrl}${route.canonicalPath === '/' ? '/' : route.canonicalPath}`;
  const ogImage = `${baseUrl}${OG_IMAGE_PATH}`;
  const countryNamesList = countries.map((c) => c.name).join(', ');

  const defaultHreflangs: HreflangAlternate[] = [
    ...countries.map((c) => ({
      hreflang: getCountryHreflang(c.code),
      href: `${baseUrl}/pays/${getCountrySlug(c)}`,
    })),
    { hreflang: 'x-default', href: `${baseUrl}/` },
  ];

  // 1. Real 404
  if (route.isNotFound) {
    return {
      title: 'Page introuvable (404) — NokaPharma',
      description:
        'La page demandée n’existe pas ou a été déplacée. Retrouvez vos pharmacies partenaires et médicaments sur NokaPharma.',
      robots: 'noindex, follow',
      canonicalUrl,
      ogType: 'website',
      ogTitle: 'Page introuvable — NokaPharma',
      ogDescription: 'Retournez à l’accueil NokaPharma pour rechercher une pharmacie proche de vous.',
      ogImage,
      ogUrl: canonicalUrl,
      ogLocale: 'fr_FR',
      hreflangs: [],
      jsonLd: [],
      isNotFound: true,
    };
  }

  // 2. Private authenticated views -> STRICT noindex
  if (!route.isPublicIndexable || PRIVATE_VIEWS.has(route.view)) {
    const privateLabels: Partial<Record<AppView, string>> = {
      prescriptions: 'Espace ordonnances privé',
      orders: 'Suivi de commandes personnel',
      assistant: 'Assistant privé',
      dashboard: 'Tableau de bord pharmacien',
      courier: 'Interface livreur',
      admin: 'Console d’administration',
    };
    const label = privateLabels[route.view] || 'Espace privé';
    return {
      title: `${label} — NokaPharma`,
      description: 'Espace privé sécurisé réservé aux utilisateurs connectés sur NokaPharma.',
      robots: 'noindex, nofollow, noarchive',
      canonicalUrl,
      ogType: 'website',
      ogTitle: `${label} — NokaPharma`,
      ogDescription: 'Accès sécurisé NokaPharma.',
      ogImage,
      ogUrl: canonicalUrl,
      ogLocale: 'fr_FR',
      hreflangs: [],
      jsonLd: [],
      isNotFound: false,
    };
  }

  // 3. Country landing page (/pays/:slug)
  if (route.country) {
    const c = route.country;
    const providerCount = c.providers.length;
    const title = `Pharmacies à ${c.city} (${c.name}) — NokaPharma`;
    const description = `Trouvez des médicaments et pharmacies partenaires à ${c.city} au ${c.name}. Paiements locaux (${c.currency}, ${providerCount} options) et 0 % de commission.`;
    return {
      title,
      description: description.slice(0, 160),
      robots: 'index, follow',
      canonicalUrl,
      ogType: 'website',
      ogTitle: title,
      ogDescription: description.slice(0, 160),
      ogImage,
      ogUrl: canonicalUrl,
      ogLocale: getCountryHreflang(c.code).replace('-', '_'),
      hreflangs: defaultHreflangs,
      jsonLd: [
        buildOrganizationJsonLd(baseUrl, countries),
        {
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: title,
          url: canonicalUrl,
          description: description.slice(0, 160),
          inLanguage: 'fr',
          spatialCoverage: {
            '@type': 'Place',
            name: `${c.city}, ${c.name}`,
          },
        },
        {
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Accueil', item: `${baseUrl}/` },
            { '@type': 'ListItem', position: 2, name: c.name, item: canonicalUrl },
          ],
        },
      ],
      isNotFound: false,
    };
  }

  // 4. Category landing page (/categories/:slug)
  if (route.category) {
    const cat = route.category;
    const title = `${cat} en pharmacie — NokaPharma`;
    const description = CATEGORY_SEO_DESCRIPTIONS[cat] || `Découvrez la catégorie ${cat} sur NokaPharma.`;
    return {
      title,
      description,
      robots: 'index, follow',
      canonicalUrl,
      ogType: 'website',
      ogTitle: title,
      ogDescription: description,
      ogImage,
      ogUrl: canonicalUrl,
      ogLocale: 'fr_FR',
      hreflangs: [],
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: title,
          url: canonicalUrl,
          description,
          inLanguage: 'fr',
        },
        {
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Accueil', item: `${baseUrl}/` },
            { '@type': 'ListItem', position: 2, name: cat, item: canonicalUrl },
          ],
        },
      ],
      isNotFound: false,
    };
  }

  // 5. Public pharmacy profile (/pharmacie/:id) — strictly non-PII
  if (route.pharmacyId) {
    const ph = params.pharmacy;
    if (ph) {
      const title = `${ph.name} (${ph.city}) — Pharmacie | NokaPharma`;
      const description = `${ph.name} située à ${ph.district}, ${ph.city} (${ph.address}). Horaires : ${ph.hours}. Consultez la disponibilité des produits et la livraison sur NokaPharma.`;
      return {
        title,
        description: description.slice(0, 160),
        robots: 'index, follow',
        canonicalUrl,
        ogType: 'website',
        ogTitle: title,
        ogDescription: description.slice(0, 160),
        ogImage,
        ogUrl: canonicalUrl,
        ogLocale: 'fr_FR',
        hreflangs: [],
        jsonLd: [
          {
            '@context': 'https://schema.org',
            '@type': 'Pharmacy',
            name: ph.name,
            url: canonicalUrl,
            telephone: ph.phoneBusiness || undefined,
            address: {
              '@type': 'PostalAddress',
              streetAddress: ph.address,
              addressLocality: ph.city,
              addressCountry: ph.countryCode || undefined,
            },
            geo:
              Number.isFinite(ph.lat) && Number.isFinite(ph.lng)
                ? {
                    '@type': 'GeoCoordinates',
                    latitude: ph.lat,
                    longitude: ph.lng,
                  }
                : undefined,
            openingHours: ph.hours || undefined,
          },
          {
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Accueil', item: `${baseUrl}/` },
              { '@type': 'ListItem', position: 2, name: 'Pharmacies', item: `${baseUrl}/pharmacies` },
              { '@type': 'ListItem', position: 3, name: ph.name, item: canonicalUrl },
            ],
          },
        ],
        isNotFound: false,
      };
    }
    return {
      title: 'Fiche pharmacie partenaire — NokaPharma',
      description: 'Consultez les informations publiques, horaires et stocks disponibles de cette officine partenaire NokaPharma.',
      robots: 'index, follow',
      canonicalUrl,
      ogType: 'website',
      ogTitle: 'Fiche pharmacie — NokaPharma',
      ogDescription: 'Horaires, localisation et disponibilité des médicaments sur NokaPharma.',
      ogImage,
      ogUrl: canonicalUrl,
      ogLocale: 'fr_FR',
      hreflangs: [],
      jsonLd: [],
      isNotFound: false,
    };
  }

  // 6. Public medication detail (/medicament/:id) — strictly factual from loaded catalog
  if (route.medicationId) {
    const med = params.medication;
    const medPh = params.medicationPharmacy;
    if (med) {
      const currency = medPh?.currency || 'XOF';
      const title = `${med.name} — ${med.category} | NokaPharma`;
      const desc = `${med.name}${med.dosage ? ` (${med.dosage})` : ''}, catégorie ${med.category}${medPh ? ` disponible chez ${medPh.name} à ${medPh.city}` : ''}. Prix indicatif : ${formatMoney(med.priceXof, currency)}.`;
      return {
        title: title.slice(0, 68),
        description: desc.slice(0, 160),
        robots: 'index, follow',
        canonicalUrl,
        ogType: 'product',
        ogTitle: title.slice(0, 68),
        ogDescription: desc.slice(0, 160),
        ogImage: med.photoDataUrl && /^https?:\/\//i.test(med.photoDataUrl) ? med.photoDataUrl : ogImage,
        ogUrl: canonicalUrl,
        ogLocale: 'fr_FR',
        hreflangs: [],
        jsonLd: [
          {
            '@context': 'https://schema.org',
            '@type': 'Product',
            name: med.name,
            category: med.category,
            description: desc.slice(0, 200),
            image: med.photoDataUrl && /^https?:\/\//i.test(med.photoDataUrl) ? med.photoDataUrl : ogImage,
            offers: {
              '@type': 'Offer',
              priceCurrency: currency,
              price: String(Math.round(med.priceXof)),
              availability:
                med.stockQty > 0 && !med.blockedExpired
                  ? 'https://schema.org/InStock'
                  : 'https://schema.org/OutOfStock',
              url: canonicalUrl,
            },
          },
          {
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Accueil', item: `${baseUrl}/` },
              {
                '@type': 'ListItem',
                position: 2,
                name: med.category,
                item: `${baseUrl}/categories/${getCategorySlug(med.category)}`,
              },
              { '@type': 'ListItem', position: 3, name: med.name, item: canonicalUrl },
            ],
          },
        ],
        isNotFound: false,
      };
    }
    return {
      title: 'Fiche médicament — NokaPharma',
      description: 'Consultez la disponibilité en pharmacie, le prix et les modalités de délivrance sur NokaPharma.',
      robots: 'index, follow',
      canonicalUrl,
      ogType: 'product',
      ogTitle: 'Fiche médicament — NokaPharma',
      ogDescription: 'Disponibilité réelle en pharmacie partenaire via NokaPharma.',
      ogImage,
      ogUrl: canonicalUrl,
      ogLocale: 'fr_FR',
      hreflangs: [],
      jsonLd: [],
      isNotFound: false,
    };
  }

  // 7. About / Service Presentation (/a-propos)
  if (route.view === 'about') {
    const title = 'À propos de NokaPharma — Marketplace pharmaceutique';
    const description = `Découvrez NokaPharma : recherche de médicaments en pharmacie, 0 % de commission, paiements locaux adaptés et couverture active (${countryNamesList}).`;
    return {
      title,
      description: description.slice(0, 160),
      robots: 'index, follow',
      canonicalUrl,
      ogType: 'website',
      ogTitle: title,
      ogDescription: description.slice(0, 160),
      ogImage,
      ogUrl: canonicalUrl,
      ogLocale: 'fr_FR',
      hreflangs: [],
      jsonLd: [
        buildOrganizationJsonLd(baseUrl, countries),
        {
          '@context': 'https://schema.org',
          '@type': 'AboutPage',
          name: title,
          url: canonicalUrl,
          description: description.slice(0, 160),
          inLanguage: 'fr',
        },
        {
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Accueil', item: `${baseUrl}/` },
            { '@type': 'ListItem', position: 2, name: 'À propos', item: canonicalUrl },
          ],
        },
      ],
      isNotFound: false,
    };
  }

  // 8. Pharmacies directory (/pharmacies)
  if (route.view === 'pharmacies') {
    const title = 'Annuaire des pharmacies partenaires — NokaPharma';
    const description = `Recherchez une pharmacie ouverte ou de garde près de chez vous (${countryNamesList}) avec horaires, itinéraire GPS et stocks disponibles.`;
    return {
      title,
      description: description.slice(0, 160),
      robots: 'index, follow',
      canonicalUrl,
      ogType: 'website',
      ogTitle: title,
      ogDescription: description.slice(0, 160),
      ogImage,
      ogUrl: canonicalUrl,
      ogLocale: 'fr_FR',
      hreflangs: defaultHreflangs,
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: title,
          url: canonicalUrl,
          description: description.slice(0, 160),
          inLanguage: 'fr',
        },
        {
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Accueil', item: `${baseUrl}/` },
            { '@type': 'ListItem', position: 2, name: 'Pharmacies', item: canonicalUrl },
          ],
        },
      ],
      isNotFound: false,
    };
  }

  // 9. Public Health / Emergency numbers (/sante)
  if (route.view === 'care') {
    const title = 'Numéros d’urgence & outils santé — NokaPharma';
    const description =
      'Retrouvez les numéros d’urgence officiels (SAMU, pompiers, police) par pays couvert et accédez aux rappels de prise privés sur NokaPharma.';
    return {
      title,
      description,
      robots: 'index, follow',
      canonicalUrl,
      ogType: 'website',
      ogTitle: title,
      ogDescription: description,
      ogImage,
      ogUrl: canonicalUrl,
      ogLocale: 'fr_FR',
      hreflangs: [],
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          name: title,
          url: canonicalUrl,
          description,
          inLanguage: 'fr',
        },
      ],
      isNotFound: false,
    };
  }

  // 10. Legal & Privacy (/mentions-legales)
  if (route.view === 'legal') {
    const title = 'Mentions légales & confidentialité — NokaPharma';
    const description =
      'Consultez les CGU, la politique de confidentialité des données de santé, les mentions légales et l’avertissement médical de NokaPharma.';
    return {
      title,
      description,
      robots: 'index, follow',
      canonicalUrl,
      ogType: 'article',
      ogTitle: title,
      ogDescription: description,
      ogImage,
      ogUrl: canonicalUrl,
      ogLocale: 'fr_FR',
      hreflangs: [],
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          name: title,
          url: canonicalUrl,
          description,
          inLanguage: 'fr',
        },
      ],
      isNotFound: false,
    };
  }

  // 11. Home / Discover (/)
  const homeTitle = 'NokaPharma — Pharmacies & médicaments en Afrique';
  const homeDesc = `Recherchez vos médicaments en pharmacie (${countryNamesList}), comparez les stocks, payez selon votre pays et commandez avec 0 % de commission.`;
  return {
    title: homeTitle,
    description: homeDesc.slice(0, 160),
    robots: 'index, follow',
    canonicalUrl: `${baseUrl}/`,
    ogType: 'website',
    ogTitle: homeTitle,
    ogDescription: homeDesc.slice(0, 160),
    ogImage,
    ogUrl: `${baseUrl}/`,
    ogLocale: 'fr_FR',
    hreflangs: defaultHreflangs,
    jsonLd: [
      buildOrganizationJsonLd(baseUrl, countries),
      {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: SITE_NAME,
        url: `${baseUrl}/`,
        inLanguage: 'fr',
        potentialAction: {
          '@type': 'SearchAction',
          target: `${baseUrl}/?q={search_term_string}`,
          'query-input': 'required name=search_term_string',
        },
      },
      {
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        name: SITE_NAME,
        url: `${baseUrl}/`,
        applicationCategory: 'HealthApplication',
        operatingSystem: 'All',
        description: homeDesc.slice(0, 160),
      },
    ],
    isNotFound: false,
  };
}

/**
 * Synchronizes document head metadata on client-side SPA navigations.
 */
export function applyDocumentSeo(seo: SeoMetadataPayload): void {
  if (typeof document === 'undefined') return;
  document.title = seo.title;

  const setMeta = (selector: string, attrs: Record<string, string>) => {
    let el = document.head.querySelector(selector) as HTMLMetaElement | null;
    if (!el) {
      el = document.createElement('meta');
      document.head.appendChild(el);
    }
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, v);
    }
  };

  setMeta('meta[name="description"]', { name: 'description', content: seo.description });
  setMeta('meta[name="robots"]', { name: 'robots', content: seo.robots });

  // Open Graph
  setMeta('meta[property="og:type"]', { property: 'og:type', content: seo.ogType });
  setMeta('meta[property="og:site_name"]', { property: 'og:site_name', content: SITE_NAME });
  setMeta('meta[property="og:title"]', { property: 'og:title', content: seo.ogTitle });
  setMeta('meta[property="og:description"]', { property: 'og:description', content: seo.ogDescription });
  setMeta('meta[property="og:url"]', { property: 'og:url', content: seo.ogUrl });
  setMeta('meta[property="og:image"]', { property: 'og:image', content: seo.ogImage });
  setMeta('meta[property="og:locale"]', { property: 'og:locale', content: seo.ogLocale });

  // Twitter Cards
  setMeta('meta[name="twitter:card"]', { name: 'twitter:card', content: 'summary_large_image' });
  setMeta('meta[name="twitter:title"]', { name: 'twitter:title', content: seo.ogTitle });
  setMeta('meta[name="twitter:description"]', { name: 'twitter:description', content: seo.ogDescription });
  setMeta('meta[name="twitter:image"]', { name: 'twitter:image', content: seo.ogImage });

  // Canonical
  let canonical = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.setAttribute('rel', 'canonical');
    document.head.appendChild(canonical);
  }
  canonical.setAttribute('href', seo.canonicalUrl);

  // Hreflang alternates (clean previous dynamic links first)
  document.head
    .querySelectorAll('link[rel="alternate"][data-noka-hreflang="true"]')
    .forEach((node) => node.remove());
  for (const alt of seo.hreflangs) {
    const link = document.createElement('link');
    link.setAttribute('rel', 'alternate');
    link.setAttribute('hreflang', alt.hreflang);
    link.setAttribute('href', alt.href);
    link.setAttribute('data-noka-hreflang', 'true');
    document.head.appendChild(link);
  }

  // Schema.org JSON-LD
  const prevLd = document.getElementById('nokapharma-jsonld');
  if (prevLd) prevLd.remove();
  if (seo.jsonLd.length > 0) {
    const script = document.createElement('script');
    script.id = 'nokapharma-jsonld';
    script.type = 'application/ld+json';
    script.textContent = JSON.stringify(
      seo.jsonLd.length === 1 ? seo.jsonLd[0] : seo.jsonLd
    );
    document.head.appendChild(script);
  }
}

export function getPublicSiteOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return DEFAULT_SITE_URL;
}
