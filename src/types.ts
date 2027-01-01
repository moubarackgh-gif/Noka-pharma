import type {
  MobileMoneyProviderId,
  PaymentFlowType,
  TaxBreakdownSnapshot,
  TaxCategory,
} from './shared/apiContracts';

export type CityName = string;

export type MedicationCategory =
  | 'Antibiotiques'
  | 'Antipaludiques'
  | 'Antalgiques'
  | 'Diabète & Cardio'
  | 'Pédiatrie'
  | 'Hydratation & Vitamines'
  | 'Respiratoire';

export type MobileMoneyProvider = MobileMoneyProviderId;
export type OrderStatus = 'pending' | 'preparing' | 'in_transit' | 'delivered' | 'cancelled';
export type DeliveryMode = 'delivery' | 'pickup';
export type UserRole = 'patient' | 'pharmacist' | 'courier';
export type PharmacyPlan = string;

export type AppView =
  | 'discover'
  | 'about'
  | 'pharmacies'
  | 'care'
  | 'prescriptions'
  | 'orders'
  | 'assistant'
  | 'dashboard'
  | 'courier'
  | 'admin'
  | 'legal'
  | 'notfound';

export interface MedicationReminder {
  id: string;
  name: string;
  dosage: string;
  time: string;
  frequency: 'Quotidien' | 'Matin & Soir' | 'Hebdomadaire' | 'Si besoin';
  takenToday: boolean;
  notes?: string;
}

export type DashboardSection =
  | 'overview'
  | 'inventory'
  | 'movements'
  | 'prescriptions'
  | 'orders'
  | 'livemap'
  | 'customers'
  | 'employees'
  | 'payments'
  | 'payment_methods'
  | 'taxes'
  | 'subscription'
  | 'reports'
  | 'settings';

export type PaymentSessionStatus =
  | 'awaiting_provider'
  | 'pending'
  | 'pending_confirmation'
  | 'confirmed'
  | 'paid'
  | 'failed'
  | 'refunded';

export interface CountryTaxRule {
  enabled: boolean;
  standardVatPercent: number;
  reducedVatPercent: number;
  additionalTaxLabel: string;
  additionalTaxPercent: number;
  applyTaxToDelivery: boolean;
  exemptCategories: MedicationCategory[];
  exemptTaxCategories: TaxCategory[];
  verifiedByAdmin: boolean;
  verifiedAtIso?: string;
  officialSourceNote: string;
  updatedAtIso?: string;
}

export interface PharmacyTaxConfig {
  pharmacyId: string;
  ownerId: string;
  countryCode: string;
  useCountryDefaults: boolean;
  taxEnabled: boolean;
  taxRegistrationNumber?: string;
  standardVatPercent: number;
  reducedVatPercent: number;
  additionalTaxLabel: string;
  additionalTaxPercent: number;
  applyTaxToDelivery: boolean;
  exemptCategories: MedicationCategory[];
  note?: string;
  updatedAtIso: string;
}

export interface TaxHistoryEntry {
  id: string;
  pharmacyId: string;
  pharmacyOwnerId: string;
  actorName: string;
  countryCode: string;
  action: 'updated' | 'reset_to_country' | 'order_applied';
  summary: string;
  standardVatPercent: number;
  additionalTaxPercent: number;
  applyTaxToDelivery: boolean;
  createdAtIso: string;
}

export interface ManualMobileMoneyAccount {
  phone: string;
  accountName: string;
  instructions?: string;
  enabled: boolean;
}

export interface PharmacyCustomPaymentMethod {
  id: string;
  label: string;
  category: 'mobile_money' | 'bank' | 'other';
  backingProvider: MobileMoneyProvider;
  accountValue: string;
  accountName: string;
  instructions?: string;
  enabled: boolean;
}

export interface PharmacyPaymentConfig {
  enabledProviders: MobileMoneyProvider[];
  kkiapayEnabled: boolean;
  kkiapayMerchantId?: string;
  kkiapaySubaccountId?: string;
  fedapayEnabled: boolean;
  fedapayMerchantId?: string;
  fedapaySubaccountId?: string;
  cardEnabled: boolean;
  cashOnDeliveryEnabled: boolean;
  manualTransferAllowed: boolean;
  manualNumbers: Partial<Record<MobileMoneyProvider, ManualMobileMoneyAccount>>;
  customMethods?: PharmacyCustomPaymentMethod[];
  updatedAtIso?: string;
}

export interface LiveLocation {
  userId: string;
  role: UserRole;
  displayLabel: string;
  city: CityName;
  lat: number;
  lng: number;
  mapX: number;
  mapY: number;
  accuracyM: number;
  isSharing: boolean;
  pharmacyId?: string;
  orderRef?: string;
  updatedAtIso: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  phone?: string;
  role: UserRole;
  city: string;
  preferredPharmacyId?: string;
}

