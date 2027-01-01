import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Bike,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  Globe2,
  LocateFixed,
  MapPin,
  Minus,
  Plus,
  Receipt,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetchJson } from '../lib/apiClient';
import {
  computeOrderTaxes,
  DEFAULT_COUNTRIES_CONFIG,
  formatMoney,
  groupCartItemsByPharmacy,
  resolveAvailablePaymentMethods,
  resolvePharmacyCountry,
  type CartPharmacyGroup,
  type ResolvedCheckoutPaymentOption,
} from '../lib/countryEngine';
import {
  getMedicationStockState,
  getPaymentProviderName,
  MOBILE_MONEY_META,
  PAYMENT_STATUS_META,
} from '../lib/format';
import {
  fetchPublicPaymentConfig,
  launchKkiapayCheckout,
} from '../lib/kkiapayWidget';
import type { GeoPoint } from '../hooks/useLiveLocation';
import type {
  KkiapayVerifyResponse,
  PaymentFlowType,
  PaymentInitResponse,
  PaymentManualSubmitResponse,
  PaymentPublicConfigResponse,
  PaymentSandboxConfirmResponse,
  PaymentStatusResponse,
  TaxBreakdownSnapshot,
} from '../shared/apiContracts';
import type {
  CartItem,
  CountryConfig,
  DeliveryMode,
  MobileMoneyProvider,
  PaymentSessionState,
  PrescriptionRecord,
} from '../types';

export interface SubmitOrderGroupPayload {
  pharmacyId: string;
  items: CartItem[];
  deliveryMode: DeliveryMode;
  patientName: string;
  patientPhone: string;
  deliveryAddress: string;
  paymentMethod: MobileMoneyProvider;
  paymentFlow: PaymentFlowType;
  countryCode: string;
  currency: string;
  taxSnapshot: TaxBreakdownSnapshot;
  nokaCommissionXof: 0;
  manualTransferRef?: string;
  manualReceiverPhone?: string;
  checkoutBatchId?: string;
  prescriptionId?: string;
  paymentSession: PaymentSessionState;
}

interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
  items: CartItem[];
  prescriptions: PrescriptionRecord[];
  countryConfigs?: CountryConfig[];
  disabledProviders?: MobileMoneyProvider[];
  onGoToPrescriptions: (prefill?: { pharmacyId: string; medicationNames: string }) => void;
  onUpdateQty: (medicationId: string, delta: number) => void;
  onRemoveItem: (medicationId: string) => void;
  onSubmitOrder: (payload: SubmitOrderGroupPayload) => Promise<{ orderId: string; reference: string } | null>;
  onPaymentConfirmed: (
    orderId: string,
    txId: string,
    receiptNumber: string,
    mode: 'live' | 'sandbox'
  ) => Promise<void>;
  onManualTransferSubmitted?: (orderId: string, txId: string, transferRef: string) => Promise<void>;
  onOpenLegal?: () => void;
  defaultName: string;
  userPosition?: GeoPoint;
  gpsError?: string | null;
  onCaptureLocation?: () => void;
}

interface ActiveCheckoutSession {
  orderId: string;
  reference: string;
  pharmacyId: string;
  pharmacyName: string;
  countryCode: string;
  currency: string;
  paymentFlow: PaymentFlowType;
  manualReceiverPhone?: string;
  manualAccountName?: string;
  manualTransferRef?: string;
  customMethodLabel?: string;
  taxSnapshot: TaxBreakdownSnapshot;
  session: PaymentSessionState;
}

function getSafeExternalUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:') return u.toString();
    if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) {
      return u.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function makeUuidLike(prefix = 'idem'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
}

export function CartDrawer({
  open,
  onClose,
  items,
  prescriptions,
  countryConfigs = DEFAULT_COUNTRIES_CONFIG,
  disabledProviders = [],
  onGoToPrescriptions,
  onUpdateQty,
  onRemoveItem,
  onSubmitOrder,
  onPaymentConfirmed,
  onManualTransferSubmitted,
  onOpenLegal,
  defaultName,
  userPosition,
  gpsError,
  onCaptureLocation,
}: CartDrawerProps) {
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('delivery');
  const [patientName, setPatientName] = useState(defaultName);
  const [patientPhone, setPatientPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [selectedRxByPharmacy, setSelectedRxByPharmacy] = useState<Record<string, string>>({});
  const [selectedProviderByPharmacy, setSelectedProviderByPharmacy] = useState<
    Record<string, string>
  >({});
  const [manualRefByPharmacy, setManualRefByPharmacy] = useState<Record<string, string>>({});
  const [manualRefByTx, setManualRefByTx] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [busyTxId, setBusyTxId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [publicPayConfig, setPublicPayConfig] = useState<PaymentPublicConfigResponse | null>(null);
  const [activeSessions, setActiveSessions] = useState<ActiveCheckoutSession[]>([]);

  const idempotencyKeysRef = useRef<Record<string, string>>({});

  useEffect(() => {
    if (defaultName && !patientName) {
      setPatientName(defaultName);
    }
  }, [defaultName, patientName]);

  useEffect(() => {
    if (!open) return;
    fetchPublicPaymentConfig(true).then((cfg) => {
      if (cfg) {
        setPublicPayConfig(cfg);
      }
    });
  }, [open]);

  const groups = useMemo(() => groupCartItemsByPharmacy(items), [items]);
  const isMultiPharmacy = groups.length > 1;

  // Enrich each pharmacy group with resolved country, taxes, and allowed payment options
  const resolvedGroups = useMemo(() => {
    return groups.map((group) => {
      const country = resolvePharmacyCountry(group.pharmacy, countryConfigs);
      const deliveryFee =
        deliveryMode === 'delivery' ? Math.max(0, group.pharmacy.deliveryFeeXof || 0) : 0;
      const taxSnapshot = computeOrderTaxes({
        items: group.items.map((i) => ({
          priceXof: i.medication.priceXof,
          quantity: i.quantity,
          category: i.medication.category,
          taxExempt: i.medication.taxExempt,
          taxCategory: i.medication.taxCategory,
        })),
        deliveryFee,
        deliveryMode,
        country,
        pharmacyTaxConfig: group.pharmacy.taxConfig || null,
        currency: group.pharmacy.currency || country.currency,
      });

      const serverProviders = publicPayConfig?.providers || {
        ...(publicPayConfig?.kkiapay
          ? {
              kkiapay: {
                enabled: publicPayConfig.kkiapay.enabled,
                sandbox: publicPayConfig.kkiapay.sandbox,
                integrationMode: 'api_gateway' as const,
              },
            }
          : {}),
        ...(publicPayConfig?.fedapay
          ? {
              fedapay: {
                enabled: publicPayConfig.fedapay.enabled,
                sandbox: publicPayConfig.fedapay.sandbox,
                integrationMode: 'api_gateway' as const,
              },
            }
          : {}),
      };

      const availableOptions = resolveAvailablePaymentMethods({
        country,
        pharmacy: group.pharmacy,
        platformDisabledProviders: disabledProviders,
        serverProviders,
      });

      // Pick best default: user choice if still valid, else configured API gateway, else manual, else COD
      const savedKey = selectedProviderByPharmacy[group.pharmacyId];
      const chosenOption: ResolvedCheckoutPaymentOption | null =
        (savedKey
          ? availableOptions.find((o) => (o.id || o.provider) === savedKey)
          : undefined) ||
        availableOptions.find((o) => o.flow === 'api_gateway' && o.apiConfigured) ||
        availableOptions.find((o) => o.flow === 'manual_transfer') ||
        availableOptions.find((o) => o.flow === 'cash_on_delivery') ||
        availableOptions[0] ||
        null;

      const approvedRx = prescriptions.filter(
        (rx) => rx.status === 'approved' && rx.pharmacyId === group.pharmacyId
      );
      const selectedRxId =
        selectedRxByPharmacy[group.pharmacyId] &&
        approvedRx.some((r) => r.id === selectedRxByPharmacy[group.pharmacyId])
          ? selectedRxByPharmacy[group.pharmacyId]
          : approvedRx[0]?.id || '';
      const rxBlocked = group.requiresPrescription && !selectedRxId;

      return {
        group,
        country,
        taxSnapshot,
        availableOptions,
        chosenOption,
        approvedRx,
        selectedRxId,
        rxBlocked,
      };
    });
  }, [
    groups,
    countryConfigs,
    deliveryMode,
    publicPayConfig,
    disabledProviders,
    selectedProviderByPharmacy,
    prescriptions,
    selectedRxByPharmacy,
  ]);

  // Pre-fill international phone prefix from the first pharmacy country when empty
  useEffect(() => {
    if (!open || resolvedGroups.length === 0) return;
    if (!patientPhone.trim()) {
      setPatientPhone(`${resolvedGroups[0].country.phonePrefix} `);
    }
  }, [open, resolvedGroups, patientPhone]);

  if (!open) return null;

  const hasExpiredItems = groups.some((g) => g.expiredItems.length > 0);
  const anyRxBlocked = resolvedGroups.some((rg) => rg.rxBlocked);
  const anyNoPaymentOption = resolvedGroups.some((rg) => !rg.chosenOption);
  const anyCountryUnavailable = resolvedGroups.some((rg) => rg.country.active === false);
  const sameCurrency =
    resolvedGroups.length > 0 &&
    resolvedGroups.every((rg) => rg.taxSnapshot.currency === resolvedGroups[0].taxSnapshot.currency);

  const totalByCurrency = resolvedGroups.reduce<Record<string, number>>((acc, rg) => {
    const cur = rg.taxSnapshot.currency;
    acc[cur] = (acc[cur] || 0) + rg.taxSnapshot.total;
    return acc;
  }, {});

  const copyText = (key: string, value: string) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(value).catch(() => {});
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
  };

  const updateSessionRecord = (
    txId: string,
    patch: Partial<PaymentSessionState>,
    extra?: Partial<ActiveCheckoutSession>
  ) => {
    setActiveSessions((prev) =>
      prev.map((item) =>
        item.session.txId === txId
          ? {
              ...item,
              ...(extra || {}),
              session: {
                ...item.session,
                ...patch,
                updatedAtIso: patch.updatedAtIso || new Date().toISOString(),
              },
            }
          : item
      )
    );
  };

  const refreshPaymentStatus = async (item: ActiveCheckoutSession) => {
    setBusyTxId(item.session.txId);
    setErrorMsg(null);
    try {
      const data = await apiFetchJson<PaymentStatusResponse>(
        `/api/payments/${encodeURIComponent(item.session.txId)}/status`,
        { auth: 'required' }
      );
      const p = data.payment;
      const receiptNumber = p.receipt?.receiptNumber || p.receiptNumber;
      updateSessionRecord(item.session.txId, {
        status: p.status,
        mode: p.mode,
        receiptNumber,
        checkoutUrl: p.checkoutUrl,
        updatedAtIso: p.updatedAt || new Date().toISOString(),
      });
      if (p.status === 'confirmed' && receiptNumber) {
        await onPaymentConfirmed(item.orderId, item.session.txId, receiptNumber, p.mode);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Vérification du statut impossible.');
    } finally {
      setBusyTxId(null);
    }
  };

  const handleSandboxConfirm = async (item: ActiveCheckoutSession) => {
    setBusyTxId(item.session.txId);
    setErrorMsg(null);
    try {
      const data = await apiFetchJson<PaymentSandboxConfirmResponse>(
        `/api/payments/${encodeURIComponent(item.session.txId)}/confirm-sandbox`,
        { method: 'POST', auth: 'required' }
      );
      const p = data.payment;
      const receiptNumber = p.receipt?.receiptNumber || p.receiptNumber;
      updateSessionRecord(item.session.txId, {
        status: p.status,
        receiptNumber,
        mode: p.mode,
        updatedAtIso: p.updatedAt || new Date().toISOString(),
      });
      if (p.status === 'confirmed' && receiptNumber) {
        await onPaymentConfirmed(item.orderId, item.session.txId, receiptNumber, 'sandbox');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Confirmation sandbox refusée par le serveur.'
      );
    } finally {
      setBusyTxId(null);
    }
  };

  const handleSubmitManualRef = async (item: ActiveCheckoutSession) => {
    const ref = (manualRefByTx[item.session.txId] || '').trim();
    if (ref.length < 3) {
      setErrorMsg('Indiquez la référence du transfert Mobile Money (au moins 3 caractères).');
      return;
    }
    setBusyTxId(item.session.txId);
    setErrorMsg(null);
    try {
      const resp = await apiFetchJson<PaymentManualSubmitResponse>(
        `/api/payments/${encodeURIComponent(item.session.txId)}/mark-manual-submitted`,
        {
          method: 'POST',
          auth: 'required',
          body: { transferRef: ref },
        }
      );
      updateSessionRecord(
        item.session.txId,
        {
          status: resp.payment.status,
          instructions: resp.message,
          updatedAtIso: resp.payment.updatedAt || new Date().toISOString(),
        },
        { manualTransferRef: ref }
      );
      if (onManualTransferSubmitted) {
        await onManualTransferSubmitted(item.orderId, item.session.txId, ref);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Impossible d’enregistrer la référence de transfert.'
      );
    } finally {
      setBusyTxId(null);
    }
  };

  const handleOpenKkiapayWidget = async (item: ActiveCheckoutSession) => {
    if (!publicPayConfig?.kkiapay.publicKey) return;
    setBusyTxId(item.session.txId);
    setErrorMsg(null);
    try {
      await launchKkiapayCheckout({
        amount: item.session.amountXof,
        phone: patientPhone,
        name: patientName || 'Client NokaPharma',
        orderRef: item.reference,
        publicKey: publicPayConfig.kkiapay.publicKey,
        sandbox: publicPayConfig.kkiapay.sandbox,
        onSuccess: async (transactionId) => {
          try {
            const resp = await apiFetchJson<KkiapayVerifyResponse>(
              `/api/payments/${encodeURIComponent(item.session.txId)}/verify-kkiapay`,
              {
                method: 'POST',
                auth: 'required',
                body: { transactionId },
              }
            );
            const p = resp.payment;
            const receiptNumber = p.receipt?.receiptNumber || p.receiptNumber;
            updateSessionRecord(item.session.txId, {
              status: p.status,
              receiptNumber,
              mode: p.mode,
              message: resp.message,
              updatedAtIso: p.updatedAt || new Date().toISOString(),
            });
            if (resp.verified && p.status === 'confirmed' && receiptNumber) {
              await onPaymentConfirmed(item.orderId, item.session.txId, receiptNumber, p.mode);
            }
          } catch (err) {
            setErrorMsg(
              err instanceof Error
                ? err.message
                : `Paiement reçu (${transactionId}), vérification serveur en attente.`
            );
          } finally {
            setBusyTxId(null);
          }
        },
        onFailed: () => {
          setErrorMsg(`Le paiement Kkiapay pour ${item.pharmacyName} a été annulé ou refusé.`);
          setBusyTxId(null);
        },
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Impossible d’ouvrir le widget Kkiapay.'
      );
      setBusyTxId(null);
    }
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (hasExpiredItems) {
      setErrorMsg('Retirez les produits périmés bloqués avant de poursuivre.');
      return;
    }
    if (anyRxBlocked) {
      setErrorMsg('Une ordonnance validée par la pharmacie concernée est obligatoire.');
      return;
    }
    if (anyNoPaymentOption) {
      setErrorMsg('Une des officines n’a aucun moyen de paiement actif disponible dans son pays.');
      return;
    }

    const trimmedName = (patientName || defaultName).trim();
    const digits = patientPhone.replace(/\D/g, '');
    const needsPhone = resolvedGroups.some((rg) => rg.chosenOption?.requiresPhoneInput !== false);
    if (trimmedName.length < 2) {
      setErrorMsg('Veuillez indiquer le nom du destinataire.');
      return;
    }
    if (needsPhone && digits.length < 7) {
      setErrorMsg('Veuillez saisir un numéro de téléphone valide.');
      return;
    }
    if (deliveryMode === 'delivery' && deliveryAddress.trim().length < 5) {
      setErrorMsg('Veuillez préciser le quartier ou repère de livraison.');
      return;
    }

    setSubmitting(true);
    const checkoutBatchId = isMultiPharmacy ? `batch-${Date.now().toString(36)}` : undefined;
    const createdSessions: ActiveCheckoutSession[] = [];

    try {
      for (const rg of resolvedGroups) {
        const option = rg.chosenOption;
        if (!option) continue;
        const phId = rg.group.pharmacyId;
        if (!idempotencyKeysRef.current[phId]) {
          idempotencyKeysRef.current[phId] = makeUuidLike(`idem-${phId}`);
        }
        const suffix = String(Math.floor(100 + Math.random() * 900));
        const tsPart = String(Date.now()).slice(-5);
        const orderId = `ord-${Date.now().toString(36)}-${suffix}`;
        const orderRef = `NK-${new Date().getFullYear()}-${tsPart}${suffix.slice(0, 1)}`;
        const initialManualRef = (manualRefByPharmacy[phId] || '').trim() || undefined;

        const initData = await apiFetchJson<PaymentInitResponse>('/api/payments/initialize', {
          method: 'POST',
          auth: 'required',
          body: {
            idempotencyKey: idempotencyKeysRef.current[phId],
            orderId,
            orderRef,
            provider: option.provider,
            paymentFlow: option.flow,
            amountXof: rg.taxSnapshot.total,
            customerPhone: patientPhone.trim() || '+00000000',
            countryCode: rg.country.code,
            currency: rg.taxSnapshot.currency,
            pharmacyId: phId,
            pharmacyOwnerId: rg.group.pharmacy.ownerId,
            deliveryMode,
            ...(option.flow === 'manual_transfer' && initialManualRef
              ? { manualTransferRef: initialManualRef }
              : {}),
            ...(option.id ? { manualMethodId: option.id } : {}),
            items: rg.group.items.map((i) => ({
              medicationId: i.medication.id,
              quantity: i.quantity,
              taxExempt: Boolean(i.medication.taxExempt),
              taxCategory: i.medication.taxExempt ? 'exempt' : i.medication.taxCategory || 'standard',
            })),
          },
        });

        const p = initData.payment;
        const authoritativeTaxSnapshot = p.taxSnapshot || rg.taxSnapshot;
        const session: PaymentSessionState = {
          txId: p.txId,
          orderId: p.orderId,
          orderRef: p.orderRef,
          provider: p.provider,
          paymentFlow: p.paymentFlow || option.flow,
          countryCode: p.countryCode || rg.country.code,
          currency: p.currency || rg.taxSnapshot.currency,
          amountXof: p.amountXof,
          taxTotalXof: p.taxTotalXof ?? authoritativeTaxSnapshot.taxTotal,
          nokaCommissionXof: 0,
          status: p.status,
          mode: p.mode,
          receiptNumber: p.receipt?.receiptNumber || p.receiptNumber,
          checkoutUrl: initData.checkoutUrl || p.checkoutUrl,
          instructions: initData.instructions,
          manualReceiverPhone: p.manualReceiverPhone || option.manualPhone,
          manualTransferRef: p.manualTransferRef || initialManualRef,
          updatedAtIso: p.updatedAt || new Date().toISOString(),
        };

        const orderResult = await onSubmitOrder({
          pharmacyId: phId,
          items: rg.group.items,
          deliveryMode,
          patientName: trimmedName,
          patientPhone: patientPhone.trim() || 'Non requis (carte)',
          deliveryAddress:
            deliveryMode === 'delivery' ? deliveryAddress.trim() : 'Retrait au comptoir prioritaire',
          paymentMethod: option.provider,
          paymentFlow: p.paymentFlow || option.flow,
          countryCode: p.countryCode || rg.country.code,
          currency: p.currency || rg.taxSnapshot.currency,
          taxSnapshot: authoritativeTaxSnapshot,
          nokaCommissionXof: 0,
          manualTransferRef: p.manualTransferRef || initialManualRef,
          manualReceiverPhone: p.manualReceiverPhone || option.manualPhone,
          checkoutBatchId,
          prescriptionId: rg.group.requiresPrescription ? rg.selectedRxId : undefined,
          paymentSession: session,
        });

        if (orderResult) {
          createdSessions.push({
            orderId: orderResult.orderId,
            reference: orderResult.reference,
            pharmacyId: phId,
            pharmacyName: rg.group.pharmacy.name,
            countryCode: p.countryCode || rg.country.code,
            currency: p.currency || rg.taxSnapshot.currency,
            paymentFlow: p.paymentFlow || option.flow,
            manualReceiverPhone: p.manualReceiverPhone || option.manualPhone,
            manualAccountName: option.manualAccountName,
            manualTransferRef: p.manualTransferRef || initialManualRef,
            customMethodLabel: option.customMethodLabel,
            taxSnapshot: authoritativeTaxSnapshot,
            session,
          });
          delete idempotencyKeysRef.current[phId];
        }
      }

      if (createdSessions.length > 0) {
        setActiveSessions(createdSessions);
      }
    } catch (err) {
      if (createdSessions.length > 0) {
        setActiveSessions(createdSessions);
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Erreur réseau lors de l’initialisation du paiement serveur.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseDrawer = () => {
    setActiveSessions([]);
    setErrorMsg(null);
    onClose();
  };

  const downloadReceipt = (item: ActiveCheckoutSession) => {
    const rec = item.session.receiptNumber;
    if (!rec) return;
    const t = item.taxSnapshot;
    const text = [
      'RECU OFFICIEL NOKAPHARMA',
      '========================',
      `Numero de recu       : ${rec}`,
      `Officine             : ${item.pharmacyName} (${item.countryCode})`,
      `Commande             : ${item.reference}`,
      `Transaction          : ${item.session.txId}`,
      `Moyen de paiement    : ${item.customMethodLabel || getPaymentProviderName(item.session.provider)} (${item.paymentFlow})`,
      `Sous-total HT        : ${formatMoney(t.subtotal, item.currency)}`,
      `Taxes (TVA/Add.)     : ${formatMoney(t.taxTotal, item.currency)}`,
      `Livraison            : ${formatMoney(t.deliveryFee, item.currency)}`,
      `Commission NokaPharma: ${formatMoney(0, item.currency)} (0 %)`,
      `Total TTC            : ${formatMoney(item.session.amountXof, item.currency)}`,
      `Mode                 : ${item.session.mode === 'live' ? 'Paiement confirme' : 'Test sandbox'}`,
      `Date                 : ${item.session.updatedAtIso}`,
    ].join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `recu-${rec}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const renderTaxBreakdown = (tax: TaxBreakdownSnapshot, currency: string) => (
    <details className="rounded-xl border border-[#E3EAE6] bg-white px-3 py-2 text-xs dark:border-[#1E3B37] dark:bg-[#0D1E1C]">
      <summary className="flex cursor-pointer items-center justify-between font-semibold text-[#0E2421] dark:text-[#ECF4F2]">
        <span>Détail du prix</span>
        <span className="font-mono font-bold tabular-nums">
          {formatMoney(tax.total, currency)}
        </span>
      </summary>
      <div className="mt-2 space-y-1 border-t border-[#EEF3F1] pt-2 text-[11px] dark:border-[#1A312E]">
        <div className="flex justify-between">
          <span className="text-[#5E7470]">Médicaments</span>
          <span className="font-mono font-semibold tabular-nums">{formatMoney(tax.subtotal, currency)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#5E7470]">
            Livraison{tax.deliveryTaxApplied ? ` (+TVA ${formatMoney(tax.deliveryTaxAmount, currency)})` : ''}
          </span>
          <span className="font-mono font-semibold tabular-nums">
            {tax.deliveryFee === 0 ? 'Gratuit' : formatMoney(tax.deliveryFee, currency)}
          </span>
        </div>
        {tax.vatAmount > 0 && (
          <div className="flex justify-between">
            <span className="text-[#5E7470]">TVA ({tax.vatRatePercent}%)</span>
            <span className="font-mono font-semibold tabular-nums">{formatMoney(tax.vatAmount, currency)}</span>
          </div>
        )}
        {tax.additionalTaxAmount > 0 && (
          <div className="flex justify-between">
            <span className="text-[#5E7470]">
              {tax.additionalTaxLabel} ({tax.additionalTaxRatePercent}%)
            </span>
            <span className="font-mono font-semibold tabular-nums">
              {formatMoney(tax.additionalTaxAmount, currency)}
            </span>
          </div>
        )}
        <div className="flex justify-between text-emerald-700 dark:text-emerald-300">
          <span className="font-semibold">Frais NokaPharma</span>
          <span className="font-mono font-bold tabular-nums">0</span>
        </div>
        <div className="flex justify-between border-t border-[#E3EAE6] pt-1.5 text-xs font-bold dark:border-[#1E3B37]">
          <span>Total à payer</span>
          <span className="font-mono tabular-nums">{formatMoney(tax.total, currency)}</span>
        </div>
      </div>
    </details>
  );

  const renderPaymentIcon = (opt: ResolvedCheckoutPaymentOption) => {
    if (opt.flow === 'cash_on_delivery') return <Banknote className="h-3.5 w-3.5 shrink-0" />;
    if (opt.provider === 'card') return <CreditCard className="h-3.5 w-3.5 shrink-0" />;
    return (
      <span
        className="h-2.5 w-2.5 shrink-0 rounded-full"
        style={{ backgroundColor: MOBILE_MONEY_META[opt.provider]?.color || '#052E2B' }}
      />
    );
  };

  const renderOptionBadge = (opt: ResolvedCheckoutPaymentOption) => {
    if (opt.flow === 'cash_on_delivery') {
      return (
        <span className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
          Payer à la livraison
        </span>
      );
    }
    if (opt.flow === 'manual_transfer') {
      return (
        <span className="text-[11px] font-medium text-amber-900 dark:text-amber-300">
          Transfert Mobile Money
        </span>
      );
    }
    if (!opt.apiConfigured) {
      return (
        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
          Bientôt disponible
        </span>
      );
    }
    return (
      <span className="text-[11px] font-medium text-sky-800 dark:text-sky-300">
        {opt.sandbox ? 'Mode test' : 'Paiement en ligne'}
      </span>
    );
  };

  const renderPharmacyGroup = (
    rg: (typeof resolvedGroups)[number],
    index: number
  ) => {
    const g: CartPharmacyGroup = rg.group;
    const chosen = rg.chosenOption;
    return (
      <div
        key={g.pharmacyId}
        className="space-y-3 rounded-2xl border border-[#DCE5E1] bg-[#F8FAF9] p-4 dark:border-[#1E3B37] dark:bg-[#091514]"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wide text-[#052E2B] dark:text-[#D9F976]">
              <Globe2 className="h-3.5 w-3.5" />
              {isMultiPharmacy ? `Commande ${index + 1}/${resolvedGroups.length} · ` : ''}
              {rg.country.name} ({rg.taxSnapshot.currency})
            </p>
            <p className="truncate text-sm font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              {g.pharmacy.name}
            </p>
            <p className="text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
              {g.pharmacy.district}, {g.pharmacy.city} · ~{g.pharmacy.deliveryTimeMin} min
            </p>
          </div>
          {g.pharmacy.merchantVerified && (
            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              Vérifiée
            </span>
          )}
        </div>

        {rg.country.active === false && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-semibold text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Service temporairement indisponible en {rg.country.name}. Retirez ces articles pour continuer votre commande.
            </span>
          </div>
        )}

        {/* Prescription gate per pharmacy */}
        {g.requiresPrescription && (
          <div
            className={`rounded-xl border p-3 text-[11px] ${
              rg.rxBlocked
                ? 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-200'
            }`}
          >
            <div className="flex items-start gap-2">
              <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <div className="flex-1">
                <p className="font-bold">
                  {rg.rxBlocked
                    ? 'Ordonnance validée requise pour cette officine'
                    : 'Ordonnance validée associée'}
                </p>
                {rg.rxBlocked ? (
                  <button
                    type="button"
                    onClick={() => {
                      const rxMeds = g.items
                        .filter((i) => i.medication.requiresPrescription)
                        .map((i) => `${i.medication.name} ${i.medication.dosage}`.trim())
                        .join(', ');
                      handleCloseDrawer();
                      onGoToPrescriptions({
                        pharmacyId: g.pharmacyId,
                        medicationNames: rxMeds,
                      });
                    }}
                    className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-rose-700 px-3 py-1.5 font-bold text-white transition hover:bg-rose-800"
                  >
                    <FileText className="h-3 w-3" />
                    Envoyer l’ordonnance ({g.pharmacy.name})
                  </button>
                ) : (
                  <select
                    value={rg.selectedRxId}
                    onChange={(e) =>
                      setSelectedRxByPharmacy((prev) => ({
                        ...prev,
                        [g.pharmacyId]: e.target.value,
                      }))
                    }
                    className="mt-1.5 w-full rounded-lg border border-emerald-300 bg-white px-2 py-1 text-[11px] text-[#0E2421] dark:bg-[#0D1E1C] dark:text-[#ECF4F2]"
                  >
                    {rg.approvedRx.map((rx) => (
                      <option key={rx.id} value={rx.id}>
                        {rx.reference} — {rx.medicationNames}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          </div>
        )}

        {g.expiredItems.length > 0 && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 p-2.5 text-[11px] font-semibold text-rose-800">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Produit périmé détecté dans {g.pharmacy.name}. Retirez-le pour commander.
          </div>
        )}

        {/* Group items */}
        <div className="divide-y divide-[#E3EAE6] rounded-xl bg-white px-3 dark:divide-[#1A312E] dark:bg-[#0D1E1C]">
          {g.items.map(({ medication, quantity }) => (
            <div key={medication.id} className="flex items-start justify-between gap-2.5 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                  {medication.name}
                </p>
                <p className="text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
                  {formatMoney(medication.priceXof, rg.taxSnapshot.currency)} × {quantity}
                  {medication.taxExempt ? ' · Exonéré' : ''}
                  {medication.requiresPrescription ? (
                    <>
                      {' · '}
                      <button
                        type="button"
                        onClick={() => {
                          const rxMeds = g.items
                            .filter((i) => i.medication.requiresPrescription)
                            .map((i) => `${i.medication.name} ${i.medication.dosage}`.trim())
                            .join(', ');
                          handleCloseDrawer();
                          onGoToPrescriptions({
                            pharmacyId: g.pharmacyId,
                            medicationNames: rxMeds || `${medication.name} ${medication.dosage}`.trim(),
                          });
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900 underline-offset-2 hover:bg-amber-200 dark:bg-amber-950/70 dark:text-amber-200"
                      >
                        <FileText className="h-2.5 w-2.5" />
                        Ordonnance
                      </button>
                    </>
                  ) : null}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => onUpdateQty(medication.id, -1)}
                  className="flex h-6.5 w-6.5 items-center justify-center rounded-lg border border-[#DCE5E1] dark:border-[#21403C]"
                  aria-label="Réduire"
                >
                  <Minus className="h-3 w-3" />
                </button>
                <span className="w-5 text-center font-mono text-[11px] font-bold">{quantity}</span>
                <button
                  type="button"
                  onClick={() => onUpdateQty(medication.id, 1)}
                  className="flex h-6.5 w-6.5 items-center justify-center rounded-lg border border-[#DCE5E1] dark:border-[#21403C]"
                  aria-label="Augmenter"
                >
                  <Plus className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveItem(medication.id)}
                  className="flex h-6.5 w-6.5 items-center justify-center text-[#7E948F] hover:text-rose-600"
                  aria-label="Retirer"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Payment method picker filtered by country + pharmacy + admin */}
        <div className="space-y-2">
          <p className="text-[11px] font-bold text-[#0E2421] dark:text-[#ECF4F2]">
            Moyen de paiement ({rg.country.name})
          </p>
          {rg.availableOptions.length === 0 ? (
            <p className="rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] font-medium text-amber-900">
              Aucun moyen de paiement activé pour cette officine dans {rg.country.name}. Contactez la pharmacie.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {rg.availableOptions.map((opt) => {
                const optionKey = opt.id || opt.provider;
                const chosenKey = chosen ? chosen.id || chosen.provider : '';
                const active = chosenKey === optionKey;
                const meta = MOBILE_MONEY_META[opt.provider];
                return (
                  <button
                    key={optionKey}
                    type="button"
                    onClick={() =>
                      setSelectedProviderByPharmacy((prev) => ({
                        ...prev,
                        [g.pharmacyId]: optionKey,
                      }))
                    }
                    className={`flex flex-col items-start gap-1 rounded-xl border px-3 py-2 text-left transition ${
                      active
                        ? 'border-[#052E2B] bg-[#EAF5DE] dark:border-[#D9F976] dark:bg-[#17332C]'
                        : 'border-[#DCE5E1] bg-white dark:border-[#21403C] dark:bg-[#0D1E1C]'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1.5">
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        {renderPaymentIcon(opt)}
                        <span className="truncate text-[11.5px] font-bold">
                          {opt.customMethodLabel || meta?.shortLabel || opt.label}
                        </span>
                      </span>
                    </div>
                    {renderOptionBadge(opt)}
                  </button>
                );
              })}
            </div>
          )}

          {chosen && (
            <div className="space-y-2 rounded-xl border border-[#DCE5E1] bg-white p-2.5 text-[11px] dark:border-[#1E3B37] dark:bg-[#0D1E1C]">
              <p className="text-[#4C6460] dark:text-[#A4C0BA]">{chosen.honestNotice}</p>
              {chosen.flow === 'manual_transfer' && chosen.manualPhone && (
                <div className="space-y-1.5 rounded-lg bg-amber-50 p-2.5 text-amber-950 dark:bg-amber-950/40 dark:text-amber-200">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">
                      Compte {chosen.customMethodLabel || getPaymentProviderName(chosen.provider)} :{' '}
                      <strong className="font-mono">{chosen.manualPhone}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText(g.pharmacyId, chosen.manualPhone!)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-200/80 px-2 py-0.5 text-[10px] font-bold dark:bg-amber-900"
                    >
                      <Copy className="h-3 w-3" />
                      {copiedKey === g.pharmacyId ? 'Copié' : 'Copier'}
                    </button>
                  </div>
                  {chosen.manualAccountName && (
                    <p className="text-[10.5px]">Titulaire : {chosen.manualAccountName}</p>
                  )}
                  {chosen.manualInstructions && (
                    <p className="text-[10.5px] opacity-90">{chosen.manualInstructions}</p>
                  )}
                  <input
                    type="text"
                    value={manualRefByPharmacy[g.pharmacyId] || ''}
                    onChange={(e) =>
                      setManualRefByPharmacy((prev) => ({
                        ...prev,
                        [g.pharmacyId]: e.target.value,
                      }))
                    }
                    placeholder="Référence de transfert (optionnel maintenant)"
                    className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-[#0E2421] outline-none dark:border-amber-800 dark:bg-[#091514] dark:text-[#ECF4F2]"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {renderTaxBreakdown(rg.taxSnapshot, rg.taxSnapshot.currency)}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
      <div
        className="fixed inset-0 bg-black/45 backdrop-blur-xs"
        onClick={handleCloseDrawer}
      />
      <aside className="relative z-10 flex h-dvh w-full max-w-[500px] flex-col border-l border-[#DCE5E1] bg-white shadow-2xl dark:border-[#1E3B37] dark:bg-[#0D1E1C]">
        <div className="flex items-center justify-between border-b border-[#E3EAE6] px-4 pb-3.5 pt-[max(env(safe-area-inset-top),14px)] sm:px-6 sm:py-4 dark:border-[#1E3B37]">
          <div className="flex min-w-0 items-center gap-2.5">
            <ShoppingBag className="h-5 w-5 shrink-0 text-[#052E2B] dark:text-[#D9F976]" />
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold text-[#0E2421] sm:text-lg dark:text-[#ECF4F2]">
                Votre commande
              </h2>
              {isMultiPharmacy && activeSessions.length === 0 && (
                <p className="truncate text-xs text-emerald-700 dark:text-[#D9F976]">
                  {resolvedGroups.length} pharmacies · 1 commande par pharmacie
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={handleCloseDrawer}
            className="flex h-10 w-10 items-center justify-center rounded-full text-[#5E7470] hover:bg-[#F2F6F4] dark:hover:bg-[#17312E]"
            aria-label="Fermer le panier"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {activeSessions.length > 0 ? (
          <div className="flex flex-1 flex-col space-y-4 overflow-y-auto p-5 sm:p-6">
            <div className="rounded-2xl bg-[#F4F6F5] px-4 py-3 text-xs text-[#4C6460] dark:bg-[#091514] dark:text-[#A4C0BA]">
              <p className="text-sm font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                {activeSessions.length === 1
                  ? 'Merci, votre commande est enregistrée !'
                  : `${activeSessions.length} commandes enregistrées (1 par pharmacie)`}
              </p>
              <p className="mt-0.5">
                La pharmacie va la préparer rapidement. Vous pouvez suivre l’avancement à tout moment.
              </p>
            </div>

            {errorMsg && (
              <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {errorMsg}
              </p>
            )}

            {activeSessions.map((item) => {
              const statusMeta = PAYMENT_STATUS_META[item.session.status];
              const isBusy = busyTxId === item.session.txId;
              const safeCheckoutUrl = getSafeExternalUrl(item.session.checkoutUrl);
              const isManual = item.paymentFlow === 'manual_transfer';
              const isCod = item.paymentFlow === 'cash_on_delivery';
              return (
                <div
                  key={item.session.txId}
                  className={`rounded-3xl border p-5 ${
                    statusMeta.isConfirmed
                      ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-800/60 dark:bg-emerald-950/40'
                      : 'border-amber-200 bg-amber-50/70 dark:border-amber-800/60 dark:bg-amber-950/40'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
                        statusMeta.isConfirmed
                          ? 'bg-emerald-600 text-white'
                          : isCod
                          ? 'bg-[#052E2B] text-[#D9F976]'
                          : 'bg-amber-500 text-white'
                      }`}
                    >
                      {statusMeta.isConfirmed ? (
                        <CheckCircle2 className="h-6 w-6" />
                      ) : isCod ? (
                        <Banknote className="h-5 w-5" />
                      ) : (
                        <Smartphone className="h-5 w-5" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[10.5px] font-bold uppercase tracking-wide text-[#5E7470]">
                        {item.pharmacyName} · {item.countryCode}
                      </p>
                      <h3 className="text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                        {statusMeta.isConfirmed
                          ? 'Paiement confirmé'
                          : isCod
                          ? 'Paiement à la livraison enregistré'
                          : isManual
                          ? 'En attente de transfert manuel'
                          : 'En attente de confirmation'}
                      </h3>
                      <p className="mt-1 text-[11.5px] leading-relaxed text-[#4C6460] dark:text-[#A4C0BA]">
                        {item.session.instructions}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 space-y-1.5 rounded-2xl bg-white p-3.5 text-[11.5px] dark:bg-[#091514]">
                    <div className="flex justify-between">
                      <span className="text-[#5E7470]">Numéro de commande</span>
                      <span className="font-mono font-bold">{item.reference}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#5E7470]">Référence paiement</span>
                      <span className="font-mono text-[11px] font-semibold">{item.session.txId}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#5E7470]">Moyen</span>
                      <span className="font-semibold">
                        {item.customMethodLabel || getPaymentProviderName(item.session.provider)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#5E7470]">Total TTC</span>
                      <span className="font-mono font-bold">
                        {formatMoney(item.session.amountXof, item.currency)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#5E7470]">Taxes incluses</span>
                      <span className="font-mono font-semibold">
                        {formatMoney(item.taxSnapshot.taxTotal, item.currency)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#5E7470]">Statut</span>
                      <span className="font-bold">{statusMeta.label}</span>
                    </div>
                    {statusMeta.isConfirmed && item.session.receiptNumber && (
                      <div className="flex items-center justify-between border-t border-[#EEF3F1] pt-2 dark:border-[#1E3B37]">
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
                          <Receipt className="h-3.5 w-3.5" />
                          Reçu officiel
                        </span>
                        <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                          {item.session.receiptNumber}
                        </span>
                      </div>
                    )}
                  </div>

                  {!statusMeta.isConfirmed && (
                    <div className="mt-4 space-y-2">
                      {isManual && item.manualReceiverPhone && (
                        <div className="space-y-2 rounded-xl border border-amber-300 bg-white p-3 text-xs dark:border-amber-800 dark:bg-[#091514]">
                          <p className="font-semibold">
                            Envoyez{' '}
                            <span className="font-mono">
                              {formatMoney(item.session.amountXof, item.currency)}
                            </span>{' '}
                            au{' '}
                            <span className="font-mono font-bold">{item.manualReceiverPhone}</span>
                            {item.manualAccountName ? ` (${item.manualAccountName})` : ''}.
                          </p>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={manualRefByTx[item.session.txId] ?? item.manualTransferRef ?? ''}
                              onChange={(e) =>
                                setManualRefByTx((prev) => ({
                                  ...prev,
                                  [item.session.txId]: e.target.value,
                                }))
                              }
                              placeholder="Réf. SMS opérateur"
                              className="min-w-0 flex-1 rounded-lg border border-[#DCE5E1] bg-[#F8FAF9] px-2.5 py-1.5 font-mono text-xs dark:border-[#21403C] dark:bg-[#0D1E1C]"
                            />
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleSubmitManualRef(item)}
                              className="shrink-0 rounded-full bg-[#052E2B] px-3 py-1.5 text-[11px] font-bold text-[#D9F976] disabled:opacity-60"
                            >
                              Transmettre
                            </button>
                          </div>
                        </div>
                      )}

                      {item.session.provider === 'kkiapay' &&
                        publicPayConfig?.kkiapay.enabled && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleOpenKkiapayWidget(item)}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#DC2626] py-2.5 text-xs font-bold text-white transition hover:bg-[#B91C1C] disabled:opacity-60"
                          >
                            <Smartphone className="h-3.5 w-3.5" />
                            {isBusy
                              ? 'Ouverture Kkiapay…'
                              : `Payer avec Kkiapay${
                                  publicPayConfig.kkiapay.sandbox ? ' (Sandbox)' : ''
                                }`}
                          </button>
                        )}

                      {safeCheckoutUrl && (
                        <a
                          href={safeCheckoutUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#052E2B] py-2.5 text-xs font-bold text-[#D9F976] transition hover:bg-[#0B3F3B]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Ouvrir le paiement {getPaymentProviderName(item.session.provider)}
                        </a>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => refreshPaymentStatus(item)}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-[#052E2B] py-2 text-xs font-bold text-[#052E2B] dark:border-[#D9F976] dark:text-[#D9F976]"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                        Vérifier le statut serveur
                      </button>

                      {item.paymentFlow === 'api_gateway' &&
                        item.session.mode === 'sandbox' &&
                        publicPayConfig?.sandboxConfirmationEnabled === true && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleSandboxConfirm(item)}
                            className="w-full rounded-full bg-[#D9F976] py-2 text-xs font-bold text-[#052E2B] hover:bg-[#CCF25A] disabled:opacity-60"
                          >
                            {isBusy
                              ? 'Confirmation sandbox…'
                              : 'Confirmer (test sandbox uniquement)'}
                          </button>
                        )}
                    </div>
                  )}

                  {statusMeta.isConfirmed && item.session.receiptNumber && (
                    <button
                      type="button"
                      onClick={() => downloadReceipt(item)}
                      className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-full border border-emerald-600 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Télécharger le reçu officiel
                    </button>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              onClick={handleCloseDrawer}
              className="w-full rounded-full bg-[#052E2B] py-3 text-sm font-bold text-white dark:bg-[#194A45]"
            >
              Suivre mes commandes
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <ShoppingBag className="mb-3 h-10 w-10 text-[#9BB2AC]" />
            <p className="font-bold text-[#0E2421] dark:text-[#ECF4F2]">Votre panier est vide</p>
            <p className="mt-1 max-w-xs text-xs text-[#5E7470] dark:text-[#8FB0AA]">
              Ajoutez des médicaments disponibles dans une ou plusieurs officines : le Checkout adapte automatiquement devise, taxes et paiements par pays.
            </p>
          </div>
        ) : (
          <form onSubmit={handleCheckout} className="flex flex-1 flex-col overflow-y-auto">
            <div className="flex-1 space-y-4 p-5 sm:p-6">
              {isMultiPharmacy && (
                <div className="rounded-2xl border border-[#052E2B]/15 bg-[#EAF5DE] px-4 py-3 text-xs text-[#052E2B] dark:border-[#D9F976]/30 dark:bg-[#17332C] dark:text-[#D9F976]">
                  <p className="font-bold">Panier multi-officines détecté ({resolvedGroups.length})</p>
                  <p className="mt-0.5 text-[11px] opacity-90">
                    Une commande et une session de paiement distinctes seront créées pour chaque pharmacie afin que chacune encaisse directement 100 % de ses ventes.
                  </p>
                </div>
              )}

              {/* Step 1: Global delivery mode */}
              <div className="space-y-2">
                <p className="text-xs font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                  1. Comment souhaitez-vous recevoir votre commande ?
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setDeliveryMode('delivery')}
                    className={`min-h-[68px] rounded-2xl border p-3.5 text-left transition ${
                      deliveryMode === 'delivery'
                        ? 'border-[#052E2B] bg-[#EAF5DE] dark:border-[#D9F976] dark:bg-[#17332C]'
                        : 'border-[#DCE5E1] dark:border-[#21403C]'
                    }`}
                  >
                    <Bike className="mb-1 h-4.5 w-4.5 text-[#052E2B] dark:text-[#D9F976]" />
                    <p className="text-xs font-bold">Livraison chez moi</p>
                    <p className="text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
                      Par coursier
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeliveryMode('pickup')}
                    className={`min-h-[68px] rounded-2xl border p-3.5 text-left transition ${
                      deliveryMode === 'pickup'
                        ? 'border-[#052E2B] bg-[#EAF5DE] dark:border-[#D9F976] dark:bg-[#17332C]'
                        : 'border-[#DCE5E1] dark:border-[#21403C]'
                    }`}
                  >
                    <Store className="mb-1 h-4.5 w-4.5 text-[#052E2B] dark:text-[#D9F976]" />
                    <p className="text-xs font-bold">Aller chercher</p>
                    <p className="text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">Gratuit en pharmacie</p>
                  </button>
                </div>
              </div>

              {/* Step 2: Per-pharmacy groups */}
              <div className="space-y-2.5">
                <p className="text-xs font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                  2. Vos médicaments et votre paiement
                </p>
                {resolvedGroups.map((rg, idx) => renderPharmacyGroup(rg, idx))}
              </div>

              {/* Step 3: Customer contact */}
              <div className="space-y-3 rounded-2xl border border-[#DCE5E1] p-4 dark:border-[#1E3B37]">
                <p className="text-xs font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                  3. Vos coordonnées
                </p>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#3C5852] dark:text-[#A4C0BA]">
                    Votre nom complet
                  </label>
                  <input
                    type="text"
                    value={patientName}
                    onChange={(e) => setPatientName(e.target.value)}
                    placeholder="Ex. Aminata Diallo"
                    className="min-h-[46px] w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3.5 py-2.5 text-sm outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#3C5852] dark:text-[#A4C0BA]">
                    Votre numéro de téléphone
                  </label>
                  <input
                    type="tel"
                    value={patientPhone}
                    onChange={(e) => setPatientPhone(e.target.value)}
                    placeholder={`${resolvedGroups[0]?.country.phonePrefix || '+229'} 97 00 00 00`}
                    className="min-h-[46px] w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3.5 py-2.5 font-mono text-sm outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514]"
                  />
                </div>
                {deliveryMode === 'delivery' && (
                  <>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#3C5852] dark:text-[#A4C0BA]">
                        Où devons-nous vous livrer ?
                      </label>
                      <input
                        type="text"
                        value={deliveryAddress}
                        onChange={(e) => setDeliveryAddress(e.target.value)}
                        placeholder="Quartier, rue et repère facile"
                        className="min-h-[46px] w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3.5 py-2.5 text-sm outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514]"
                      />
                    </div>
                    {userPosition &&
                    userPosition.source !== 'city' &&
                    Number.isFinite(userPosition.lat) &&
                    Number.isFinite(userPosition.lng) ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3 py-2.5 text-xs text-emerald-950 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200">
                        <div className="flex min-w-0 items-start gap-2">
                          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          <div className="min-w-0">
                            <p className="font-bold">
                              GPS exact prêt (±{Math.max(1, Math.round(userPosition.accuracyM || 0))} m)
                            </p>
                            <p className="text-[11px] opacity-85">
                              Sera transmis à la pharmacie ({userPosition.lat.toFixed(5)},{' '}
                              {userPosition.lng.toFixed(5)}).
                            </p>
                          </div>
                        </div>
                        {onCaptureLocation && (
                          <button
                            type="button"
                            onClick={onCaptureLocation}
                            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-800 transition hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-200"
                          >
                            <RefreshCw className="h-3 w-3" />
                            Actualiser
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/90 px-3 py-2.5 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
                        <div className="flex items-start gap-2">
                          <LocateFixed className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                          <p className="leading-snug">
                            <strong>Position GPS recommandée :</strong> activez votre localisation pour que la pharmacie voie exactement où vous livrer sur la carte.
                          </p>
                        </div>
                        {onCaptureLocation && (
                          <button
                            type="button"
                            onClick={onCaptureLocation}
                            className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#052E2B] px-3.5 py-2 text-xs font-bold text-[#D9F976] transition hover:bg-[#0B3F3B]"
                          >
                            <LocateFixed className="h-3.5 w-3.5" />
                            Activer ma position GPS pour la livraison
                          </button>
                        )}
                        {gpsError && (
                          <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                            {gpsError}
                          </p>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>

              {errorMsg && (
                <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
                  {errorMsg}
                </p>
              )}
            </div>

            <div className="space-y-3 border-t border-[#E3EAE6] bg-[#F8FAF9] px-4 pb-[max(env(safe-area-inset-bottom),16px)] pt-4 sm:p-6 dark:border-[#1E3B37] dark:bg-[#091514]">
              <div className="space-y-1 text-xs">
                {sameCurrency ? (
                  <div className="flex justify-between text-sm font-bold">
                    <span>
                      Total général TTC{isMultiPharmacy ? ` (${resolvedGroups.length} cmd)` : ''}
                    </span>
                    <span className="font-mono">
                      {formatMoney(
                        totalByCurrency[resolvedGroups[0].taxSnapshot.currency] || 0,
                        resolvedGroups[0].taxSnapshot.currency
                      )}
                    </span>
                  </div>
                ) : (
                  Object.entries(totalByCurrency).map(([cur, amt]) => (
                    <div key={cur} className="flex justify-between text-xs font-bold">
                      <span>Total ({cur})</span>
                      <span className="font-mono">{formatMoney(amt, cur)}</span>
                    </div>
                  ))
                )}
                <p className="text-[10.5px] text-[#5E7470] dark:text-[#8FB0AA]">
                  Commission NokaPharma : 0 %. Les éventuels frais des prestataires de paiement restent distincts.
                </p>
              </div>

              <button
                type="submit"
                disabled={submitting || anyRxBlocked || hasExpiredItems || anyNoPaymentOption || anyCountryUnavailable}
                className="min-h-[50px] w-full rounded-full bg-[#D9F976] py-3.5 text-sm font-bold text-[#052E2B] transition hover:bg-[#CCF25A] disabled:cursor-not-allowed disabled:opacity-55"
              >
                {submitting
                  ? 'Validation en cours…'
                  : anyCountryUnavailable
                  ? 'Pays actuellement indisponible'
                  : anyRxBlocked
                  ? 'Ordonnance requise'
                  : anyNoPaymentOption
                  ? 'Moyen de paiement indisponible'
                  : isMultiPharmacy
                  ? `Confirmer mes ${resolvedGroups.length} commandes`
                  : resolvedGroups[0]?.chosenOption?.flow === 'cash_on_delivery'
                  ? 'Confirmer ma commande (payer à la livraison)'
                  : resolvedGroups[0]?.chosenOption?.flow === 'manual_transfer'
                  ? `Commander et payer par ${
                      resolvedGroups[0].chosenOption.customMethodLabel ||
                      MOBILE_MONEY_META[resolvedGroups[0].chosenOption.provider]?.shortLabel ||
                      'Mobile Money'
                    }`
                  : resolvedGroups[0]?.chosenOption
                  ? `Confirmer et payer`
                  : 'Confirmer ma commande'}
              </button>
              <p className="text-center text-[10.5px] leading-snug text-[#6A817C] dark:text-[#84A39D]">
                En validant, vous acceptez nos{' '}
                {onOpenLegal ? (
                  <button
                    type="button"
                    onClick={() => {
                      handleCloseDrawer();
                      onOpenLegal();
                    }}
                    className="font-semibold underline hover:text-[#052E2B] dark:hover:text-[#D9F976]"
                  >
                    CGU et politique de confidentialité santé
                  </button>
                ) : (
                  <span className="font-semibold">CGU et politique de confidentialité santé</span>
                )}
                .
              </p>
            </div>
          </form>
        )}
      </aside>
    </div>
  );
}
