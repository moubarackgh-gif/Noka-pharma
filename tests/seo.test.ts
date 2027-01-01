import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import {
  buildSeoMetadata,
  getCategorySlug,
  getCountrySlug,
  parseAppRoute,
} from '../src/lib/seo.ts';
import { buildRobotsTxt, buildSitemapXml, renderSeoHtml } from '../server/seo.ts';
import { createNokaPharmaApp } from '../server/app.ts';
import { DEFAULT_COUNTRIES_CONFIG } from '../src/lib/countryEngine.ts';
import { ALLOWED_MEDICATION_CATEGORIES } from '../src/shared/apiContracts.ts';
import type { MedicationCategory } from '../src/types.ts';

const MEDICATION_CATEGORIES = ALLOWED_MEDICATION_CATEGORIES as readonly MedicationCategory[];

describe('SEO routing & metadata', () => {
  it('parses public routes, active countries, categories, pharmacies, medications, and rejects unconfigured countries', () => {
    const home = parseAppRoute('/');
    assert.equal(home.view, 'discover');
    assert.equal(home.isPublicIndexable, true);
    assert.equal(home.isNotFound, false);

    const about = parseAppRoute('/a-propos/');
    assert.equal(about.view, 'about');
    assert.equal(about.canonicalPath, '/a-propos');
    assert.equal(about.isPublicIndexable, true);

    const benin = parseAppRoute('/pays/benin');
    assert.equal(benin.view, 'discover');
    assert.equal(benin.country?.code, 'BJ');
    assert.equal(benin.country?.city, 'Cotonou');
    assert.equal(benin.isPublicIndexable, true);

    const ci = parseAppRoute('/pays/cote-divoire');
    assert.equal(ci.country?.code, 'CI');
    assert.equal(ci.country?.city, 'Abidjan');

    // Togo is included among the 54 African countries when active
    const togo = parseAppRoute('/pays/togo');
    assert.equal(togo.isNotFound, false);
    assert.equal(togo.country?.code, 'TG');
    assert.equal(togo.country?.city, 'Lomé');
    assert.equal(togo.isPublicIndexable, true);

    // When admin disables a country (active: false), its public route must return 404
    const disabledConfigs = DEFAULT_COUNTRIES_CONFIG.map((c) =>
      c.code === 'TG' ? { ...c, active: false } : c
    );
    const togoDisabled = parseAppRoute('/pays/togo', disabledConfigs);
    assert.equal(togoDisabled.isNotFound, true);
    assert.equal(togoDisabled.isPublicIndexable, false);

    const cat = parseAppRoute('/categories/antipaludiques');
    assert.equal(cat.category, 'Antipaludiques');
    assert.equal(cat.isPublicIndexable, true);

    const ph = parseAppRoute('/pharmacie/ph-cotonou-1');
    assert.equal(ph.pharmacyId, 'ph-cotonou-1');
    assert.equal(ph.isPublicIndexable, true);

    const med = parseAppRoute('/medicament/med-para-500');
    assert.equal(med.medicationId, 'med-para-500');
    assert.equal(med.isPublicIndexable, true);
  });

  it('marks all private/authenticated routes as non-indexable and blocks them in robots.txt', () => {
    const privatePaths = [
      '/admin',
      '/dashboard',
      '/ordonnances',
      '/commandes',
      '/livreur',
      '/assistant',
    ];
    const robots = buildRobotsTxt('https://nokapharma.example');
    assert.match(robots, /Sitemap: https:\/\/nokapharma\.example\/sitemap\.xml/);

    for (const p of privatePaths) {
      const parsed = parseAppRoute(p);
      assert.equal(parsed.isPublicIndexable, false, `${p} must not be indexable`);
      const meta = buildSeoMetadata({ route: parsed, baseUrl: 'https://nokapharma.example' });
      assert.match(meta.robots, /noindex/);
      assert.match(meta.robots, /nofollow/);
      assert.match(robots, new RegExp(`Disallow: ${p}`));
    }
  });

  it('generates valid sitemap.xml with active countries, hreflang, categories, and ZERO private routes', async () => {
    const xml = await buildSitemapXml({
      baseUrl: 'https://nokapharma.example',
      includeDynamicEntities: false,
    });
    assert.match(xml, /<urlset/);
    assert.match(xml, /hreflang="fr-BJ"/);
    assert.match(xml, /hreflang="fr-CI"/);
    assert.match(xml, /hreflang="x-default"/);

    for (const c of DEFAULT_COUNTRIES_CONFIG) {
      assert.match(xml, new RegExp(`/pays/${getCountrySlug(c)}`));
    }
    for (const cat of MEDICATION_CATEGORIES) {
      assert.match(xml, new RegExp(`/categories/${getCategorySlug(cat)}`));
    }
    // Togo is now part of the 54 active African countries
    assert.match(xml, /\/pays\/togo/);
    // Never expose private routes
    assert.doesNotMatch(xml, /\/admin/);
    assert.doesNotMatch(xml, /\/dashboard/);
    assert.doesNotMatch(xml, /\/ordonnances/);
    assert.doesNotMatch(xml, /\/commandes/);
    assert.doesNotMatch(xml, /\/livreur/);
  });

  it('injects route-specific head tags, Schema.org JSON-LD, noscript content, and returns HTTP 404 on unknown routes', () => {
    const template = `<!doctype html><html lang="fr"><head><title>Old</title></head><body><div id="root"></div></body></html>`;

    const bjHtml = renderSeoHtml({
      templateHtml: template,
      pathname: '/pays/benin',
      baseUrl: 'https://nokapharma.example',
    });
    assert.equal(bjHtml.statusCode, 200);
    assert.equal(bjHtml.robots, 'index, follow');
    assert.match(bjHtml.html, /Pharmacies à Cotonou \(Bénin\)/);
    assert.match(bjHtml.html, /rel="canonical" href="https:\/\/nokapharma\.example\/pays\/benin"/);
    assert.match(bjHtml.html, /application\/ld\+json/);
    assert.match(bjHtml.html, /id="nokapharma-noscript"/);

    const adminHtml = renderSeoHtml({
      templateHtml: template,
      pathname: '/admin',
      baseUrl: 'https://nokapharma.example',
    });
    assert.equal(adminHtml.statusCode, 200);
    assert.match(adminHtml.robots, /noindex, nofollow, noarchive/);
    assert.doesNotMatch(adminHtml.html, /id="nokapharma-noscript"/);

    const missingHtml = renderSeoHtml({
      templateHtml: template,
      pathname: '/route-inexistante-xyz',
      baseUrl: 'https://nokapharma.example',
    });
    assert.equal(missingHtml.statusCode, 404);
    assert.match(missingHtml.robots, /noindex, follow/);
  });

  it('serves /robots.txt and /sitemap.xml from Express app', async () => {
    const created = createNokaPharmaApp({ isProd: false });
    const server = http.createServer(created.app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      const rRes = await fetch(`${base}/robots.txt`);
      assert.equal(rRes.status, 200);
      assert.match(rRes.headers.get('content-type') || '', /text\/plain/);
      const rText = await rRes.text();
      assert.match(rText, /Disallow: \/ordonnances/);

      const sRes = await fetch(`${base}/sitemap.xml?static=1`);
      assert.equal(sRes.status, 200);
      assert.match(sRes.headers.get('content-type') || '', /xml/);
      const sText = await sRes.text();
      assert.match(sText, /\/pays\/benin/);
      assert.match(sText, /\/pays\/senegal/);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
