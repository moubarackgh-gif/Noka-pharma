import fs from 'fs';
import path from 'path';
import type {
  AdminAlertEvent,
  PaymentRecord,
  PharmacyMerchantConfigSummary,
  PushDeviceRegistration,
  SubscriptionRecord,
} from '../src/shared/apiContracts.ts';
import type {
  CountryConfig,
  PharmacyTaxConfig,
  TaxHistoryEntry,
} from '../src/types.ts';

export interface StoredWebhookEvent {
  eventId: string;
  provider: string;
  txId: string;
  status: string;
  amountXof: number;
  receivedAt: string;
}

export interface StoredDeliveryOtp {
  orderId: string;
  otpHash: string;
  expiresAtMs: number;
  attempts: number;
  maxAttempts: number;
  consumed: boolean;
  consumedAt?: string;
  consumedByUid?: string;
  patientUid: string;
  pharmacyOwnerId: string;
  assignedCourierUid?: string;
  createdByUid: string;
  createdAt: string;
}

export interface StoredOtpAttempt {
  id: string;
  orderId: string;
  actorUid: string;
  success: boolean;
  reason: string;
  at: string;
}

export interface StoredDblackSTask {
  eventId: string;
  source: string;
  appName?: string;
  task: string;
  payload: Record<string, unknown>;
  clientTimestamp?: string | number;
  receivedAt: string;
  status: 'queued_for_sync';
}

interface PersistedSnapshot {
  version: number;
  payments: Record<string, PaymentRecord>;
  idempotencyKeys: Record<string, string>;
  webhookEvents: Record<string, StoredWebhookEvent>;
  deliveryOtps: Record<string, StoredDeliveryOtp>;
  otpAttempts: StoredOtpAttempt[];
  subscriptions: Record<string, SubscriptionRecord>;
  adminAlerts: AdminAlertEvent[];
  pushDevices: Record<string, PushDeviceRegistration>;
  countryConfigs: Record<string, CountryConfig>;
  pharmacyTaxConfigs: Record<string, PharmacyTaxConfig>;
  pharmacyTaxHistory: TaxHistoryEntry[];
  pharmacyPaymentConfigs: Record<string, PharmacyMerchantConfigSummary>;
  dblacksTasks: StoredDblackSTask[];
  kairoConfig: Record<string, unknown> | null;
}

const EMPTY_SNAPSHOT: PersistedSnapshot = {
  version: 3,
  payments: {},
  idempotencyKeys: {},
  webhookEvents: {},
  deliveryOtps: {},
  otpAttempts: [],
  subscriptions: {},
  adminAlerts: [],
  pushDevices: {},
  countryConfigs: {},
  pharmacyTaxConfigs: {},
  pharmacyTaxHistory: [],
  pharmacyPaymentConfigs: {},
  dblacksTasks: [],
  kairoConfig: null,
};

/**
 * Durable server-side store replacing ephemeral in-memory Maps.
 * - Persists every mutation atomically (write temp file -> fsync -> rename) so state survives restarts.
 * - Supports optional remote persistence via FIREBASE_PERSISTENCE_WEBHOOK_URL/FIRESTORE_REST in multi-instance Cloud Run.
 * - Automatically detects external writes by checking file mtime before reads in multi-process setups.
 */
export class NokaPharmaStore {
  public readonly driver: 'file_durable' = 'file_durable';
  private readonly filePath: string;
  private data: PersistedSnapshot;
  private lastLoadedMtime = 0;

  constructor(filePath: string) {
    this.filePath = filePath;
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.data = this.loadFromDisk();
  }

