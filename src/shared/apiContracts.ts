export type MobileMoneyProviderId =
  | 'fedapay'
  | 'kkiapay'
  | 'mtn_momo'
  | 'moov_money'
  | 'orange_money'
  | 'wave'
  | 'mpesa'
  | 'airtel_money'
  | 'card'
  | 'cash_on_delivery';

export type PaymentFlowType = 'api_gateway' | 'manual_transfer' | 'cash_on_delivery';

export type TaxCategory = 'standard' | 'reduced' | 'exempt' | 'medical_essential';

export const ALLOWED_TAX_CATEGORIES: readonly TaxCategory[] = [
  'standard',
  'reduced',
  'exempt',
  'medical_essential',
] as const;

export type PaymentStatus =
  | 'awaiting_provider'
  | 'pending'
  | 'pending_confirmation'
  | 'confirmed'
  | 'failed'
  | 'refunded';

export type PaymentMode = 'live' | 'sandbox';

export type RoleName = 'patient' | 'pharmacist' | 'courier' | 'admin';

export const INITIAL_ADMIN_EMAIL = 'stonefamily771@gmail.com';
export const ADMIN_EMAILS: readonly string[] = [
  'stonefamily771@gmail.com',
  'coeurnoir6889@gmail.com',
] as const;

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

export const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export const ALLOWED_PROVIDERS: readonly MobileMoneyProviderId[] = [
  'fedapay',
  'kkiapay',
  'mtn_momo',
  'moov_money',
  'orange_money',
  'wave',
  'mpesa',
  'airtel_money',
  'card',
  'cash_on_delivery',
] as const;

export const ALLOWED_CURRENCIES: readonly string[] = [
  'XOF',
  'XAF',
  'KES',
  'CDF',
  'NGN',
  'GHS',
  'MAD',
  'DZD',
  'TND',
  'EGP',
  'ZAR',
  'ETB',
  'TZS',
  'UGX',
  'RWF',
  'BIF',
  'ZMW',
  'MWK',
  'MZN',
  'AOA',
  'BWP',
  'NAD',
  'LSL',
  'SZL',
  'MGA',
  'MUR',
  'SCR',
  'KMF',
  'GNF',
  'GMD',
  'LRD',
  'SLE',
  'SLL',
  'CVE',
  'MRU',
  'STN',
  'SDG',
  'SSP',
  'SOS',
  'DJF',
  'ERN',
  'LYD',
  'ZWG',
  'ZWL',
  'EUR',
  'USD',
] as const;

export function isValidSafeId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_ID_REGEX.test(value);
}

export function isValidProviderId(value: unknown): value is MobileMoneyProviderId {
  return (
    typeof value === 'string' &&
    (ALLOWED_PROVIDERS as readonly string[]).includes(value)
  );
}

export function isValidTaxCategory(value: unknown): value is TaxCategory {
  return (
    typeof value === 'string' &&
    (ALLOWED_TAX_CATEGORIES as readonly string[]).includes(value)
  );
}

export function normalizeRole(value: unknown): RoleName {
  if (value === 'admin' || value === 'pharmacist' || value === 'courier') {
    return value;
  }
  return 'patient';
}

export function isAdminIdentity(email?: string | null, emailVerified?: boolean, isAdminDoc?: boolean): boolean {
  if (emailVerified !== true) return false;
  if (isAdminDoc === true) return true;
  return isAdminEmail(email);
}

export function isConfirmedPaymentStatus(status?: string | null): boolean {
  return status === 'confirmed' || status === 'completed' || status === 'paid';
}

export function isPendingPaymentStatus(status?: string | null): boolean {
  return status === 'awaiting_provider' || status === 'pending' || status === 'pending_confirmation';
}

export function isRefundedPaymentStatus(status?: string | null): boolean {
  return status === 'refunded';
}

export function isFailedPaymentStatus(status?: string | null): boolean {
  return status === 'failed';
}

export interface TaxBreakdownSnapshot {
  countryCode: string;
  currency: string;
  subtotal: number;
  taxableSubtotal: number;
  exemptSubtotal: number;
  vatRatePercent: number;
  reducedVatRatePercent: number;
  vatAmount: number;
  additionalTaxLabel: string;
  additionalTaxRatePercent: number;
  additionalTaxAmount: number;
  deliveryFee: number;
  deliveryTaxApplied: boolean;
  deliveryTaxAmount: number;
  taxTotal: number;
  total: number;
  nokaCommissionPercent: 0;
  nokaCommissionAmount: 0;
  source: 'country_default' | 'pharmacy_override';
  verifiedByAdmin: boolean;
  officialSourceNote?: string;
  appliedAtIso: string;
}

