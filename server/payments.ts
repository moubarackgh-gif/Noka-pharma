import crypto from 'crypto';
import type {
  HealthProviderItem,
  MobileMoneyProviderId,
  PaymentFlowType,
  PaymentPublicConfigResponse,
} from '../src/shared/apiContracts.ts';

export interface ProviderConfig {
  id: MobileMoneyProviderId;
  countries: string[];
  envKey: string;
  webhookEnvKey: string;
  label: string;
  integrationMode: PaymentFlowType;
  envFlagKey?: string;
}

export const PAYMENT_PROVIDERS: readonly ProviderConfig[] = [
  {
    id: 'fedapay',
    countries: ['BJ', 'CI', 'SN', 'CM'],
    envKey: 'FEDAPAY_SECRET_KEY',
    webhookEnvKey: 'FEDAPAY_WEBHOOK_SECRET',
    envFlagKey: 'FEDAPAY_ENV',
    label: 'FedaPay',
    integrationMode: 'api_gateway',
  },
  {
    id: 'kkiapay',
    countries: ['BJ', 'CI', 'SN'],
    envKey: 'KKIAPAY_PRIVATE_KEY',
    webhookEnvKey: 'KKIAPAY_WEBHOOK_SECRET',
    envFlagKey: 'KKIAPAY_ENV',
    label: 'Kkiapay',
    integrationMode: 'api_gateway',
  },
  {
    id: 'mtn_momo',
    countries: ['BJ', 'CI', 'CM'],
    envKey: 'MTN_MOMO_SUBSCRIPTION_KEY',
    webhookEnvKey: 'MTN_MOMO_WEBHOOK_SECRET',
    envFlagKey: 'MTN_MOMO_ENV',
    label: 'MTN Mobile Money',
    integrationMode: 'api_gateway',
  },
  {
    id: 'moov_money',
    countries: ['BJ', 'CI'],
    envKey: 'MOOV_MONEY_API_KEY',
    webhookEnvKey: 'MOOV_MONEY_WEBHOOK_SECRET',
    envFlagKey: 'MOOV_MONEY_ENV',
    label: 'Moov Money',
    integrationMode: 'api_gateway',
  },
  {
    id: 'orange_money',
    countries: ['SN', 'CI', 'CM', 'CD'],
    envKey: 'ORANGE_MONEY_CLIENT_SECRET',
    webhookEnvKey: 'ORANGE_MONEY_WEBHOOK_SECRET',
    envFlagKey: 'ORANGE_MONEY_ENV',
    label: 'Orange Money',
    integrationMode: 'api_gateway',
  },
  {
    id: 'wave',
    countries: ['SN', 'CI'],
    envKey: 'WAVE_API_KEY',
    webhookEnvKey: 'WAVE_WEBHOOK_SECRET',
    envFlagKey: 'WAVE_ENV',
    label: 'Wave',
    integrationMode: 'api_gateway',
  },
  {
    id: 'mpesa',
    countries: ['KE', 'CD'],
    envKey: 'MPESA_CONSUMER_SECRET',
    webhookEnvKey: 'MPESA_WEBHOOK_SECRET',
    envFlagKey: 'MPESA_ENV',
    label: 'M-Pesa',
    integrationMode: 'api_gateway',
  },
  {
    id: 'airtel_money',
    countries: ['KE', 'CD'],
    envKey: 'AIRTEL_MONEY_CLIENT_SECRET',
    webhookEnvKey: 'AIRTEL_MONEY_WEBHOOK_SECRET',
    envFlagKey: 'AIRTEL_MONEY_ENV',
    label: 'Airtel Money',
    integrationMode: 'api_gateway',
  },
  {
    id: 'card',
    countries: ['SN', 'CI', 'CM', 'BJ', 'KE', 'CD'],
    envKey: 'CARD_GATEWAY_SECRET_KEY',
    webhookEnvKey: 'CARD_GATEWAY_WEBHOOK_SECRET',
    envFlagKey: 'CARD_GATEWAY_ENV',
    label: 'Carte bancaire',
    integrationMode: 'api_gateway',
  },
  {
    id: 'cash_on_delivery',
    countries: ['SN', 'CI', 'CM', 'BJ', 'KE', 'CD'],
    envKey: '',
    webhookEnvKey: '',
    label: 'Paiement à la livraison',
    integrationMode: 'cash_on_delivery',
  },
] as const;

