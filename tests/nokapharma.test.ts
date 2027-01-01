import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createNokaPharmaApp } from '../server/app.ts';
import { verifyFirebaseIdToken, type VerifiedAuthUser } from '../server/auth.ts';
import { computeWebhookSignature, verifyWebhookSignature } from '../server/payments.ts';
import { NokaPharmaStore } from '../server/store.ts';
import {
  buildGoogleMapsDirectionsUrl,
  buildMedicationInquiryMessage,
  buildPharmacyCallUrl,
  buildPharmacySmsUrl,
  buildPharmacyWhatsAppUrl,
  formatClockTime,
  getMedicationStockState,
  getPharmacyOpenStatus,
  normalizePhoneForDial,
} from '../src/lib/format.ts';
import {
  buildPrivatePrescriptionPath,
  isStorageUnavailableError,
  sanitizeStorageFileName,
  validatePrescriptionFile,
} from '../src/lib/storage.ts';
import {
  computeAnnualSavingsPercent,
  computeSubscriptionMrr,
  formatQuota,
  getSubscriptionHealth,
  resolveVisiblePlans,
  slugifyPlanId,
  SUGGESTED_DEFAULT_PLANS,
} from '../src/lib/plans.ts';
import {
  clearPublicCatalogCache,
  formatCacheAge,
  formatCacheBytes,
  getPublicCatalogCacheStats,
  isNewerVersion,
  PUBLIC_CATALOG_CACHE_KEY,
  readPublicCatalogCache,
  writePublicCatalogCache,
} from '../src/lib/dataCache.ts';
import {
  computeFinancialBreakdown,
  hasFullGeminiSubscription,
  hasProAiSubscription,
  INITIAL_ADMIN_EMAIL,
  type AdminAlertsResponse,
  type HealthResponse,
  type OtpGenerateResponse,
  type OtpVerifyResponse,
  type PaymentInitResponse,
  type PaymentRefundResponse,
  type PaymentSandboxConfirmResponse,
  type PaymentStatusResponse,
  type PaymentWebhookResponse,
  type SubscriptionInitResponse,
} from '../src/shared/apiContracts.ts';

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function signTestJwt(
  privateKey: crypto.KeyObject,
  header: Record<string, unknown>,
  payload: Record<string, unknown>
): string {
  const h = toBase64Url(JSON.stringify(header));
  const p = toBase64Url(JSON.stringify(payload));
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${h}.${p}`), privateKey);
  return `${h}.${p}.${toBase64Url(sig)}`;
}

async function httpJson<T = Record<string, unknown>>(
  baseUrl: string,
  method: string,
  route: string,
  options: {
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
): Promise<{ status: number; data: T }> {
  const raw = options.body !== undefined ? JSON.stringify(options.body) : undefined;
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      ...(raw ? { 'Content-Type': 'application/json' } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.headers || {}),
    },
    body: raw,
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

describe('NokaPharma 2.1 — Suite de tests de stabilisation', () => {
  const projectId = 'nokapharma-test-proj';
  const keyPair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const nowSec = Math.floor(Date.now() / 1000);

  let tmpDir = '';
  let storeFile = '';
  let store: NokaPharmaStore;
  let server: http.Server;
  let baseUrl = '';
  let prodServer: http.Server;
  let prodBaseUrl = '';

  const users: Record<string, VerifiedAuthUser> = {
    'tok-patient': {
      uid: 'patient-01',
      email: 'patient@example.test',
      emailVerified: true,
      idToken: 'tok-patient',
      isAdmin: false,
      role: 'patient',
    },
    'tok-other': {
      uid: 'patient-02',
      email: 'other@example.test',
      emailVerified: true,
      idToken: 'tok-other',
      isAdmin: false,
      role: 'patient',
    },
    'tok-pharma': {
      uid: 'owner-01',
      email: 'pharma@example.test',
      emailVerified: true,
      idToken: 'tok-pharma',
      isAdmin: false,
      role: 'pharmacist',
    },
    'tok-courier-ok': {
      uid: 'courier-01',
      email: 'courier1@example.test',
      emailVerified: true,
      idToken: 'tok-courier-ok',
      isAdmin: false,
      role: 'courier',
    },
    'tok-courier-bad': {
      uid: 'courier-99',
      email: 'courier99@example.test',
      emailVerified: true,
      idToken: 'tok-courier-bad',
      isAdmin: false,
      role: 'courier',
    },
    'tok-admin': {
      uid: 'admin-01',
      email: INITIAL_ADMIN_EMAIL,
      emailVerified: true,
      idToken: 'tok-admin',
      isAdmin: true,
      role: 'admin',
    },
  };

  const mockOrders: Record<string, Record<string, unknown>> = {
    'ord-100': {
      id: 'ord-100',
      patientId: 'patient-01',
      pharmacyOwnerId: 'owner-01',
      assignedCourierId: 'courier-01',
      status: 'in_transit',
    },
    'ord-expired-otp': {
      id: 'ord-expired-otp',
      patientId: 'patient-01',
      pharmacyOwnerId: 'owner-01',
      assignedCourierId: 'courier-01',
      status: 'in_transit',
    },
    'ord-lockout': {
      id: 'ord-lockout',
      patientId: 'patient-01',
      pharmacyOwnerId: 'owner-01',
      assignedCourierId: 'courier-01',
      status: 'in_transit',
    },
  };

  const mockPharmacies: Record<string, Record<string, unknown>> = {
    'ph-01': { id: 'ph-01', ownerId: 'owner-01', name: 'Officine Centrale', deliveryFeeXof: 1000, plan: 'pro' },
    'ph-essentiel': { id: 'ph-essentiel', ownerId: 'owner-01', name: 'Officine Essentiel', deliveryFeeXof: 1000, plan: 'essentiel' },
  };

  const mockMedications: Record<string, Record<string, unknown>> = {
    'med-valid': {
      id: 'med-valid',
      pharmacyId: 'ph-01',
      name: 'Paracétamol 500mg',
      priceXof: 1500,
      stockQty: 10,
      expiryDate: '2029-12-31',
      blockedExpired: false,
    },
    'med-expired': {
      id: 'med-expired',
      pharmacyId: 'ph-01',
      name: 'Lot expiré test',
      priceXof: 2000,
      stockQty: 5,
      expiryDate: '2020-01-01',
      blockedExpired: false,
    },
  };

  const savedEnv: Record<string, string | undefined> = {};

  before(async () => {
    for (const key of ['FEDAPAY_SECRET_KEY', 'FEDAPAY_WEBHOOK_SECRET', 'KKIAPAY_PRIVATE_KEY', 'KKIAPAY_WEBHOOK_SECRET', 'PAYMENT_WEBHOOK_SECRET', 'GEMINI_API_KEY']) {
      savedEnv[key] = process.env[key];
    }
    delete process.env.FEDAPAY_SECRET_KEY;
    delete process.env.KKIAPAY_PRIVATE_KEY;
    delete process.env.GEMINI_API_KEY;
    process.env.FEDAPAY_WEBHOOK_SECRET = 'test-fedapay-secret-2026';
    process.env.KKIAPAY_WEBHOOK_SECRET = 'test-kkiapay-secret-2026';
    process.env.PAYMENT_WEBHOOK_SECRET = 'test-pay-secret-2026';

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nokapharma-test-'));
    storeFile = path.join(tmpDir, 'store.json');
    store = new NokaPharmaStore(storeFile);

    const verifyToken = async (tok: string) => {
      const u = users[tok];
      if (!u) throw new Error('Jeton invalide');
      return { ...u };
    };
    const fetchDoc = async (col: string, docId: string) => {
      if (col === 'orders') return mockOrders[docId] || null;
      if (col === 'pharmacies') return mockPharmacies[docId] || null;
      if (col === 'medications') return mockMedications[docId] || null;
      return null;
    };

    const { app } = createNokaPharmaApp({
      store,
      verifyToken,
      fetchDoc,
      isProd: false,
      sandboxOverride: true,
    });
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const prodStore = new NokaPharmaStore(path.join(tmpDir, 'store-prod.json'));
    const { app: prodApp } = createNokaPharmaApp({
      store: prodStore,
      verifyToken,
      fetchDoc,
      isProd: true,
      sandboxOverride: false,
    });
    prodServer = http.createServer(prodApp);
    await new Promise<void>((resolve) => prodServer.listen(0, '127.0.0.1', resolve));
    const prodAddr = prodServer.address() as { port: number };
    prodBaseUrl = `http://127.0.0.1:${prodAddr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => prodServer.close(() => resolve()));
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('1. Authentification & vérification cryptographique JWT', () => {
    it('valide un JWT Firebase RS256 légitime et détecte le rôle admin vérifié', async () => {
      const token = signTestJwt(
        keyPair.privateKey,
        { alg: 'RS256', kid: 'k1' },
        {
          aud: projectId,
          iss: `https://securetoken.google.com/${projectId}`,
          sub: 'uid_admin_1',
          iat: nowSec - 10,
          exp: nowSec + 3600,
          email: INITIAL_ADMIN_EMAIL,
          email_verified: true,
        }
      );
      const user = await verifyFirebaseIdToken(token, {
        projectId,
        nowSec,
        getKey: async () => keyPair.publicKey,
      });
      assert.equal(user.uid, 'uid_admin_1');
      assert.equal(user.isAdmin, true);
      assert.equal(user.role, 'admin');
    });

    it('rejette un JWT expiré ou avec une mauvaise audience', async () => {
      const expired = signTestJwt(
        keyPair.privateKey,
        { alg: 'RS256', kid: 'k1' },
        {
          aud: projectId,
          iss: `https://securetoken.google.com/${projectId}`,
          sub: 'uid_1',
          iat: nowSec - 7200,
          exp: nowSec - 60,
        }
      );
      await assert.rejects(() =>
        verifyFirebaseIdToken(expired, {
          projectId,
          nowSec,
          getKey: async () => keyPair.publicKey,
        })
      );

      const wrongAud = signTestJwt(
        keyPair.privateKey,
        { alg: 'RS256', kid: 'k1' },
        {
          aud: 'autre-projet',
          iss: `https://securetoken.google.com/${projectId}`,
          sub: 'uid_1',
          iat: nowSec - 10,
          exp: nowSec + 3600,
        }
      );
      await assert.rejects(() =>
        verifyFirebaseIdToken(wrongAud, {
          projectId,
          nowSec,
          getKey: async () => keyPair.publicKey,
        })
      );
    });

    it('refuse les routes privées sans jeton (401) ou avec jeton falsifié (401)', async () => {
      const noTok = await httpJson(baseUrl, 'POST', '/api/payments/initialize', {
        body: { orderId: 'ord-1' },
      });
      assert.equal(noTok.status, 401);

      const badTok = await httpJson(baseUrl, 'GET', '/api/admin/payments', {
        token: 'fake-token',
      });
      assert.equal(badTok.status, 401);
    });
  });

  describe('2. Autorisations & rôles serveur', () => {
    it('bloque l’accès non-admin à /api/admin/payments (403) et autorise l’admin vérifié (200)', async () => {
      const forbidden = await httpJson(baseUrl, 'GET', '/api/admin/payments', {
        token: 'tok-patient',
      });
      assert.equal(forbidden.status, 403);

      const allowed = await httpJson<{ payments: unknown[]; breakdown: Record<string, number> }>(
        baseUrl,
        'GET',
        '/api/admin/payments',
        { token: 'tok-admin' }
      );
      assert.equal(allowed.status, 200);
      assert.ok(Array.isArray(allowed.data.payments));
      assert.equal(typeof allowed.data.breakdown.confirmedAmount, 'number');
    });

    it('empêche l’usurpation de rôle côté client sur /api/assistant', async () => {
      // Sans GEMINI_API_KEY, l’endpoint retourne 503 après validation d’entrée ;
      // vérifions qu’un corps vide retourne bien 400.
      const invalid = await httpJson(baseUrl, 'POST', '/api/assistant', {
        body: { message: ' ', role: 'admin' },
      });
      assert.equal(invalid.status, 400);

      const noKey = await httpJson(baseUrl, 'POST', '/api/assistant', {
        body: { message: 'Bonjour, où trouver une pharmacie de garde ?', role: 'admin' },
      });
      assert.equal(noKey.status, 503);
    });
  });

  describe('3. Commandes & blocage des lots périmés', () => {
    it('bloque les lots périmés ou marqués en quarantaine et détecte la rupture', () => {
      assert.equal(
        getMedicationStockState({
          stockQty: 50,
          lowStockThreshold: 5,
          expiryDate: '2020-01-01',
          blockedExpired: false,
        }),
        'expired'
      );
      assert.equal(
        getMedicationStockState({
          stockQty: 50,
          lowStockThreshold: 5,
          expiryDate: '2030-12-31',
          blockedExpired: true,
        }),
        'expired'
      );
      assert.equal(
        getMedicationStockState({
          stockQty: 0,
          lowStockThreshold: 5,
          expiryDate: '2030-12-31',
        }),
        'out'
      );
      assert.equal(
        getMedicationStockState({
          stockQty: 4,
          lowStockThreshold: 5,
          expiryDate: '2030-12-31',
        }),
        'low'
      );
    });
  });

  describe('4. Ordonnances privées & validation stricte', () => {
    it('génère un chemin privé assaini sous prescriptions/{pharmacyId}/{patientId}/{rxId}/', () => {
      const sanitized = sanitizeStorageFileName('../mon ordonnance (test).pdf');
      assert.equal(sanitized.includes('..'), false);
      assert.equal(sanitized.includes('/'), false);
      const storagePath = buildPrivatePrescriptionPath('ph-01', 'patient-01', 'rx-99', sanitized);
      assert.match(storagePath, /^prescriptions\/ph-01\/patient-01\/rx-99\/[a-zA-Z0-9._-]+$/);
    });

    it('rejette les formats interdits et les fichiers > 10 Mo', () => {
      const badType = new File(['abc'], 'script.html', { type: 'text/html' });
      assert.ok(validatePrescriptionFile(badType));

      const bigPdf = new File([new Uint8Array(10 * 1024 * 1024 + 10)], 'huge.pdf', {
        type: 'application/pdf',
      });
      assert.ok(validatePrescriptionFile(bigPdf));

      const okImg = new File([new Uint8Array(1024)], 'rx.png', { type: 'image/png' });
      assert.equal(validatePrescriptionFile(okImg), null);
    });
  });

  describe('5. Paiements, idempotence, webhooks signés et remboursements', () => {
    let createdTxId = '';

    it('initialise une session sans fabriquer de référence opérateur fictive et déduplique par clé d’idempotence', async () => {
      const payload = {
        orderId: 'ord-pay-1',
        orderRef: 'NK-2026-101',
        provider: 'fedapay',
        countryCode: 'BJ',
        currency: 'XOF',
        amountXof: 7500,
        customerPhone: '+221771234567',
        idempotencyKey: 'idem-ord-pay-1',
        pharmacyId: 'ph-01',
        pharmacyOwnerId: 'owner-01',
      };

      const first = await httpJson<PaymentInitResponse>(baseUrl, 'POST', '/api/payments/initialize', {
        token: 'tok-patient',
        body: payload,
      });
      assert.equal(first.status, 201);
      assert.equal(first.data.deduplicated, false);
      assert.equal(first.data.payment.mode, 'sandbox');
      assert.equal(first.data.payment.status, 'awaiting_provider');
      assert.equal(first.data.payment.providerReference, undefined);
      assert.equal(first.data.payment.receiptNumber, undefined);
      createdTxId = first.data.payment.txId;

      const replay = await httpJson<PaymentInitResponse>(baseUrl, 'POST', '/api/payments/initialize', {
        token: 'tok-patient',
        body: payload,
      });
      assert.equal(replay.status, 200);
      assert.equal(replay.data.deduplicated, true);
      assert.equal(replay.data.payment.txId, createdTxId);
    });

    it('empêche un autre patient de consulter une transaction (403)', async () => {
      const denied = await httpJson<PaymentStatusResponse>(
        baseUrl,
        'GET',
        `/api/payments/${createdTxId}/status`,
        { token: 'tok-other' }
      );
      assert.equal(denied.status, 403);

      const allowed = await httpJson<PaymentStatusResponse>(
        baseUrl,
        'GET',
        `/api/payments/${createdTxId}/status`,
        { token: 'tok-patient' }
      );
      assert.equal(allowed.status, 200);
      assert.equal(allowed.data.payment.txId, createdTxId);
    });

    it('valide les signatures webhook FedaPay et Kkiapay, contrôle le montant et bloque le replay', async () => {
      const webhookBody = {
        eventId: 'evt-fedapay-001',
        txId: createdTxId,
        status: 'confirmed',
        amountXof: 7500,
        currency: 'XOF',
        providerReference: 'fp_live_ref_8842',
      };
      const rawBuf = Buffer.from(JSON.stringify(webhookBody));
      assert.equal(
        verifyWebhookSignature(rawBuf, 'test-fedapay-secret-2026', computeWebhookSignature(rawBuf, 'test-fedapay-secret-2026')),
        true
      );
      // Verify FedaPay t=...,s=... header format
      const fpTs = '1734768000';
      const fpSig = crypto
        .createHmac('sha256', 'test-fedapay-secret-2026')
        .update(Buffer.concat([Buffer.from(`${fpTs}.`), rawBuf]))
        .digest('hex');
      assert.equal(
        verifyWebhookSignature(rawBuf, 'test-fedapay-secret-2026', `t=${fpTs},s=${fpSig}`),
        true
      );
      // Verify Kkiapay shared webhook secret header format
      assert.equal(
        verifyWebhookSignature(rawBuf, 'test-kkiapay-secret-2026', 'test-kkiapay-secret-2026'),
        true
      );

      // Signature invalide -> 401
      const badSig = await httpJson<PaymentWebhookResponse>(
        baseUrl,
        'POST',
        '/api/payments/webhook/fedapay',
        {
          body: webhookBody,
          headers: { 'x-fedapay-signature': 'deadbeef' },
        }
      );
      assert.equal(badSig.status, 401);

      // Montant incohérent -> 400
      const wrongAmtBody = { ...webhookBody, eventId: 'evt-fedapay-bad-amt', amountXof: 100 };
      const wrongAmtSig = computeWebhookSignature(
        Buffer.from(JSON.stringify(wrongAmtBody)),
        'test-fedapay-secret-2026'
      );
      const badAmt = await httpJson<PaymentWebhookResponse>(
        baseUrl,
        'POST',
        '/api/payments/webhook/fedapay',
        {
          body: wrongAmtBody,
          headers: { 'x-nokapharma-signature': wrongAmtSig },
        }
      );
      assert.equal(badAmt.status, 400);

      // Webhook légitime FedaPay -> 200 + émission du reçu officiel
      const ok = await httpJson<PaymentWebhookResponse>(
        baseUrl,
        'POST',
        '/api/payments/webhook/fedapay',
        {
          body: webhookBody,
          headers: { 'x-fedapay-signature': `t=${fpTs},s=${fpSig}` },
        }
      );
      assert.equal(ok.status, 200);
      assert.equal(ok.data.payment?.status, 'confirmed');
      assert.equal(ok.data.payment?.providerReference, 'fp_live_ref_8842');
      assert.ok(ok.data.payment?.receiptNumber?.startsWith('REC-NK-2026-101'));

      // Replay eventId -> duplicate: true
      const dup = await httpJson<PaymentWebhookResponse>(
        baseUrl,
        'POST',
        '/api/payments/webhook/fedapay',
        {
          body: webhookBody,
          headers: { 'x-fedapay-signature': `t=${fpTs},s=${fpSig}` },
        }
      );
      assert.equal(dup.status, 200);
      assert.equal(dup.data.duplicate, true);

      // Opérateur inconnu ou indisponible dans le pays -> 400
      const rejectedUnknown = await httpJson(baseUrl, 'POST', '/api/payments/initialize', {
        token: 'tok-patient',
        body: {
          orderId: 'ord-old-1',
          orderRef: 'NK-OLD-01',
          provider: 'unsupported_pay',
          amountXof: 2000,
          customerPhone: '+22997001122',
          idempotencyKey: 'idem-old-1',
          pharmacyId: 'ph-01',
          pharmacyOwnerId: 'owner-01',
        },
      });
      assert.equal(rejectedUnknown.status, 400);

      const rejectedWrongCountry = await httpJson(baseUrl, 'POST', '/api/payments/initialize', {
        token: 'tok-patient',
        body: {
          orderId: 'ord-old-2',
          orderRef: 'NK-OLD-02',
          provider: 'wave',
          countryCode: 'BJ',
          amountXof: 2000,
          customerPhone: '+22997001122',
          idempotencyKey: 'idem-old-2',
          pharmacyId: 'ph-01',
          pharmacyOwnerId: 'owner-01',
        },
      });
      assert.equal(rejectedWrongCountry.status, 400);
    });

    it('enregistre un remboursement autorisé et conserve l’historique de confirmation', async () => {
      const denied = await httpJson(baseUrl, 'POST', `/api/payments/${createdTxId}/refund`, {
        token: 'tok-patient',
        body: { reason: 'Tentative non autorisée' },
      });
      assert.equal(denied.status, 403);

      const refunded = await httpJson<PaymentRefundResponse>(
        baseUrl,
        'POST',
        `/api/payments/${createdTxId}/refund`,
        {
          token: 'tok-pharma',
          body: { reason: 'Rupture lot officine' },
        }
      );
      assert.equal(refunded.status, 200);
      assert.equal(refunded.data.payment.status, 'refunded');
      assert.ok(refunded.data.payment.confirmationHistory.length >= 3);
    });

    it('bloque confirm-sandbox en mode production (403) et l’autorise uniquement en sandbox', async () => {
      const prodInit = await httpJson<PaymentInitResponse>(
        prodBaseUrl,
        'POST',
        '/api/payments/initialize',
        {
          token: 'tok-patient',
          body: {
            orderId: 'ord-prod-1',
            orderRef: 'NK-PROD-01',
            provider: 'fedapay',
            amountXof: 3000,
            customerPhone: '+22997001122',
            idempotencyKey: 'idem-prod-1',
            pharmacyId: 'ph-01',
            pharmacyOwnerId: 'owner-01',
          },
        }
      );
      assert.equal(prodInit.status, 201);
      const blocked = await httpJson(
        prodBaseUrl,
        'POST',
        `/api/payments/${prodInit.data.payment.txId}/confirm-sandbox`,
        { token: 'tok-patient' }
      );
      assert.equal(blocked.status, 403);

      const sbxInit = await httpJson<PaymentInitResponse>(
        baseUrl,
        'POST',
        '/api/payments/initialize',
        {
          token: 'tok-patient',
          body: {
            orderId: 'ord-sbx-1',
            orderRef: 'NK-SBX-01',
            provider: 'kkiapay',
            amountXof: 4500,
            customerPhone: '+22997010203',
            idempotencyKey: 'idem-sbx-1',
            pharmacyId: 'ph-01',
            pharmacyOwnerId: 'owner-01',
          },
        }
      );
      const sbxOk = await httpJson<PaymentSandboxConfirmResponse>(
        baseUrl,
        'POST',
        `/api/payments/${sbxInit.data.payment.txId}/confirm-sandbox`,
        { token: 'tok-patient' }
      );
      assert.equal(sbxOk.status, 200);
      assert.equal(sbxOk.data.payment.mode, 'sandbox');
      assert.equal(sbxOk.data.payment.status, 'confirmed');
      assert.ok(sbxOk.data.payment.receiptNumber?.startsWith('REC-SBX-'));
    });
  });

  describe('6. Livraisons & OTP à usage unique', () => {
    it('interdit la génération/vérification par un tiers et impose l’usage unique', async () => {
      // Un livreur non autorisé ne peut pas générer l’OTP
      const genDenied = await httpJson(baseUrl, 'POST', '/api/deliveries/generate-otp', {
        token: 'tok-courier-bad',
        body: { orderId: 'ord-100' },
      });
      assert.equal(genDenied.status, 403);

      // Le patient génère l’OTP
      const genOk = await httpJson<OtpGenerateResponse>(
        baseUrl,
        'POST',
        '/api/deliveries/generate-otp',
        {
          token: 'tok-patient',
          body: { orderId: 'ord-100' },
        }
      );
      assert.equal(genOk.status, 200);
      assert.match(genOk.data.otp, /^\d{6}$/);
      assert.equal(genOk.data.singleUse, true);

      // Un livreur non affecté ne peut pas vérifier (403)
      const badCourier = await httpJson<OtpVerifyResponse>(
        baseUrl,
        'POST',
        '/api/deliveries/verify-otp',
        {
          token: 'tok-courier-bad',
          body: { orderId: 'ord-100', code: genOk.data.otp },
        }
      );
      assert.equal(badCourier.status, 403);

      // Le livreur affecté valide avec succès (200)
      const ok = await httpJson<OtpVerifyResponse>(
        baseUrl,
        'POST',
        '/api/deliveries/verify-otp',
        {
          token: 'tok-courier-ok',
          body: { orderId: 'ord-100', code: genOk.data.otp },
        }
      );
      assert.equal(ok.status, 200);
      assert.equal(ok.data.verified, true);

      // Deuxième utilisation -> refusée (409 usage unique)
      const replay = await httpJson<OtpVerifyResponse>(
        baseUrl,
        'POST',
        '/api/deliveries/verify-otp',
        {
          token: 'tok-courier-ok',
          body: { orderId: 'ord-100', code: genOk.data.otp },
        }
      );
      assert.equal(replay.status, 409);
      assert.equal(replay.data.verified, false);
    });

    it('verrouille après 5 tentatives erronées (429) et rejette un OTP expiré (410)', async () => {
      const genLock = await httpJson<OtpGenerateResponse>(
        baseUrl,
        'POST',
        '/api/deliveries/generate-otp',
        { token: 'tok-patient', body: { orderId: 'ord-lockout' } }
      );
      const wrongCode = genLock.data.otp === '000000' ? '111111' : '000000';
      for (let i = 0; i < 5; i++) {
        const res = await httpJson<OtpVerifyResponse>(
          baseUrl,
          'POST',
          '/api/deliveries/verify-otp',
          { token: 'tok-courier-ok', body: { orderId: 'ord-lockout', code: wrongCode } }
        );
        assert.equal(res.status, 400);
        assert.equal(res.data.attemptsRemaining, 4 - i);
      }
      const locked = await httpJson<OtpVerifyResponse>(
        baseUrl,
        'POST',
        '/api/deliveries/verify-otp',
        { token: 'tok-courier-ok', body: { orderId: 'ord-lockout', code: genLock.data.otp } }
      );
      assert.equal(locked.status, 429);

      // Expiration OTP
      const genExp = await httpJson<OtpGenerateResponse>(
        baseUrl,
        'POST',
        '/api/deliveries/generate-otp',
        { token: 'tok-patient', body: { orderId: 'ord-expired-otp' } }
      );
      const storedOtp = store.getOtp('ord-expired-otp')!;
      storedOtp.expiresAtMs = Date.now() - 10_000;
      store.saveOtp(storedOtp);

      const expiredRes = await httpJson<OtpVerifyResponse>(
        baseUrl,
        'POST',
        '/api/deliveries/verify-otp',
        { token: 'tok-courier-ok', body: { orderId: 'ord-expired-otp', code: genExp.data.otp } }
      );
      assert.equal(expiredRes.status, 410);
    });
  });

  describe('7. Indicateurs financiers réels', () => {
    it('distingue confirmés, en attente, échoués et remboursés sans double soustraction', () => {
      const b = computeFinancialBreakdown([
        { status: 'confirmed', amountXof: 5000 },
        { status: 'paid', amountXof: 2500 },
        { status: 'awaiting_provider', amountXof: 4000 },
        { status: 'pending_confirmation', amountXof: 1000 },
        { status: 'failed', amountXof: 2000 },
        { status: 'refunded', amountXof: 3000 },
      ]);
      assert.equal(b.confirmedAmount, 7500);
      assert.equal(b.confirmedCount, 2);
      assert.equal(b.pendingAmount, 5000);
      assert.equal(b.pendingCount, 2);
      assert.equal(b.failedAmount, 2000);
      assert.equal(b.failedCount, 1);
      assert.equal(b.refundedAmount, 3000);
      assert.equal(b.refundedCount, 1);
      assert.equal(b.netConfirmedAmount, 7500);
    });
  });

  describe('8. Persistance durable & santé fournisseurs admin', () => {
    it('recharge les transactions, clés d’idempotence, webhooks et OTP depuis le disque', () => {
      const reloaded = new NokaPharmaStore(storeFile);
      assert.ok(reloaded.findPaymentByIdempotencyKey('idem-ord-pay-1'));
      assert.equal(reloaded.hasWebhookEvent('evt-fedapay-001'), true);
      assert.equal(reloaded.getOtp('ord-100')?.consumed, true);
      assert.ok(reloaded.getOtpAttempts('ord-lockout').length >= 5);
    });

    it('/api/health expose providers (tableau) et providersMap ainsi que persistenceDriver', async () => {
      const health = await httpJson<HealthResponse>(baseUrl, 'GET', '/api/health');
      assert.equal(health.status, 200);
      assert.equal(health.data.ok, true);
      assert.equal(health.data.persistenceDriver, 'file_durable');
      assert.equal(health.data.authRequired, true);
      assert.equal(Array.isArray(health.data.providers), true);
      assert.equal(health.data.providers.length, 10);
      assert.equal(health.data.providersMap.fedapay, false);
      assert.equal(health.data.providersMap.kkiapay, false);
    });
  });

  describe('9. Administration — Tarifs d’abonnement & calcul MRR', () => {
    it('génère des slugs propres, calcule les économies annuelles et le MRR réel par offre', () => {
      assert.equal(slugifyPlanId('Offre Réseau Étendu 2026!'), 'offre-reseau-etendu-2026');
      assert.equal(computeAnnualSavingsPercent(39000, 390000), 17);
      assert.equal(computeAnnualSavingsPercent(10000, 120000), 0);
      assert.equal(formatQuota(0, 'produits'), 'produits illimités');
      assert.equal(formatQuota(500, 'produits'), '500 produits');

      const mrr = computeSubscriptionMrr(
        [{ plan: 'essentiel' }, { plan: 'pro' }, { plan: 'pro' }, { plan: 'custom-vip' }],
        SUGGESTED_DEFAULT_PLANS
      );
      assert.equal(mrr.totalEstimatedMrrXof, 19000 + 39000 * 2);
      const customRow = mrr.rows.find((r) => r.planId === 'custom-vip');
      assert.ok(customRow);
      assert.equal(customRow.pharmaciesCount, 1);
      assert.equal(customRow.active, false);
    });
  });

  describe('10. Commercialisation — Versionning & vérification serveur des paniers', () => {
    it('/api/version expose la version active et les notes de mise à jour', async () => {
      const res = await httpJson<{ version: string; releaseDate: string; releaseNotes: string }>(
        baseUrl,
        'GET',
        '/api/version'
      );
      assert.equal(res.status, 200);
      assert.ok(res.data.version.length >= 3);
      assert.ok(res.data.releaseNotes.length >= 10);
    });

    it('rejette une manipulation de prix ou un lot périmé lors de /api/payments/initialize', async () => {
      // Price tampering (client sends 100 XOF instead of 2*1500 + 1000 = 4000 XOF)
      const tampered = await httpJson(baseUrl, 'POST', '/api/payments/initialize', {
        token: 'tok-patient',
        body: {
          orderId: 'ord-tamper-1',
          orderRef: 'NK-2026-991',
          provider: 'fedapay',
          amountXof: 100,
          customerPhone: '+221774128819',
          idempotencyKey: 'idem-tamper-001',
          pharmacyId: 'ph-01',
          pharmacyOwnerId: 'owner-01',
          deliveryMode: 'delivery',
          items: [{ medicationId: 'med-valid', quantity: 2 }],
        },
      });
      assert.equal(tampered.status, 400);

      // Expired medication rejected server-side
      const expired = await httpJson(baseUrl, 'POST', '/api/payments/initialize', {
        token: 'tok-patient',
        body: {
          orderId: 'ord-exp-1',
          orderRef: 'NK-2026-992',
          provider: 'fedapay',
          amountXof: 2000,
          customerPhone: '+221774128819',
          idempotencyKey: 'idem-expired-001',
          pharmacyId: 'ph-01',
          pharmacyOwnerId: 'owner-01',
          deliveryMode: 'pickup',
          items: [{ medicationId: 'med-expired', quantity: 1 }],
        },
      });
      assert.equal(expired.status, 400);

      // Legitimate server-matched total (2 * 1500 + 1000 delivery = 4000 XOF) succeeds
      const ok = await httpJson<PaymentInitResponse>(baseUrl, 'POST', '/api/payments/initialize', {
        token: 'tok-patient',
        body: {
          orderId: 'ord-legit-1',
          orderRef: 'NK-2026-993',
          provider: 'fedapay',
          amountXof: 4000,
          customerPhone: '+221774128819',
          idempotencyKey: 'idem-legit-001',
          pharmacyId: 'ph-01',
          pharmacyOwnerId: 'owner-01',
          deliveryMode: 'delivery',
          items: [{ medicationId: 'med-valid', quantity: 2 }],
        },
      });
      assert.equal(ok.status, 201);
      assert.equal(ok.data.payment.amountXof, 4000);
    });
  });

  describe('11. Ajout intelligent produit — Avantage Pro IA Gemini', () => {
    it('détecte fidèlement les formules incluant IA Gemini et bloque Essentiel', () => {
      assert.equal(hasProAiSubscription('essentiel'), false);
      assert.equal(hasProAiSubscription('starter'), false);
      assert.equal(hasProAiSubscription(''), false);
      assert.equal(hasProAiSubscription('pro'), true);
      assert.equal(hasProAiSubscription('gemini-max'), true);
      assert.equal(hasProAiSubscription('reseau'), true);
      assert.equal(hasProAiSubscription('pro-ia-gemini'), true);

      assert.equal(hasFullGeminiSubscription('essentiel'), false);
      assert.equal(hasFullGeminiSubscription('pro'), false);
      assert.equal(hasFullGeminiSubscription(''), false);
      assert.equal(hasFullGeminiSubscription('gemini-max'), true);
      assert.equal(hasFullGeminiSubscription('reseau'), true);
      assert.equal(hasFullGeminiSubscription('ultra-ia'), true);

      const maxPlan = SUGGESTED_DEFAULT_PLANS.find((p) => p.id === 'gemini-max');
      assert.ok(maxPlan, 'Le tarif gemini-max doit figurer dans SUGGESTED_DEFAULT_PLANS');
      assert.equal(maxPlan.monthlyPriceXof, 59000);
      assert.equal(maxPlan.annualPriceXof, 590000);

      // resolveVisiblePlans : liste vide -> toutes les 4 offres par défaut
      const allDefaults = resolveVisiblePlans([]);
      assert.equal(allDefaults.length, 4);
      assert.ok(allDefaults.some((p) => p.id === 'gemini-max'));

      // Catalogue Firestore existant sans gemini-max -> fusion automatique en préservant les tarifs personnalisés
      const partialCloud = [
        { ...SUGGESTED_DEFAULT_PLANS[0], monthlyPriceXof: 21000 },
        SUGGESTED_DEFAULT_PLANS[1],
        SUGGESTED_DEFAULT_PLANS[3],
      ];
      const merged = resolveVisiblePlans(partialCloud);
      assert.equal(merged.length, 4);
      assert.equal(merged.find((p) => p.id === 'essentiel')?.monthlyPriceXof, 21000);
      assert.ok(merged.some((p) => p.id === 'gemini-max'));

      // Désactivation explicite par l’admin (active: false) -> respectée
      const explicitlyDisabled = [
        ...partialCloud,
        { ...SUGGESTED_DEFAULT_PLANS[2], active: false },
      ];
      const filtered = resolveVisiblePlans(explicitlyDisabled);
      assert.equal(filtered.some((p) => p.id === 'gemini-max'), false);
    });

    it('protège /api/pharmacy/ai-product-assist par auth (401), propriété (403) et abonnement Pro (403)', async () => {
      const noAuth = await httpJson(baseUrl, 'POST', '/api/pharmacy/ai-product-assist', {
        body: { pharmacyId: 'ph-01', query: 'Doliprane 1000' },
      });
      assert.equal(noAuth.status, 401);

      const nonOwner = await httpJson(baseUrl, 'POST', '/api/pharmacy/ai-product-assist', {
        token: 'tok-patient',
        body: { pharmacyId: 'ph-01', query: 'Doliprane 1000' },
      });
      assert.equal(nonOwner.status, 403);

      const essPlan = await httpJson<{ code?: string }>(
        baseUrl,
        'POST',
        '/api/pharmacy/ai-product-assist',
        {
          token: 'tok-pharma',
          body: { pharmacyId: 'ph-essentiel', query: 'Doliprane 1000' },
        }
      );
      assert.equal(essPlan.status, 403);
      assert.equal(essPlan.data.code, 'PRO_SUBSCRIPTION_REQUIRED');

      const emptyQuery = await httpJson(baseUrl, 'POST', '/api/pharmacy/ai-product-assist', {
        token: 'tok-pharma',
        body: { pharmacyId: 'ph-01' },
      });
      assert.equal(emptyQuery.status, 400);

      // Without GEMINI_API_KEY configured in test env, Pro request fails honestly with 503 (never fake AI data)
      const prevKey = process.env.GEMINI_API_KEY;
      delete process.env.GEMINI_API_KEY;
      try {
        const proNoKey = await httpJson(baseUrl, 'POST', '/api/pharmacy/ai-product-assist', {
          token: 'tok-pharma',
          body: { pharmacyId: 'ph-01', query: 'Coartem' },
        });
        assert.equal(proNoKey.status, 503);
      } finally {
        if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      }
    });
  });

  describe('12. Abonnements Mobile Money, prévention d’expiration & notifications push admin', () => {
    it('calcule correctement les seuils de prévention (actif, J-7, J-3, expiré)', () => {
      const now = Date.parse('2026-12-20T12:00:00Z');
      const plusDays = (d: number) => new Date(now + d * 86_400_000).toISOString();

      const ok = getSubscriptionHealth(
        { plan: 'pro', subscriptionStatus: 'active', subscriptionEndsAt: plusDays(20) },
        now
      );
      assert.equal(ok.status, 'active');
      assert.equal(ok.urgency, 'none');

      const warn = getSubscriptionHealth(
        { plan: 'pro', subscriptionStatus: 'active', subscriptionEndsAt: plusDays(6) },
        now
      );
      assert.equal(warn.status, 'expiring_soon');
      assert.equal(warn.urgency, 'warning');

      const crit = getSubscriptionHealth(
        { plan: 'pro', subscriptionStatus: 'active', subscriptionEndsAt: plusDays(2) },
        now
      );
      assert.equal(crit.status, 'expiring_soon');
      assert.equal(crit.urgency, 'critical');

      const exp = getSubscriptionHealth(
        { plan: 'pro', subscriptionStatus: 'active', subscriptionEndsAt: plusDays(-1) },
        now
      );
      assert.equal(exp.status, 'expired');
      assert.equal(exp.urgency, 'expired');
    });

    it('exécute le paiement d’abonnement, débloque IA Gemini Pro côté serveur et alerte l’admin', async () => {
      const noAuth = await httpJson(baseUrl, 'POST', '/api/subscriptions/initialize', {
        body: {
          pharmacyId: 'ph-essentiel',
          planId: 'pro',
          cycle: 'monthly',
          provider: 'fedapay',
          customerPhone: '+221770001122',
          idempotencyKey: 'sub-idem-unauth',
        },
      });
      assert.equal(noAuth.status, 401);

      const nonOwner = await httpJson(baseUrl, 'POST', '/api/subscriptions/initialize', {
        token: 'tok-patient',
        body: {
          pharmacyId: 'ph-essentiel',
          planId: 'pro',
          cycle: 'monthly',
          provider: 'fedapay',
          customerPhone: '+221770001122',
          idempotencyKey: 'sub-idem-nonowner',
        },
      });
      assert.equal(nonOwner.status, 403);

      const init = await httpJson<SubscriptionInitResponse>(
        baseUrl,
        'POST',
        '/api/subscriptions/initialize',
        {
          token: 'tok-pharma',
          body: {
            pharmacyId: 'ph-essentiel',
            planId: 'pro',
            cycle: 'monthly',
            provider: 'fedapay',
            customerPhone: '+221770001122',
            idempotencyKey: 'sub-idem-pro-01',
          },
        }
      );
      assert.equal(init.status, 201);
      assert.equal(init.data.payment.kind, 'subscription');
      assert.equal(init.data.payment.subscriptionPlanId, 'pro');
      assert.equal(init.data.payment.amountXof, 39000);

      // Idempotence sur même clé
      const dup = await httpJson<SubscriptionInitResponse>(
        baseUrl,
        'POST',
        '/api/subscriptions/initialize',
        {
          token: 'tok-pharma',
          body: {
            pharmacyId: 'ph-essentiel',
            planId: 'pro',
            cycle: 'monthly',
            provider: 'fedapay',
            customerPhone: '+221770001122',
            idempotencyKey: 'sub-idem-pro-01',
          },
        }
      );
      assert.equal(dup.status, 200);
      assert.equal(dup.data.payment.txId, init.data.payment.txId);

      // Confirmation sandbox -> active l’abonnement serveur
      const confirmed = await httpJson<PaymentSandboxConfirmResponse>(
        baseUrl,
        'POST',
        `/api/payments/${init.data.payment.txId}/confirm-sandbox`,
        { token: 'tok-pharma' }
      );
      assert.equal(confirmed.status, 200);
      assert.equal(confirmed.data.payment.status, 'confirmed');

      // Déblocage effectif côté serveur de /api/pharmacy/ai-product-assist même si Firestore dit "essentiel"
      const prevKey = process.env.GEMINI_API_KEY;
      delete process.env.GEMINI_API_KEY;
      try {
        const aiUnlocked = await httpJson(baseUrl, 'POST', '/api/pharmacy/ai-product-assist', {
          token: 'tok-pharma',
          body: { pharmacyId: 'ph-essentiel', query: 'Doliprane 1000' },
        });
        assert.equal(aiUnlocked.status, 503);
      } finally {
        if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      }

      // Signalement d’inscription + création officine + déduplication + enregistrement push
      const ev1 = await httpJson(baseUrl, 'POST', '/api/events/notify-admin', {
        token: 'tok-patient',
        body: { type: 'signup', eventKey: 'signup:test-user-1' },
      });
      assert.equal(ev1.status, 201);
      const evDup = await httpJson<{ recorded?: boolean }>(baseUrl, 'POST', '/api/events/notify-admin', {
        token: 'tok-patient',
        body: { type: 'signup', eventKey: 'signup:test-user-1' },
      });
      assert.equal(evDup.status, 200);
      assert.equal(evDup.data.recorded, false);

      const pushReg = await httpJson(baseUrl, 'POST', '/api/push/register', {
        token: 'tok-patient',
        body: { permission: 'granted' },
      });
      assert.equal(pushReg.status, 200);

      // L’accès au flux d’alertes est strictement réservé à l’admin
      const alertsDenied = await httpJson(baseUrl, 'GET', '/api/admin/alerts', {
        token: 'tok-patient',
      });
      assert.equal(alertsDenied.status, 403);

      const alertsAdmin = await httpJson<AdminAlertsResponse>(baseUrl, 'GET', '/api/admin/alerts', {
        token: 'tok-admin',
      });
      assert.equal(alertsAdmin.status, 200);
      assert.ok(alertsAdmin.data.alerts.some((a) => a.type === 'subscription_paid'));
      assert.ok(alertsAdmin.data.alerts.some((a) => a.type === 'signup'));
    });

    it('facture correctement la nouvelle formule Gemini IA Max (mensuel et annuel)', async () => {
      const monthly = await httpJson<SubscriptionInitResponse>(
        baseUrl,
        'POST',
        '/api/subscriptions/initialize',
        {
          token: 'tok-pharma',
          body: {
            pharmacyId: 'ph-01',
            pharmacyName: 'Pharmacie Test',
            planId: 'gemini-max',
            billingCycle: 'monthly',
            provider: 'fedapay',
            customerPhone: '+221770001122',
            countryCode: 'SN',
            idempotencyKey: 'idem-gmax-monthly-01',
          },
        }
      );
      assert.equal(monthly.status, 201);
      assert.equal(monthly.data.payment.amountXof, 59000);
      assert.equal(monthly.data.plan.name, 'Gemini IA Max');

      const annual = await httpJson<SubscriptionInitResponse>(
        baseUrl,
        'POST',
        '/api/subscriptions/initialize',
        {
          token: 'tok-pharma',
          body: {
            pharmacyId: 'ph-01',
            pharmacyName: 'Pharmacie Test',
            planId: 'gemini-max',
            billingCycle: 'annual',
            provider: 'fedapay',
            customerPhone: '+221770001122',
            countryCode: 'SN',
            idempotencyKey: 'idem-gmax-annual-01',
          },
        }
      );
      assert.equal(annual.status, 201);
      assert.equal(annual.data.payment.amountXof, 590000);
      assert.equal(annual.data.plan.periodDays, 365);
    });
  });

  describe('13. Pointage en direct des officines (Ouverte / Fermée)', () => {
    it('détermine fidèlement l’état ouverte, fermée (prioritaire sur de garde), de garde et non pointée', () => {
      const open = getPharmacyOpenStatus({ isOpenNow: true, isOnDuty: false });
      assert.equal(open.state, 'open');
      assert.equal(open.isOpen, true);
      assert.equal(open.label, 'Ouverte');

      const openOnDuty = getPharmacyOpenStatus({ isOpenNow: true, isOnDuty: true });
      assert.equal(openOnDuty.state, 'open');
      assert.equal(openOnDuty.isOpen, true);
      assert.match(openOnDuty.label, /De garde/i);

      // Fermée explicitement prime même si de garde
      const closed = getPharmacyOpenStatus({ isOpenNow: false, isOnDuty: true });
      assert.equal(closed.state, 'closed');
      assert.equal(closed.isOpen, false);
      assert.equal(closed.label, 'Fermée');

      const legacyDuty = getPharmacyOpenStatus({ isOnDuty: true });
      assert.equal(legacyDuty.state, 'on_duty');
      assert.equal(legacyDuty.isOpen, true);

      const unmarked = getPharmacyOpenStatus({ isOnDuty: false });
      assert.equal(unmarked.state, 'unmarked');
      assert.equal(unmarked.isOpen, false);

      assert.equal(formatClockTime(undefined), null);
      assert.ok(formatClockTime('2026-12-21T08:15:00.000Z'));
    });
  });

  describe('14. Repli Storage indisponible & liens contact / itinéraire médicaments', () => {
    it('détecte les erreurs Firebase Storage 404 / storage/unknown pour repli privé Firestore', () => {
      assert.equal(
        isStorageUnavailableError(
          new Error('Firebase Storage: An unknown error occurred. (storage/unknown) Not Found')
        ),
        true
      );
      assert.equal(
        isStorageUnavailableError({ code: 'storage/bucket-not-found', message: 'missing bucket' }),
        true
      );
      assert.equal(
        isStorageUnavailableError({ code: 'storage/unauthorized', message: 'denied' }),
        true
      );
      assert.equal(isStorageUnavailableError(new Error('Formats acceptés : JPG, PNG')), false);
    });

    it('génère correctement les liens appel, WhatsApp, SMS et itinéraire Google Maps', () => {
      assert.equal(normalizePhoneForDial('+229 01 97 12 34 56'), '+2290197123456');
      assert.equal(normalizePhoneForDial('123'), null);
      assert.equal(buildPharmacyCallUrl('+229 01 97 12 34 56'), 'tel:+2290197123456');

      const msg = buildMedicationInquiryMessage(
        { name: 'Doliprane', dosage: '1000 mg', priceXof: 1500 },
        { name: 'Pharmacie Étoile' }
      );
      assert.match(msg, /Doliprane \(1000 mg\)/);
      assert.match(msg, /Pharmacie Étoile/);

      const wa = buildPharmacyWhatsAppUrl(
        { phoneBusiness: '+229 01 97 12 34 56', name: 'Pharmacie Étoile' },
        msg
      );
      assert.ok(wa?.startsWith('https://wa.me/2290197123456?text='));

      const sms = buildPharmacySmsUrl('+229 01 97 12 34 56', msg);
      assert.ok(sms?.startsWith('sms:+2290197123456?body='));

      const maps = buildGoogleMapsDirectionsUrl({
        lat: 6.3703,
        lng: 2.3912,
        name: 'Pharmacie Étoile',
        address: 'Avenue Steinmetz',
        city: 'Cotonou',
      });
      assert.equal(maps, 'https://www.google.com/maps/search/?api=1&query=6.3703,2.3912');

      const mapsFallback = buildGoogleMapsDirectionsUrl({
        lat: 0,
        lng: 0,
        name: 'Pharmacie Étoile',
        address: 'Avenue Steinmetz',
        city: 'Cotonou',
      });
      assert.ok(mapsFallback.includes('Pharmacie%20%C3%89toile'));
    });
  });

  describe('15. Système de mise à jour (semver) & cache catalogue public hors ligne', () => {
    function createMemoryStorage(throwOnceOnSet = false) {
      const map = new Map<string, string>();
      let thrown = false;
      return {
        getItem: (key: string) => map.get(key) ?? null,
        setItem: (key: string, value: string) => {
          if (throwOnceOnSet && !thrown) {
            thrown = true;
            throw new Error('QuotaExceededError');
          }
          map.set(key, value);
        },
        removeItem: (key: string) => {
          map.delete(key);
        },
      };
    }

    it('compare correctement les versions sémantiques', () => {
      assert.equal(isNewerVersion('2.4.1', '2.4.0'), true);
      assert.equal(isNewerVersion('v3.0.0', '2.9.9'), true);
      assert.equal(isNewerVersion('2.4.0', '2.4.0'), false);
      assert.equal(isNewerVersion('2.3.9', '2.4.0'), false);
      assert.equal(isNewerVersion('invalid', '2.4.0'), false);
    });

    it('écrit, lit, calcule les stats et purge le cache catalogue sans perdre les autres clés', () => {
      const storage = createMemoryStorage();
      storage.setItem('nokapharma_theme', 'dark');

      const samplePharmacy = {
        id: 'ph-cache-1',
        ownerId: 'owner-1',
        name: 'Pharmacie Cache Test',
        city: 'Dakar' as const,
        district: 'Plateau',
        address: 'Avenue Pompidou',
        phoneBusiness: '+221770000000',
        hours: '08h - 20h',
        isOnDuty: false,
        deliveryFeeXof: 1000,
        deliveryTimeMin: 25,
        deliveryRadiusKm: 5,
        lat: 14.69,
        lng: -17.44,
        mapX: 50,
        mapY: 50,
        rating: 4.8,
        verified: true,
        plan: 'pro' as const,
      };
      const sampleMed = {
        id: 'med-cache-1',
        pharmacyId: 'ph-cache-1',
        ownerId: 'owner-1',
        name: 'Doliprane',
        genericName: 'Paracétamol',
        category: 'Antalgiques' as const,
        dosage: '1000 mg',
        form: 'Comprimés',
        priceXof: 1500,
        stockQty: 40,
        lowStockThreshold: 5,
        batchNumber: 'LOT-01',
        expiryDate: '2029-12-31',
        requiresPrescription: false,
        description: 'Antalgique et antipyrétique',
        photoDataUrl: 'data:image/jpeg;base64,AAAA',
      };

      const saved = writePublicCatalogCache(
        {
          pharmacies: [samplePharmacy],
          medications: [sampleMed],
          subscriptionPlans: [],
          appSettings: null,
          savedAtIso: '2026-12-21T10:00:00.000Z',
        },
        { storage }
      );
      assert.equal(saved.ok, true);
      assert.equal(saved.photosStripped, false);

      const readBack = readPublicCatalogCache({
        storage,
        nowMs: Date.parse('2026-12-21T10:05:00.000Z'),
      });
      assert.ok(readBack);
      assert.equal(readBack.pharmacies.length, 1);
      assert.equal(readBack.medications[0].photoDataUrl, 'data:image/jpeg;base64,AAAA');

      const freshStats = getPublicCatalogCacheStats({
        storage,
        nowMs: Date.parse('2026-12-21T10:05:00.000Z'),
      });
      assert.equal(freshStats.exists, true);
      assert.equal(freshStats.isFresh, true);
      assert.equal(freshStats.pharmaciesCount, 1);
      assert.equal(freshStats.medicationsCount, 1);

      const staleStats = getPublicCatalogCacheStats({
        storage,
        nowMs: Date.parse('2026-12-21T10:30:00.000Z'),
      });
      assert.equal(staleStats.isFresh, false);

      clearPublicCatalogCache({ storage });
      assert.equal(storage.getItem(PUBLIC_CATALOG_CACHE_KEY), null);
      assert.equal(storage.getItem('nokapharma_theme'), 'dark');
    });

    it('retire automatiquement les photos base64 si localStorage dépasse le quota', () => {
      const storage = createMemoryStorage(true);
      const res = writePublicCatalogCache(
        {
          pharmacies: [],
          medications: [
            {
              id: 'med-q',
              pharmacyId: 'ph-1',
              ownerId: 'o-1',
              name: 'Amoxicilline',
              genericName: 'Amoxicilline',
              category: 'Antibiotiques',
              dosage: '500 mg',
              form: 'Gélules',
              priceXof: 2500,
              stockQty: 12,
              lowStockThreshold: 3,
              batchNumber: 'LOT-Q',
              expiryDate: '2029-01-01',
              requiresPrescription: true,
              description: 'Antibiotique',
              photoDataUrl: 'data:image/jpeg;base64,LARGE_PHOTO',
            },
          ],
          subscriptionPlans: [],
          appSettings: null,
        },
        { storage }
      );
      assert.equal(res.ok, true);
      assert.equal(res.photosStripped, true);
      const cached = readPublicCatalogCache({ storage });
      assert.ok(cached);
      assert.equal(cached.photosStripped, true);
      assert.equal(cached.medications[0].photoDataUrl, undefined);
      assert.equal(cached.medications[0].name, 'Amoxicilline');
    });

    it('invalide les entrées corrompues ou trop anciennes et formate les tailles/âges', () => {
      const storage = createMemoryStorage();
      storage.setItem(PUBLIC_CATALOG_CACHE_KEY, '{not-json');
      assert.equal(readPublicCatalogCache({ storage }), null);
      assert.equal(storage.getItem(PUBLIC_CATALOG_CACHE_KEY), null);

      writePublicCatalogCache(
        {
          pharmacies: [],
          medications: [],
          subscriptionPlans: [],
          appSettings: null,
          savedAtIso: '2026-12-01T00:00:00.000Z',
        },
        { storage }
      );
      assert.equal(
        readPublicCatalogCache({ storage, nowMs: Date.parse('2026-12-21T00:00:00.000Z') }),
        null
      );

      assert.equal(formatCacheBytes(512), '512 o');
      assert.equal(formatCacheBytes(2048), '2,0 Ko');
      assert.equal(formatCacheBytes(150 * 1024), '150 Ko');
      assert.equal(formatCacheBytes(1.5 * 1024 * 1024), '1,5 Mo');
      assert.equal(formatCacheAge(15_000), 'À l’instant');
      assert.equal(formatCacheAge(5 * 60_000), 'Il y a 5 min');
      assert.equal(formatCacheAge(3 * 3600_000), 'Il y a 3 h');
      assert.equal(formatCacheAge(2 * 86400_000), 'Il y a 2 j');
    });
  });
});