export interface PaymentConfirmationEvent {
  status: PaymentStatus;
  at: string;
  source:
    | 'init'
    | 'provider_api'
    | 'webhook'
    | 'sandbox_confirm'
    | 'manual_submit'
    | 'manual_confirm'
    | 'cod_init'
    | 'refund';
  note?: string;
  actorUid?: string;
}

export interface PaymentReceipt {
  receiptNumber: string;
  txId: string;
  orderId: string;
  orderRef: string;
  provider: MobileMoneyProviderId;
  paymentFlow?: PaymentFlowType;
  amountXof: number;
  subtotalXof?: number;
  taxTotalXof?: number;
  deliveryFeeXof?: number;
  nokaCommissionXof?: 0;
  currency: string;
  mode: PaymentMode;
  confirmedAt: string;
  providerReference?: string;
}

export interface PaymentRecord {
  txId: string;
  idempotencyKey: string;
  orderId: string;
  orderRef: string;
  patientUid: string;
  pharmacyId: string;
  pharmacyOwnerId: string;
  provider: MobileMoneyProviderId;
  paymentFlow?: PaymentFlowType;
  countryCode: string;
  amountXof: number;
  subtotalXof?: number;
  deliveryFeeXof?: number;
  taxTotalXof?: number;
  nokaCommissionXof?: 0;
  providerFeeNote?: string;
  currency: string;
  customerPhoneMasked: string;
  manualReceiverPhone?: string;
  manualTransferRef?: string;
  status: PaymentStatus;
  mode: PaymentMode;
  providerReference?: string;
  checkoutUrl?: string;
  receipt?: PaymentReceipt;
  receiptNumber?: string;
  failureReason?: string;
  taxSnapshot?: TaxBreakdownSnapshot;
  createdAt: string;
  updatedAt: string;
  confirmedAt?: string;
  refundedAt?: string;
  confirmationHistory: PaymentConfirmationEvent[];
  kind?: 'order' | 'subscription';
  subscriptionPlanId?: string;
  subscriptionCycle?: 'monthly' | 'annual';
  subscriptionPeriodDays?: number;
}

export interface PaymentInitCartItem {
  medicationId: string;
  quantity: number;
  taxCategory?: TaxCategory;
  taxExempt?: boolean;
}

export interface PaymentInitRequest {
  orderId: string;
  orderRef: string;
  provider: MobileMoneyProviderId;
  paymentFlow?: PaymentFlowType;
  countryCode?: string;
  currency?: string;
  amountXof: number;
  customerPhone: string;
  idempotencyKey: string;
  pharmacyId: string;
  pharmacyOwnerId: string;
  deliveryMode?: 'delivery' | 'pickup';
  manualTransferRef?: string;
  items?: PaymentInitCartItem[];
}

export interface AppVersionResponse {
  version: string;
  releaseDate: string;
  releaseNotes: string;
}

export interface PaymentInitResponse {
  deduplicated: boolean;
  payment: PaymentRecord;
  message: string;
  instructions: string;
  checkoutUrl?: string;
}

export interface PaymentStatusResponse {
  payment: PaymentRecord;
}

export interface PaymentSandboxConfirmResponse {
  payment: PaymentRecord;
  alreadyConfirmed?: boolean;
  warning: string;
}

export interface PaymentManualSubmitResponse {
  payment: PaymentRecord;
  message: string;
}

export interface PaymentManualConfirmResponse {
  payment: PaymentRecord;
  alreadyConfirmed?: boolean;
  message: string;
}

export interface PaymentWebhookResponse {
  received: boolean;
  duplicate?: boolean;
  payment?: PaymentRecord;
}

export interface PaymentRefundRequest {
  reason: string;
}

export interface PaymentRefundResponse {
  payment: PaymentRecord;
  message: string;
}

export interface OtpGenerateRequest {
  orderId: string;
  assignedCourierUid?: string;
}

export interface OtpGenerateResponse {
  orderId: string;
  otp: string;
  expiresAt: string;
  singleUse: true;
}

export interface OtpVerifyRequest {
  orderId: string;
  code: string;
}

export interface OtpVerifyResponse {
  verified: boolean;
  verifiedAt?: string;
  error?: string;
  attemptsRemaining?: number;
}

export interface HealthProviderItem {
  id: MobileMoneyProviderId;
  label: string;
  countries: string[];
  configured: boolean;
  webhookSecretConfigured: boolean;
  integrationMode: PaymentFlowType;
  integrationStatus: 'configured' | 'missing_credentials' | 'manual_or_offline';
}

