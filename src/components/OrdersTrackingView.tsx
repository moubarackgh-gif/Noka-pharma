import { useState } from 'react';
import {
  Bike,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  KeyRound,
  LocateFixed,
  LocateOff,
  MapPin,
  Navigation,
  Package,
  Receipt,
  Smartphone,
  Store,
} from 'lucide-react';
import { apiFetchJson } from '../lib/apiClient';
import {
  formatDateTime,
  formatXof,
  getPaymentProviderName,
  ORDER_STATUS_META,
  PAYMENT_STATUS_META,
} from '../lib/format';
import type { OtpGenerateResponse } from '../shared/apiContracts';
import type { GeoPoint } from '../hooks/useLiveLocation';
import type { LiveLocation, OrderRecord, Pharmacy } from '../types';
import { OrderTrackingMapModal } from './OrderTrackingMapModal';

interface OrdersTrackingViewProps {
  orders: OrderRecord[];
  pharmacies?: Pharmacy[];
  isSignedIn: boolean;
  onCancelOrder: (orderId: string) => void;
  onGoToDiscover: () => void;
  userPosition: GeoPoint;
  liveParticipants?: LiveLocation[];
  isSharingLive: boolean;
  onToggleLiveLocation: () => void;
  onRefreshLocation?: () => void;
  onShareOrderLocation?: (orderId: string) => Promise<void>;
}

const STEPS = [
  { key: 'pending', label: 'Confirmée' },
  { key: 'preparing', label: 'Préparation' },
  { key: 'in_transit', label: 'Livraison' },
  { key: 'delivered', label: 'Livrée' },
];