export interface Pharmacy {
  id: string;
  ownerId: string;
  name: string;
  city: CityName;
  district: string;
  address: string;
  phoneBusiness: string;
  hours: string;
  isOnDuty: boolean;
  isOpenNow?: boolean;
  statusChangedAt?: string;
  deliveryFeeXof: number;
  deliveryTimeMin: number;
  deliveryRadiusKm: number;
  lat: number;
  lng: number;
  mapX: number;
  mapY: number;
  rating: number;
  verified: boolean;
  merchantVerified?: boolean;
  merchantVerificationStatus?: 'unverified' | 'pending' | 'verified' | 'rejected';
  plan?: PharmacyPlan;
  countryCode?: string;
  currency?: string;
  enabledPaymentMethods?: MobileMoneyProvider[];
  paymentConfig?: PharmacyPaymentConfig;
  taxConfig?: PharmacyTaxConfig;
  subscriptionStatus?: 'trial' | 'active' | 'expiring_soon' | 'expired';
  subscriptionCycle?: 'monthly' | 'annual';
  subscriptionEndsAt?: string;
  lastSubscriptionTxId?: string;
  lastSubscriptionPaidAt?: string;
}

export interface Medication {
  id: string;
  pharmacyId: string;
  ownerId: string;
  name: string;
  genericName: string;
  category: MedicationCategory;
  dosage: string;
  form: string;
  priceXof: number;
  stockQty: number;
  lowStockThreshold: number;
  batchNumber: string;
  expiryDate: string;
  requiresPrescription: boolean;
  description?: string;
  barcode?: string;
  photoDataUrl?: string;
  blockedExpired?: boolean;
  taxExempt?: boolean;
  taxCategory?: TaxCategory;
}

export interface CartItem {
  medication: Medication;
  pharmacy: Pharmacy;
  quantity: number;
}

export interface OrderItemRecord {
  medicationId: string;
  name: string;
  dosage: string;
  quantity: number;
  unitPriceXof: number;
  lineTotalXof: number;
  taxCategory?: TaxCategory;
  taxExempt?: boolean;
}

export interface OrderRecord {
  id: string;
  reference: string;
  patientId: string;
  patientName: string;
  patientPhone: string;
  pharmacyId: string;
  pharmacyOwnerId: string;
  pharmacyName: string;
  deliveryMode: DeliveryMode;
  deliveryAddress: string;
  city: CityName;
  countryCode?: string;
  currency?: string;
  courierName?: string;
  assignedCourierId?: string;
  paymentMethod: MobileMoneyProvider;
  paymentFlow?: PaymentFlowType;
  paymentPhone: string;
  paymentStatus: PaymentSessionStatus;
  paymentTxRef: string;
  paymentMode?: 'live' | 'sandbox';
  receiptNumber?: string;
  manualTransferRef?: string;
  manualReceiverPhone?: string;
  prescriptionId?: string;
  otpVerified?: boolean;
  deliveryProofNote?: string;
  itemsCount: number;
  itemsSummary: string;
  subtotalXof: number;
  deliveryFeeXof: number;
  taxTotalXof?: number;
  nokaCommissionXof?: 0;
  providerFeeNote?: string;
  taxRuleSnapshot?: TaxBreakdownSnapshot;
  checkoutBatchId?: string;
  totalXof: number;
  status: OrderStatus;
  createdAtIso: string;
  patientLat?: number;
  patientLng?: number;
  patientAccuracyM?: number;
  patientLocationUpdatedAt?: string;
  items?: OrderItemRecord[];
}

export interface MobileMoneyTransaction {
  id: string;
  orderId: string;
  orderRef: string;
  pharmacyId: string;
  pharmacyOwnerId: string;
  provider: MobileMoneyProvider;
  paymentFlow?: PaymentFlowType;
  countryCode?: string;
  currency?: string;
  amountXof: number;
  nokaCommissionXof?: 0;
  manualTransferRef?: string;
  status:
    | 'awaiting_provider'
    | 'pending'
    | 'pending_confirmation'
    | 'completed'
    | 'confirmed'
    | 'failed'
    | 'refunded';
  customerPhoneMasked: string;
  mode?: 'live' | 'sandbox';
  receiptNumber?: string;
  createdAtIso: string;
}