export interface HealthResponse {
  ok: boolean;
  service: string;
  persistenceDriver: 'file_durable' | 'firestore_rest';
  geminiConfigured: boolean;
  sandboxPaymentsEnabled: boolean;
  authRequired: boolean;
  providers: HealthProviderItem[];
  providersMap: Record<MobileMoneyProviderId, boolean>;
}

export interface PaymentPublicConfigResponse {
  kkiapay: {
    enabled: boolean;
    publicKey?: string;
    sandbox: boolean;
  };
  fedapay: {
    enabled: boolean;
    sandbox: boolean;
  };
  providers?: Partial<
    Record<
      MobileMoneyProviderId,
      {
        enabled: boolean;
        sandbox: boolean;
        integrationMode: PaymentFlowType;
      }
    >
  >;
  sandboxConfirmationEnabled?: boolean;
}

export interface KkiapayVerifyResponse {
  verified: boolean;
  payment: PaymentRecord;
  message: string;
}

export interface FinancialBreakdown {
  confirmedAmount: number;
  confirmedCount: number;
  pendingAmount: number;
  pendingCount: number;
  failedAmount: number;
  failedCount: number;
  refundedAmount: number;
  refundedCount: number;
  netConfirmedAmount: number;
}

export function computeFinancialBreakdown(
  items: { status?: string | null; amountXof: number }[]
): FinancialBreakdown {
  const result: FinancialBreakdown = {
    confirmedAmount: 0,
    confirmedCount: 0,
    pendingAmount: 0,
    pendingCount: 0,
    failedAmount: 0,
    failedCount: 0,
    refundedAmount: 0,
    refundedCount: 0,
    netConfirmedAmount: 0,
  };

  for (const item of items) {
    const amount = Number.isFinite(item.amountXof) ? Math.max(0, item.amountXof) : 0;
    if (isConfirmedPaymentStatus(item.status)) {
      result.confirmedAmount += amount;
      result.confirmedCount += 1;
    } else if (isPendingPaymentStatus(item.status)) {
      result.pendingAmount += amount;
      result.pendingCount += 1;
    } else if (isRefundedPaymentStatus(item.status)) {
      result.refundedAmount += amount;
      result.refundedCount += 1;
    } else if (isFailedPaymentStatus(item.status)) {
      result.failedAmount += amount;
      result.failedCount += 1;
    }
  }

  result.netConfirmedAmount = result.confirmedAmount;
  return result;
}

export const ALLOWED_MEDICATION_CATEGORIES = [
  'Antibiotiques',
  'Antipaludiques',
  'Antalgiques',
  'Diabète & Cardio',
  'Pédiatrie',
  'Hydratation & Vitamines',
  'Respiratoire',
] as const;

export type MedicationCategoryName = (typeof ALLOWED_MEDICATION_CATEGORIES)[number];

export function hasProAiSubscription(planId?: string | null): boolean {
  if (!planId || typeof planId !== 'string') return false;
  const slug = planId.trim().toLowerCase();
  if (slug === 'essentiel' || slug === 'starter' || slug === 'free' || slug === 'gratuit' || slug === 'basic') {
    return false;
  }
  return (
    slug === 'pro' ||
    slug === 'reseau' ||
    slug === 'réseau' ||
    slug.includes('pro') ||
    slug.includes('reseau') ||
    slug.includes('ia') ||
    slug.includes('ai') ||
    slug.includes('gemini') ||
    slug.includes('premium') ||
    slug.includes('enterprise')
  );
}

export function hasFullGeminiSubscription(planId?: string | null): boolean {
  if (!planId || typeof planId !== 'string') return false;
  const slug = planId.trim().toLowerCase();
  if (
    slug === 'essentiel' ||
    slug === 'starter' ||
    slug === 'free' ||
    slug === 'gratuit' ||
    slug === 'basic' ||
    slug === 'pro'
  ) {
    return false;
  }
  return (
    slug === 'gemini-max' ||
    slug === 'reseau' ||
    slug === 'réseau' ||
    slug.includes('gemini-max') ||
    slug.includes('max') ||
    slug.includes('ultra') ||
    slug.includes('full') ||
    slug.includes('plein') ||
    slug.includes('reseau') ||
    slug.includes('réseau') ||
    slug.includes('enterprise')
  );
}

export type GeminiAccessTier = 'standard' | 'pro' | 'gemini_max';

export interface AssistantChatResponse {
  reply: string;
  model: string;
  role: RoleName;
  aiTier: GeminiAccessTier;
  thinkingLevel: 'low' | 'medium' | 'high';
  historyLimit: number;
}

export interface SmartProductAssistRequest {
  pharmacyId: string;
  query?: string;
  barcode?: string;
  imageBase64?: string;
  imageMimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
}

