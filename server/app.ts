import crypto from 'crypto';
import express, { type NextFunction, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import {
  ALLOWED_CURRENCIES,
  ALLOWED_MEDICATION_CATEGORIES,
  computeFinancialBreakdown,
  hasFullGeminiSubscription,
  hasProAiSubscription,
  isValidProviderId,
  isValidSafeId,
  type AdminAlertEvent,
  type AdminAlertsResponse,
  type AdminAlertType,
  type AdminSubscriptionsResponse,
  type AppVersionResponse,
  type AssistantChatResponse,
  type BillingCycle,
  type GeminiAccessTier,
  type HealthResponse,
  type KkiapayVerifyResponse,
  type MedicationCategoryName,
  type MySubscriptionsResponse,
  type OtpGenerateResponse,
  type OtpVerifyResponse,
  type PaymentManualConfirmResponse,
  type PaymentManualSubmitResponse,
  type PaymentInitResponse,
  type PaymentRecord,
  type PaymentRefundResponse,
  type PaymentSandboxConfirmResponse,
  type PaymentStatusResponse,
  type PaymentWebhookResponse,
  type PharmacyMerchantConfigSummary,
  type SmartProductAssistResponse,
  type SmartProductSuggestion,
  type SubscriptionHistoryResponse,
  type SubscriptionInitResponse,
  type SubscriptionRecord,
  type TaxBreakdownSnapshot,
  type TaxCategory,
} from '../src/shared/apiContracts.ts';
import {
  computeOrderTaxes,
  DEFAULT_COUNTRIES_CONFIG,
  mergeCountryConfigs,
  resolveCountryConfig,
} from '../src/lib/countryEngine.ts';
import type {
  CountryConfig,
  MobileMoneyProvider,
  PharmacyTaxConfig,
  TaxHistoryEntry,
} from '../src/types.ts';
import {
  APP_RELEASE_DATE,
  APP_RELEASE_NOTES,
  APP_VERSION,
} from '../src/shared/appVersion.ts';
import {
  extractBearerToken,
  fetchFirestoreDocAsUser,
  loadFirebaseConfig,
  requireAdmin,
  verifyFirebaseIdToken,
  type AuthenticatedRequest,
  type VerifiedAuthUser,
} from './auth.ts';
import {
  getProviderHealthList,
  getProviderHealthMap,
  getPublicPaymentConfig,
  initializeProviderCheckout,
  PAYMENT_PROVIDERS,
  verifyKkiapayTransactionStatus,
  verifyWebhookSignature,
} from './payments.ts';
import { findRealMedicationPhotos } from './medicationPhotos.ts';
import { SlidingWindowRateLimiter } from './rateLimit.ts';
import { createDefaultStore, type NokaPharmaStore } from './store.ts';
import { registerDblackSRoutes } from './dblacks.ts';
import { registerKairoRoutes } from './kairo.ts';
import { buildRobotsTxt, buildSitemapXml, resolveRequestBaseUrl } from './seo.ts';

function hashSecret(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

function safeCompareHex(a: string, b: string): boolean {
  try {
    const bufA = Buffer.from(a, 'hex');
    const bufB = Buffer.from(b, 'hex');
    if (bufA.length === 0 || bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

function maskPhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 6) return '•• ••• ••';
  return `${digits.slice(0, 2)} ••• ${digits.slice(-4, -2)} ${digits.slice(-2)}`;
}

function sanitizeCheckoutUrl(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') return parsed.toString();
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export interface NokaPharmaAppDeps {
  store?: NokaPharmaStore;
  verifyToken?: (token: string) => Promise<VerifiedAuthUser>;
  fetchDoc?: (
    collectionPath: string,
    docId: string,
    idToken: string
  ) => Promise<Record<string, unknown> | null>;
  isProd?: boolean;
  sandboxOverride?: boolean;
}

export function createNokaPharmaApp(deps: NokaPharmaAppDeps = {}) {
  const app = express();
  app.set('trust proxy', true);

  const store = deps.store ?? createDefaultStore();
  const isProd = deps.isProd ?? process.env.NODE_ENV === 'production';
  const sandboxEnabled = () => {
    if (deps.sandboxOverride !== undefined) return deps.sandboxOverride;
    const rawFlag = process.env.ENABLE_PAYMENT_SANDBOX?.trim().toLowerCase();
    if (rawFlag === 'false') return false;
    if (rawFlag === 'true') return true;
    return !isProd;
  };

  const cfg = loadFirebaseConfig();
  const verifyToken =
    deps.verifyToken ?? ((token: string) => verifyFirebaseIdToken(token, { projectId: cfg.projectId }));
  const fetchDoc = deps.fetchDoc ?? fetchFirestoreDocAsUser;

  // Sliding-window rate limiters
  const apiLimiter = new SlidingWindowRateLimiter(120, 60_000);
  const paymentLimiter = new SlidingWindowRateLimiter(20, 60_000);
  const otpLimiter = new SlidingWindowRateLimiter(15, 60_000);
  const assistantLimiter = new SlidingWindowRateLimiter(15, 60_000);
  const proGeminiLimiter = new SlidingWindowRateLimiter(30, 60_000);
  const fullGeminiLimiter = new SlidingWindowRateLimiter(45, 60_000);

  const FALLBACK_PLAN_CATALOG: Record<string, { name: string; monthlyPriceXof: number; annualPriceXof: number; currency: string }> = {
    essentiel: { name: 'Essentiel', monthlyPriceXof: 19000, annualPriceXof: 190000, currency: 'XOF' },
    pro: { name: 'Pro', monthlyPriceXof: 39000, annualPriceXof: 390000, currency: 'XOF' },
    'gemini-max': { name: 'Gemini IA Max', monthlyPriceXof: 59000, annualPriceXof: 590000, currency: 'XOF' },
    reseau: { name: 'Réseau', monthlyPriceXof: 89000, annualPriceXof: 890000, currency: 'XOF' },
  };

  function activateSubscriptionIfApplicable(payment: PaymentRecord, nowIso: string): void {
    if (payment.kind !== 'subscription' || !payment.subscriptionPlanId) return;
    const existing = store.getSubscription(payment.pharmacyId);
    const periodDays = payment.subscriptionPeriodDays || (payment.subscriptionCycle === 'annual' ? 365 : 30);
    const nowMs = Date.parse(nowIso);
    const baseMs =
      existing && existing.status === 'active' && Date.parse(existing.endsAt) > nowMs
        ? Date.parse(existing.endsAt)
        : nowMs;
    const endsAt = new Date(baseMs + periodDays * 24 * 60 * 60 * 1000).toISOString();
    const cycle: BillingCycle = payment.subscriptionCycle === 'annual' ? 'annual' : 'monthly';
    const planLabel = FALLBACK_PLAN_CATALOG[payment.subscriptionPlanId.toLowerCase()]?.name || payment.subscriptionPlanId;

    const sub: SubscriptionRecord = {
      pharmacyId: payment.pharmacyId,
      pharmacyName: existing?.pharmacyName || payment.pharmacyId,
      ownerUid: payment.pharmacyOwnerId,
      planId: payment.subscriptionPlanId,
      planName: planLabel,
      cycle,
      periodDays,
      amountXof: payment.amountXof,
      currency: payment.currency,
      status: 'active',
      startedAt: nowIso,
      endsAt,
      lastTxId: payment.txId,
      receiptNumber: payment.receiptNumber,
      mode: payment.mode,
      updatedAt: nowIso,
    };
    store.saveSubscription(sub);

    store.recordAdminAlert({
      id: `alt-${crypto.randomBytes(6).toString('hex')}`,
      eventKey: `sub-paid:${payment.txId}`,
      type: 'subscription_paid',
      title: `Abonnement ${planLabel} confirmé`,
      body: `${sub.pharmacyName} a réglé ${payment.amountXof.toLocaleString('fr-FR')} ${payment.currency} (${cycle === 'annual' ? 'Annuel' : 'Mensuel'}) via ${payment.provider} (${payment.mode}).`,
      actorUid: payment.pharmacyOwnerId,
      pharmacyId: payment.pharmacyId,
      planId: payment.subscriptionPlanId,
      amountXof: payment.amountXof,
      createdAt: nowIso,
    });
  }

  function applyLimiter(limiter: SlidingWindowRateLimiter, prefix: string) {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      const actor = req.authUser?.uid || req.ip || 'unknown';
      const result = limiter.check(`${prefix}:${actor}`);
      res.setHeader('X-RateLimit-Remaining', String(result.remaining));
      if (!result.allowed) {
        res.setHeader('Retry-After', String(result.retryAfterSec));
        res.status(429).json({
          error: `Trop de requêtes. Réessayez dans ${result.retryAfterSec}s.`,
        });
        return;
      }
      next();
    };
  }

  function authMiddleware(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentification Firebase requise.' });
      return;
    }
    verifyToken(token)
      .then(async (user) => {
        try {
          const [adminDoc, userDoc] = await Promise.all([
            fetchDoc('admins', user.uid, token),
            fetchDoc('users', user.uid, token),
          ]);
          if (adminDoc && user.emailVerified) {
            user.isAdmin = true;
            user.role = 'admin';
          } else if (!user.isAdmin && userDoc && typeof userDoc.role === 'string') {
            if (
              userDoc.role === 'pharmacist' ||
              userDoc.role === 'courier' ||
              userDoc.role === 'patient'
            ) {
              user.role = userDoc.role;
            }
          }
        } catch {
          // Keep verified token claims
        }
        req.authUser = user;
        next();
      })
      .catch((err) => {
        res.status(401).json({
          error: err instanceof Error ? err.message : 'Jeton Firebase invalide.',
        });
      });
  }

  function optionalAuthMiddleware(req: AuthenticatedRequest, _res: Response, next: NextFunction) {
    const token = extractBearerToken(req);
    if (!token) {
      next();
      return;
    }
    verifyToken(token)
      .then(async (user) => {
        try {
          const userDoc = await fetchDoc('users', user.uid, token);
          if (!user.isAdmin && userDoc && typeof userDoc.role === 'string') {
            if (
              userDoc.role === 'pharmacist' ||
              userDoc.role === 'courier' ||
              userDoc.role === 'patient'
            ) {
              user.role = userDoc.role;
            }
          }
        } catch {
          // ignore
        }
        req.authUser = user;
        next();
      })
      .catch(() => next());
  }

  // Raw body captured for HMAC webhook verification
  app.use(
    express.json({
      limit: '4mb',
      verify: (req: AuthenticatedRequest, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );

  // Security headers for /api routes (iframe-friendly: no X-Frame-Options)
  app.use('/api', (_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.use('/api', applyLimiter(apiLimiter, 'api'));

  // 0. Public lightweight app version endpoint for client update detection
  app.get('/api/version', (_req, res) => {
    const body: AppVersionResponse = {
      version: process.env.APP_VERSION || APP_VERSION,
      releaseDate: APP_RELEASE_DATE,
      releaseNotes: APP_RELEASE_NOTES,
    };
    res.setHeader('Cache-Control', 'no-store');
    res.json(body);
  });

  // 0b. Public SEO endpoints: dynamic robots.txt and sitemap.xml
  app.get('/robots.txt', (req, res) => {
    const baseUrl = resolveRequestBaseUrl(req);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buildRobotsTxt(baseUrl));
  });

  app.get('/sitemap.xml', async (req, res) => {
    const baseUrl = resolveRequestBaseUrl(req);
    const xml = await buildSitemapXml({
      baseUrl,
      countryOverrides: store.listCountryConfigs(),
      includeDynamicEntities: req.query.static !== '1',
    });
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(xml);
  });

  // 1. Health & Provider readiness (returns BOTH array `providers` and map `providersMap`)
  app.get('/api/health', (_req, res) => {
    const body: HealthResponse = {
      ok: true,
      service: 'nokapharma-api',
      persistenceDriver: store.driver,
      geminiConfigured: Boolean(
        process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ),
      sandboxPaymentsEnabled: sandboxEnabled(),
      authRequired: true,
      providers: getProviderHealthList(),
      providersMap: getProviderHealthMap(),
    };
    res.json(body);
  });

  // 2. Payment Initialization (Auth + Rate limit + Idempotency + Real Provider Adapter)
  app.post(
    '/api/payments/initialize',
    authMiddleware,
    applyLimiter(paymentLimiter, 'pay_init'),
    async (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const {
        orderId,
        orderRef,
        provider,
        paymentFlow,
        countryCode = 'SN',
        currency = 'XOF',
        amountXof,
        customerPhone,
        phone,
        idempotencyKey,
        pharmacyId,
        pharmacyOwnerId,
        deliveryMode = 'delivery',
        manualTransferRef,
        items,
        manualMethodId,
      } = req.body || {};

      if (!isValidSafeId(orderId)) {
        res.status(400).json({ error: 'Identifiant de commande invalide.' });
        return;
      }
      if (typeof orderRef !== 'string' || orderRef.trim().length < 4 || orderRef.length > 40) {
        res.status(400).json({ error: 'Référence de commande invalide.' });
        return;
      }
      if (!isValidProviderId(provider)) {
        res.status(400).json({ error: 'Prestataire Mobile Money non pris en charge.' });
        return;
      }
      const numericAmount = Number(amountXof);
      if (!Number.isFinite(numericAmount) || numericAmount < 50 || numericAmount > 25_000_000) {
        res.status(400).json({ error: 'Montant invalide.' });
        return;
      }
      const rawPhone = String(customerPhone || phone || '').trim();
      const requiresPhone = provider !== 'card';
      if (requiresPhone && rawPhone.replace(/\D/g, '').length < 7) {
        res.status(400).json({ error: 'Numéro de téléphone invalide.' });
        return;
      }
      const requestedFlow: 'api_gateway' | 'manual_transfer' | 'cash_on_delivery' =
        provider === 'cash_on_delivery'
          ? 'cash_on_delivery'
          : paymentFlow === 'manual_transfer'
          ? 'manual_transfer'
          : 'api_gateway';
      const safeCurrency = ALLOWED_CURRENCIES.includes(String(currency).toUpperCase())
        ? String(currency).toUpperCase()
        : 'XOF';
      const safeCountry = String(countryCode).slice(0, 2).toUpperCase() || 'SN';
      const safePharmacyId = isValidSafeId(pharmacyId) ? pharmacyId : 'unknown';
      const safeOwnerId = isValidSafeId(pharmacyOwnerId) ? pharmacyOwnerId : 'unknown';
      const safeDeliveryMode = deliveryMode === 'pickup' ? 'pickup' : 'delivery';
      const safeManualRef =
        typeof manualTransferRef === 'string' && manualTransferRef.trim().length > 0
          ? manualTransferRef.trim().slice(0, 80)
          : undefined;

      const safeKey =
        typeof idempotencyKey === 'string' &&
        idempotencyKey.trim().length >= 8 &&
        idempotencyKey.trim().length <= 128
          ? idempotencyKey.trim()
          : `${user.uid}:${orderId}:${provider}:${Math.round(numericAmount)}`;

      // Persistent idempotency deduplication
      const existing = store.findPaymentByIdempotencyKey(safeKey);
      if (existing) {
        if (
          existing.patientUid !== user.uid &&
          existing.pharmacyOwnerId !== user.uid &&
          !user.isAdmin
        ) {
          res.status(403).json({ error: 'Clé d’idempotence déjà utilisée.' });
          return;
        }
        const safeExistingUrl = sanitizeCheckoutUrl(existing.checkoutUrl);
        const resp: PaymentInitResponse = {
          deduplicated: true,
          payment: existing,
          message: 'Session de paiement existante réutilisée (protection double débit).',
          instructions:
            existing.paymentFlow === 'cash_on_delivery'
              ? 'Réglez directement lors de la livraison ou du retrait.'
              : existing.paymentFlow === 'manual_transfer'
              ? 'Transfert manuel en attente de vérification par la pharmacie.'
              : existing.mode === 'live'
              ? 'Validez la transaction sur votre application Mobile Money.'
              : 'Mode test sandbox : aucune transaction opérateur réelle émise.',
          checkoutUrl: safeExistingUrl,
        };
        res.status(200).json(resp);
        return;
      }

      // Resolve authoritative country configuration (merged defaults + admin overrides)
      const mergedCountries = mergeCountryConfigs(
        DEFAULT_COUNTRIES_CONFIG,
        store.listCountryConfigs()
      );
      let pharmacyDoc: Record<string, unknown> | null = null;
      if (safePharmacyId !== 'unknown') {
        pharmacyDoc = await fetchDoc('pharmacies', safePharmacyId, user.idToken);
        if (pharmacyDoc && typeof pharmacyDoc.ownerId === 'string') {
          if (safeOwnerId !== 'unknown' && pharmacyDoc.ownerId !== safeOwnerId) {
            res.status(400).json({ error: 'Incohérence propriétaire officine.' });
            return;
          }
        }
      }

      const resolvedCountry = resolveCountryConfig(
        String(pharmacyDoc?.countryCode || safeCountry || pharmacyDoc?.city || 'SN'),
        mergedCountries
      );
      const effectiveCurrency = ALLOWED_CURRENCIES.includes(
        String(pharmacyDoc?.currency || resolvedCountry.currency || safeCurrency).toUpperCase()
      )
        ? String(pharmacyDoc?.currency || resolvedCountry.currency || safeCurrency).toUpperCase()
        : safeCurrency;

      // Load pharmacy payment config (both backend store and Firestore doc)
      const storedMerchantCfg =
        safePharmacyId !== 'unknown'
          ? store.getPharmacyPaymentConfig(safePharmacyId)
          : undefined;
      const docPaymentCfg =
        pharmacyDoc?.paymentConfig && typeof pharmacyDoc.paymentConfig === 'object'
          ? (pharmacyDoc.paymentConfig as {
              manualNumbers?: Record<string, { phone?: string; enabled?: boolean }>;
              customMethods?: Array<{
                id?: string;
                backingProvider?: string;
                accountValue?: string;
                enabled?: boolean;
              }>;
              kkiapayEnabled?: boolean;
              fedapayEnabled?: boolean;
              manualTransferAllowed?: boolean;
            })
          : undefined;

      const customMethodsList = Array.isArray(storedMerchantCfg?.customMethods)
        ? storedMerchantCfg.customMethods
        : Array.isArray(docPaymentCfg?.customMethods)
        ? docPaymentCfg.customMethods
        : [];
      const safeManualMethodId =
        typeof manualMethodId === 'string' && manualMethodId.trim().length > 0
          ? manualMethodId.trim().slice(0, 80)
          : undefined;
      const matchedCustomMethod = safeManualMethodId
        ? customMethodsList.find((m) => m && m.id === safeManualMethodId && m.enabled)
        : undefined;

      const explicitlyAllowedByPharmacy = Boolean(
        matchedCustomMethod ||
          (provider === 'kkiapay' && docPaymentCfg?.kkiapayEnabled) ||
          (provider === 'fedapay' && docPaymentCfg?.fedapayEnabled) ||
          (requestedFlow === 'manual_transfer' &&
            (storedMerchantCfg?.manualNumbers?.[provider]?.enabled ||
              docPaymentCfg?.manualNumbers?.[provider]?.enabled ||
              customMethodsList.some((m) => m && m.enabled && m.backingProvider === provider)))
      );

      // Enforce country provider availability unless explicitly enabled by the pharmacy
      if (!resolvedCountry.providers.includes(provider) && !explicitlyAllowedByPharmacy) {
        res.status(400).json({
          error: `Le moyen de paiement ${provider} n’est pas disponible pour ${resolvedCountry.name}.`,
        });
        return;
      }

      const manualReceiverPhone =
        requestedFlow === 'manual_transfer'
          ? matchedCustomMethod?.accountValue ||
            storedMerchantCfg?.manualNumbers?.[provider]?.phone ||
            docPaymentCfg?.manualNumbers?.[provider]?.phone ||
            customMethodsList.find((m) => m && m.enabled && m.backingProvider === provider)
              ?.accountValue
          : undefined;

      // Authoritative Firestore verification for cart subtotal, stock, expiry, AND country/pharmacy taxes
      let authoritativeAmount = Math.round(numericAmount);
      let authoritativeTaxSnapshot: TaxBreakdownSnapshot | undefined;
      const storedTaxCfg =
        safePharmacyId !== 'unknown' ? store.getPharmacyTaxConfig(safePharmacyId) : undefined;
      const docTaxCfg =
        pharmacyDoc?.taxConfig && typeof pharmacyDoc.taxConfig === 'object'
          ? (pharmacyDoc.taxConfig as PharmacyTaxConfig)
          : undefined;
      const effectivePharmacyTaxCfg = storedTaxCfg || docTaxCfg || null;

      if (Array.isArray(items) && items.length > 0 && items.length <= 50 && pharmacyDoc) {
        const taxLineItems: Array<{
          priceXof: number;
          quantity: number;
          category?: string;
          taxExempt?: boolean;
          taxCategory?: TaxCategory;
        }> = [];
        let verifiedAllItems = true;
        const todayIso = new Date().toISOString().slice(0, 10);

        for (const item of items) {
          const medId = item && typeof item.medicationId === 'string' ? item.medicationId : '';
          const qty = Number(item?.quantity);
          if (!isValidSafeId(medId) || !Number.isInteger(qty) || qty < 1 || qty > 200) {
            res.status(400).json({ error: 'Article de panier invalide.' });
            return;
          }
          const medDoc = await fetchDoc('medications', medId, user.idToken);
          if (!medDoc) {
            verifiedAllItems = false;
            break;
          }
          if (String(medDoc.pharmacyId || '') !== safePharmacyId) {
            res.status(400).json({ error: 'Tous les médicaments doivent provenir de la même pharmacie.' });
            return;
          }
          if (medDoc.blockedExpired === true) {
            res.status(400).json({ error: 'Un produit de votre panier est bloqué pour péremption.' });
            return;
          }
          const exp = String(medDoc.expiryDate || '');
          if (exp.length >= 10 && exp.slice(0, 10) < todayIso) {
            res.status(400).json({ error: 'Un produit de votre panier est périmé.' });
            return;
          }
          const stockQty = Number(medDoc.stockQty ?? 0);
          if (stockQty < qty) {
            res.status(409).json({
              error: `Stock insuffisant pour ${String(medDoc.name || medId)} (${stockQty} disponible(s)).`,
            });
            return;
          }
          const unitPrice = Number(medDoc.priceXof ?? 0);
          if (!Number.isFinite(unitPrice) || unitPrice < 50) {
            res.status(400).json({ error: 'Prix produit invalide en base.' });
            return;
          }
          taxLineItems.push({
            priceXof: Math.round(unitPrice),
            quantity: qty,
            category: typeof medDoc.category === 'string' ? medDoc.category : undefined,
            taxExempt: medDoc.taxExempt === true,
            taxCategory:
              medDoc.taxCategory === 'reduced' ||
              medDoc.taxCategory === 'exempt' ||
              medDoc.taxCategory === 'medical_essential'
                ? medDoc.taxCategory
                : 'standard',
          });
        }

        if (verifiedAllItems) {
          const deliveryFee =
            safeDeliveryMode === 'delivery'
              ? Math.max(0, Math.round(Number(pharmacyDoc.deliveryFeeXof ?? 0)))
              : 0;
          const taxSnap = computeOrderTaxes({
            items: taxLineItems,
            deliveryFee,
            deliveryMode: safeDeliveryMode,
            country: resolvedCountry,
            pharmacyTaxConfig: effectivePharmacyTaxCfg,
            currency: effectiveCurrency,
          });
          if (Math.abs(taxSnap.total - Math.round(numericAmount)) > 2) {
            res.status(400).json({
              error: `Montant non conforme au calcul serveur HT+TVA+Livraison (${taxSnap.total} ${effectiveCurrency} attendu).`,
            });
            return;
          }
          authoritativeAmount = taxSnap.total;
          authoritativeTaxSnapshot = taxSnap;
        }
      }

      const appBaseUrl =
        process.env.APP_URL?.trim().replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`;

      try {
        const providerResult = await initializeProviderCheckout({
          provider,
          paymentFlow: requestedFlow,
          manualReceiverPhone,
          manualTransferRef: safeManualRef,
          orderId,
          orderRef: orderRef.trim(),
          amountXof: authoritativeAmount,
          currency: effectiveCurrency,
          customerPhone: rawPhone || '00000000',
          appBaseUrl,
          sandboxConfirmationEnabled: sandboxEnabled(),
        });

        const safeCheckoutUrl = sanitizeCheckoutUrl(providerResult.checkoutUrl);
        const nowIso = new Date().toISOString();
        const txId = `srv_tx_${crypto.randomBytes(6).toString('hex')}`;
        const historySource =
          providerResult.paymentFlow === 'cash_on_delivery'
            ? 'cod_init'
            : providerResult.paymentFlow === 'manual_transfer'
            ? 'manual_submit'
            : providerResult.mode === 'live'
            ? 'provider_api'
            : 'init';
        const payment: PaymentRecord = {
          txId,
          idempotencyKey: safeKey,
          orderId,
          orderRef: orderRef.trim(),
          patientUid: user.uid,
          pharmacyId: safePharmacyId,
          pharmacyOwnerId: safeOwnerId,
          provider,
          paymentFlow: providerResult.paymentFlow,
          countryCode: resolvedCountry.code,
          amountXof: authoritativeAmount,
          subtotalXof: authoritativeTaxSnapshot?.subtotal,
          deliveryFeeXof: authoritativeTaxSnapshot?.deliveryFee,
          taxTotalXof: authoritativeTaxSnapshot?.taxTotal ?? 0,
          nokaCommissionXof: 0,
          providerFeeNote:
            'Commission NokaPharma : 0 %. Les frais éventuels du prestataire de paiement sont distincts.',
          currency: effectiveCurrency,
          customerPhoneMasked: maskPhone(rawPhone),
          ...(manualReceiverPhone ? { manualReceiverPhone } : {}),
          ...(safeManualRef ? { manualTransferRef: safeManualRef } : {}),
          ...(authoritativeTaxSnapshot ? { taxSnapshot: authoritativeTaxSnapshot } : {}),
          status: providerResult.status,
          mode: providerResult.mode,
          providerReference: providerResult.providerReference,
          checkoutUrl: safeCheckoutUrl,
          createdAt: nowIso,
          updatedAt: nowIso,
          confirmationHistory: [
            {
              status: providerResult.status,
              at: nowIso,
              source: historySource,
              note: providerResult.message,
              actorUid: user.uid,
            },
          ],
        };

        store.savePayment(payment);

        const resp: PaymentInitResponse = {
          deduplicated: false,
          payment,
          message: providerResult.message,
          instructions: providerResult.instructions,
          checkoutUrl: safeCheckoutUrl,
        };
        res.status(201).json(resp);
      } catch (err) {
        res.status(502).json({
          error:
            err instanceof Error
              ? err.message
              : 'Impossible d’initialiser la session chez le prestataire de paiement.',
        });
      }
    }
  );

  // 2b. Public non-secret checkout configuration (e.g. Kkiapay public key for JS widget)
  app.get('/api/payments/public-config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getPublicPaymentConfig(sandboxEnabled()));
  });

  // 3. Payment Status (Auth + Owner/Pharmacy/Admin only)
  app.get('/api/payments/:txId/status', authMiddleware, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const txId = String(req.params.txId || '');
    if (!isValidSafeId(txId)) {
      res.status(400).json({ error: 'Identifiant transaction invalide.' });
      return;
    }
    const payment = store.getPayment(txId);
    if (!payment) {
      res.status(404).json({ error: 'Transaction introuvable.' });
      return;
    }
    if (
      payment.patientUid !== user.uid &&
      payment.pharmacyOwnerId !== user.uid &&
      !user.isAdmin
    ) {
      res.status(403).json({ error: 'Accès non autorisé à cette transaction.' });
      return;
    }
    const resp: PaymentStatusResponse = { payment };
    res.json(resp);
  });

  // 3b. Verify Kkiapay transactionId returned by the official JS widget
  app.post(
    '/api/payments/:txId/verify-kkiapay',
    authMiddleware,
    applyLimiter(paymentLimiter, 'pay_kkiapay_verify'),
    async (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const txId = String(req.params.txId || '');
      if (!isValidSafeId(txId)) {
        res.status(400).json({ error: 'Identifiant transaction invalide.' });
        return;
      }
      const payment = store.getPayment(txId);
      if (!payment) {
        res.status(404).json({ error: 'Transaction introuvable.' });
        return;
      }
      if (payment.provider !== 'kkiapay') {
        res.status(400).json({ error: 'Cette transaction n’utilise pas Kkiapay.' });
        return;
      }
      if (
        payment.patientUid !== user.uid &&
        payment.pharmacyOwnerId !== user.uid &&
        !user.isAdmin
      ) {
        res.status(403).json({ error: 'Accès non autorisé à cette transaction.' });
        return;
      }
      const providerTxId = String(req.body?.transactionId || '').trim();
      if (!providerTxId || providerTxId.length > 128) {
        res.status(400).json({ error: 'transactionId Kkiapay manquant ou invalide.' });
        return;
      }

      const nowIso = new Date().toISOString();
      payment.providerReference = providerTxId;
      payment.updatedAt = nowIso;

      try {
        const result = await verifyKkiapayTransactionStatus({
          transactionId: providerTxId,
          expectedAmountXof: payment.amountXof,
        });

        if (result.verified) {
          if (payment.status !== 'confirmed') {
            const receiptNumber = `REC-${payment.orderRef}-${crypto
              .randomBytes(2)
              .toString('hex')
              .toUpperCase()}`;
            payment.status = 'confirmed';
            payment.mode = result.sandbox ? 'sandbox' : 'live';
            payment.confirmedAt = nowIso;
            payment.receiptNumber = receiptNumber;
            payment.receipt = {
              receiptNumber,
              txId: payment.txId,
              orderId: payment.orderId,
              orderRef: payment.orderRef,
              provider: payment.provider,
              amountXof: payment.amountXof,
              currency: payment.currency,
              mode: payment.mode,
              confirmedAt: nowIso,
              providerReference: providerTxId,
            };
            payment.confirmationHistory.push({
              status: 'confirmed',
              at: nowIso,
              source: 'provider_api',
              note: `${result.message} (${providerTxId})`,
              actorUid: user.uid,
            });
          }
          store.savePayment(payment);
          activateSubscriptionIfApplicable(payment, nowIso);
        } else {
          payment.confirmationHistory.push({
            status: payment.status,
            at: nowIso,
            source: 'provider_api',
            note: `Référence widget Kkiapay reçue (${providerTxId}) — ${result.message}`,
            actorUid: user.uid,
          });
          store.savePayment(payment);
        }

        const resp: KkiapayVerifyResponse = {
          verified: result.verified,
          payment,
          message: result.message,
        };
        res.json(resp);
      } catch (err) {
        store.savePayment(payment);
        res.status(502).json({
          error:
            err instanceof Error
              ? err.message
              : 'Impossible de vérifier la transaction auprès de Kkiapay.',
        });
      }
    }
  );

  // 4. Signed Provider Webhook (HMAC-SHA256 + Amount Check + Persistent Replay Protection)
  app.post('/api/payments/webhook/:provider', (req: AuthenticatedRequest, res) => {
    const providerId = String(req.params.provider || '');
    const providerCfg = PAYMENT_PROVIDERS.find((p) => p.id === providerId);
    if (!providerCfg) {
      res.status(400).json({ error: 'Prestataire inconnu.' });
      return;
    }

    const webhookSecret = (
      process.env[providerCfg.webhookEnvKey] ||
      (providerCfg.id === 'kkiapay' ? process.env.KKIAPAY_SECRET : '') ||
      process.env.PAYMENT_WEBHOOK_SECRET ||
      ''
    ).trim();
    if (!webhookSecret) {
      res.status(503).json({ error: 'Secret webhook non configuré côté serveur.' });
      return;
    }

    const signatureHeader = String(
      req.headers['x-nokapharma-signature'] ||
        req.headers['x-fedapay-signature'] ||
        req.headers['x-kkiapay-secret'] ||
        ''
    );
    const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
    if (!verifyWebhookSignature(rawBody, webhookSecret, signatureHeader)) {
      res.status(401).json({ error: 'Signature webhook invalide.' });
      return;
    }

    const body = req.body || {};
    const eventId = String(
      body.eventId ||
        (body.transactionId && body.event ? `${body.event}_${body.transactionId}` : body.transactionId || '')
    ).trim();
    const txId = String(body.txId || '');
    const providerReference = String(body.providerReference || body.transactionId || '').trim();
    const status =
      body.status !== undefined
        ? String(body.status)
        : body.isPaymentSucces === true || body.event === 'transaction.success'
        ? 'confirmed'
        : body.isPaymentSucces === false || body.event === 'transaction.failed'
        ? 'failed'
        : '';
    const amountXof = body.amountXof !== undefined ? Number(body.amountXof) : Number(body.amount);
    const currency = body.currency;

    if (!isValidSafeId(eventId)) {
      res.status(400).json({ error: 'eventId invalide ou manquant.' });
      return;
    }
    if (store.hasWebhookEvent(eventId)) {
      const dupResp: PaymentWebhookResponse = { received: true, duplicate: true };
      res.status(200).json(dupResp);
      return;
    }

    // Match either by NokaPharma txId or by stored providerReference (native Kkiapay webhooks)
    let payment = txId ? store.getPayment(txId) : null;
    if (!payment && providerReference) {
      payment =
        store.listAllPayments().find((p) => p.providerReference === providerReference) || null;
    }
    if (!payment) {
      res.status(404).json({ error: 'Transaction référencée introuvable.' });
      return;
    }
    if (payment.provider !== providerCfg.id) {
      res.status(400).json({ error: 'Incohérence prestataire webhook.' });
      return;
    }
    if (Number.isFinite(amountXof) && Math.round(amountXof) !== Math.round(payment.amountXof)) {
      res.status(400).json({ error: 'Incohérence de montant détectée.' });
      return;
    }
    if (!Number.isFinite(amountXof)) {
      res.status(400).json({ error: 'Montant manquant ou invalide.' });
      return;
    }
    if (currency && String(currency).toUpperCase() !== payment.currency) {
      res.status(400).json({ error: 'Incohérence de devise détectée.' });
      return;
    }

    const nowIso = new Date().toISOString();
    store.recordWebhookEvent({
      eventId,
      provider: providerCfg.id,
      txId: payment.txId,
      status: String(status || 'unknown'),
      amountXof: payment.amountXof,
      receivedAt: nowIso,
    });

    if (status === 'succeeded' || status === 'confirmed') {
      if (payment.status !== 'confirmed') {
        const receiptNumber = `REC-${payment.orderRef}-${crypto
          .randomBytes(2)
          .toString('hex')
          .toUpperCase()}`;
        payment.status = 'confirmed';
        payment.mode = 'live';
        payment.confirmedAt = nowIso;
        payment.updatedAt = nowIso;
        if (typeof providerReference === 'string' && providerReference.trim().length > 0) {
          payment.providerReference = providerReference.trim().slice(0, 80);
        }
        payment.receiptNumber = receiptNumber;
        payment.receipt = {
          receiptNumber,
          txId: payment.txId,
          orderId: payment.orderId,
          orderRef: payment.orderRef,
          provider: payment.provider,
          amountXof: payment.amountXof,
          currency: payment.currency,
          mode: 'live',
          confirmedAt: nowIso,
          providerReference: payment.providerReference,
        };
        payment.confirmationHistory.push({
          status: 'confirmed',
          at: nowIso,
          source: 'webhook',
          note: `Confirmation webhook ${providerCfg.label} (${eventId})`,
        });
      }
    } else if (status === 'refunded') {
      payment.status = 'refunded';
      payment.refundedAt = nowIso;
      payment.updatedAt = nowIso;
      payment.confirmationHistory.push({
        status: 'refunded',
        at: nowIso,
        source: 'webhook',
        note: `Remboursement webhook ${providerCfg.label} (${eventId})`,
      });
    } else {
      payment.status = 'failed';
      payment.failureReason = 'Paiement refusé ou expiré par l’opérateur.';
      payment.updatedAt = nowIso;
      payment.confirmationHistory.push({
        status: 'failed',
        at: nowIso,
        source: 'webhook',
        note: `Échec webhook ${providerCfg.label} (${eventId})`,
      });
    }

    store.savePayment(payment);
    if (payment.status === 'confirmed') {
      activateSubscriptionIfApplicable(payment, nowIso);
    }
    const resp: PaymentWebhookResponse = { received: true, payment };
    res.status(200).json(resp);
  });

  // 5. Explicit Sandbox Confirmation (Auth + Owner + Non-Prod/Flag Only)
  app.post(
    '/api/payments/:txId/confirm-sandbox',
    authMiddleware,
    applyLimiter(paymentLimiter, 'pay_sbx'),
    (req: AuthenticatedRequest, res) => {
      if (!sandboxEnabled()) {
        res.status(403).json({
          error: 'La confirmation sandbox est désactivée en production.',
        });
        return;
      }
      const user = req.authUser!;
      const txId = String(req.params.txId || '');
      if (!isValidSafeId(txId)) {
        res.status(400).json({ error: 'Identifiant transaction invalide.' });
        return;
      }
      const payment = store.getPayment(txId);
      if (!payment) {
        res.status(404).json({ error: 'Transaction introuvable.' });
        return;
      }
      if (payment.patientUid !== user.uid && payment.pharmacyOwnerId !== user.uid && !user.isAdmin) {
        res.status(403).json({ error: 'Non autorisé à confirmer cette session.' });
        return;
      }
      if (payment.mode === 'live') {
        res.status(409).json({
          error: 'Impossible de simuler une confirmation sur une transaction opérateur réelle.',
        });
        return;
      }
      if (payment.status === 'confirmed' && payment.receipt) {
        const resp: PaymentSandboxConfirmResponse = {
          payment,
          alreadyConfirmed: true,
          warning: 'Session sandbox déjà confirmée.',
        };
        res.json(resp);
        return;
      }

      const nowIso = new Date().toISOString();
      const receiptNumber = `REC-SBX-${payment.orderRef}-${crypto
        .randomBytes(2)
        .toString('hex')
        .toUpperCase()}`;

      payment.status = 'confirmed';
      payment.mode = 'sandbox';
      payment.confirmedAt = nowIso;
      payment.updatedAt = nowIso;
      payment.receiptNumber = receiptNumber;
      payment.receipt = {
        receiptNumber,
        txId: payment.txId,
        orderId: payment.orderId,
        orderRef: payment.orderRef,
        provider: payment.provider,
        amountXof: payment.amountXof,
        currency: payment.currency,
        mode: 'sandbox',
        confirmedAt: nowIso,
      };
      payment.confirmationHistory.push({
        status: 'confirmed',
        at: nowIso,
        source: 'sandbox_confirm',
        note: 'Confirmation test sandbox explicite (aucun débit réel).',
        actorUid: user.uid,
      });

      store.savePayment(payment);
      activateSubscriptionIfApplicable(payment, nowIso);
      const resp: PaymentSandboxConfirmResponse = {
        payment,
        warning: 'Confirmation effectuée en mode test sandbox uniquement (non réel).',
      };
      res.json(resp);
    }
  );

  // 6. Refund endpoint (Admin or owning Pharmacist only)
  app.post('/api/payments/:txId/refund', authMiddleware, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const txId = String(req.params.txId || '');
    const payment = store.getPayment(txId);
    if (!payment) {
      res.status(404).json({ error: 'Transaction introuvable.' });
      return;
    }
    if (payment.pharmacyOwnerId !== user.uid && !user.isAdmin) {
      res.status(403).json({ error: 'Seule l’officine ou l’administrateur peut enregistrer un remboursement.' });
      return;
    }
    if (payment.status !== 'confirmed') {
      res.status(409).json({ error: 'Seule une transaction confirmée peut être remboursée.' });
      return;
    }
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim().length >= 3
        ? req.body.reason.trim().slice(0, 200)
        : 'Remboursement enregistré';

    const nowIso = new Date().toISOString();
    payment.status = 'refunded';
    payment.refundedAt = nowIso;
    payment.updatedAt = nowIso;
    payment.confirmationHistory.push({
      status: 'refunded',
      at: nowIso,
      source: 'refund',
      note: reason,
      actorUid: user.uid,
    });
    store.savePayment(payment);

    const resp: PaymentRefundResponse = {
      payment,
      message: 'Remboursement enregistré dans le journal serveur.',
    };
    res.json(resp);
  });

  // 7. Secure Delivery OTP Generation (Auth + Order Patient/Owner/Admin only)
  app.post(
    '/api/deliveries/generate-otp',
    authMiddleware,
    applyLimiter(otpLimiter, 'otp_gen'),
    async (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const { orderId, assignedCourierUid } = req.body || {};
      if (!isValidSafeId(orderId)) {
        res.status(400).json({ error: 'Identifiant commande invalide.' });
        return;
      }

      const orderDoc = await fetchDoc('orders', orderId, user.idToken);
      if (!orderDoc) {
        res.status(404).json({ error: 'Commande introuvable ou accès refusé.' });
        return;
      }
      const patientId = String(orderDoc.patientId || '');
      const pharmacyOwnerId = String(orderDoc.pharmacyOwnerId || '');
      const orderCourierUid =
        typeof orderDoc.assignedCourierId === 'string'
          ? orderDoc.assignedCourierId
          : typeof orderDoc.courierId === 'string'
          ? orderDoc.courierId
          : typeof assignedCourierUid === 'string' && isValidSafeId(assignedCourierUid)
          ? assignedCourierUid
          : undefined;

      if (user.uid !== patientId && user.uid !== pharmacyOwnerId && !user.isAdmin) {
        res.status(403).json({
          error: 'Seul le patient ou la pharmacie propriétaire peut générer le code OTP.',
        });
        return;
      }
      if (orderDoc.status === 'delivered' || orderDoc.status === 'cancelled') {
        res.status(409).json({
          error: 'Impossible de générer un OTP pour une commande clôturée.',
        });
        return;
      }

      const otp = String(crypto.randomInt(100000, 999999));
      const expiresAtMs = Date.now() + 2 * 60 * 60 * 1000;
      const nowIso = new Date().toISOString();

      store.saveOtp({
        orderId,
        otpHash: hashSecret(otp),
        expiresAtMs,
        attempts: 0,
        maxAttempts: 5,
        consumed: false,
        patientUid: patientId,
        pharmacyOwnerId,
        assignedCourierUid: orderCourierUid,
        createdByUid: user.uid,
        createdAt: nowIso,
      });

      const resp: OtpGenerateResponse = {
        orderId,
        otp,
        expiresAt: new Date(expiresAtMs).toISOString(),
        singleUse: true,
      };
      res.json(resp);
    }
  );

  // 8. Secure Delivery OTP Verification (Auth + Assigned Courier/Owner/Admin + Single-Use)
  app.post(
    '/api/deliveries/verify-otp',
    authMiddleware,
    applyLimiter(otpLimiter, 'otp_ver'),
    async (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const { orderId, code } = req.body || {};
      const cleanCode = String(code ?? '').trim();

      if (!isValidSafeId(orderId) || !/^\d{6}$/.test(cleanCode)) {
        res.status(400).json({
          verified: false,
          error: 'Identifiant commande et code OTP à 6 chiffres requis.',
        } satisfies OtpVerifyResponse);
        return;
      }

      const rec = store.getOtp(orderId);
      if (!rec) {
        res.status(404).json({
          verified: false,
          error: 'Aucun code OTP actif pour cette livraison.',
        } satisfies OtpVerifyResponse);
        return;
      }

      // Enforce courier assignment / ownership strictly
      const orderDoc = await fetchDoc('orders', orderId, user.idToken);
      const docCourierUid =
        typeof orderDoc?.assignedCourierId === 'string'
          ? orderDoc.assignedCourierId
          : typeof orderDoc?.courierId === 'string'
          ? orderDoc.courierId
          : undefined;
      const allowedCourierUid = docCourierUid || rec.assignedCourierUid;

      const isAuthorizedVerifier =
        user.isAdmin ||
        user.uid === rec.pharmacyOwnerId ||
        (Boolean(allowedCourierUid) && user.uid === allowedCourierUid);

      if (!isAuthorizedVerifier) {
        store.recordOtpAttempt({
          id: `att-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
          orderId,
          actorUid: user.uid,
          success: false,
          reason: 'unauthorized_verifier',
          at: new Date().toISOString(),
        });
        res.status(403).json({
          verified: false,
          error: 'Livreur non affecté à cette commande.',
        } satisfies OtpVerifyResponse);
        return;
      }

      if (rec.consumed) {
        store.recordOtpAttempt({
          id: `att-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
          orderId,
          actorUid: user.uid,
          success: false,
          reason: 'already_consumed',
          at: new Date().toISOString(),
        });
        res.status(409).json({
          verified: false,
          error: 'Ce code OTP a déjà été utilisé (usage unique).',
        } satisfies OtpVerifyResponse);
        return;
      }

      if (Date.now() > rec.expiresAtMs) {
        store.deleteOtp(orderId);
        store.recordOtpAttempt({
          id: `att-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
          orderId,
          actorUid: user.uid,
          success: false,
          reason: 'expired',
          at: new Date().toISOString(),
        });
        res.status(410).json({
          verified: false,
          error: 'Code OTP expiré. Demandez un nouveau code au patient.',
        } satisfies OtpVerifyResponse);
        return;
      }

      if (rec.attempts >= rec.maxAttempts) {
        res.status(429).json({
          verified: false,
          attemptsRemaining: 0,
          error: 'Nombre maximal de tentatives atteint. Contactez la pharmacie.',
        } satisfies OtpVerifyResponse);
        return;
      }

      rec.attempts += 1;
      const match = safeCompareHex(hashSecret(cleanCode), rec.otpHash);
      const nowIso = new Date().toISOString();

      if (!match) {
        store.saveOtp(rec);
        const remaining = Math.max(0, rec.maxAttempts - rec.attempts);
        store.recordOtpAttempt({
          id: `att-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
          orderId,
          actorUid: user.uid,
          success: false,
          reason: 'wrong_code',
          at: nowIso,
        });
        res.status(400).json({
          verified: false,
          attemptsRemaining: remaining,
          error: `Code OTP incorrect (${remaining} tentative(s) restante(s)).`,
        } satisfies OtpVerifyResponse);
        return;
      }

      rec.consumed = true;
      rec.consumedAt = nowIso;
      rec.consumedByUid = user.uid;
      store.saveOtp(rec);
      store.recordOtpAttempt({
        id: `att-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
        orderId,
        actorUid: user.uid,
        success: true,
        reason: 'verified',
        at: nowIso,
      });

      const resp: OtpVerifyResponse = { verified: true, verifiedAt: nowIso };
      res.json(resp);
    }
  );

  // 9. Admin Payments Ledger & Real Breakdown (Admin only)
  app.get('/api/admin/payments', authMiddleware, requireAdmin, (_req, res) => {
    const payments = store.listAllPayments();
    const breakdown = computeFinancialBreakdown(payments);
    res.json({ payments, breakdown });
  });

  // 10. Assistant NokaPharma (Optional auth: guests locked to safe 'patient' role + rate limit)
  app.post(
    '/api/assistant',
    optionalAuthMiddleware,
    async (req: AuthenticatedRequest, res) => {
      const { message, contextSummary = '', history = [], pharmacyId } = (req.body || {}) as Record<string, unknown>;
      if (!message || typeof message !== 'string' || message.trim().length < 2) {
        res.status(400).json({ error: 'Veuillez saisir votre question.' });
        return;
      }

      // Derive role and Gemini tier strictly from verified token + server/Firestore subscriptions
      const effectiveRole = req.authUser ? req.authUser.role : 'patient';
      let aiTier: GeminiAccessTier = 'standard';

      if (req.authUser) {
        if (req.authUser.isAdmin) {
          aiTier = 'gemini_max';
        } else {
          const token = extractBearerToken(req) || '';
          const nowMs = Date.now();
          const ownedSubs = store.listSubscriptionsForOwner(req.authUser.uid).filter(
            (s) => s.status === 'active' && Date.parse(s.endsAt) > nowMs
          );
          if (ownedSubs.some((s) => hasFullGeminiSubscription(s.planId))) {
            aiTier = 'gemini_max';
          } else if (ownedSubs.some((s) => hasProAiSubscription(s.planId))) {
            aiTier = 'pro';
          }

          if (aiTier !== 'gemini_max' && isValidSafeId(pharmacyId)) {
            const phDoc = await fetchDoc('pharmacies', pharmacyId, token).catch(() => null);
            if (phDoc && String(phDoc.ownerId || '') === req.authUser.uid) {
              const phPlan = String(phDoc.plan || '');
              if (hasFullGeminiSubscription(phPlan)) {
                aiTier = 'gemini_max';
              } else if (hasProAiSubscription(phPlan)) {
                aiTier = 'pro';
              }
            }
          }
        }
      }

      const isFullGemini = aiTier === 'gemini_max';
      const isProGemini = aiTier === 'pro';
      const activeLimiter = isFullGemini
        ? fullGeminiLimiter
        : isProGemini
        ? proGeminiLimiter
        : assistantLimiter;
      const limitKey = `${
        isFullGemini ? 'assistant-max' : isProGemini ? 'assistant-pro' : 'assistant'
      }:${req.authUser?.uid || req.ip || 'anon'}`;
      const limitCheck = activeLimiter.check(limitKey);
      if (!limitCheck.allowed) {
        res.setHeader('Retry-After', String(limitCheck.retryAfterSec));
        res.status(429).json({
          error: isFullGemini
            ? 'Quota prioritaire temporairement atteint. Réessayez dans quelques secondes.'
            : isProGemini
            ? 'Quota Gemini Pro temporairement atteint. Réessayez dans quelques secondes ou passez à Gemini IA Max.'
            : 'Trop de requêtes. Réessayez dans quelques instants ou passez à Pro / Gemini IA Max.',
        });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'L’assistant IA NokaPharma n’est pas encore configuré côté serveur (variable GEMINI_API_KEY manquante).',
        });
        return;
      }

      const historyLimit = isFullGemini ? 20 : isProGemini ? 12 : 6;
      const historyCharLimit = isFullGemini ? 1200 : isProGemini ? 900 : 600;
      const contextCharLimit = isFullGemini ? 6000 : isProGemini ? 4200 : 2800;
      const messageCharLimit = isFullGemini ? 3000 : isProGemini ? 2000 : 1200;
      const thinkingLevel: 'low' | 'medium' | 'high' = isFullGemini
        ? 'high'
        : isProGemini
        ? 'medium'
        : 'low';

      const safeContext = req.authUser ? String(contextSummary).slice(0, contextCharLimit) : 'Visiteur non connecté.';

      const safeHistory = Array.isArray(history)
        ? history
            .slice(-historyLimit)
            .filter(
              (h) =>
                h &&
                (h.role === 'user' || h.role === 'assistant') &&
                typeof h.text === 'string'
            )
            .map((h) => `${h.role === 'user' ? 'Utilisateur' : 'Assistant'}: ${String(h.text).slice(0, historyCharLimit)}`)
            .join('\n')
        : '';

      const tierPrompt = isFullGemini
        ? `\nMode actif : GEMINI IA MAX (plein potentiel activé).
Tu disposes d'un raisonnement approfondi et d'une mémoire étendue (20 échanges).
- Structure tes réponses de façon claire (synthèse rapide, points d'action concrets, alertes/vérifications prioritaires).
- Pour les pharmaciens : fournis des analyses détaillées sur les priorités de réapprovisionnement, risques de péremption, roulement de stock et équivalences DCI générales.
- Pour les patients : explique clairement les notions générales (DCI, conservation, démarches ordonnance/Mobile Money) avec pédagogie.`
        : isProGemini
        ? `\nMode actif : GEMINI PRO (raisonnement amélioré activé).
Tu disposes d'une mémoire étendue (12 échanges) et d'une capacité d'analyse opérationnelle renforcée.
- Fournis des réponses structurées, concrètes et actionnables (constat, priorités recommandées, points de vigilance).
- Pour les pharmaciens : aide à prioriser les ruptures, lots proches de péremption et recommandations de réapprovisionnement.
- Pour les patients : accompagne clairement sur les médicaments, DCI, conservation et suivi de commande.`
        : '';

      const systemInstruction = `Tu es l'Assistant NokaPharma, l'assistant officiel de la plateforme pharmaceutique pan-africaine NokaPharma.
Réponds toujours en français clair, concis, bienveillant et structuré.

Règles de sécurité médicale ABSOLUES :
1. Tu ne poses JAMAIS de diagnostic médical.
2. Tu ne prescris JAMAIS de médicament ni de posologie personnalisée.
3. Pour toute question clinique, symptôme, urgence, interaction médicamenteuse ou doute chez la femme enceinte / nourrisson, oriente systématiquement vers un pharmacien habilité ou un médecin.
4. Tu peux donner des informations générales sur les médicaments (classe, usage général, précautions de conservation), aider à naviguer sur NokaPharma (ordonnances, officines de garde, paiement Mobile Money, suivi OTP), et analyser les stocks / ventes / alertes de péremption pour les pharmaciens authentifiés.${tierPrompt}

Rôle vérifié : ${effectiveRole}.
Données de contexte (lecture seule) :
${safeContext}`;

      const composedInput = safeHistory
        ? `Historique récent :\n${safeHistory}\n\nNouvelle question : ${message.trim().slice(0, messageCharLimit)}`
        : message.trim().slice(0, messageCharLimit);

      try {
        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          input: composedInput,
          system_instruction: systemInstruction,
          generation_config: { thinking_level: thinkingLevel },
          store: false,
        });

        const reply = interaction.output_text?.trim();
        if (!reply) {
          res.status(502).json({
            error: 'Aucune réponse générée par le modèle. Veuillez reformuler.',
          });
          return;
        }
        const payload: AssistantChatResponse = {
          reply,
          model: 'gemini-helium',
          role: effectiveRole,
          aiTier,
          thinkingLevel,
          historyLimit,
        };
        res.json(payload);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error('Gemini assistant error:', msg);
        res.status(502).json({
          error:
            msg.includes('API_KEY_INVALID') || msg.includes('403')
              ? 'Clé API Gemini invalide ou accès refusé.'
              : msg.includes('429')
              ? 'Quota IA atteint momentanément. Réessayez dans quelques instants.'
              : 'Erreur temporaire de l’assistant IA.',
        });
      }
    }
  );

  // 11. Smart Product Add & Box Photo Scan (Pharmacist Pro IA Gemini)
  const sanitizeCategory = (raw: unknown): MedicationCategoryName => {
    if (
      typeof raw === 'string' &&
      (ALLOWED_MEDICATION_CATEGORIES as readonly string[]).includes(raw)
    ) {
      return raw as MedicationCategoryName;
    }
    const lower = String(raw || '').toLowerCase();
    if (lower.includes('palu')) return 'Antipaludiques';
    if (lower.includes('antalg') || lower.includes('douleur') || lower.includes('parac')) return 'Antalgiques';
    if (lower.includes('diab') || lower.includes('cardio') || lower.includes('tens')) return 'Diabète & Cardio';
    if (lower.includes('pédia') || lower.includes('pedia') || lower.includes('enfant') || lower.includes('bébé')) return 'Pédiatrie';
    if (lower.includes('vitam') || lower.includes('hydra') || lower.includes('sro')) return 'Hydratation & Vitamines';
    if (lower.includes('resp') || lower.includes('toux') || lower.includes('asthm')) return 'Respiratoire';
    return 'Antibiotiques';
  };

  const sanitizeSuggestion = (raw: unknown, fallbackBarcode?: string): SmartProductSuggestion | null => {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    const name = String(r.name || '').trim().slice(0, 120);
    const genericName = String(r.genericName || '').trim().slice(0, 120);
    if (name.length < 2 && genericName.length < 2) return null;

    const rawPrice = Number(r.suggestedPriceXof);
    const suggestedPriceXof =
      Number.isFinite(rawPrice) && rawPrice >= 50 && rawPrice <= 500000
        ? Math.round(rawPrice)
        : undefined;

    const rawBarcode = String(r.barcode || fallbackBarcode || '').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 48);

    return {
      name: name || genericName,
      genericName: genericName || name,
      category: sanitizeCategory(r.category),
      dosage: String(r.dosage || 'Standard').trim().slice(0, 60) || 'Standard',
      form: String(r.form || 'Boîte').trim().slice(0, 80) || 'Boîte',
      requiresPrescription: Boolean(r.requiresPrescription),
      description: String(r.description || '').trim().slice(0, 320),
      ...(rawBarcode.length >= 4 ? { barcode: rawBarcode } : {}),
      ...(suggestedPriceXof ? { suggestedPriceXof } : {}),
      ...(r.confidenceNote ? { confidenceNote: String(r.confidenceNote).trim().slice(0, 160) } : {}),
    };
  };

  app.post(
    '/api/pharmacy/ai-product-assist',
    authMiddleware,
    applyLimiter(assistantLimiter, 'ai-product'),
    async (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const token = extractBearerToken(req) || '';
      const { pharmacyId, query = '', barcode = '', imageBase64 = '', imageMimeType = '' } =
        (req.body || {}) as Record<string, unknown>;

      if (!isValidSafeId(pharmacyId)) {
        res.status(400).json({ error: 'Identifiant d’officine invalide.' });
        return;
      }

      const cleanQuery = typeof query === 'string' ? query.trim().slice(0, 200) : '';
      const cleanBarcode = typeof barcode === 'string' ? barcode.trim().replace(/[^a-zA-Z0-9-]/g, '').slice(0, 48) : '';
      const cleanImage = typeof imageBase64 === 'string' ? imageBase64.trim() : '';
      const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
      const cleanMime = typeof imageMimeType === 'string' && allowedMimes.includes(imageMimeType) ? imageMimeType : '';

      if (!cleanQuery && !cleanBarcode && !cleanImage) {
        res.status(400).json({
          error: 'Indiquez un nom de produit, un code-barres ou prenez une photo de la boîte.',
        });
        return;
      }

      if (cleanImage) {
        if (!cleanMime) {
          res.status(400).json({ error: 'Format d’image non supporté (JPG, PNG ou WebP requis).' });
          return;
        }
        // ~3MB decoded cap (~4MB base64)
        if (cleanImage.length > 4_000_000) {
          res.status(400).json({ error: 'Image trop volumineuse. Réessayez avec une photo plus légère.' });
          return;
        }
      }

      // Verify ownership & Pro IA Gemini subscription tier from Firestore
      const pharmacyDoc = await fetchDoc('pharmacies', pharmacyId, token).catch(() => null);
      if (!pharmacyDoc && !user.isAdmin) {
        res.status(404).json({ error: 'Officine introuvable.' });
        return;
      }

      const ownerId = String(pharmacyDoc?.ownerId || '');
      if (!user.isAdmin && ownerId !== user.uid) {
        res.status(403).json({
          error: 'Vous devez être propriétaire de cette officine pour utiliser l’ajout IA.',
        });
        return;
      }

      const serverSub = store.getSubscription(pharmacyId);
      const hasActiveServerPro =
        Boolean(serverSub) &&
        serverSub!.status === 'active' &&
        Date.parse(serverSub!.endsAt) > Date.now() &&
        hasProAiSubscription(serverSub!.planId);
      const planTier = hasActiveServerPro
        ? serverSub!.planId
        : String(pharmacyDoc?.plan || (user.isAdmin ? 'pro' : 'essentiel'));
      if (!user.isAdmin && !hasProAiSubscription(planTier)) {
        res.status(403).json({
          error:
            'L’ajout intelligent IA Gemini et le scan photo de boîtes sont réservés aux abonnements Pro, Gemini IA Max & Réseau.',
          code: 'PRO_SUBSCRIPTION_REQUIRED',
        });
        return;
      }

      const isFullGemini = user.isAdmin || hasFullGeminiSubscription(planTier);
      const thinkingLevel: 'low' | 'high' = isFullGemini ? 'high' : 'low';
      const aiTier: GeminiAccessTier = isFullGemini ? 'gemini_max' : 'pro';

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'L’ajout intelligent IA Gemini n’est pas encore configuré côté serveur (variable GEMINI_API_KEY manquante).',
        });
        return;
      }

      const promptParts = [
        'Identifie ce produit pharmaceutique pour aider un pharmacien en Afrique de l’Ouest/Centrale à créer sa fiche stock NokaPharma.',
        cleanQuery ? `Recherche / nom saisi : "${cleanQuery}"` : '',
        cleanBarcode ? `Code-barres / EAN lu : "${cleanBarcode}"` : '',
        cleanImage
          ? 'Analyse attentivement la photo jointe (nom commercial / marque, DCI, dosage, conditionnement, code-barres visible).'
          : '',
        'Retourne la fiche principale la plus probable dans "suggestion", et jusqu’à 3 variantes courantes (autres dosages ou conditionnements) dans "alternatives".',
        'Règles strictes :',
        `- "category" doit être EXACTEMENT une des valeurs suivantes : ${ALLOWED_MEDICATION_CATEGORIES.join(', ')}.`,
        '- "description" : une phrase courte et neutre de conservation / précaution générale (sans diagnostic ni posologie personnalisée).',
        '- "suggestedPriceXof" : estimation indicative en FCFA uniquement si raisonnable, sinon omets ou mets 0.',
        '- "confidenceNote" : précise brièvement ce qui doit être vérifié par le pharmacien sur la boîte physique.',
      ]
        .filter(Boolean)
        .join('\n');

      const inputContent = cleanImage
        ? [
            { type: 'image' as const, mime_type: cleanMime, data: cleanImage },
            { type: 'text' as const, text: promptParts },
          ]
        : promptParts;

      const itemSchema = {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Nom commercial ou marque exacte du médicament.' },
          genericName: { type: 'string', description: 'Dénomination commune internationale (DCI).' },
          category: {
            type: 'string',
            enum: [...ALLOWED_MEDICATION_CATEGORIES],
            description: 'Catégorie NokaPharma.',
          },
          dosage: { type: 'string', description: 'Ex. 500 mg, 1 g, 120 mg/5 ml.' },
          form: { type: 'string', description: 'Ex. Boîte de 16 comprimés, Flacon sirop 100 ml.' },
          requiresPrescription: {
            type: 'boolean',
            description: 'True si soumis à ordonnance médicale.',
          },
          description: {
            type: 'string',
            description: 'Note neutre de conservation / précaution générale en français.',
          },
          barcode: { type: 'string', description: 'Code-barres EAN visible si applicable.' },
          suggestedPriceXof: {
            type: 'number',
            description: 'Fourchette de prix indicatif en FCFA (0 si incertain).',
          },
          confidenceNote: {
            type: 'string',
            description: 'Point à vérifier manuellement par le pharmacien.',
          },
        },
        required: [
          'name',
          'genericName',
          'category',
          'dosage',
          'form',
          'requiresPrescription',
          'description',
        ],
      };

      try {
        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          input: inputContent,
          system_instruction:
            'Tu es un assistant documentaire pharmaceutique pour pharmaciens diplômés. Tu structures uniquement des fiches catalogue (nom commercial, DCI, forme, dosage, statut ordonnance, conservation). Tu ne poses jamais de diagnostic et tu rappelles la vérification humaine sur la boîte physique.',
          generation_config: { thinking_level: thinkingLevel },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                suggestion: itemSchema,
                alternatives: {
                  type: 'array',
                  items: itemSchema,
                },
              },
              required: ['suggestion'],
            },
          },
        });

        const rawText = interaction.output_text?.trim();
        if (!rawText) {
          res.status(502).json({
            error: 'Gemini n’a retourné aucune fiche exploitable. Essayez avec un nom plus précis.',
          });
          return;
        }

        const parsed = JSON.parse(rawText) as {
          suggestion?: unknown;
          alternatives?: unknown[];
        };
        const suggestion = sanitizeSuggestion(parsed.suggestion, cleanBarcode);
        if (!suggestion) {
          res.status(502).json({
            error: 'Impossible d’extraire un nom de produit valide. Reformulez ou reprenez la photo.',
          });
          return;
        }

        const alternatives = Array.isArray(parsed.alternatives)
          ? parsed.alternatives
              .slice(0, 3)
              .map((a) => sanitizeSuggestion(a))
              .filter((a): a is SmartProductSuggestion => a !== null)
          : [];

        const payload: SmartProductAssistResponse = {
          suggestion,
          alternatives,
          model: 'gemini-helium',
          planTier,
          aiTier,
          thinkingLevel,
        };
        res.json(payload);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error('Gemini smart product error:', msg);
        res.status(502).json({
          error:
            msg.includes('API_KEY_INVALID') || msg.includes('403')
              ? 'Clé API Gemini invalide ou accès refusé.'
              : msg.includes('429')
              ? 'Quota IA atteint momentanément. Réessayez dans quelques instants.'
              : 'Impossible d’analyser ce produit avec Gemini pour le moment.',
        });
      }
    }
  );

  // 11b. Real Medication Photo Finder via Gemini Google Search Grounding (Pro / Max / Admin)
  app.post(
    '/api/pharmacy/ai-find-photo',
    authMiddleware,
    applyLimiter(proGeminiLimiter, 'ai_find_photo'),
    async (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const token = extractBearerToken(req) || '';
      const {
        pharmacyId,
        name = '',
        genericName = '',
        dosage = '',
        form = '',
        barcode = '',
      } = (req.body || {}) as Record<string, unknown>;

      if (!isValidSafeId(pharmacyId)) {
        res.status(400).json({ error: 'Identifiant d’officine invalide.' });
        return;
      }
      const cleanName = typeof name === 'string' ? name.trim().slice(0, 120) : '';
      if (cleanName.length < 2) {
        res.status(400).json({ error: 'Indiquez au moins le nom du médicament (2 caractères minimum).' });
        return;
      }

      const pharmacyDoc = await fetchDoc('pharmacies', pharmacyId, token).catch(() => null);
      if (!pharmacyDoc && !user.isAdmin) {
        res.status(404).json({ error: 'Officine introuvable.' });
        return;
      }
      const ownerId = String(pharmacyDoc?.ownerId || '');
      if (!user.isAdmin && ownerId !== user.uid) {
        res.status(403).json({
          error: 'Vous devez être propriétaire de cette officine pour rechercher une photo IA.',
        });
        return;
      }

      const serverSub = store.getSubscription(pharmacyId);
      const hasActiveServerPro =
        Boolean(serverSub) &&
        serverSub!.status === 'active' &&
        Date.parse(serverSub!.endsAt) > Date.now() &&
        hasProAiSubscription(serverSub!.planId);
      const planTier = hasActiveServerPro
        ? serverSub!.planId
        : String(pharmacyDoc?.plan || (user.isAdmin ? 'pro' : 'essentiel'));
      if (!user.isAdmin && !hasProAiSubscription(planTier)) {
        res.status(403).json({
          error:
            'La recherche automatique de vraies photos via Gemini est réservée aux abonnements Pro, Gemini IA Max & Réseau.',
          code: 'PRO_SUBSCRIPTION_REQUIRED',
        });
        return;
      }

      const ai = getGeminiClient();

      try {
        const result = await findRealMedicationPhotos(ai, {
          name: cleanName,
          genericName: typeof genericName === 'string' ? genericName.slice(0, 120) : undefined,
          dosage: typeof dosage === 'string' ? dosage.slice(0, 60) : undefined,
          form: typeof form === 'string' ? form.slice(0, 80) : undefined,
          barcode: typeof barcode === 'string' ? barcode.slice(0, 40) : undefined,
        });
        res.json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error('Gemini find photo error:', msg);
        res.status(502).json({
          error:
            msg.includes('API_KEY_INVALID') || msg.includes('403')
              ? 'Clé API Gemini invalide ou accès refusé.'
              : msg.includes('429')
              ? 'Quota IA atteint momentanément. Réessayez dans quelques instants.'
              : 'Impossible de rechercher les photos pour le moment.',
        });
      }
    }
  );

  // 12. Pharmacy Subscription Checkout (Mobile Money with server-verified pricing)
  app.post(
    '/api/subscriptions/initialize',
    authMiddleware,
    applyLimiter(paymentLimiter, 'sub_init'),
    async (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const token = extractBearerToken(req) || '';
      const {
        pharmacyId,
        pharmacyName = '',
        planId,
        billingCycle,
        provider,
        customerPhone,
        countryCode = 'SN',
        idempotencyKey,
      } = (req.body || {}) as Record<string, unknown>;

      if (!isValidSafeId(pharmacyId) || !isValidSafeId(planId) || !isValidSafeId(idempotencyKey)) {
        res.status(400).json({ error: 'Identifiants de souscription ou clé d’idempotence invalides.' });
        return;
      }
      if (!isValidProviderId(provider)) {
        res.status(400).json({ error: 'Prestataire Mobile Money non reconnu.' });
        return;
      }
      const cycle: BillingCycle = billingCycle === 'annual' ? 'annual' : 'monthly';
      const phoneDigits = String(customerPhone || '').replace(/\D/g, '');
      if (phoneDigits.length < 8 || phoneDigits.length > 15) {
        res.status(400).json({ error: 'Numéro Mobile Money invalide.' });
        return;
      }

      // Check idempotency replay first
      const existingPayment = store.findPaymentByIdempotencyKey(idempotencyKey);
      if (existingPayment) {
        if (existingPayment.pharmacyOwnerId !== user.uid && !user.isAdmin) {
          res.status(403).json({ error: 'Clé d’idempotence déjà utilisée par un autre compte.' });
          return;
        }
        const safeUrl = sanitizeCheckoutUrl(existingPayment.checkoutUrl);
        const resp: SubscriptionInitResponse = {
          deduplicated: true,
          payment: safeUrl ? { ...existingPayment, checkoutUrl: safeUrl } : existingPayment,
          plan: {
            id: existingPayment.subscriptionPlanId || planId,
            name: existingPayment.subscriptionPlanId || planId,
            monthlyPriceXof: existingPayment.amountXof,
            annualPriceXof: existingPayment.amountXof,
            currency: existingPayment.currency,
            periodDays: existingPayment.subscriptionPeriodDays || (cycle === 'annual' ? 365 : 30),
            amountChargedXof: existingPayment.amountXof,
            billingCycle: existingPayment.subscriptionCycle || cycle,
          },
          message: 'Session de paiement d’abonnement déjà initialisée.',
          instructions: 'Finalisez la confirmation via votre opérateur Mobile Money.',
          ...(safeUrl ? { checkoutUrl: safeUrl } : {}),
        };
        res.status(200).json(resp);
        return;
      }

      const isPersonalSub = pharmacyId === `user-${user.uid}`;
      const pharmacyDoc = isPersonalSub
        ? null
        : await fetchDoc('pharmacies', pharmacyId, token).catch(() => null);
      if (!isPersonalSub && !pharmacyDoc && !user.isAdmin) {
        res.status(404).json({ error: 'Officine introuvable.' });
        return;
      }
      const ownerId = isPersonalSub ? user.uid : String(pharmacyDoc?.ownerId || user.uid);
      if (!user.isAdmin && ownerId !== user.uid) {
        res.status(403).json({ error: 'Vous devez être propriétaire de cette officine.' });
        return;
      }

      // Authoritative pricing from Firestore subscriptionPlans/{planId} (or default catalog when unseeded)
      const planDoc = await fetchDoc('subscriptionPlans', planId, token).catch(() => null);
      const fallbackPlan = FALLBACK_PLAN_CATALOG[planId.toLowerCase()];
      if (!planDoc && !fallbackPlan) {
        res.status(404).json({ error: 'Formule d’abonnement introuvable.' });
        return;
      }
      if (planDoc && planDoc.active === false) {
        res.status(400).json({ error: 'Cette formule n’est plus ouverte à la souscription.' });
        return;
      }

      const planName = String(planDoc?.name || fallbackPlan?.name || planId).slice(0, 80);
      const monthlyPriceXof = Math.round(Number(planDoc?.monthlyPriceXof ?? fallbackPlan?.monthlyPriceXof ?? 0));
      const annualPriceXof = Math.round(Number(planDoc?.annualPriceXof ?? fallbackPlan?.annualPriceXof ?? 0));
      const currencyRaw = String(planDoc?.currency || fallbackPlan?.currency || 'XOF').toUpperCase();
      const currency = ALLOWED_CURRENCIES.includes(currencyRaw) ? currencyRaw : 'XOF';
      const amountChargedXof = cycle === 'annual' ? annualPriceXof : monthlyPriceXof;
      const periodDays = cycle === 'annual' ? 365 : 30;

      if (!Number.isFinite(amountChargedXof) || amountChargedXof < 100) {
        res.status(400).json({ error: 'Tarif de formule invalide pour le paiement en ligne.' });
        return;
      }

      const appBaseUrl =
        process.env.APP_URL?.trim().replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`;
      const providerLabel =
        PAYMENT_PROVIDERS.find((p) => p.id === provider)?.label || provider;

      const txId = `sub-${crypto.randomBytes(6).toString('hex')}`;
      const orderRef = `ABO-${planId.toUpperCase().slice(0, 6)}-${Date.now().toString(36).toUpperCase().slice(-5)}`;
      const orderId = `subscription-${pharmacyId}`;

      let providerInit;
      try {
        providerInit = await initializeProviderCheckout({
          provider,
          orderId,
          orderRef,
          amountXof: amountChargedXof,
          currency,
          customerPhone: String(customerPhone),
          appBaseUrl,
          sandboxConfirmationEnabled: sandboxEnabled(),
        });
      } catch (err) {
        res.status(502).json({
          error:
            err instanceof Error
              ? err.message
              : 'Échec lors de l’initialisation du paiement abonnement.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const safeCheckoutUrl = sanitizeCheckoutUrl(providerInit.checkoutUrl);
      const payment: PaymentRecord = {
        txId,
        idempotencyKey,
        orderId,
        orderRef,
        patientUid: user.uid,
        pharmacyId,
        pharmacyOwnerId: ownerId,
        provider,
        countryCode: String(countryCode).slice(0, 2).toUpperCase() || 'SN',
        amountXof: amountChargedXof,
        currency,
        customerPhoneMasked: maskPhone(String(customerPhone)),
        status: providerInit.status,
        mode: providerInit.mode,
        ...(providerInit.providerReference ? { providerReference: providerInit.providerReference } : {}),
        ...(safeCheckoutUrl ? { checkoutUrl: safeCheckoutUrl } : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
        kind: 'subscription',
        subscriptionPlanId: planId,
        subscriptionCycle: cycle,
        subscriptionPeriodDays: periodDays,
        confirmationHistory: [
          {
            status: providerInit.status,
            at: nowIso,
            source: providerInit.mode === 'live' ? 'provider_api' : 'init',
            note: `Abonnement ${planName} (${cycle === 'annual' ? 'Annuel' : 'Mensuel'}) — ${providerLabel}`,
            actorUid: user.uid,
          },
        ],
      };

      store.savePayment(payment);
      // Cache pharmacy name for admin alert context
      const existingSub = store.getSubscription(pharmacyId);
      const resolvedPhName = String(pharmacyDoc?.name || pharmacyName || existingSub?.pharmacyName || pharmacyId).slice(0, 120);
      if (existingSub && existingSub.pharmacyName !== resolvedPhName) {
        store.saveSubscription({ ...existingSub, pharmacyName: resolvedPhName });
      } else if (!existingSub) {
        store.saveSubscription({
          pharmacyId,
          pharmacyName: resolvedPhName,
          ownerUid: ownerId,
          planId: String(pharmacyDoc?.plan || 'essentiel'),
          planName: String(pharmacyDoc?.plan || 'Essentiel'),
          cycle,
          periodDays,
          amountXof: 0,
          currency,
          status: 'expired',
          startedAt: nowIso,
          endsAt: nowIso,
          lastTxId: txId,
          mode: providerInit.mode,
          updatedAt: nowIso,
        });
      }

      const resp: SubscriptionInitResponse = {
        deduplicated: false,
        payment,
        plan: {
          id: planId,
          name: planName,
          monthlyPriceXof,
          annualPriceXof,
          currency,
          periodDays,
          amountChargedXof,
          billingCycle: cycle,
        },
        message: providerInit.message || `Session abonnement ${planName} initialisée (${providerLabel}).`,
        instructions: providerInit.instructions,
        ...(safeCheckoutUrl ? { checkoutUrl: safeCheckoutUrl } : {}),
      };
      res.status(201).json(resp);
    }
  );

  // 12b. Current User Live Subscription Entitlements & Resolved AI Tier
  app.get('/api/subscriptions/me', authMiddleware, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const nowMs = Date.now();
    const subscriptions = store.listSubscriptionsForOwner(user.uid);
    const activeSubs = subscriptions.filter(
      (s) => s.status === 'active' && Date.parse(s.endsAt) > nowMs
    );

    let aiTier: GeminiAccessTier = 'standard';
    if (user.isAdmin || activeSubs.some((s) => hasFullGeminiSubscription(s.planId))) {
      aiTier = 'gemini_max';
    } else if (activeSubs.some((s) => hasProAiSubscription(s.planId))) {
      aiTier = 'pro';
    }

    // Pick highest-tier active subscription as primary display
    const sortedActive = [...activeSubs].sort((a, b) => {
      const rank = (planId: string) =>
        hasFullGeminiSubscription(planId) ? 3 : hasProAiSubscription(planId) ? 2 : 1;
      const diff = rank(b.planId) - rank(a.planId);
      return diff !== 0 ? diff : Date.parse(b.endsAt) - Date.parse(a.endsAt);
    });
    const primary = sortedActive[0];

    const resp: MySubscriptionsResponse = {
      aiTier,
      subscriptions,
      ...(primary
        ? {
            primaryPlanId: primary.planId,
            primaryPlanName: primary.planName,
            primaryEndsAt: primary.endsAt,
            primaryCycle: primary.cycle,
          }
        : {}),
    };
    res.json(resp);
  });

  // 13. Pharmacy or Personal Subscription History & Active Entitlement
  app.get('/api/subscriptions/:pharmacyId/history', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const token = extractBearerToken(req) || '';
    const pharmacyId = String(req.params.pharmacyId || '');
    if (!isValidSafeId(pharmacyId)) {
      res.status(400).json({ error: 'Identifiant d’officine invalide.' });
      return;
    }
    const isPersonalSub = pharmacyId === `user-${user.uid}`;
    const pharmacyDoc = isPersonalSub
      ? null
      : await fetchDoc('pharmacies', pharmacyId, token).catch(() => null);
    const sub = store.getSubscription(pharmacyId) || null;
    if (
      !user.isAdmin &&
      !isPersonalSub &&
      String(pharmacyDoc?.ownerId || sub?.ownerUid || '') !== user.uid
    ) {
      res.status(403).json({ error: 'Accès non autorisé à la facturation de cette officine.' });
      return;
    }
    const resp: SubscriptionHistoryResponse = {
      activeSubscription: sub,
      payments: store.listSubscriptionPayments(pharmacyId),
    };
    res.json(resp);
  });

  // 13b. Admin Live Subscriptions & Payments Feed (Admin only)
  app.get('/api/admin/subscriptions', authMiddleware, requireAdmin, (_req, res) => {
    const nowMs = Date.now();
    const subscriptions = store.listAllSubscriptions();
    const payments = store.listAllSubscriptionPayments();
    const activeCount = subscriptions.filter(
      (s) => s.status === 'active' && Date.parse(s.endsAt) > nowMs
    ).length;
    const confirmedPayments = payments.filter((p) => p.status === 'confirmed');
    const totalConfirmedRevenueXof = confirmedPayments.reduce(
      (sum, p) => sum + (Number.isFinite(p.amountXof) ? p.amountXof : 0),
      0
    );
    const resp: AdminSubscriptionsResponse = {
      subscriptions,
      payments,
      activeCount,
      confirmedPaymentsCount: confirmedPayments.length,
      totalConfirmedRevenueXof,
    };
    res.json(resp);
  });

  // 13c. Admin Manual Subscription Activation after Screenshot Verification (Admin only)
  app.post(
    '/api/admin/subscriptions/activate-manual',
    authMiddleware,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      const adminUser = req.authUser!;
      const body = (req.body || {}) as Record<string, unknown>;
      const pharmacyId = String(body.pharmacyId || '');
      const pharmacyName = String(body.pharmacyName || pharmacyId).slice(0, 120);
      const ownerUid = String(body.ownerUid || '');
      const planId = String(body.planId || '').slice(0, 48);
      const planName = String(body.planName || planId).slice(0, 80);
      const cycle: BillingCycle = body.billingCycle === 'annual' ? 'annual' : 'monthly';
      const periodDays = Math.min(400, Math.max(1, Math.round(Number(body.periodDays) || (cycle === 'annual' ? 365 : 30))));
      const amountXof = Math.max(0, Math.round(Number(body.amountXof) || 0));
      const currency = typeof body.currency === 'string' && body.currency.length <= 6 ? body.currency : 'XOF';
      const requestId = String(body.requestId || `manual-${Date.now()}`).slice(0, 80);
      const reference = String(body.reference || requestId).slice(0, 60);
      const paymentMethodLabel = String(body.paymentMethodLabel || 'Mobile Money').slice(0, 80);
      const senderPhone = String(body.senderPhone || '').slice(0, 40);

      if (!isValidSafeId(pharmacyId) || !isValidSafeId(ownerUid) || !isValidSafeId(planId)) {
        res.status(400).json({ error: 'Paramètres d’activation invalides.' });
        return;
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const existing = store.getSubscription(pharmacyId);
      const baseMs =
        existing && existing.status === 'active' && Date.parse(existing.endsAt) > now.getTime()
          ? Date.parse(existing.endsAt)
          : now.getTime();
      const endsAtIso = new Date(baseMs + periodDays * 24 * 60 * 60 * 1000).toISOString();
      const txId = `subman_${crypto.createHash('sha256').update(requestId).digest('hex').slice(0, 18)}`;
      const receiptNumber = `REC-SUB-${reference.slice(-8).toUpperCase()}`;

      const subRecord: SubscriptionRecord = {
        pharmacyId,
        pharmacyName,
        ownerUid,
        planId,
        planName,
        cycle,
        periodDays,
        amountXof,
        currency,
        status: 'active',
        startedAt: existing?.startedAt || nowIso,
        endsAt: endsAtIso,
        lastTxId: txId,
        receiptNumber,
        mode: 'live',
        updatedAt: nowIso,
      };
      store.saveSubscription(subRecord);

      const paymentRecord: PaymentRecord = {
        txId,
        idempotencyKey: `manual-req:${requestId}`,
        orderId: requestId,
        orderRef: reference,
        patientUid: ownerUid,
        pharmacyId,
        pharmacyOwnerId: ownerUid,
        provider: 'mtn_momo',
        paymentFlow: 'manual_transfer',
        countryCode: 'BJ',
        amountXof,
        nokaCommissionXof: 0,
        currency,
        customerPhoneMasked: senderPhone ? `${senderPhone.slice(0, 4)}••••${senderPhone.slice(-2)}` : '••••',
        manualTransferRef: reference,
        status: 'confirmed',
        mode: 'live',
        receiptNumber,
        receipt: {
          receiptNumber,
          txId,
          orderId: requestId,
          orderRef: reference,
          provider: 'mtn_momo',
          paymentFlow: 'manual_transfer',
          amountXof,
          nokaCommissionXof: 0,
          currency,
          mode: 'live',
          confirmedAt: nowIso,
          providerReference: paymentMethodLabel,
        },
        createdAt: nowIso,
        updatedAt: nowIso,
        confirmedAt: nowIso,
        confirmationHistory: [
          {
            status: 'confirmed',
            at: nowIso,
            source: 'manual_confirm',
            note: `Capture validée manuellement par l’admin (${paymentMethodLabel}).`,
            actorUid: adminUser.uid,
          },
        ],
        kind: 'subscription',
        subscriptionPlanId: planId,
        subscriptionCycle: cycle,
        subscriptionPeriodDays: periodDays,
      };
      store.savePayment(paymentRecord);

      store.recordAdminAlert({
        id: `alt-${crypto.randomBytes(6).toString('hex')}`,
        eventKey: `subscription_paid:${requestId}`,
        type: 'subscription_paid',
        title: `Abonnement ${planName} activé`,
        body: `${pharmacyName} activé jusqu’au ${endsAtIso.slice(0, 10)} (${amountXof.toLocaleString('fr-FR')} ${currency}).`,
        actorUid: adminUser.uid,
        pharmacyId,
        planId,
        amountXof,
        createdAt: nowIso,
      });

      res.json({ ok: true, subscription: subRecord, payment: paymentRecord, endsAt: endsAtIso, txId, receiptNumber });
    }
  );

  // 14. Authenticated Admin Event Notification Trigger
  app.post(
    '/api/events/notify-admin',
    authMiddleware,
    applyLimiter(apiLimiter, 'admin_evt'),
    (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const { type, eventKey, pharmacyId, pharmacyName, planId, daysRemaining, amountXof, summary } =
        (req.body || {}) as Record<string, unknown>;
      const allowedTypes: AdminAlertType[] = [
        'signup',
        'pharmacy_created',
        'subscription_expiring',
        'order_created',
        'prescription_created',
        'subscription_proof_submitted',
      ];
      if (typeof type !== 'string' || !allowedTypes.includes(type as AdminAlertType)) {
        res.status(400).json({ error: 'Type d’événement non autorisé.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const safeKey =
        typeof eventKey === 'string' && eventKey.trim().length >= 3
          ? eventKey.trim().slice(0, 120)
          : `${type}:${user.uid}:${String(pharmacyId || '')}:${Date.now()}`;

      const safeName = String(pharmacyName || pharmacyId || 'Officine').slice(0, 100);
      const safeSummary = typeof summary === 'string' ? summary.trim().slice(0, 180) : '';
      const safeAmount = Number.isFinite(Number(amountXof)) ? Math.max(0, Math.round(Number(amountXof))) : undefined;

      let title = 'Activité NokaPharma';
      let body = `Événement déclenché par ${user.email || user.uid}.`;
      if (type === 'signup') {
        title = 'Nouvelle inscription sur NokaPharma';
        body = `${user.name || user.email || 'Nouvel utilisateur'} (${user.email || 'email vérifié'}) vient de créer un compte.`;
      } else if (type === 'pharmacy_created') {
        title = 'Nouvelle officine enregistrée';
        body = `${safeName} a été publiée par ${user.name || user.email || user.uid}.`;
      } else if (type === 'subscription_expiring') {
        const days = Number(daysRemaining);
        title = Number.isFinite(days) && days <= 0 ? 'Abonnement officine expiré' : `Fin d’abonnement proche (${Math.max(0, Math.round(days || 0))}j)`;
        body = `L’abonnement de ${safeName} (${String(planId || 'pro')}) ${Number.isFinite(days) && days <= 0 ? 'est arrivé à échéance.' : `expire dans ${Math.max(0, Math.round(days || 0))} jour(s).`}`;
      } else if (type === 'order_created') {
        title = `Nouvelle commande · ${safeName}`;
        body = safeSummary || `${user.name || user.email || 'Client'} a passé une commande chez ${safeName}.`;
      } else if (type === 'prescription_created') {
        title = `Nouvelle ordonnance · ${safeName}`;
        body = safeSummary || `${user.name || user.email || 'Client'} a transmis une ordonnance à ${safeName}.`;
      } else if (type === 'subscription_proof_submitted') {
        title = `Capture paiement abonnement reçue`;
        body = safeSummary || `${user.name || user.email || safeName} a envoyé une capture d’écran pour validation (${String(planId || 'plan')}).`;
      }

      const alert: AdminAlertEvent = {
        id: `alt-${crypto.randomBytes(6).toString('hex')}`,
        eventKey: safeKey,
        type: type as AdminAlertType,
        title,
        body,
        actorUid: user.uid,
        ...(user.email ? { actorEmail: user.email } : {}),
        ...(typeof pharmacyId === 'string' && isValidSafeId(pharmacyId) ? { pharmacyId } : {}),
        ...(typeof planId === 'string' && planId.length <= 48 ? { planId } : {}),
        ...(safeAmount !== undefined ? { amountXof: safeAmount } : {}),
        createdAt: nowIso,
      };
      const recorded = store.recordAdminAlert(alert);
      res.status(recorded ? 201 : 200).json({ recorded, alert });
    }
  );

  // 15. Admin Real-Time Alerts Feed (Admin only)
  app.get('/api/admin/alerts', authMiddleware, requireAdmin, (_req, res) => {
    const resp: AdminAlertsResponse = {
      alerts: store.listAdminAlerts(80),
    };
    res.json(resp);
  });

  // 16. Register browser push notification preference/status
  app.post('/api/push/register', authMiddleware, applyLimiter(apiLimiter, 'push_reg'), (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const { permission = 'default' } = (req.body || {}) as Record<string, unknown>;
    const validPerm = permission === 'granted' || permission === 'denied' ? permission : 'default';
    const reg = {
      uid: user.uid,
      role: user.role,
      isAdmin: user.isAdmin,
      permission: validPerm as 'granted' | 'denied' | 'default',
      userAgent: String(req.headers['user-agent'] || '').slice(0, 180),
      updatedAt: new Date().toISOString(),
    };
    store.savePushDevice(reg);
    res.json({ ok: true, registration: reg });
  });

  // 17. Manual Mobile Money transfer reference submission (customer)
  app.post(
    '/api/payments/:txId/mark-manual-submitted',
    authMiddleware,
    applyLimiter(paymentLimiter, 'pay_manual_sub'),
    (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const txId = String(req.params.txId || '');
      if (!isValidSafeId(txId)) {
        res.status(400).json({ error: 'Identifiant transaction invalide.' });
        return;
      }
      const payment = store.getPayment(txId);
      if (!payment) {
        res.status(404).json({ error: 'Transaction introuvable.' });
        return;
      }
      if (payment.patientUid !== user.uid && !user.isAdmin) {
        res.status(403).json({ error: 'Accès non autorisé à cette transaction.' });
        return;
      }
      if (payment.paymentFlow !== 'manual_transfer') {
        res.status(400).json({ error: 'Cette transaction n’est pas un transfert manuel.' });
        return;
      }
      const transferRef = String(req.body?.transferRef || '').trim().slice(0, 80);
      if (transferRef.length < 3) {
        res.status(400).json({ error: 'Veuillez indiquer la référence du transfert (3 caractères min.).' });
        return;
      }
      const nowIso = new Date().toISOString();
      payment.manualTransferRef = transferRef;
      payment.providerReference = transferRef;
      payment.status = 'pending_confirmation';
      payment.updatedAt = nowIso;
      payment.confirmationHistory.push({
        status: 'pending_confirmation',
        at: nowIso,
        source: 'manual_submit',
        note: `Référence de transfert soumise par le client : ${transferRef}`,
        actorUid: user.uid,
      });
      store.savePayment(payment);
      const resp: PaymentManualSubmitResponse = {
        payment,
        message: 'Référence transmise à la pharmacie pour vérification manuelle.',
      };
      res.json(resp);
    }
  );

  // 18. Explicit manual confirmation by pharmacy owner or admin (manual transfer or COD)
  app.post(
    '/api/payments/:txId/confirm-manual',
    authMiddleware,
    applyLimiter(paymentLimiter, 'pay_manual_cnf'),
    (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const txId = String(req.params.txId || '');
      if (!isValidSafeId(txId)) {
        res.status(400).json({ error: 'Identifiant transaction invalide.' });
        return;
      }
      const payment = store.getPayment(txId);
      if (!payment) {
        res.status(404).json({ error: 'Transaction introuvable.' });
        return;
      }
      if (payment.pharmacyOwnerId !== user.uid && !user.isAdmin) {
        res.status(403).json({
          error: 'Seule la pharmacie vendeuse ou l’administrateur peut confirmer ce paiement.',
        });
        return;
      }
      if (
        payment.paymentFlow !== 'manual_transfer' &&
        payment.paymentFlow !== 'cash_on_delivery'
      ) {
        res.status(400).json({
          error: 'Utilisez la vérification API/webhook pour un paiement automatique.',
        });
        return;
      }
      if (payment.status === 'confirmed' && payment.receipt) {
        const resp: PaymentManualConfirmResponse = {
          payment,
          alreadyConfirmed: true,
          message: 'Ce paiement est déjà confirmé.',
        };
        res.json(resp);
        return;
      }

      const nowIso = new Date().toISOString();
      const note =
        typeof req.body?.note === 'string' && req.body.note.trim().length > 0
          ? req.body.note.trim().slice(0, 200)
          : payment.paymentFlow === 'cash_on_delivery'
          ? 'Paiement à la livraison encaissé et confirmé.'
          : 'Transfert Mobile Money manuel vérifié et confirmé.';
      const prefix = payment.paymentFlow === 'cash_on_delivery' ? 'COD' : 'MAN';
      const receiptNumber = `REC-${prefix}-${payment.orderRef}-${crypto
        .randomBytes(2)
        .toString('hex')
        .toUpperCase()}`;

      payment.status = 'confirmed';
      payment.confirmedAt = nowIso;
      payment.updatedAt = nowIso;
      payment.receiptNumber = receiptNumber;
      payment.nokaCommissionXof = 0;
      payment.receipt = {
        receiptNumber,
        txId: payment.txId,
        orderId: payment.orderId,
        orderRef: payment.orderRef,
        provider: payment.provider,
        paymentFlow: payment.paymentFlow,
        amountXof: payment.amountXof,
        subtotalXof: payment.subtotalXof,
        taxTotalXof: payment.taxTotalXof,
        deliveryFeeXof: payment.deliveryFeeXof,
        nokaCommissionXof: 0,
        currency: payment.currency,
        mode: 'live',
        confirmedAt: nowIso,
        providerReference: payment.manualTransferRef || payment.providerReference,
      };
      payment.confirmationHistory.push({
        status: 'confirmed',
        at: nowIso,
        source: 'manual_confirm',
        note,
        actorUid: user.uid,
      });
      store.savePayment(payment);

      const resp: PaymentManualConfirmResponse = {
        payment,
        message: `Paiement confirmé manuellement (reçu ${receiptNumber}).`,
      };
      res.json(resp);
    }
  );

  // 19. Multi-Country Configs (Public Read, Admin Write)
  app.get('/api/countries', (_req, res) => {
    const countries = mergeCountryConfigs(
      DEFAULT_COUNTRIES_CONFIG,
      store.listCountryConfigs()
    );
    res.json({ countries });
  });

  app.put('/api/admin/countries/:code', authMiddleware, requireAdmin, (req: AuthenticatedRequest, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) {
      res.status(400).json({ error: 'Code pays ISO-2 invalide (ex. BJ, CI, SN).' });
      return;
    }
    const body = (req.body || {}) as Partial<CountryConfig>;
    const existing = resolveCountryConfig(
      code,
      mergeCountryConfigs(DEFAULT_COUNTRIES_CONFIG, store.listCountryConfigs())
    );
    const updated: CountryConfig = {
      ...existing,
      ...body,
      code,
      providers: Array.isArray(body.providers)
        ? body.providers.filter((p): p is MobileMoneyProvider => isValidProviderId(p))
        : existing.providers,
      apiProviders: Array.isArray(body.apiProviders)
        ? body.apiProviders.filter((p): p is MobileMoneyProvider => isValidProviderId(p))
        : existing.apiProviders,
      manualProviders: Array.isArray(body.manualProviders)
        ? body.manualProviders.filter((p): p is MobileMoneyProvider => isValidProviderId(p))
        : existing.manualProviders,
      taxRule: body.taxRule
        ? {
            ...existing.taxRule,
            ...body.taxRule,
            standardVatPercent: Math.max(0, Math.min(40, Number(body.taxRule.standardVatPercent) || 0)),
            reducedVatPercent: Math.max(0, Math.min(40, Number(body.taxRule.reducedVatPercent) || 0)),
            additionalTaxPercent: Math.max(0, Math.min(25, Number(body.taxRule.additionalTaxPercent) || 0)),
            updatedAtIso: new Date().toISOString(),
          }
        : existing.taxRule,
    };
    store.saveCountryConfig(updated);
    res.json({ country: updated });
  });

  // 20. Pharmacy Tax Config & Immutable History (Owner / Admin only)
  app.get('/api/pharmacy/:pharmacyId/tax-config', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const pharmacyId = String(req.params.pharmacyId || '');
    if (!isValidSafeId(pharmacyId)) {
      res.status(400).json({ error: 'Identifiant officine invalide.' });
      return;
    }
    const phDoc = await fetchDoc('pharmacies', pharmacyId, user.idToken).catch(() => null);
    if (!user.isAdmin && phDoc && String(phDoc.ownerId || '') !== user.uid) {
      res.status(403).json({ error: 'Accès non autorisé à la fiscalité de cette officine.' });
      return;
    }
    const taxConfig = store.getPharmacyTaxConfig(pharmacyId) || null;
    res.json({ taxConfig });
  });

  app.put('/api/pharmacy/:pharmacyId/tax-config', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const pharmacyId = String(req.params.pharmacyId || '');
    if (!isValidSafeId(pharmacyId)) {
      res.status(400).json({ error: 'Identifiant officine invalide.' });
      return;
    }
    const phDoc = await fetchDoc('pharmacies', pharmacyId, user.idToken).catch(() => null);
    if (!user.isAdmin && phDoc && String(phDoc.ownerId || '') !== user.uid) {
      res.status(403).json({ error: 'Seule l’officine ou l’administrateur peut modifier ces taxes.' });
      return;
    }
    const body = (req.body || {}) as Partial<PharmacyTaxConfig>;
    const nowIso = new Date().toISOString();
    const countryCode = String(body.countryCode || phDoc?.countryCode || 'SN').slice(0, 2).toUpperCase();
    const nextCfg: PharmacyTaxConfig = {
      pharmacyId,
      ownerId: String(phDoc?.ownerId || user.uid),
      countryCode,
      useCountryDefaults: Boolean(body.useCountryDefaults),
      taxEnabled: Boolean(body.taxEnabled),
      ...(body.taxRegistrationNumber
        ? { taxRegistrationNumber: String(body.taxRegistrationNumber).trim().slice(0, 60) }
        : {}),
      standardVatPercent: Math.max(0, Math.min(40, Number(body.standardVatPercent) || 0)),
      reducedVatPercent: Math.max(0, Math.min(40, Number(body.reducedVatPercent) || 0)),
      additionalTaxLabel: String(body.additionalTaxLabel || '').trim().slice(0, 60),
      additionalTaxPercent: Math.max(0, Math.min(25, Number(body.additionalTaxPercent) || 0)),
      applyTaxToDelivery: Boolean(body.applyTaxToDelivery),
      exemptCategories: Array.isArray(body.exemptCategories)
        ? body.exemptCategories.filter((c): c is MedicationCategoryName =>
            (ALLOWED_MEDICATION_CATEGORIES as readonly string[]).includes(String(c))
          )
        : [],
      ...(body.note ? { note: String(body.note).trim().slice(0, 240) } : {}),
      updatedAtIso: nowIso,
    };
    store.savePharmacyTaxConfig(nextCfg);
    const historyEntry: TaxHistoryEntry = {
      id: `tax-${crypto.randomBytes(5).toString('hex')}`,
      pharmacyId,
      pharmacyOwnerId: nextCfg.ownerId,
      actorName: user.name || user.email || user.uid,
      countryCode,
      action: nextCfg.useCountryDefaults ? 'reset_to_country' : 'updated',
      summary: nextCfg.useCountryDefaults
        ? `Aligné sur les règles fiscales pays (${countryCode}).`
        : `TVA ${nextCfg.standardVatPercent} %${nextCfg.additionalTaxPercent > 0 ? ` + ${nextCfg.additionalTaxLabel || 'Taxe supp.'} ${nextCfg.additionalTaxPercent} %` : ''}${nextCfg.applyTaxToDelivery ? ' (livraison taxée)' : ''}.`,
      standardVatPercent: nextCfg.standardVatPercent,
      additionalTaxPercent: nextCfg.additionalTaxPercent,
      applyTaxToDelivery: nextCfg.applyTaxToDelivery,
      createdAtIso: nowIso,
    };
    store.appendTaxHistory(historyEntry);
    res.json({ taxConfig: nextCfg, historyEntry });
  });

  app.get('/api/pharmacy/:pharmacyId/tax-history', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const pharmacyId = String(req.params.pharmacyId || '');
    if (!isValidSafeId(pharmacyId)) {
      res.status(400).json({ error: 'Identifiant officine invalide.' });
      return;
    }
    const phDoc = await fetchDoc('pharmacies', pharmacyId, user.idToken).catch(() => null);
    if (!user.isAdmin && phDoc && String(phDoc.ownerId || '') !== user.uid) {
      res.status(403).json({ error: 'Accès non autorisé.' });
      return;
    }
    res.json({ history: store.listTaxHistory(pharmacyId, 120) });
  });

  // 21. Pharmacy Non-Secret Merchant Payment Config (Owner / Admin only)
  // NEVER accepts or returns private API secrets or webhook secrets.
  app.get('/api/pharmacy/:pharmacyId/payment-config', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const pharmacyId = String(req.params.pharmacyId || '');
    if (!isValidSafeId(pharmacyId)) {
      res.status(400).json({ error: 'Identifiant officine invalide.' });
      return;
    }
    const phDoc = await fetchDoc('pharmacies', pharmacyId, user.idToken).catch(() => null);
    if (!user.isAdmin && phDoc && String(phDoc.ownerId || '') !== user.uid) {
      res.status(403).json({ error: 'Accès non autorisé.' });
      return;
    }
    res.json({ paymentConfig: store.getPharmacyPaymentConfig(pharmacyId) || null });
  });

  app.put('/api/pharmacy/:pharmacyId/payment-config', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const pharmacyId = String(req.params.pharmacyId || '');
    if (!isValidSafeId(pharmacyId)) {
      res.status(400).json({ error: 'Identifiant officine invalide.' });
      return;
    }
    const phDoc = await fetchDoc('pharmacies', pharmacyId, user.idToken).catch(() => null);
    if (!user.isAdmin && phDoc && String(phDoc.ownerId || '') !== user.uid) {
      res.status(403).json({ error: 'Seule l’officine ou l’administrateur peut modifier ses moyens de paiement.' });
      return;
    }
    const body = (req.body || {}) as Partial<PharmacyMerchantConfigSummary>;
    const countryCode = String(body.countryCode || phDoc?.countryCode || 'SN').slice(0, 2).toUpperCase();
    const currency = ALLOWED_CURRENCIES.includes(String(body.currency || '').toUpperCase())
      ? String(body.currency).toUpperCase()
      : 'XOF';
    const existing = store.getPharmacyPaymentConfig(pharmacyId);
    const saved: PharmacyMerchantConfigSummary = {
      pharmacyId,
      countryCode,
      currency,
      enabledProviders: Array.isArray(body.enabledProviders)
        ? body.enabledProviders.filter((p): p is MobileMoneyProvider => isValidProviderId(p))
        : [],
      ...(body.kkiapayMerchantId ? { kkiapayMerchantId: String(body.kkiapayMerchantId).trim().slice(0, 80) } : {}),
      ...(body.kkiapaySubaccountId ? { kkiapaySubaccountId: String(body.kkiapaySubaccountId).trim().slice(0, 80) } : {}),
      ...(body.fedapayMerchantId ? { fedapayMerchantId: String(body.fedapayMerchantId).trim().slice(0, 80) } : {}),
      ...(body.fedapaySubaccountId ? { fedapaySubaccountId: String(body.fedapaySubaccountId).trim().slice(0, 80) } : {}),
      manualNumbers: body.manualNumbers && typeof body.manualNumbers === 'object' ? body.manualNumbers : {},
      customMethods: Array.isArray(body.customMethods)
        ? body.customMethods
            .filter(
              (m) =>
                m &&
                typeof m.label === 'string' &&
                m.label.trim().length >= 2 &&
                typeof m.accountValue === 'string' &&
                m.accountValue.trim().length >= 4
            )
            .slice(0, 20)
            .map((m) => ({
              id: String(m.id || `pm-${Date.now().toString(36)}`).slice(0, 64),
              label: m.label.trim().slice(0, 60),
              category:
                m.category === 'bank' || m.category === 'other' ? m.category : 'mobile_money',
              backingProvider: isValidProviderId(m.backingProvider)
                ? m.backingProvider
                : 'mtn_momo',
              accountValue: m.accountValue.trim().slice(0, 80),
              accountName: String(m.accountName || '').trim().slice(0, 80),
              ...(m.instructions ? { instructions: String(m.instructions).trim().slice(0, 180) } : {}),
              enabled: Boolean(m.enabled),
            }))
        : [],
      cashOnDeliveryEnabled: body.cashOnDeliveryEnabled !== false,
      manualTransferAllowed: body.manualTransferAllowed !== false,
      cardEnabled: Boolean(body.cardEnabled),
      merchantVerificationStatus: existing?.merchantVerificationStatus || 'pending',
      updatedAt: new Date().toISOString(),
    };
    store.savePharmacyPaymentConfig(saved);
    res.json({ paymentConfig: saved });
  });

  // Secured DblackS.AI automation webhook (POST /api/dblacks)
  registerDblackSRoutes(app, store);

  // Secured Kairo data-only sync connector (GET/POST /api/kairo/data)
  registerKairoRoutes(app, store);

  return { app, store };
}