export function OrdersTrackingView({
  orders,
  pharmacies = [],
  isSignedIn,
  onCancelOrder,
  onGoToDiscover,
  userPosition,
  liveParticipants = [],
  isSharingLive,
  onToggleLiveLocation,
  onRefreshLocation,
  onShareOrderLocation,
}: OrdersTrackingViewProps) {
  const [otpCodes, setOtpCodes] = useState<Record<string, string>>({});
  const [otpLoading, setOtpLoading] = useState<Record<string, boolean>>({});
  const [otpError, setOtpError] = useState<string | null>(null);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [mapOrderId, setMapOrderId] = useState<string | null>(null);
  const [sharingOrderId, setSharingOrderId] = useState<string | null>(null);

  const handleGenerateOtp = async (orderId: string) => {
    setOtpError(null);
    setOtpLoading((p) => ({ ...p, [orderId]: true }));
    try {
      const data = await apiFetchJson<OtpGenerateResponse>('/api/deliveries/generate-otp', {
        method: 'POST',
        auth: 'required',
        body: { orderId },
      });
      setOtpCodes((p) => ({ ...p, [orderId]: data.otp }));
    } catch (err) {
      setOtpError(err instanceof Error ? err.message : 'Serveur OTP temporairement inaccessible.');
    } finally {
      setOtpLoading((p) => ({ ...p, [orderId]: false }));
    }
  };

  const activeMapOrder = mapOrderId ? orders.find((o) => o.id === mapOrderId) || null : null;
  const activeMapPharmacy = activeMapOrder
    ? pharmacies.find((p) => p.id === activeMapOrder.pharmacyId) || null
    : null;

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 text-xs leading-relaxed text-[#5E7470] sm:text-sm dark:text-[#8FB0AA]">
          {isSignedIn
            ? 'Touchez une commande pour voir son avancement, votre code de livraison ou la pharmacie sur la carte.'
            : 'Connectez-vous pour retrouver vos commandes et votre code de livraison.'}
        </p>
        <button
          type="button"
          onClick={onGoToDiscover}
          className="w-full shrink-0 rounded-full bg-[#D9F976] px-4 py-2 text-xs font-bold text-[#052E2B] hover:bg-[#CCF25A] sm:w-auto"
        >
          Nouvelle commande
        </button>
      </div>

      {/* Live GPS privacy bar */}
      <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[#E3EAE6] bg-white px-4 py-3.5 sm:flex-row sm:items-center sm:px-5 sm:py-4 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <div className="flex min-w-0 items-start gap-2.5">
          <LocateFixed
            className={`mt-0.5 h-4.5 w-4.5 shrink-0 ${
              isSharingLive ? 'text-sky-600' : 'text-[#052E2B] dark:text-[#D9F976]'
            }`}
          />
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              {isSharingLive
                ? 'Votre position est partagée avec la pharmacie et le livreur'
                : 'Votre position reste privée'}
            </p>
            <p className="text-xs text-[#5E7470] dark:text-[#8FB0AA]">
              {isSharingLive
                ? 'Le livreur peut vous trouver plus facilement.'
                : 'Activez le partage uniquement si vous souhaitez guider le livreur.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleLiveLocation}
          className={`inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold whitespace-nowrap transition sm:w-auto ${
            isSharingLive
              ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
              : 'bg-[#052E2B] text-[#D9F976] dark:bg-[#D9F976] dark:text-[#052E2B]'
          }`}
        >
          {isSharingLive ? <LocateOff className="h-3.5 w-3.5 shrink-0" /> : <LocateFixed className="h-3.5 w-3.5 shrink-0" />}
          {isSharingLive ? 'Arrêter le partage' : 'Partager ma position'}
        </button>
      </div>

      {otpError && (
        <p className="rounded-xl bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
          {otpError}
        </p>
      )}

      {orders.length === 0 ? (
        <div className="rounded-[24px] border border-[#E3EAE6] bg-white p-8 text-center sm:rounded-3xl sm:p-12 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <Package className="mx-auto mb-3 h-10 w-10 text-[#8AA09B]" />
          <p className="font-bold text-[#0E2421] dark:text-[#ECF4F2]">Aucune commande enregistrée</p>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const meta = ORDER_STATUS_META[order.status];
            const payMeta = PAYMENT_STATUS_META[order.paymentStatus] || PAYMENT_STATUS_META.pending;
            const providerName = getPaymentProviderName(order.paymentMethod);
            const otp = otpCodes[order.id];
            const isPickup = order.deliveryMode === 'pickup';
            const isExpanded = expandedOrderId === order.id;
            const pharmacyObj = pharmacies.find((p) => p.id === order.pharmacyId);
            const stepsForOrder = isPickup
              ? [
                  { key: 'pending', label: 'Confirmée' },
                  { key: 'preparing', label: 'Préparation' },
                  { key: 'in_transit', label: 'Prête' },
                  { key: 'delivered', label: 'Retirée' },
                ]
              : STEPS;

            return (
              <article
                key={order.id}
                className={`min-w-0 rounded-[24px] border bg-white p-4 transition sm:rounded-3xl sm:p-6 dark:bg-[#0D1E1C] ${
                  isExpanded
                    ? 'border-[#052E2B] shadow-md dark:border-[#D9F976]/60'
                    : 'border-[#E3EAE6] hover:border-[#C7D6D1] dark:border-[#1B3431] dark:hover:border-[#2A4D48]'
                }`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setExpandedOrderId((curr) => (curr === order.id ? null : order.id))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setExpandedOrderId((curr) => (curr === order.id ? null : order.id));
                    }
                  }}
                  className="flex cursor-pointer flex-col justify-between gap-3 border-b border-[#EEF3F1] pb-4 sm:flex-row dark:border-[#1A312E]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                      <span className="break-words font-mono text-[11px] text-[#5E7470] sm:text-xs dark:text-[#8FB0AA]">
                        {order.reference} · {formatDateTime(order.createdAtIso)}
                      </span>
                      <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}>
                        {meta.label}
                      </span>
                      <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${payMeta.badgeClass}`}>
                        {payMeta.label}
                      </span>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold ${
                          isPickup
                            ? 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                        }`}
                      >
                        {isPickup ? <Store className="h-3 w-3" /> : <Bike className="h-3 w-3" />}
                        {isPickup ? 'Retrait comptoir' : 'Livraison'}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <h2 className="truncate text-base font-bold text-[#0E2421] sm:text-lg dark:text-[#ECF4F2]">
                        {order.pharmacyName}
                      </h2>
                      {isExpanded ? (
                        <ChevronUp className="h-4 w-4 shrink-0 text-[#5E7470]" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0 text-[#5E7470]" />
                      )}
                    </div>
                    <p className="break-words text-xs text-[#526B66] sm:text-sm dark:text-[#96B3AD]">
                      {order.itemsSummary}
                    </p>
                  </div>
                  <div className="shrink-0 sm:text-right">
                    <p className="font-mono text-xl font-bold tabular-nums text-[#0E2421] dark:text-[#ECF4F2]">
                      {formatXof(order.totalXof)}
                    </p>
                    {payMeta.isConfirmed && order.receiptNumber && (
                      <div className="mt-1 flex flex-wrap items-center gap-2 sm:justify-end">
                        <p className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                          <Receipt className="h-3.5 w-3.5" />
                          Reçu : {order.receiptNumber}
                        </p>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const text = [
                              'RECU OFFICIEL NOKAPHARMA',
                              '========================',
                              `Numero de recu : ${order.receiptNumber}`,
                              `Commande       : ${order.reference}`,
                              `Officine       : ${order.pharmacyName}`,
                              `Articles       : ${order.itemsSummary}`,
                              `Operateur      : ${providerName}`,
                              `Reference tx   : ${order.paymentTxRef}`,
                              `Montant total  : ${formatXof(order.totalXof)}`,
                              `Date           : ${order.createdAtIso}`,
                            ].join('\n');
                            const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = `recu-${order.receiptNumber}.txt`;
                            document.body.appendChild(a);
                            a.click();
                            a.remove();
                            URL.revokeObjectURL(url);
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-emerald-600/40 px-2 py-0.5 text-[10.5px] font-bold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                        >
                          <Download className="h-3 w-3" />
                          Reçu
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {order.status !== 'cancelled' && (
                  <div className="grid grid-cols-4 gap-2 border-b border-[#EEF3F1] py-4 dark:border-[#1A312E]">
                    {stepsForOrder.map((step, idx) => {
                      const completed = idx <= meta.stepIndex;
                      return (
                        <div key={step.key} className="space-y-1.5">
                          <div
                            className={`h-1.5 rounded-full ${
                              completed ? 'bg-[#052E2B] dark:bg-[#D9F976]' : 'bg-[#E1E7E4] dark:bg-[#1E3A36]'
                            }`}
                          />
                          <p
                            className={`flex min-w-0 items-center gap-1 text-[10px] font-semibold sm:text-[11px] ${
                              completed ? 'text-[#0E2421] dark:text-[#ECF4F2]' : 'text-[#8AA09B]'
                            }`}
                          >
                            {idx === 3 && completed && <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-600 sm:h-3.5 sm:w-3.5" />}
                            {idx === 2 && completed && !isPickup && <Bike className="h-3 w-3 shrink-0 text-sky-600 sm:h-3.5 sm:w-3.5" />}
                            {idx === 2 && completed && isPickup && <Store className="h-3 w-3 shrink-0 text-sky-600 sm:h-3.5 sm:w-3.5" />}
                            {idx === 1 && completed && <Clock className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />}
                            <span className="truncate">{step.label}</span>
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Expanded Order Details Panel */}
                {isExpanded && (
                  <div className="mt-4 space-y-3 rounded-2xl border border-[#DCE5E1] bg-[#F8FAF9] p-3.5 text-xs dark:border-[#1E3B37] dark:bg-[#091514]">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <p className="font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                          {isPickup ? 'Informations pour le retrait' : 'Détails de livraison'}
                        </p>
                        {isPickup ? (
                          <p className="flex items-center gap-1.5 text-[#526B66] dark:text-[#96B3AD]">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#052E2B] dark:text-[#D9F976]" />
                            {pharmacyObj
                              ? `${pharmacyObj.address}, ${pharmacyObj.district}, ${pharmacyObj.city}${pharmacyObj.hours ? ` · ${pharmacyObj.hours}` : ''}`
                              : order.city}
                          </p>
                        ) : (
                          <p className="flex items-center gap-1.5 text-[#526B66] dark:text-[#96B3AD]">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#052E2B] dark:text-[#D9F976]" />
                            {order.deliveryAddress}
                          </p>
                        )}
                      </div>
                      {isPickup ? (
                        <button
                          type="button"
                          onClick={() => setMapOrderId(order.id)}
                          className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#052E2B] px-4 py-2 text-xs font-bold text-[#D9F976] transition hover:bg-[#0B3F3B] sm:w-auto"
                        >
                          <Navigation className="h-3.5 w-3.5" />
                          Voir la pharmacie en temps réel
                        </button>
                      ) : (
                        onShareOrderLocation &&
                        order.status !== 'delivered' &&
                        order.status !== 'cancelled' && (
                          <button
                            type="button"
                            disabled={sharingOrderId === order.id}
                            onClick={async () => {
                              setSharingOrderId(order.id);
                              try {
                                await onShareOrderLocation(order.id);
                              } finally {
                                setSharingOrderId(null);
                              }
                            }}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#052E2B] px-4 py-2 text-xs font-bold text-[#D9F976] transition hover:bg-[#0B3F3B] disabled:opacity-60 sm:w-auto"
                          >
                            <LocateFixed className="h-3.5 w-3.5" />
                            {sharingOrderId === order.id
                              ? 'Envoi en cours…'
                              : order.patientLat
                              ? 'Mettre à jour ma position GPS'
                              : 'Envoyer ma position à la pharmacie'}
                          </button>
                        )
                      )}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-4 text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="inline-flex min-w-0 flex-wrap items-center gap-1">
                      <Smartphone className="h-3.5 w-3.5 shrink-0" />
                      {providerName} · <span className="break-all font-mono">{order.paymentTxRef}</span>
                    </span>
                    {order.courierName && !isPickup && (
                      <span className="font-semibold text-[#0E2421] dark:text-[#ECF4F2]">
                        Livreur : {order.courierName}
                      </span>
                    )}
                    {order.otpVerified && (
                      <span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Livraison confirmée
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {isPickup && order.status !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={() => setMapOrderId(order.id)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#D9F976] px-4 py-2 text-xs font-bold text-[#052E2B] transition hover:bg-[#CCF25A]"
                      >
                        <Navigation className="h-3.5 w-3.5" />
                        Voir la pharmacie
                      </button>
                    )}

                    {!isPickup &&
                      (order.status === 'in_transit' || order.status === 'preparing') &&
                      !order.otpVerified && (
                        otp ? (
                          <span className="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-[#052E2B] px-4 py-2 font-mono text-xs font-bold tracking-widest text-[#D9F976]">
                            <KeyRound className="h-3.5 w-3.5" />
                            Code livraison : {otp}
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={Boolean(otpLoading[order.id])}
                            onClick={() => handleGenerateOtp(order.id)}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#D9F976] px-4 py-2 text-xs font-bold text-[#052E2B]"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            {otpLoading[order.id] ? 'Création…' : 'Afficher mon code livraison'}
                          </button>
                        )
                      )}

                    {order.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => onCancelOrder(order.id)}
                        className="font-semibold text-rose-600 hover:underline"
                      >
                        Annuler
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <OrderTrackingMapModal
        open={Boolean(activeMapOrder)}
        mode="pharmacy_for_patient"
        order={activeMapOrder}
        pharmacy={activeMapPharmacy}
        userPosition={userPosition}
        liveParticipants={liveParticipants}
        onClose={() => setMapOrderId(null)}
        onRefreshLocation={onRefreshLocation}
      />
    </div>
  );
}