export interface PrescriptionRecord {
  id: string;
  reference: string;
  patientId: string;
  patientName: string;
  pharmacyId: string;
  pharmacyOwnerId: string;
  pharmacyName: string;
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
  storagePath?: string;
  filePreviewDataUrl?: string;
  medicationNames: string;
  notes?: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy?: string;
  reviewNote?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export type StockMovementType = 'in' | 'out' | 'sale' | 'adjustment' | 'expired_block';

export interface StockMovementRecord {
  id: string;
  pharmacyId: string;
  pharmacyOwnerId: string;
  medicationId: string;
  medicationName: string;
  batchNumber: string;
  type: StockMovementType;
  quantityDelta: number;
  newQty: number;
  actorName: string;
  reason: string;
  createdAtIso: string;
}

export type EmployeeRoleTitle = 'Pharmacien adjoint' | 'Préparateur' | 'Caissier' | 'Livreur';

export interface EmployeeRecord {
  id: string;
  pharmacyId: string;
  pharmacyOwnerId: string;
  fullName: string;
  roleTitle: EmployeeRoleTitle;
  email: string;
  active: boolean;
  createdAtIso: string;
}

export interface AppNotification {
  id: string;
  recipientId: string;
  title: string;
  body: string;
  category: 'order' | 'prescription' | 'stock' | 'subscription' | 'system';
  read: boolean;
  createdAtIso: string;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  action: string;
  targetType: string;
  targetId: string;
  detail?: string;
  createdAtIso: string;
}

export interface ReportItem {
  id: string;
  reporterId: string;
  subject: string;
  description: string;
  status: 'open' | 'resolved';
  createdAtIso: string;
}

export interface CountryConfig {
  code: string;
  name: string;
  city: CityName;
  currency: string;
  phonePrefix: string;
  regulator: string;
  taxAuthority: string;
  providers: MobileMoneyProvider[];
  apiProviders: MobileMoneyProvider[];
  manualProviders: MobileMoneyProvider[];
  supportsCod: boolean;
  defaultDeliveryFee: number;
  defaultDeliveryRadiusKm: number;
  taxRule: CountryTaxRule;
  active: boolean;
}

export interface PaymentSessionState {
  txId: string;
  orderId: string;
  orderRef: string;
  provider: MobileMoneyProvider;
  paymentFlow?: PaymentFlowType;
  countryCode?: string;
  currency?: string;
  amountXof: number;
  subtotalXof?: number;
  deliveryFeeXof?: number;
  taxTotalXof?: number;
  nokaCommissionXof?: 0;
  providerFeeNote?: string;
  manualReceiverPhone?: string;
  manualTransferRef?: string;
  status: PaymentSessionStatus;
  mode: 'live' | 'sandbox';
  receiptNumber?: string;
  checkoutUrl?: string;
  instructions: string;
  message?: string;
  updatedAtIso: string;
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  description: string;
  monthlyPriceXof: number;
  annualPriceXof: number;
  currency: string;
  maxMedications: number;
  maxEmployees: number;
  maxBranches: number;
  commissionPercent: number;
  features: string[];
  badgeLabel?: string;
  active: boolean;
  highlighted: boolean;
  sortOrder: number;
  updatedAtIso?: string;
}

export interface PlatformSettings {
  id: 'global';
  appName: string;
  supportEmail: string;
  supportPhone: string;
  defaultCurrency: string;
  defaultTrialDays: number;
  maintenanceMode: boolean;
  maintenanceMessage?: string;
  registrationsOpen: boolean;
  defaultPlanId: string;
  disabledProviders?: MobileMoneyProvider[];
  zeroCommissionEnforced?: boolean;
  providerFeeDisclaimer?: string;
  latestVersion?: string;
  minRequiredVersion?: string;
  forceUpdate?: boolean;
  updateReleaseNotes?: string;
  updateStoreUrl?: string;
  updatedAtIso?: string;
}

export interface AdminPaymentMethod {
  id: string;
  label: string;
  providerType: 'mtn_momo' | 'moov_money' | 'orange_money' | 'wave' | 'mpesa' | 'airtel_money' | 'other';
  phone: string;
  accountName: string;
  instructions?: string;
  active: boolean;
  sortOrder: number;
  createdAtIso?: string;
  updatedAtIso?: string;
}

export interface SubscriptionPaymentRequest {
  id: string;
  reference: string;
  requesterUid: string;
  requesterName: string;
  requesterEmail: string;
  pharmacyId: string;
  pharmacyName: string;
  planId: string;
  planName: string;
  billingCycle: 'monthly' | 'annual';
  periodDays: number;
  amountXof: number;
  currency: string;
  paymentMethodId: string;
  paymentMethodLabel: string;
  paymentMethodPhone: string;
  senderPhone: string;
  transferRef?: string;
  note?: string;
  proofDataUrl: string;
  proofFileName: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  reviewedBy?: string;
  approvedEndsAt?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface PrescriptionPrefill {
  pharmacyId: string;
  medicationNames: string;
  nonce: number;
}

export type {
  HealthResponse as ProviderHealthStatus,
  PaymentFlowType,
  TaxBreakdownSnapshot,
  TaxCategory,
} from './shared/apiContracts';
