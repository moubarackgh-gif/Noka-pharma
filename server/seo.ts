import type { Request } from 'express';
import { DEFAULT_COUNTRIES_CONFIG, mergeCountryConfigs } from '../src/lib/countryEngine.ts';
import { ALLOWED_MEDICATION_CATEGORIES } from '../src/shared/apiContracts.ts';
import {
  buildSeoMetadata,
  DEFAULT_SITE_URL,
  getCategorySlug,
  getCountryHreflang,
  getCountrySlug,
  parseAppRoute,
  PRIVATE_DISALLOW_PATHS,
} from '../src/lib/seo.ts';
import type { CountryConfig, MedicationCategory } from '../src/types.ts';
import { loadFirebaseConfig } from './auth.ts';

const MEDICATION_CATEGORIES = ALLOWED_MEDICATION_CATEGORIES as readonly MedicationCategory[];

function escapeHtmlAttr(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function resolveRequestBaseUrl(req?: Request): string {
  const envUrl = process.env.APP_URL?.trim().replace(/\/$/, '');
  if (envUrl && /^https?:\/\//i.test(envUrl)) return envUrl;
  if (req) {
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
      .split(',')[0]
      .trim();
    const host = String(req.headers['x-forwarded-host'] || req.get('host') || '')
      .split(',')[0]
      .trim();
    if (host) return `${proto}://${host}`;
  }
  return DEFAULT_SITE_URL;
}

export function buildRobotsTxt(baseUrl: string): string {
  const cleanBase = baseUrl.replace(/\/$/, '');
  const lines = [
    'User-agent: *',
    'Allow: /',
    'Allow: /a-propos',
    'Allow: /pharmacies',
    'Allow: /pharmacie/',
    'Allow: /medicament/',
    'Allow: /pays/',
    'Allow: /categories/',
    'Allow: /sante',
    'Allow: /mentions-legales',
    '',
    '# Espaces privés, comptes utilisateurs, ordonnances et administration',
    ...PRIVATE_DISALLOW_PATHS.map((p) => `Disallow: ${p}`),
    '',
    `Sitemap: ${cleanBase}/sitemap.xml`,
    '',
  ];
  return lines.join('\n');
}

interface PublicSitemapEntity {
  id: string;
  updatedAt?: string;
}

let cachedPublicIds: {
  atMs: number;
  pharmacies: PublicSitemapEntity[];
  medications: PublicSitemapEntity[];
} | null = null;

/**
 * Best-effort public-only lookup of pharmacy & medication IDs for sitemap.xml.
 * Strictly reads ONLY non-PII public IDs and timestamps; never reads users, orders, or prescriptions.
 */
async function fetchPublicSitemapEntities(): Promise<{
  pharmacies: PublicSitemapEntity[];
  medications: PublicSitemapEntity[];
}> {
  const now = Date.now();
  if (cachedPublicIds && now - cachedPublicIds.atMs < 15 * 60 * 1000) {
    return {
      pharmacies: cachedPublicIds.pharmacies,
      medications: cachedPublicIds.medications,
    };
  }

  const cfg = loadFirebaseConfig();
  if (!cfg.projectId) {
    return { pharmacies: [], medications: [] };
  }
  const dbId = cfg.firestoreDatabaseId || '(default)';
  const baseRest = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents`;

  const extractList = async (collection: string): Promise<PublicSitemapEntity[]> => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      const res = await fetch(`${baseRest}/${collection}?pageSize=100`, {
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) return [];
      const data = (await res.json()) as {
        documents?: Array<{
          name?: string;
          updateTime?: string;
          fields?: { blockedExpired?: { booleanValue?: boolean } };
        }>;
      };
      const items: PublicSitemapEntity[] = [];
      for (const doc of data.documents || []) {
        if (doc.fields?.blockedExpired?.booleanValue === true) continue;
        const nameParts = String(doc.name || '').split('/');
        const id = nameParts[nameParts.length - 1];
        if (!id || !/^[a-zA-Z0-9_-]{2,128}$/.test(id)) continue;
        items.push({
          id,
          updatedAt: doc.updateTime ? doc.updateTime.slice(0, 10) : undefined,
        });
      }
      return items;
    } catch {
      return [];
    }
  };

  const [pharmacies, medications] = await Promise.all([
    extractList('pharmacies'),
    extractList('medications'),
  ]);

  cachedPublicIds = { atMs: now, pharmacies, medications };
  return { pharmacies, medications };
}

export async function buildSitemapXml(params: {
  baseUrl: string;
  countryOverrides?: CountryConfig[];
  includeDynamicEntities?: boolean;
}): Promise<string> {
  const baseUrl = params.baseUrl.replace(/\/$/, '');
  const countries = mergeCountryConfigs(
    DEFAULT_COUNTRIES_CONFIG,
    params.countryOverrides || []
  ).filter((c) => c.active !== false);
  const today = new Date().toISOString().slice(0, 10);

  const countryAlternatesXml = [
    ...countries.map(
      (c) =>
        `    <xhtml:link rel="alternate" hreflang="${escapeXml(
          getCountryHreflang(c.code)
        )}" href="${escapeXml(`${baseUrl}/pays/${getCountrySlug(c)}`)}" />`
    ),
    `    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(`${baseUrl}/`)}" />`,
  ].join('\n');

  interface UrlEntry {
    loc: string;
    lastmod: string;
    changefreq: string;
    priority: string;
    withAlternates?: boolean;
  }

  const urls: UrlEntry[] = [
    { loc: `${baseUrl}/`, lastmod: today, changefreq: 'daily', priority: '1.0', withAlternates: true },
    { loc: `${baseUrl}/a-propos`, lastmod: today, changefreq: 'monthly', priority: '0.8' },
    { loc: `${baseUrl}/pharmacies`, lastmod: today, changefreq: 'daily', priority: '0.9', withAlternates: true },
    { loc: `${baseUrl}/sante`, lastmod: today, changefreq: 'monthly', priority: '0.7' },
    { loc: `${baseUrl}/mentions-legales`, lastmod: today, changefreq: 'yearly', priority: '0.4' },
    ...countries.map((c) => ({
      loc: `${baseUrl}/pays/${getCountrySlug(c)}`,
      lastmod: today,
      changefreq: 'daily',
      priority: '0.9',
      withAlternates: true,
    })),
    ...MEDICATION_CATEGORIES.map((cat) => ({
      loc: `${baseUrl}/categories/${getCategorySlug(cat)}`,
      lastmod: today,
      changefreq: 'weekly',
      priority: '0.8',
    })),
  ];

  if (params.includeDynamicEntities !== false) {
    const dyn = await fetchPublicSitemapEntities();
    for (const ph of dyn.pharmacies) {
      urls.push({
        loc: `${baseUrl}/pharmacie/${encodeURIComponent(ph.id)}`,
        lastmod: ph.updatedAt || today,
        changefreq: 'weekly',
        priority: '0.7',
      });
    }
    for (const med of dyn.medications) {
      urls.push({
        loc: `${baseUrl}/medicament/${encodeURIComponent(med.id)}`,
        lastmod: med.updatedAt || today,
        changefreq: 'weekly',
        priority: '0.6',
      });
    }
  }

  const body = urls
    .map(
      (u) => `  <url>
    <loc>${escapeXml(u.loc)}</loc>
    <lastmod>${escapeXml(u.lastmod)}</lastmod>
    <changefreq>${escapeXml(u.changefreq)}</changefreq>
    <priority>${escapeXml(u.priority)}</priority>${
      u.withAlternates ? `\n${countryAlternatesXml}` : ''
    }
  </url>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${body}
</urlset>
`;
}