export interface SmartProductSuggestion {
  name: string;
  genericName: string;
  category: MedicationCategoryName;
  dosage: string;
  form: string;
  requiresPrescription: boolean;
  description: string;
  barcode?: string;
  suggestedPriceXof?: number;
  confidenceNote?: string;
}

export interface SmartProductAssistResponse {
  suggestion: SmartProductSuggestion;
  alternatives: SmartProductSuggestion[];
  model: string;
  planTier: string;
  aiTier?: GeminiAccessTier;
  thinkingLevel?: 'low' | 'high';
}

export interface MedicationPhotoCandidate {
  url: string;
  sourceUrl?: string;
  title?: string;
  host?: string;
}

export interface FindMedicationPhotoResponse {
  images: MedicationPhotoCandidate[];
  sources: Array<{ url: string; title?: string }>;
  query: string;
  message?: string;
}

export type BillingCycle = 'monthly' | 'annual';

export interface SubscriptionRecord {
  pharmacyId: string;
  pharmacyName: string;
  ownerUid: string;
  planId: string;
  planName: string;
  cycle: BillingCycle;
  periodDays: number;
  amountXof: number;
  currency: string;
  status: 'active' | 'expired';
  startedAt: string;
  endsAt: string;
  lastTxId: string;
  receiptNumber?: string;
  mode: PaymentMode;
  updatedAt: string;
}

export interface SubscriptionInitRequest {
  pharmacyId: string;
  pharmacyName?: string;
  planId: string;
  billingCycle: BillingCycle;
  provider: MobileMoneyProviderId;
  customerPhone: string;
  countryCode?: string;
  idempotencyKey: string;
}

export interface SubscriptionInitResponse {
  deduplicated: boolean;
  payment: PaymentRecord;
  plan: {
    id: string;
    name: string;
    monthlyPriceXof: number;
    annualPriceXof: number;
    currency: string;
    periodDays: number;
    amountChargedXof: number;
    billingCycle: BillingCycle;
  };
  message: string;
  instructions: string;
  checkoutUrl?: string;
}

export interface SubscriptionHistoryResponse {
  activeSubscription: SubscriptionRecord | null;
  payments: PaymentRecord[];
}

export type AdminAlertType =
  | 'signup'
  | 'pharmacy_created'
  | 'subscription_paid'
  | 'subscription_expiring'
  | 'order_created'
  | 'prescription_created'
  | 'subscription_proof_submitted';

export interface AdminAlertEvent {
  id: string;
  eventKey: string;
  type: AdminAlertType;
  title: string;
  body: string;
  actorUid?: string;
  actorEmail?: string;
  pharmacyId?: string;
  planId?: string;
  amountXof?: number;
  createdAt: string;
}

export interface MySubscriptionsResponse {
  aiTier: GeminiAccessTier;
  subscriptions: SubscriptionRecord[];
  primaryPlanId?: string;
  primaryPlanName?: string;
  primaryEndsAt?: string;
  primaryCycle?: BillingCycle;
}

export interface AdminSubscriptionsResponse {
  subscriptions: SubscriptionRecord[];
  payments: PaymentRecord[];
  activeCount: number;
  confirmedPaymentsCount: number;
  totalConfirmedRevenueXof: number;
}

export interface AdminAlertsResponse {
  alerts: AdminAlertEvent[];
}

export interface PushDeviceRegistration {
  uid: string;
  role: RoleName;
  isAdmin: boolean;
  permission: 'granted' | 'denied' | 'default';
  userAgent: string;
  updatedAt: string;
}

export interface PharmacyMerchantConfigSummary {
  pharmacyId: string;
  countryCode: string;
  currency: string;
  enabledProviders: MobileMoneyProviderId[];
  kkiapayMerchantId?: string;
  kkiapayPublicKeyConfigured?: boolean;
  kkiapaySubaccountId?: string;
  fedapayMerchantId?: string;
  fedapaySubaccountId?: string;
  manualNumbers: Partial<
    Record<
      MobileMoneyProviderId,
      {
        phone: string;
        accountName: string;
        instructions?: string;
        enabled: boolean;
      }
    >
  >;
  customMethods?: Array<{
    id: string;
    label: string;
    category: 'mobile_money' | 'bank' | 'other';
    backingProvider: MobileMoneyProviderId;
    accountValue: string;
    accountName: string;
    instructions?: string;
    enabled: boolean;
  }>;
  cashOnDeliveryEnabled: boolean;
  manualTransferAllowed: boolean;
  cardEnabled: boolean;
  merchantVerificationStatus?: 'pending' | 'verified' | 'rejected';
  updatedAt: string;
}