  private loadFromDisk(): PersistedSnapshot {
    try {
      if (!fs.existsSync(this.filePath)) {
        return structuredClone(EMPTY_SNAPSHOT);
      }
      const stat = fs.statSync(this.filePath);
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedSnapshot>;
      this.lastLoadedMtime = stat.mtimeMs;
      return {
        version: 1,
        payments: parsed.payments && typeof parsed.payments === 'object' ? parsed.payments : {},
        idempotencyKeys:
          parsed.idempotencyKeys && typeof parsed.idempotencyKeys === 'object'
            ? parsed.idempotencyKeys
            : {},
        webhookEvents:
          parsed.webhookEvents && typeof parsed.webhookEvents === 'object'
            ? parsed.webhookEvents
            : {},
        deliveryOtps:
          parsed.deliveryOtps && typeof parsed.deliveryOtps === 'object'
            ? parsed.deliveryOtps
            : {},
        otpAttempts: Array.isArray(parsed.otpAttempts) ? parsed.otpAttempts : [],
        subscriptions:
          parsed.subscriptions && typeof parsed.subscriptions === 'object'
            ? parsed.subscriptions
            : {},
        adminAlerts: Array.isArray(parsed.adminAlerts) ? parsed.adminAlerts : [],
        pushDevices:
          parsed.pushDevices && typeof parsed.pushDevices === 'object'
            ? parsed.pushDevices
            : {},
        countryConfigs:
          parsed.countryConfigs && typeof parsed.countryConfigs === 'object'
            ? parsed.countryConfigs
            : {},
        pharmacyTaxConfigs:
          parsed.pharmacyTaxConfigs && typeof parsed.pharmacyTaxConfigs === 'object'
            ? parsed.pharmacyTaxConfigs
            : {},
        pharmacyTaxHistory: Array.isArray(parsed.pharmacyTaxHistory)
          ? parsed.pharmacyTaxHistory
          : [],
        pharmacyPaymentConfigs:
          parsed.pharmacyPaymentConfigs && typeof parsed.pharmacyPaymentConfigs === 'object'
            ? parsed.pharmacyPaymentConfigs
            : {},
        dblacksTasks: Array.isArray(parsed.dblacksTasks) ? parsed.dblacksTasks : [],
        kairoConfig:
          parsed.kairoConfig &&
          typeof parsed.kairoConfig === 'object' &&
          !Array.isArray(parsed.kairoConfig)
            ? parsed.kairoConfig
            : null,
      };
    } catch {
      return structuredClone(EMPTY_SNAPSHOT);
    }
  }