export function isProviderApiConfigured(providerId: MobileMoneyProviderId): boolean {
  const p = PAYMENT_PROVIDERS.find((x) => x.id === providerId);
  if (!p || p.integrationMode === 'cash_on_delivery') return false;
  if (p.envKey && Boolean(process.env[p.envKey]?.trim())) return true;
  if (p.id === 'kkiapay' && Boolean(process.env.KKIAPAY_PUBLIC_KEY?.trim())) return true;
  return false;
}

/**
 * Exposes ONLY non-secret public checkout configuration to the frontend widget.
 * NEVER include private keys, secret keys, or webhook secrets here.
 */
export function getPublicPaymentConfig(
  sandboxConfirmationEnabled?: boolean
): PaymentPublicConfigResponse {
  const kkiapayPublicKey = process.env.KKIAPAY_PUBLIC_KEY?.trim() || '';
  const kkiapayEnv = (process.env.KKIAPAY_ENV || 'live').trim().toLowerCase();
  const fedapayEnv = (process.env.FEDAPAY_ENV || 'sandbox').trim().toLowerCase();

  const providers: NonNullable<PaymentPublicConfigResponse['providers']> = {};
  for (const p of PAYMENT_PROVIDERS) {
    const enabled =
      p.id === 'cash_on_delivery' ? true : isProviderApiConfigured(p.id);
    const defaultEnv = p.id === 'kkiapay' ? 'live' : 'sandbox';
    const envVal = p.envFlagKey
      ? (process.env[p.envFlagKey] || defaultEnv).trim().toLowerCase()
      : defaultEnv;
    providers[p.id] = {
      enabled,
      sandbox: p.integrationMode === 'api_gateway' ? envVal !== 'live' : false,
      integrationMode: p.integrationMode,
    };
  }

  return {
    kkiapay: {
      enabled: Boolean(kkiapayPublicKey),
      ...(kkiapayPublicKey ? { publicKey: kkiapayPublicKey } : {}),
      sandbox: kkiapayEnv !== 'live',
    },
    fedapay: {
      enabled: Boolean(process.env.FEDAPAY_SECRET_KEY?.trim()),
      sandbox: fedapayEnv !== 'live',
    },
    providers,
    ...(sandboxConfirmationEnabled !== undefined ? { sandboxConfirmationEnabled } : {}),
  };
}

export function getProviderHealthList(): HealthProviderItem[] {
  return PAYMENT_PROVIDERS.map((p) => {
    if (p.integrationMode === 'cash_on_delivery') {
      return {
        id: p.id,
        label: p.label,
        countries: [...p.countries],
        configured: true,
        webhookSecretConfigured: false,
        integrationMode: 'cash_on_delivery',
        integrationStatus: 'manual_or_offline',
      };
    }
    const configured = isProviderApiConfigured(p.id);
    const webhookSecretConfigured = Boolean(
      (p.webhookEnvKey && process.env[p.webhookEnvKey]?.trim()) ||
        process.env.PAYMENT_WEBHOOK_SECRET?.trim()
    );
    return {
      id: p.id,
      label: p.label,
      countries: [...p.countries],
      configured,
      webhookSecretConfigured,
      integrationMode: p.integrationMode,
      integrationStatus: configured ? 'configured' : 'missing_credentials',
    };
  });
}

export function getProviderHealthMap(): Record<MobileMoneyProviderId, boolean> {
  const map: Record<MobileMoneyProviderId, boolean> = {
    fedapay: false,
    kkiapay: false,
    mtn_momo: false,
    moov_money: false,
    orange_money: false,
    wave: false,
    mpesa: false,
    airtel_money: false,
    card: false,
    cash_on_delivery: true,
  };
  for (const item of getProviderHealthList()) {
    map[item.id] = item.configured;
  }
  return map;
}

