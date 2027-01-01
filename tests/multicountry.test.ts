import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createNokaPharmaApp } from '../server/app.ts';
import type { VerifiedAuthUser } from '../server/auth.ts';
import { NokaPharmaStore } from '../server/store.ts';
import {
  computeOrderTaxes,
  createDefaultPharmacyPaymentConfig,
  DEFAULT_COUNTRIES_CONFIG,
  formatMoney,
  groupCartItemsByPharmacy,
  mergeCountryConfigs,
  resolveAvailablePaymentMethods,
  resolvePharmacyCountry,
} from '../src/lib/countryEngine.ts';
import {
  INITIAL_ADMIN_EMAIL,
  type PaymentInitResponse,
  type PaymentManualConfirmResponse,
  type PaymentManualSubmitResponse,
} from '../src/shared/apiContracts.ts';
import type { CartItem, CountryConfig, Medication, Pharmacy } from '../src/types.ts';

async function httpJson<T = Record<string, unknown>>(
  baseUrl: string,
  method: string,
  route: string,
  options: { token?: string; body?: unknown } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data: data as T };
}

function makePharmacy(overrides: Partial<Pharmacy> = {}): Pharmacy {
  return {
    id: 'ph-bj-1',
    ownerId: 'owner-bj',
    name: 'Pharmacie Cotonou Test',
    city: 'Cotonou',
    district: 'Akpakpa',
    address: 'Boulevard de la Marina',
    phoneBusiness: '+22997001122',
    hours: '08:00 - 21:00',
    isOnDuty: false,
    deliveryFeeXof: 1000,
    deliveryTimeMin: 25,
    deliveryRadiusKm: 8,
    lat: 6.37,
    lng: 2.43,
    mapX: 50,
    mapY: 50,
    rating: 4.9,
    verified: true,
    countryCode: 'BJ',
    currency: 'XOF',
    ...overrides,
  };
}

function makeMedication(pharmacy: Pharmacy, overrides: Partial<Medication> = {}): Medication {
  return {
    id: `med-${pharmacy.id}-1`,
    pharmacyId: pharmacy.id,
    ownerId: pharmacy.ownerId,
    name: 'Paracétamol 500mg',
    genericName: 'Paracétamol',
    category: 'Antalgiques',
    dosage: '500mg',
    form: 'Boîte de 16',
    priceXof: 1000,
    stockQty: 40,
    lowStockThreshold: 5,
    batchNumber: 'LOT-001',
    expiryDate: '2029-12-31',
    requiresPrescription: false,
    ...overrides,
  };
}