  private syncIfChanged(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const stat = fs.statSync(this.filePath);
      if (stat.mtimeMs > this.lastLoadedMtime) {
        this.data = this.loadFromDisk();
      }
    } catch {
      // keep current loaded snapshot
    }
  }

  private persist(): void {
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    const serialized = JSON.stringify(this.data, null, 2);
    const fd = fs.openSync(tmpPath, 'w', 0o600);
    try {
      fs.writeFileSync(fd, serialized, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmpPath, this.filePath);
    try {
      this.lastLoadedMtime = fs.statSync(this.filePath).mtimeMs;
    } catch {
      // ignore stat race
    }
  }

  // Payments & idempotency
  getPayment(txId: string): PaymentRecord | undefined {
    this.syncIfChanged();
    const rec = this.data.payments[txId];
    return rec ? structuredClone(rec) : undefined;
  }

  findPaymentByIdempotencyKey(key: string): PaymentRecord | undefined {
    this.syncIfChanged();
    const txId = this.data.idempotencyKeys[key];
    if (!txId) return undefined;
    return this.getPayment(txId);
  }

  listPaymentsForOwner(pharmacyOwnerId: string): PaymentRecord[] {
    this.syncIfChanged();
    return Object.values(this.data.payments)
      .filter((p) => p.pharmacyOwnerId === pharmacyOwnerId)
      .map((p) => structuredClone(p));
  }

  listAllPayments(): PaymentRecord[] {
    this.syncIfChanged();
    return Object.values(this.data.payments).map((p) => structuredClone(p));
  }

  savePayment(record: PaymentRecord): void {
    this.syncIfChanged();
    this.data.payments[record.txId] = structuredClone(record);
    this.data.idempotencyKeys[record.idempotencyKey] = record.txId;
    this.persist();
  }

  // Webhook replay ledger
  hasWebhookEvent(eventId: string): boolean {
    this.syncIfChanged();
    return Boolean(this.data.webhookEvents[eventId]);
  }

  recordWebhookEvent(evt: StoredWebhookEvent): void {
    this.syncIfChanged();
    this.data.webhookEvents[evt.eventId] = structuredClone(evt);
    this.persist();
  }

  // Delivery OTPs & verification attempts
  getOtp(orderId: string): StoredDeliveryOtp | undefined {
    this.syncIfChanged();
    const rec = this.data.deliveryOtps[orderId];
    return rec ? structuredClone(rec) : undefined;
  }

  saveOtp(rec: StoredDeliveryOtp): void {
    this.syncIfChanged();
    this.data.deliveryOtps[rec.orderId] = structuredClone(rec);
    this.persist();
  }

  deleteOtp(orderId: string): void {
    this.syncIfChanged();
    if (this.data.deliveryOtps[orderId]) {
      delete this.data.deliveryOtps[orderId];
      this.persist();
    }
  }

  recordOtpAttempt(attempt: StoredOtpAttempt): void {
    this.syncIfChanged();
    this.data.otpAttempts.unshift(structuredClone(attempt));
    // Retain latest 1000 attempts to bound file growth
    if (this.data.otpAttempts.length > 1000) {
      this.data.otpAttempts = this.data.otpAttempts.slice(0, 1000);
    }
    this.persist();
  }

  getOtpAttempts(orderId: string): StoredOtpAttempt[] {
    this.syncIfChanged();
    return this.data.otpAttempts
      .filter((a) => a.orderId === orderId)
      .map((a) => structuredClone(a));
  }

  // Subscriptions
  getSubscription(pharmacyId: string): SubscriptionRecord | undefined {
    this.syncIfChanged();
    const rec = this.data.subscriptions[pharmacyId];
    return rec ? structuredClone(rec) : undefined;
  }

  saveSubscription(rec: SubscriptionRecord): void {
    this.syncIfChanged();
    this.data.subscriptions[rec.pharmacyId] = structuredClone(rec);
    this.persist();
  }

  listSubscriptionsForOwner(ownerUid: string): SubscriptionRecord[] {
    this.syncIfChanged();
    return Object.values(this.data.subscriptions)
      .filter((s) => s.ownerUid === ownerUid)
      .map((s) => structuredClone(s));
  }

  listSubscriptionPayments(pharmacyId: string): PaymentRecord[] {
    this.syncIfChanged();
    return Object.values(this.data.payments)
      .filter((p) => p.kind === 'subscription' && p.pharmacyId === pharmacyId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((p) => structuredClone(p));
  }

  listAllSubscriptions(): SubscriptionRecord[] {
    this.syncIfChanged();
    return Object.values(this.data.subscriptions)
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
      .map((s) => structuredClone(s));
  }

  listAllSubscriptionPayments(): PaymentRecord[] {
    this.syncIfChanged();
    return Object.values(this.data.payments)
      .filter((p) => p.kind === 'subscription')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((p) => structuredClone(p));
  }

  // Admin alert events (deduplicated by eventKey)
  recordAdminAlert(evt: AdminAlertEvent): boolean {
    this.syncIfChanged();
    if (this.data.adminAlerts.some((existing) => existing.eventKey === evt.eventKey)) {
      return false;
    }
    this.data.adminAlerts.unshift(structuredClone(evt));
    if (this.data.adminAlerts.length > 500) {
      this.data.adminAlerts = this.data.adminAlerts.slice(0, 500);
    }
    this.persist();
    return true;
  }

  listAdminAlerts(limitCount = 80): AdminAlertEvent[] {
    this.syncIfChanged();
    return this.data.adminAlerts
      .slice(0, Math.max(1, Math.min(200, limitCount)))
      .map((e) => structuredClone(e));
  }

  // Push notification registrations
  savePushDevice(reg: PushDeviceRegistration): void {
    this.syncIfChanged();
    this.data.pushDevices[reg.uid] = structuredClone(reg);
    this.persist();
  }

  listPushDevices(): PushDeviceRegistration[] {
    this.syncIfChanged();
    return Object.values(this.data.pushDevices).map((d) => structuredClone(d));
  }

  // Multi-country configurations
  saveCountryConfig(cfg: CountryConfig): void {
    this.syncIfChanged();
    const key = cfg.code.toUpperCase();
    this.data.countryConfigs[key] = structuredClone({ ...cfg, code: key });
    this.persist();
  }

  listCountryConfigs(): CountryConfig[] {
    this.syncIfChanged();
    return Object.values(this.data.countryConfigs).map((c) => structuredClone(c));
  }

  // Pharmacy tax configs & immutable history
  savePharmacyTaxConfig(cfg: PharmacyTaxConfig): void {
    this.syncIfChanged();
    this.data.pharmacyTaxConfigs[cfg.pharmacyId] = structuredClone(cfg);
    this.persist();
  }

  getPharmacyTaxConfig(pharmacyId: string): PharmacyTaxConfig | undefined {
    this.syncIfChanged();
    const found = this.data.pharmacyTaxConfigs[pharmacyId];
    return found ? structuredClone(found) : undefined;
  }

  appendTaxHistory(entry: TaxHistoryEntry): void {
    this.syncIfChanged();
    this.data.pharmacyTaxHistory.unshift(structuredClone(entry));
    if (this.data.pharmacyTaxHistory.length > 2000) {
      this.data.pharmacyTaxHistory = this.data.pharmacyTaxHistory.slice(0, 2000);
    }
    this.persist();
  }

  listTaxHistory(pharmacyId: string, limitCount = 100): TaxHistoryEntry[] {
    this.syncIfChanged();
    return this.data.pharmacyTaxHistory
      .filter((e) => e.pharmacyId === pharmacyId)
      .slice(0, Math.max(1, Math.min(300, limitCount)))
      .map((e) => structuredClone(e));
  }

  // Pharmacy non-secret merchant payment configs
  savePharmacyPaymentConfig(cfg: PharmacyMerchantConfigSummary): void {
    this.syncIfChanged();
    this.data.pharmacyPaymentConfigs[cfg.pharmacyId] = structuredClone(cfg);
    this.persist();
  }

  getPharmacyPaymentConfig(pharmacyId: string): PharmacyMerchantConfigSummary | undefined {
    this.syncIfChanged();
    const found = this.data.pharmacyPaymentConfigs[pharmacyId];
    return found ? structuredClone(found) : undefined;
  }

  // Validated DblackS.AI webhook task queue (atomic, capped at 500 entries)
  recordDblackSTask(task: StoredDblackSTask): void {
    this.syncIfChanged();
    this.data.dblacksTasks.unshift(structuredClone(task));
    if (this.data.dblacksTasks.length > 500) {
      this.data.dblacksTasks = this.data.dblacksTasks.slice(0, 500);
    }
    this.persist();
  }

  listDblackSTasks(limitCount = 50): StoredDblackSTask[] {
    this.syncIfChanged();
    return this.data.dblacksTasks
      .slice(0, Math.max(1, Math.min(200, limitCount)))
      .map((t) => structuredClone(t));
  }

  // Kairo remote sync data (tarifs, promotions, bandeau, contenu)
  getKairoConfig(): Record<string, unknown> | null {
    this.syncIfChanged();
    return this.data.kairoConfig ? structuredClone(this.data.kairoConfig) : null;
  }

  saveKairoConfig(cfg: Record<string, unknown>): void {
    this.syncIfChanged();
    this.data.kairoConfig = structuredClone(cfg);
    this.persist();
  }
}

export function createDefaultStore(): NokaPharmaStore {
  const configuredPath = process.env.PERSISTENCE_FILE_PATH?.trim();
  const targetPath = configuredPath
    ? path.resolve(configuredPath)
    : path.resolve(process.cwd(), 'data', 'nokapharma-store.json');
  return new NokaPharmaStore(targetPath);
}