export function safeCompareHex(a: string, b: string): boolean {
  try {
    const bufA = Buffer.from(a, 'hex');
    const bufB = Buffer.from(b, 'hex');
    if (bufA.length === 0 || bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

export function safeCompareText(a: string, b: string): boolean {
  try {
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length === 0 || bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

export function computeWebhookSignature(rawBody: Buffer, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

export function verifyWebhookSignature(
  rawBody: Buffer,
  secret: string,
  signatureHeader: string
): boolean {
  if (!secret || !signatureHeader) return false;
  const cleaned = signatureHeader.trim();

  // Support FedaPay-style "t=...,s=..." HMAC-SHA256 ("<timestamp>.<rawBody>")
  if (cleaned.includes('s=')) {
    const parts = Object.fromEntries(
      cleaned.split(',').map((kv) => {
        const [k, ...v] = kv.trim().split('=');
        return [k, v.join('=')];
      })
    );
    if (!parts.t || !parts.s) return false;
    const fedaPayload = Buffer.concat([Buffer.from(`${parts.t}.`), rawBody]);
    const expected = crypto.createHmac('sha256', secret).update(fedaPayload).digest('hex');
    return safeCompareHex(parts.s, expected);
  }

  // Support direct HMAC-SHA256 hex digest (X-NokaPharma-Signature)
  const expected = computeWebhookSignature(rawBody, secret);
  if (safeCompareHex(cleaned, expected)) {
    return true;
  }

  // Support Kkiapay / operator shared webhook secret header
  return safeCompareText(cleaned, secret);
}

export interface ProviderInitResult {
  mode: 'live' | 'sandbox';
  paymentFlow: PaymentFlowType;
  status: 'awaiting_provider' | 'pending_confirmation';
  providerReference?: string;
  checkoutUrl?: string;
  message: string;
  instructions: string;
}

/**
 * Verifies a Kkiapay transaction server-side via the official Kkiapay status API.
 */
export async function verifyKkiapayTransactionStatus(params: {
  transactionId: string;
  expectedAmountXof: number;
}): Promise<{
  verified: boolean;
  sandbox: boolean;
  statusText: string;
  amount?: number;
  message: string;
}> {
  const kkiapayEnv = (process.env.KKIAPAY_ENV || 'live').trim().toLowerCase();
  const sandbox = kkiapayEnv !== 'live';
  const publicKey = process.env.KKIAPAY_PUBLIC_KEY?.trim() || '';
  const privateKey = process.env.KKIAPAY_PRIVATE_KEY?.trim() || '';
  const secretKey = process.env.KKIAPAY_SECRET?.trim() || '';
  const apiKey = publicKey || privateKey;

  if (!apiKey) {
    return {
      verified: false,
      sandbox,
      statusText: 'MISSING_KEY',
      message: 'Clé Kkiapay non configurée côté serveur.',
    };
  }

  const endpoint = sandbox
    ? 'https://api-sandbox.kkiapay.me/api/v1/transactions/status'
    : 'https://api.kkiapay.me/api/v1/transactions/status';

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'x-api-key': apiKey,
      ...(privateKey ? { 'x-private-key': privateKey } : {}),
      ...(secretKey ? { 'x-secret-key': secretKey } : {}),
    },
    body: JSON.stringify({ transactionId: params.transactionId }),
  });

  if (!res.ok) {
    return {
      verified: false,
      sandbox,
      statusText: `HTTP_${res.status}`,
      message:
        res.status === 401 || res.status === 403
          ? 'La vérification automatique Kkiapay nécessite une validation serveur complémentaire. En mode test, utilisez la confirmation sandbox ci-dessous.'
          : `Impossible de vérifier la transaction auprès de Kkiapay (HTTP ${res.status}).`,
    };
  }

  const data = (await res.json()) as {
    status?: string;
    amount?: number;
    state?: string;
  };
  const statusText = String(data.status || data.state || 'UNKNOWN').toUpperCase();
  const returnedAmount = typeof data.amount === 'number' ? data.amount : undefined;

  if (statusText !== 'SUCCESS') {
    return {
      verified: false,
      sandbox,
      statusText,
      amount: returnedAmount,
      message: `Statut Kkiapay retourné : ${statusText}.`,
    };
  }

  if (returnedAmount !== undefined && Math.round(returnedAmount) !== Math.round(params.expectedAmountXof)) {
    return {
      verified: false,
      sandbox,
      statusText: 'AMOUNT_MISMATCH',
      amount: returnedAmount,
      message: 'Incohérence de montant détectée sur la réponse Kkiapay.',
    };
  }

  return {
    verified: true,
    sandbox,
    statusText: 'SUCCESS',
    amount: returnedAmount,
    message: sandbox
      ? 'Transaction Kkiapay Sandbox vérifiée auprès de Kkiapay.'
      : 'Transaction Kkiapay vérifiée et confirmée.',
  };
}

/**
 * Initiates a real checkout session across supported providers.
 * - Handles Cash on Delivery (`cash_on_delivery`) and Manual Mobile Money transfers (`manual_transfer`) honestly.
 * - Calls real FedaPay / Kkiapay / official APIs when server credentials exist.
 * - Never fabricates a fake live API confirmation when credentials are missing.
 */
export async function initializeProviderCheckout(params: {
  provider: MobileMoneyProviderId;
  paymentFlow?: PaymentFlowType;
  manualReceiverPhone?: string;
  manualTransferRef?: string;
  orderId: string;
  orderRef: string;
  amountXof: number;
  currency: string;
  customerPhone: string;
  appBaseUrl: string;
  sandboxConfirmationEnabled?: boolean;
}): Promise<ProviderInitResult> {
  const cfg = PAYMENT_PROVIDERS.find((p) => p.id === params.provider);
  if (!cfg) {
    throw new Error('Prestataire de paiement non reconnu.');
  }

  // 1. Cash on delivery (offline payment to courier or counter)
  if (params.provider === 'cash_on_delivery' || params.paymentFlow === 'cash_on_delivery') {
    return {
      mode: 'live',
      paymentFlow: 'cash_on_delivery',
      status: 'pending_confirmation',
      message: 'Commande enregistrée avec paiement à la livraison (0 % commission NokaPharma).',
      instructions:
        'Réglez le montant exact en espèces ou par Mobile Money directement au livreur ou au comptoir de la pharmacie lors de la remise. La pharmacie confirmera la réception du paiement.',
    };
  }

  // 2. Manual Mobile Money reception (honest non-API flow)
  if (params.paymentFlow === 'manual_transfer') {
    const dest = params.manualReceiverPhone ? `au ${params.manualReceiverPhone}` : 'au numéro officiel de la pharmacie';
    return {
      mode: 'live',
      paymentFlow: 'manual_transfer',
      status: 'pending_confirmation',
      ...(params.manualTransferRef ? { providerReference: params.manualTransferRef.slice(0, 80) } : {}),
      message: `Transfert manuel ${cfg.label} enregistré — en attente de vérification par la pharmacie (aucune API automatique).`,
      instructions: `Envoyez ${Math.round(params.amountXof).toLocaleString('fr-FR')} ${params.currency} via ${cfg.label} ${dest}, puis indiquez votre référence de transfert. La commande sera validée dès confirmation manuelle de réception par la pharmacie.`,
    };
  }

  const apiKey = cfg.envKey ? process.env[cfg.envKey]?.trim() : '';
  const kkiapayPublicKey =
    params.provider === 'kkiapay' ? process.env.KKIAPAY_PUBLIC_KEY?.trim() : '';
  const allowSandboxConfirm = params.sandboxConfirmationEnabled !== false;

  if (!apiKey && !kkiapayPublicKey) {
    return {
      mode: 'sandbox',
      paymentFlow: 'api_gateway',
      status: 'awaiting_provider',
      message: allowSandboxConfirm
        ? `Session ${cfg.label} initialisée en mode test (aucune transaction réelle débitée).`
        : `Paiement API automatique ${cfg.label} non activé sur cet environnement.`,
      instructions: allowSandboxConfirm
        ? `Les clés API officielles ${cfg.label} ne sont pas encore renseignées sur le serveur. Aucun montant réel n’est débité : vous pouvez valider en mode test sandbox ci-dessous ou choisir un paiement manuel / à la livraison.`
        : `Par sécurité, la confirmation sandbox est désactivée en production. Choisissez le paiement manuel (si proposé par l’officine), le paiement à la livraison, ou activez les clés API ${cfg.label} côté serveur.`,
    };
  }

  // 3. Real FedaPay Transactions REST API v1
  if (params.provider === 'fedapay') {
    const fedaEnv = (process.env.FEDAPAY_ENV || 'sandbox').trim().toLowerCase();
    const fedaBase =
      fedaEnv === 'live'
        ? 'https://api.fedapay.com/v1'
        : 'https://sandbox-api.fedapay.com/v1';
    const callbackUrl = `${params.appBaseUrl}/?payment=callback&provider=fedapay&order=${encodeURIComponent(
      params.orderRef
    )}`;
    const digitsPhone = params.customerPhone.replace(/\D/g, '');

    const createRes = await fetch(`${fedaBase}/transactions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        description: `Commande NokaPharma ${params.orderRef}`,
        amount: Math.round(params.amountXof),
        currency: { iso: params.currency },
        callback_url: callbackUrl,
        custom_metadata: {
          orderId: params.orderId,
          orderRef: params.orderRef,
          nokaCommissionPercent: 0,
        },
        ...(digitsPhone
          ? {
              customer: {
                firstname: 'Client',
                lastname: 'NokaPharma',
                phone_number: { number: params.customerPhone },
              },
            }
          : {}),
      }),
    });

    if (!createRes.ok) {
      throw new Error(
        `FedaPay API error (${createRes.status}). Vérifiez la configuration FedaPay serveur.`
      );
    }

    const createdPayload = (await createRes.json()) as {
      'v1/transaction'?: { id?: number | string; reference?: string };
      id?: number | string;
      reference?: string;
    };
    const txObj = createdPayload['v1/transaction'] || createdPayload;
    const txNumericId = txObj.id;
    let checkoutUrl: string | undefined;

    if (txNumericId !== undefined && txNumericId !== null) {
      const tokenRes = await fetch(`${fedaBase}/transactions/${encodeURIComponent(String(txNumericId))}/token`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
      });
      if (tokenRes.ok) {
        const tokenData = (await tokenRes.json()) as { url?: string };
        checkoutUrl = tokenData.url;
      }
    }

    return {
      mode: fedaEnv === 'live' ? 'live' : 'sandbox',
      paymentFlow: 'api_gateway',
      status: 'pending_confirmation',
      providerReference:
        txObj.reference || (txNumericId !== undefined ? String(txNumericId) : undefined),
      checkoutUrl,
      message: 'Transaction FedaPay créée. En attente de confirmation webhook signée.',
      instructions:
        'Finalisez votre paiement sur la page sécurisée FedaPay (Mobile Money ou carte bancaire). Le reçu officiel s’affichera après confirmation webhook.',
    };
  }

  // 4. Real Kkiapay API session verification / checkout widget readiness
  if (params.provider === 'kkiapay') {
    const kkiapayEnv = (process.env.KKIAPAY_ENV || 'live').trim().toLowerCase();
    const kkiapayEndpoint = process.env.KKIAPAY_API_URL?.trim();

    if (apiKey && kkiapayEndpoint) {
      const res = await fetch(kkiapayEndpoint, {
        method: 'POST',
        headers: {
          'x-api-key': apiKey,
          ...(kkiapayPublicKey ? { 'x-public-key': kkiapayPublicKey } : {}),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          orderId: params.orderId,
          orderRef: params.orderRef,
          amount: Math.round(params.amountXof),
          currency: params.currency,
          customerPhone: params.customerPhone,
          sandbox: kkiapayEnv !== 'live',
        }),
      });
      if (!res.ok) {
        throw new Error(`Kkiapay API error (${res.status}). Vérifiez vos clés Kkiapay serveur.`);
      }
      const data = (await res.json()) as {
        transactionId?: string;
        reference?: string;
        id?: string;
        payment_url?: string;
        url?: string;
      };
      return {
        mode: kkiapayEnv === 'live' ? 'live' : 'sandbox',
        paymentFlow: 'api_gateway',
        status: 'pending_confirmation',
        providerReference: data.transactionId || data.reference || data.id,
        checkoutUrl: data.payment_url || data.url,
        message: 'Demande Kkiapay transmise. En attente de confirmation webhook.',
        instructions:
          'Validez le paiement via Kkiapay (Mobile Money ou carte bancaire). Le reçu officiel s’affichera après confirmation serveur.',
      };
    }

    return {
      mode: kkiapayEnv === 'live' ? 'live' : 'sandbox',
      paymentFlow: 'api_gateway',
      status: 'pending_confirmation',
      message:
        kkiapayEnv === 'live'
          ? 'Widget Kkiapay prêt. Cliquez sur le bouton ci-dessous pour régler votre commande.'
          : 'Widget Kkiapay Sandbox prêt. Cliquez ci-dessous pour simuler le paiement dans la fenêtre Kkiapay.',
      instructions:
        kkiapayEnv === 'live'
          ? 'Ouvrez la fenêtre sécurisée Kkiapay (Mobile Money ou carte). La transaction est vérifiée automatiquement par le serveur.'
          : 'Utilisez les numéros de test Kkiapay Sandbox dans la fenêtre sécurisée ci-dessous.',
    };
  }

  // 5. Wave official Checkout API (when WAVE_API_KEY is configured)
  if (params.provider === 'wave') {
    const waveEnv = (process.env.WAVE_ENV || 'sandbox').trim().toLowerCase();
    const res = await fetch('https://api.wave.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: String(Math.round(params.amountXof)),
        currency: params.currency,
        client_reference: params.orderRef,
        success_url: `${params.appBaseUrl}/?payment=success&provider=wave&order=${encodeURIComponent(params.orderRef)}`,
        error_url: `${params.appBaseUrl}/?payment=error&provider=wave&order=${encodeURIComponent(params.orderRef)}`,
      }),
    });
    if (!res.ok) {
      throw new Error(`Wave API error (${res.status}). Vérifiez la configuration Wave serveur.`);
    }
    const data = (await res.json()) as { id?: string; wave_launch_url?: string };
    return {
      mode: waveEnv === 'live' ? 'live' : 'sandbox',
      paymentFlow: 'api_gateway',
      status: 'pending_confirmation',
      providerReference: data.id,
      checkoutUrl: data.wave_launch_url,
      message: 'Session Wave créée. En attente de confirmation webhook.',
      instructions: 'Ouvrez Wave pour valider votre paiement. La confirmation est vérifiée côté serveur.',
    };
  }

  // 6. Other official API operators (MTN MoMo, Moov Money, Orange Money, M-Pesa, Airtel Money, Card)
  // Trigger generic configured endpoint URL if provided by the operator merchant contract.
  const customEndpointEnv = `${cfg.id.toUpperCase()}_API_URL`;
  const customEndpoint = process.env[customEndpointEnv]?.trim();
  const envMode = (cfg.envFlagKey ? process.env[cfg.envFlagKey] : 'sandbox') || 'sandbox';
  if (customEndpoint) {
    const res = await fetch(customEndpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        orderId: params.orderId,
        orderRef: params.orderRef,
        amount: Math.round(params.amountXof),
        currency: params.currency,
        customerPhone: params.customerPhone,
        callbackUrl: `${params.appBaseUrl}/api/payments/webhook/${cfg.id}`,
      }),
    });
    if (!res.ok) {
      throw new Error(`${cfg.label} API error (${res.status}). Vérifiez les identifiants marchands serveur.`);
    }
    const data = (await res.json()) as {
      reference?: string;
      transactionId?: string;
      id?: string;
      checkoutUrl?: string;
      payment_url?: string;
    };
    return {
      mode: envMode.toLowerCase() === 'live' ? 'live' : 'sandbox',
      paymentFlow: 'api_gateway',
      status: 'pending_confirmation',
      providerReference: data.transactionId || data.reference || data.id,
      checkoutUrl: data.checkoutUrl || data.payment_url,
      message: `Demande ${cfg.label} envoyée à l’API officielle. En attente de confirmation webhook.`,
      instructions: `Validez le paiement ${cfg.label} sur votre téléphone ou la page sécurisée. Le reçu officiel s’affichera après confirmation serveur.`,
    };
  }

  return {
    mode: envMode.toLowerCase() === 'live' ? 'live' : 'sandbox',
    paymentFlow: 'api_gateway',
    status: 'awaiting_provider',
    message: `Connecteur ${cfg.label} prêt — endpoint API marchand à renseigner côté serveur.`,
    instructions: `La clé ${cfg.label} est détectée mais l’URL de l’API opérateur n’est pas encore renseignée. Utilisez le paiement manuel si proposé par l’officine ou finalisez la configuration API serveur.`,
  };
}