describe('Multi-country engine, tax calculation & payment filtering', () => {
  it('resolves all 54 African countries, keeps tax rules unverified at 0%, and formats local currencies', () => {
    const codes = DEFAULT_COUNTRIES_CONFIG.map((c) => c.code);
    assert.equal(codes.length, 54, 'Expected all 54 sovereign African countries');
    assert.equal(new Set(codes).size, 54, 'ISO-2 country codes must be unique');
    assert.deepEqual(codes.slice(0, 6), ['SN', 'CI', 'CM', 'BJ', 'KE', 'CD']);
    for (const c of DEFAULT_COUNTRIES_CONFIG) {
      assert.equal(c.taxRule.standardVatPercent, 0, `${c.code} should not invent VAT rate`);
      assert.equal(c.taxRule.verifiedByAdmin, false, `${c.code} should start unverified`);
      assert.equal(c.active, true, `${c.code} should start available so admin can toggle it`);
    }
    assert.equal(resolvePharmacyCountry({ countryCode: 'BJ', city: 'Cotonou' }).currency, 'XOF');
    assert.equal(resolvePharmacyCountry({ countryCode: 'CM', city: 'Douala' }).currency, 'XAF');
    assert.equal(resolvePharmacyCountry({ countryCode: 'KE', city: 'Nairobi' }).currency, 'KES');
    assert.equal(resolvePharmacyCountry({ countryCode: 'CD', city: 'Kinshasa' }).currency, 'CDF');
    assert.equal(resolvePharmacyCountry({ countryCode: 'TG', city: 'Lomé' }).currency, 'XOF');
    assert.equal(resolvePharmacyCountry({ countryCode: 'NG', city: 'Lagos' }).currency, 'NGN');
    assert.equal(resolvePharmacyCountry({ countryCode: 'ZA', city: 'Johannesburg' }).currency, 'ZAR');
    assert.match(formatMoney(2500, 'KES'), /2\s?500\sKES/);
    assert.match(formatMoney(1500, 'XOF'), /1\s?500\sFCFA/);
  });

  it('computes taxes accurately with 0% NokaPharma commission, exemptions & delivery tax', () => {
    const bj = resolvePharmacyCountry({ countryCode: 'BJ', city: 'Cotonou' });
    const defaultSnap = computeOrderTaxes({
      items: [{ priceXof: 2000, quantity: 2, category: 'Antalgiques' }],
      deliveryFee: 1000,
      deliveryMode: 'delivery',
      country: bj,
    });
    assert.equal(defaultSnap.taxTotal, 0);
    assert.equal(defaultSnap.total, 5000);
    assert.equal(defaultSnap.nokaCommissionPercent, 0);
    assert.equal(defaultSnap.nokaCommissionAmount, 0);

    const configuredBj: CountryConfig = {
      ...bj,
      taxRule: {
        ...bj.taxRule,
        enabled: true,
        standardVatPercent: 18,
        reducedVatPercent: 5,
        additionalTaxLabel: 'Taxe locale test',
        additionalTaxPercent: 2,
        applyTaxToDelivery: true,
        exemptCategories: ['Antipaludiques'],
        verifiedByAdmin: true,
      },
    };
    const taxed = computeOrderTaxes({
      items: [
        { priceXof: 1000, quantity: 2, category: 'Antalgiques', taxCategory: 'standard' }, // 2000 -> 18% VAT (360) + 2% add (40)
        { priceXof: 1000, quantity: 1, category: 'Pédiatrie', taxCategory: 'medical_essential' }, // 1000 -> 5% VAT (50) + 2% add (20)
        { priceXof: 3000, quantity: 1, category: 'Antipaludiques' }, // exempt category -> 0
        { priceXof: 500, quantity: 1, category: 'Antalgiques', taxExempt: true }, // explicit exempt -> 0
      ],
      deliveryFee: 1000, // 18% VAT -> 180
      deliveryMode: 'delivery',
      country: configuredBj,
    });
    assert.equal(taxed.subtotal, 6500);
    assert.equal(taxed.taxableSubtotal, 3000);
    assert.equal(taxed.exemptSubtotal, 3500);
    assert.equal(taxed.vatAmount, 410);
    assert.equal(taxed.additionalTaxAmount, 60);
    assert.equal(taxed.deliveryTaxAmount, 180);
    assert.equal(taxed.taxTotal, 650);
    assert.equal(taxed.total, 8150);
    assert.equal(taxed.nokaCommissionAmount, 0);
  });

  it('filters payment methods honestly per country, admin disable list & pharmacy manual setup', () => {
    const bj = resolvePharmacyCountry({ countryCode: 'BJ', city: 'Cotonou' });
    const ci = resolvePharmacyCountry({ countryCode: 'CI', city: 'Abidjan' });
    const ke = resolvePharmacyCountry({ countryCode: 'KE', city: 'Nairobi' });

    const bjConfig = createDefaultPharmacyPaymentConfig(bj);
    bjConfig.manualNumbers = {
      mtn_momo: {
        enabled: true,
        phone: '+22997112233',
        accountName: 'Officine Cotonou',
      },
    };
    const bjOptions = resolveAvailablePaymentMethods({
      country: bj,
      pharmacy: { paymentConfig: bjConfig },
      platformDisabledProviders: ['fedapay'],
      serverProviders: {
        kkiapay: { enabled: true, sandbox: true, integrationMode: 'api_gateway' },
        mtn_momo: { enabled: false, sandbox: true, integrationMode: 'manual_transfer' },
      },
    });
    const bjIds = bjOptions.map((o) => o.provider);
    assert.ok(bjIds.includes('kkiapay'));
    assert.ok(bjIds.includes('mtn_momo'));
    assert.ok(bjIds.includes('cash_on_delivery'));
    assert.ok(!bjIds.includes('fedapay'), 'Admin disabled provider must be hidden');
    assert.ok(!bjIds.includes('mpesa'), 'Kenya operator must never appear in Benin');
    assert.ok(!bjIds.includes('wave'), 'Wave must not appear in Benin defaults');
    const mtnOpt = bjOptions.find((o) => o.provider === 'mtn_momo');
    assert.equal(mtnOpt?.flow, 'manual_transfer');
    assert.equal(mtnOpt?.apiConfigured, false);
    assert.match(mtnOpt?.honestNotice || '', /manuel/i);

    const ciOptions = resolveAvailablePaymentMethods({
      country: ci,
      pharmacy: {
        paymentConfig: {
          ...createDefaultPharmacyPaymentConfig(ci),
          manualNumbers: {
            orange_money: {
              enabled: true,
              phone: '+2250700112233',
              accountName: 'Officine CI',
            },
          },
        },
      },
    });
    assert.ok(ciOptions.some((o) => o.provider === 'orange_money' && o.flow === 'manual_transfer'));

    const keOptions = resolveAvailablePaymentMethods({ country: ke });
    assert.ok(!keOptions.some((o) => o.provider === 'kkiapay'));
    assert.ok(keOptions.some((o) => o.provider === 'cash_on_delivery'));
  });

  it('splits multi-pharmacy carts into isolated groups preserving per-pharmacy rules', () => {
    const phBj = makePharmacy({ id: 'ph-bj', countryCode: 'BJ', city: 'Cotonou' });
    const phCi = makePharmacy({ id: 'ph-ci', ownerId: 'owner-ci', countryCode: 'CI', city: 'Abidjan' });
    const items: CartItem[] = [
      { medication: makeMedication(phBj, { id: 'm1', priceXof: 1200 }), pharmacy: phBj, quantity: 2 },
      { medication: makeMedication(phCi, { id: 'm2', priceXof: 3000, requiresPrescription: true }), pharmacy: phCi, quantity: 1 },
      { medication: makeMedication(phBj, { id: 'm3', priceXof: 800 }), pharmacy: phBj, quantity: 1 },
    ];
    const groups = groupCartItemsByPharmacy(items);
    assert.equal(groups.length, 2);
    assert.equal(groups[0].pharmacyId, 'ph-bj');
    assert.equal(groups[0].subtotal, 3200);
    assert.equal(groups[0].requiresPrescription, false);
    assert.equal(groups[1].pharmacyId, 'ph-ci');
    assert.equal(groups[1].subtotal, 3000);
    assert.equal(groups[1].requiresPrescription, true);
  });

  it('merges newly added country configs and availability overrides without rebuilding defaults', () => {
    const merged = mergeCountryConfigs(DEFAULT_COUNTRIES_CONFIG, [
      {
        code: 'TG',
        active: false,
      },
      {
        code: 'RE',
        name: 'La Réunion',
        city: 'Saint-Denis',
        currency: 'EUR',
        phonePrefix: '+262',
        providers: ['card', 'cash_on_delivery'],
      },
    ]);
    assert.equal(merged.length, DEFAULT_COUNTRIES_CONFIG.length + 1);
    assert.equal(merged.find((c) => c.code === 'TG')?.active, false);
    assert.equal(merged.find((c) => c.code === 'RE')?.name, 'La Réunion');
  });
});