/**
 * Injects route-specific SEO tags (title, description, robots, canonical, hreflang, OG, Twitter,
 * JSON-LD) and concise crawlable <noscript> content directly into index.html for Googlebot
 * and social link preview crawlers.
 */
export function renderSeoHtml(params: {
  templateHtml: string;
  pathname: string;
  baseUrl: string;
  countryOverrides?: CountryConfig[];
}): { html: string; statusCode: number; robots: string } {
  const countries = mergeCountryConfigs(
    DEFAULT_COUNTRIES_CONFIG,
    params.countryOverrides || []
  ).filter((c) => c.active !== false);
  const route = parseAppRoute(params.pathname, countries);
  const seo = buildSeoMetadata({
    route,
    baseUrl: params.baseUrl,
    countryConfigs: countries,
  });

  const hreflangTags = seo.hreflangs
    .map(
      (h) =>
        `    <link rel="alternate" hreflang="${escapeHtmlAttr(
          h.hreflang
        )}" href="${escapeHtmlAttr(h.href)}" data-noka-hreflang="true" />`
    )
    .join('\n');

  const jsonLdTag =
    seo.jsonLd.length > 0
      ? `    <script id="nokapharma-jsonld" type="application/ld+json">${JSON.stringify(
          seo.jsonLd.length === 1 ? seo.jsonLd[0] : seo.jsonLd
        ).replace(/</g, '\\u003c')}</script>`
      : '';

  const injectedHead = [
    `    <title>${escapeHtmlAttr(seo.title)}</title>`,
    `    <meta name="description" content="${escapeHtmlAttr(seo.description)}" />`,
    `    <meta name="robots" content="${escapeHtmlAttr(seo.robots)}" />`,
    `    <link rel="canonical" href="${escapeHtmlAttr(seo.canonicalUrl)}" />`,
    hreflangTags,
    `    <meta property="og:site_name" content="NokaPharma" />`,
    `    <meta property="og:locale" content="${escapeHtmlAttr(seo.ogLocale)}" />`,
    `    <meta property="og:type" content="${escapeHtmlAttr(seo.ogType)}" />`,
    `    <meta property="og:title" content="${escapeHtmlAttr(seo.ogTitle)}" />`,
    `    <meta property="og:description" content="${escapeHtmlAttr(seo.ogDescription)}" />`,
    `    <meta property="og:url" content="${escapeHtmlAttr(seo.ogUrl)}" />`,
    `    <meta property="og:image" content="${escapeHtmlAttr(seo.ogImage)}" />`,
    `    <meta property="og:image:alt" content="NokaPharma — Pharmacies de proximité et médicaments en Afrique" />`,
    `    <meta name="twitter:card" content="summary_large_image" />`,
    `    <meta name="twitter:title" content="${escapeHtmlAttr(seo.ogTitle)}" />`,
    `    <meta name="twitter:description" content="${escapeHtmlAttr(seo.ogDescription)}" />`,
    `    <meta name="twitter:image" content="${escapeHtmlAttr(seo.ogImage)}" />`,
    jsonLdTag,
  ]
    .filter(Boolean)
    .join('\n');

  let html = params.templateHtml;
  // Strip existing dynamic SEO tags in template before injecting route-specific ones
  html = html.replace(/<title>[\s\S]*?<\/title>/i, '');
  html = html.replace(/<meta\s+name="description"[\s\S]*?\/>/gi, '');
  html = html.replace(/<meta\s+name="robots"[\s\S]*?\/>/gi, '');
  html = html.replace(/<link\s+rel="canonical"[\s\S]*?\/>/gi, '');
  html = html.replace(/<link\s+rel="alternate"\s+hreflang=[\s\S]*?\/>/gi, '');
  html = html.replace(/<meta\s+property="og:[^"]+"[\s\S]*?\/>/gi, '');
  html = html.replace(/<meta\s+name="twitter:[^"]+"[\s\S]*?\/>/gi, '');
  html = html.replace(/<script\s+id="nokapharma-jsonld"[\s\S]*?<\/script>/gi, '');

  html = html.replace('</head>', `${injectedHead}\n  </head>`);

  // Inject concise semantic <noscript> content for crawlers that do not execute JS
  if (route.isPublicIndexable && !html.includes('id="nokapharma-noscript"')) {
    const countryLinks = countries
      .map(
        (c) =>
          `<li><a href="/pays/${escapeHtmlAttr(getCountrySlug(c))}">Pharmacies ${escapeHtmlAttr(
            c.name
          )} (${escapeHtmlAttr(c.city)})</a></li>`
      )
      .join('');
    const catLinks = MEDICATION_CATEGORIES.map(
      (cat) =>
        `<li><a href="/categories/${escapeHtmlAttr(getCategorySlug(cat))}">${escapeHtmlAttr(
          cat
        )}</a></li>`
    ).join('');
    const noscriptBlock = `<noscript id="nokapharma-noscript"><main style="max-width:760px;margin:2rem auto;padding:1rem;font-family:sans-serif;line-height:1.5"><h1>${escapeHtmlAttr(
      seo.title
    )}</h1><p>${escapeHtmlAttr(
      seo.description
    )}</p><nav aria-label="Navigation principale"><ul><li><a href="/">Accueil NokaPharma</a></li><li><a href="/a-propos">À propos du service</a></li><li><a href="/pharmacies">Annuaire des pharmacies</a></li><li><a href="/sante">Numéros d’urgence</a></li><li><a href="/mentions-legales">Mentions légales</a></li></ul></nav><section><h2>Pays actifs</h2><ul>${countryLinks}</ul></section><section><h2>Catégories</h2><ul>${catLinks}</ul></section></main></noscript>`;
    html = html.replace('<div id="root"></div>', `<div id="root"></div>\n    ${noscriptBlock}`);
  }

  return {
    html,
    statusCode: route.isNotFound ? 404 : 200,
    robots: seo.robots,
  };
}
