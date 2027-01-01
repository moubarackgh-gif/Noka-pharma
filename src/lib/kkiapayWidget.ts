import type { PaymentPublicConfigResponse } from '../shared/apiContracts';

interface KkiapayWidgetOptions {
  amount: number;
  api_key: string;
  sandbox: boolean;
  phone?: string;
  name?: string;
  data?: string;
  position?: 'center' | 'left' | 'right';
  theme?: string;
  paymentmethod?: 'momo' | 'card' | 'direct_debit';
}

interface KkiapaySuccessPayload {
  transactionId: string;
}

declare global {
  interface Window {
    openKkiapayWidget?: (options: KkiapayWidgetOptions) => void;
    addSuccessListener?: (cb: (response: KkiapaySuccessPayload) => void) => void;
    addFailedListener?: (cb: (error: unknown) => void) => void;
    removeSuccessListener?: (cb: (response: KkiapaySuccessPayload) => void) => void;
    removeFailedListener?: (cb: (error: unknown) => void) => void;
  }
}

const KKIAPAY_SCRIPT_URL = 'https://cdn.kkiapay.me/k.js';
let scriptPromise: Promise<void> | null = null;
let cachedPublicConfig: PaymentPublicConfigResponse | null = null;

export async function fetchPublicPaymentConfig(
  force = false
): Promise<PaymentPublicConfigResponse | null> {
  if (cachedPublicConfig && !force) return cachedPublicConfig;
  try {
    const res = await fetch('/api/payments/public-config', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as PaymentPublicConfigResponse;
    cachedPublicConfig = data;
    return data;
  } catch {
    return null;
  }
}

export function loadKkiapayScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Navigateur requis pour Kkiapay.'));
  }
  if (typeof window.openKkiapayWidget === 'function') {
    return Promise.resolve();
  }
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${KKIAPAY_SCRIPT_URL}"]`
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => {
        scriptPromise = null;
        reject(new Error('Impossible de charger le widget Kkiapay.'));
      }, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = KKIAPAY_SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error('Impossible de charger le widget Kkiapay. Vérifiez votre connexion.'));
    };
    document.body.appendChild(script);
  });

  return scriptPromise;
}

export async function launchKkiapayCheckout(params: {
  amount: number;
  phone?: string;
  name?: string;
  orderRef: string;
  publicKey: string;
  sandbox: boolean;
  onSuccess: (transactionId: string) => void;
  onFailed?: (error: unknown) => void;
}): Promise<void> {
  await loadKkiapayScript();
  if (typeof window.openKkiapayWidget !== 'function') {
    throw new Error('Le widget Kkiapay n’est pas disponible sur cet appareil.');
  }

  const handleSuccess = (resp: KkiapaySuccessPayload) => {
    window.removeSuccessListener?.(handleSuccess);
    window.removeFailedListener?.(handleFailed);
    if (resp?.transactionId) {
      params.onSuccess(String(resp.transactionId));
    }
  };
  const handleFailed = (err: unknown) => {
    window.removeSuccessListener?.(handleSuccess);
    window.removeFailedListener?.(handleFailed);
    params.onFailed?.(err);
  };

  window.addSuccessListener?.(handleSuccess);
  window.addFailedListener?.(handleFailed);

  window.openKkiapayWidget({
    amount: Math.round(params.amount),
    api_key: params.publicKey,
    sandbox: params.sandbox,
    phone: params.phone?.replace(/\s+/g, '') || undefined,
    name: params.name || 'Client NokaPharma',
    data: params.orderRef,
    position: 'center',
    theme: '#052E2B',
  });
}