describe('Server multi-country, tax, manual transfer & COD API flows', () => {
  let tmpDir: string;
  let server: http.Server;
  let baseUrl: string;
  let store: NokaPharmaStore;

  const TOKENS: Record<string, VerifiedAuthUser> = {
    'tok-admin': { uid: 'uid-admin', email: INITIAL_ADMIN_EMAIL, emailVerified: true, isAdmin: true, role: 'admin', name: 'Admin Noka', idToken: 'tok-admin' },
    'tok-owner-bj': { uid: 'owner-bj', email: 'bj@pharma.test', emailVerified: true, isAdmin: false, role: 'pharmacist', name: 'Dr. Bénin', idToken: 'tok-owner-bj' },
    'tok-owner-ci': { uid: 'owner-ci', email: 'ci@pharma.test', emailVerified: true, isAdmin: false, role: 'pharmacist', name: 'Dr. CI', idToken: 'tok-owner-ci' },
    'tok-patient': { uid: 'patient-1', email: 'client@test.com', emailVerified: true, isAdmin: false, role: 'patient', name: 'Patient Test', idToken: 'tok-patient' },
  };

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noka-multicountry-'));
    store = new NokaPharmaStore(path.join(tmpDir, 'store.json'));
    const created = createNokaPharmaApp({
      store,
      verifyToken: async (token) => {
        const user = TOKENS[token];
        if (!user) throw new Error('Invalid test token');
        return user;
      },
      fetchDoc: async (collectionPath, docId) => {
        if (collectionPath === 'pharmacies') {
          if (docId === 'ph-bj-1') {
            return {
              ownerId: 'owner-bj',
              countryCode: 'BJ',
              city: 'Cotonou',
              currency: 'XOF',
              deliveryFeeXof: 1000,
            };
          }
          if (docId === 'ph-ci-1') {
            return {
              ownerId: 'owner-ci',
              countryCode: 'CI',
              city: 'Abidjan',
              currency: 'XOF',
              deliveryFeeXof: 1500,
            };
          }
        }
        if (collectionPath === 'medications') {
          if (docId === 'med-bj-1') return { pharmacyId: 'ph-bj-1', priceXof: 2000, stockQty: 10, blockedExpired: false };
          if (docId === 'med-ci-1') return { pharmacyId: 'ph-ci-1', priceXof: 3000, stockQty: 10, blockedExpired: false };
        }
        if (collectionPath === 'admins' && docId === 'uid-admin') {
          return { active: true };
        }
        return null;
      },
      isProd: false,
    });
    server = http.createServer(created.app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Invalid server address');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('allows admin to configure countries & tax rules and blocks non-admins', async () => {
    const pub = await httpJson<{ countries: CountryConfig[] }>(baseUrl, 'GET', '/api/countries');
    assert.equal(pub.status, 200);
    assert.ok(pub.data.countries.length >= 6);

    const forbidden = await httpJson(baseUrl, 'PUT', '/api/admin/countries/BJ', {
      token: 'tok-owner-bj',
      body: { code: 'BJ', name: 'Bénin', city: 'Cotonou', currency: 'XOF' },
    });
    assert.equal(forbidden.status, 403);

    const bj = pub.data.countries.find((c) => c.code === 'BJ')!;
    const updated = await httpJson<{ country: CountryConfig }>(baseUrl, 'PUT', '/api/admin/countries/BJ', {
      token: 'tok-admin',
      body: {
        ...bj,
        taxRule: {
          ...bj.taxRule,
          enabled: true,
          standardVatPercent: 18,
          applyTaxToDelivery: false,
          verifiedByAdmin: true,
          officialSourceNote: 'Config test admin',
        },
      },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.country.taxRule.standardVatPercent, 18);
  });

  it('enforces pharmacy isolation on payment & tax configs and records tax history', async () => {
    const denied = await httpJson(baseUrl, 'PUT', '/api/pharmacy/ph-bj-1/tax-config', {
      token: 'tok-owner-ci',
      body: { standardVatPercent: 10 },
    });
    assert.equal(denied.status, 403);

    const savedPay = await httpJson(baseUrl, 'PUT', '/api/pharmacy/ph-bj-1/payment-config', {
      token: 'tok-owner-bj',
      body: {
        enabledProviders: ['kkiapay', 'mtn_momo', 'cash_on_delivery'],
        kkiapayEnabled: true,
        fedapayEnabled: false,
        cardEnabled: false,
        cashOnDeliveryEnabled: true,
        manualTransferAllowed: true,
        manualNumbers: {
          mtn_momo: {
            provider: 'mtn_momo',
            enabled: true,
            phone: '+22997009988',
            accountName: 'Officine BJ',
          },
        },
      },
    });
    assert.equal(savedPay.status, 200);

    const savedTax = await httpJson(baseUrl, 'PUT', '/api/pharmacy/ph-bj-1/tax-config', {
      token: 'tok-owner-bj',
      body: {
        countryCode: 'BJ',
        useCountryDefaults: false,
        taxEnabled: true,
        standardVatPercent: 18,
        reducedVatPercent: 0,
        additionalTaxLabel: 'Taxe test',
        additionalTaxPercent: 0,
        applyTaxToDelivery: false,
        exemptCategories: ['Antipaludiques'],
        taxIdNumber: 'IFU-1234567890',
      },
    });
    assert.equal(savedTax.status, 200);

    const history = await httpJson<{ history: unknown[] }>(
      baseUrl,
      'GET',
      '/api/pharmacy/ph-bj-1/tax-history',
      { token: 'tok-owner-bj' }
    );
    assert.equal(history.status, 200);
    assert.ok(history.data.history.length >= 1);
  });

  it('rejects unavailable payment operator for pharmacy country (mpesa in BJ)', async () => {
    const res = await httpJson(baseUrl, 'POST', '/api/payments/initialize', {
      token: 'tok-patient',
      body: {
        idempotencyKey: 'idem-wrong-country-1',
        orderId: 'ord-wrong-1',
        orderRef: 'NK-2026-W01',
        provider: 'mpesa',
        amountXof: 5000,
        customerPhone: '+22997000000',
        countryCode: 'BJ',
        currency: 'XOF',
        pharmacyId: 'ph-bj-1',
        pharmacyOwnerId: 'owner-bj',
        deliveryMode: 'delivery',
        items: [{ medicationId: 'med-bj-1', quantity: 1 }],
      },
    });
    assert.equal(res.status, 400);
  });

  it('processes manual Mobile Money transfer from init -> submit ref -> owner confirm (0% commission)', async () => {
    // Tampered amount must be rejected by server tax verification
    const tampered = await httpJson(baseUrl, 'POST', '/api/payments/initialize', {
      token: 'tok-patient',
      body: {
        idempotencyKey: 'idem-manual-bj-tampered',
        orderId: 'ord-man-bj-bad',
        orderRef: 'NK-2026-M00',
        provider: 'mtn_momo',
        paymentFlow: 'manual_transfer',
        amountXof: 100,
        customerPhone: '+22997111111',
        countryCode: 'BJ',
        currency: 'XOF',
        pharmacyId: 'ph-bj-1',
        pharmacyOwnerId: 'owner-bj',
        deliveryMode: 'delivery',
        items: [{ medicationId: 'med-bj-1', quantity: 2 }],
      },
    });
    assert.equal(tampered.status, 400);

    const init = await httpJson<PaymentInitResponse>(baseUrl, 'POST', '/api/payments/initialize', {
      token: 'tok-patient',
      body: {
        idempotencyKey: 'idem-manual-bj-1',
        orderId: 'ord-man-bj-1',
        orderRef: 'NK-2026-M01',
        provider: 'mtn_momo',
        paymentFlow: 'manual_transfer',
        amountXof: 5720, // 4000 + 18% VAT (720) + 1000 delivery
        customerPhone: '+22997111111',
        countryCode: 'BJ',
        currency: 'XOF',
        pharmacyId: 'ph-bj-1',
        pharmacyOwnerId: 'owner-bj',
        deliveryMode: 'delivery',
        items: [{ medicationId: 'med-bj-1', quantity: 2 }],
      },
    });
    assert.equal(init.status, 201);
    assert.equal(init.data.payment.paymentFlow, 'manual_transfer');
    assert.equal(init.data.payment.amountXof, 5720);
    assert.equal(init.data.payment.taxTotalXof, 720);
    assert.equal(init.data.payment.nokaCommissionXof, 0);
    assert.equal(init.data.payment.manualReceiverPhone, '+22997009988');

    const txId = init.data.payment.txId;
    const submit = await httpJson<PaymentManualSubmitResponse>(
      baseUrl,
      'POST',
      `/api/payments/${txId}/mark-manual-submitted`,
      { token: 'tok-patient', body: { transferRef: 'MTN-REF-998877' } }
    );
    assert.equal(submit.status, 200);
    assert.equal(submit.data.payment.status, 'pending_confirmation');
    assert.equal(submit.data.payment.manualTransferRef, 'MTN-REF-998877');

    // Unauthorized pharmacy owner cannot confirm another pharmacy's transfer
    const wrongConfirm = await httpJson(
      baseUrl,
      'POST',
      `/api/payments/${txId}/confirm-manual`,
      { token: 'tok-owner-ci' }
    );
    assert.equal(wrongConfirm.status, 403);

    // Real pharmacy owner confirms transfer -> official REC-MAN receipt
    const confirmed = await httpJson<PaymentManualConfirmResponse>(
      baseUrl,
      'POST',
      `/api/payments/${txId}/confirm-manual`,
      { token: 'tok-owner-bj' }
    );
    assert.equal(confirmed.status, 200);
    assert.equal(confirmed.data.payment.status, 'confirmed');
    assert.match(confirmed.data.payment.receiptNumber || '', /^REC-MAN-/);

    // Duplicate confirm is idempotent
    const dup = await httpJson<PaymentManualConfirmResponse>(
      baseUrl,
      'POST',
      `/api/payments/${txId}/confirm-manual`,
      { token: 'tok-owner-bj' }
    );
    assert.equal(dup.status, 200);
    assert.equal(dup.data.alreadyConfirmed, true);
  });

  it('supports Cash on Delivery flow across Côte d’Ivoire pharmacy with COD receipt', async () => {
    const init = await httpJson<PaymentInitResponse>(baseUrl, 'POST', '/api/payments/initialize', {
      token: 'tok-patient',
      body: {
        idempotencyKey: 'idem-cod-ci-1',
        orderId: 'ord-cod-ci-1',
        orderRef: 'NK-2026-C01',
        provider: 'cash_on_delivery',
        amountXof: 4500,
        customerPhone: '+22507001122',
        countryCode: 'CI',
        currency: 'XOF',
        pharmacyId: 'ph-ci-1',
        pharmacyOwnerId: 'owner-ci',
        deliveryMode: 'delivery',
        items: [{ medicationId: 'med-ci-1', quantity: 1 }], // 3000 + 1500 = 4500 (CI tax is 0% unverified)
      },
    });
    assert.equal(init.status, 201);
    assert.equal(init.data.payment.paymentFlow, 'cash_on_delivery');
    assert.equal(init.data.payment.amountXof, 4500);
    assert.equal(init.data.payment.nokaCommissionXof, 0);

    const confirmed = await httpJson<PaymentManualConfirmResponse>(
      baseUrl,
      'POST',
      `/api/payments/${init.data.payment.txId}/confirm-manual`,
      { token: 'tok-owner-ci' }
    );
    assert.equal(confirmed.status, 200);
    assert.match(confirmed.data.payment.receiptNumber || '', /^REC-COD-/);
  });
});
