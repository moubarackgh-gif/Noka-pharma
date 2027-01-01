import { useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  LocateFixed,
  LocateOff,
  MapPin,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { apiFetchJson } from '../lib/apiClient';
import type { GeoPoint } from '../hooks/useLiveLocation';
import type { OtpVerifyResponse } from '../shared/apiContracts';
import type { LiveLocation, OrderRecord, OrderStatus, Pharmacy, UserProfile } from '../types';
import { formatDateTime, formatXof, isAdminEmail, ORDER_STATUS_META } from '../lib/format';
import { ProximityMap } from './ProximityMap';

interface CourierViewProps {
  orders: OrderRecord[];
  pharmacies: Pharmacy[];
  user: UserProfile | null;
  userPosition: GeoPoint;
  isSharingLive: boolean;
  liveParticipants: LiveLocation[];
  onToggleLiveLocation: () => void;
  onStopLiveSharing: () => void;
  onUpdateOrderStatus: (orderId: string, status: OrderStatus, courierName?: string) => void;
  onConfirmOtpDelivery: (orderId: string, proofNote: string) => Promise<void>;
  onSignIn: () => void;
}

export function CourierView({
  orders,
  pharmacies,
  user,
  userPosition,
  isSharingLive,
  liveParticipants,
  onToggleLiveLocation,
  onStopLiveSharing,
  onUpdateOrderStatus,
  onConfirmOtpDelivery,
  onSignIn,
}: CourierViewProps) {
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [proofNotes, setProofNotes] = useState<Record<string, string>>({});
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const isAdmin = Boolean(user && isAdminEmail(user.email));
  const deliveryOrders = orders.filter((o) => {
    if (o.deliveryMode !== 'delivery') return false;
    if (!user) return false;
    return (
      isAdmin ||
      o.pharmacyOwnerId === user.uid ||
      o.assignedCourierId === user.uid ||
      o.patientId === user.uid
    );
  });
  const activeOrders = deliveryOrders.filter((o) => o.status !== 'delivered' && o.status !== 'cancelled');
  const completedOrders = deliveryOrders.filter((o) => o.status === 'delivered');

  const handleVerifyOtp = async (order: OrderRecord) => {
    const code = (otpInputs[order.id] || '').trim();
    if (!/^\d{6}$/.test(code)) {
      setFeedback({ type: 'err', text: 'Saisissez le code OTP à 6 chiffres fourni par le patient.' });
      return;
    }
    setVerifyingId(order.id);
    setFeedback(null);
    try {
      const data = await apiFetchJson<OtpVerifyResponse>('/api/deliveries/verify-otp', {
        method: 'POST',
        auth: 'required',
        body: { orderId: order.id, code },
      });
      if (!data.verified) {
        setFeedback({ type: 'err', text: data.error || 'Code OTP invalide.' });
        return;
      }
      await onConfirmOtpDelivery(
        order.id,
        proofNotes[order.id]?.trim() || 'Remise confirmée par code OTP à usage unique vérifié serveur.'
      );
      // Privacy safeguard: automatically stop live GPS broadcast upon delivery completion
      onStopLiveSharing();
      setFeedback({
        type: 'ok',
        text: `Livraison ${order.reference} validée par OTP. Partage GPS arrêté automatiquement.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de vérifier le code OTP côté serveur.',
      });
    } finally {
      setVerifyingId(null);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-col justify-between gap-3 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:flex-row sm:items-center sm:rounded-3xl sm:p-5 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#052E2B] text-[#D9F976] sm:h-11 sm:w-11">
            <Truck className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              {user ? `Tournée de ${user.displayName}` : 'Espace livreur'}
            </h2>
            <p className="text-xs leading-relaxed text-[#5E7470] dark:text-[#8FB0AA]">
              Confidentialité GPS : votre position est partagée uniquement pendant vos livraisons actives.
            </p>
          </div>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0">
          {!user && (
            <button
              type="button"
              onClick={onSignIn}
              className="flex-1 justify-center rounded-full border border-[#DCE5E1] px-4 py-2 text-xs font-bold whitespace-nowrap sm:flex-none dark:border-[#21403C]"
            >
              Connexion livreur
            </button>
          )}
          <button
            type="button"
            onClick={onToggleLiveLocation}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold whitespace-nowrap transition sm:flex-none ${
              isSharingLive
                ? 'bg-rose-600 text-white'
                : 'bg-[#D9F976] text-[#052E2B] hover:bg-[#CCF25A]'
            }`}
          >
            {isSharingLive ? <LocateOff className="h-3.5 w-3.5 shrink-0" /> : <LocateFixed className="h-3.5 w-3.5 shrink-0" />}
            {isSharingLive ? 'Couper GPS' : 'Activer GPS tournée'}
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-semibold ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
              : 'bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-12">
        {/* Map */}
        <div className="min-w-0 lg:col-span-6">
          <ProximityMap
            city={activeOrders[0]?.city || 'Dakar'}
            radiusKm={10}
            items={pharmacies
              .filter((p) => p.city === (activeOrders[0]?.city || 'Dakar'))
              .map((pharmacy) => ({ pharmacy, distanceKm: 1.8, inStockCount: 6 }))}
            selectedPharmacyId={pharmacies[0]?.id || null}
            onSelectPharmacy={() => {}}
            userPosition={userPosition}
            userLabel="Coursier"
            liveParticipants={liveParticipants}
          />
        </div>

        {/* Assigned Orders */}
        <div className="min-w-0 space-y-3 sm:space-y-4 lg:col-span-6">
          <h3 className="text-base font-bold">Missions en cours ({activeOrders.length})</h3>
          {activeOrders.length === 0 ? (
            <div className="rounded-[24px] border border-[#E3EAE6] bg-white p-6 text-center text-sm text-[#5E7470] sm:rounded-3xl sm:p-10 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
              Aucune livraison en attente actuellement.
            </div>
          ) : (
            activeOrders.map((order) => {
              const st = ORDER_STATUS_META[order.status];
              return (
                <article
                  key={order.id}
                  className="min-w-0 space-y-3 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-5 dark:border-[#1B3431] dark:bg-[#0D1E1C]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-xs text-[#5E7470]">{order.reference}</p>
                      <h4 className="truncate text-base font-bold">{order.patientName}</h4>
                      <p className="mt-0.5 flex items-start gap-1 break-words text-xs text-[#5E7470]">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{order.deliveryAddress} ({order.city})</span>
                      </p>
                    </div>
                    <span className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${st.badgeClass}`}>
                      {st.label}
                    </span>
                  </div>

                  <p className="rounded-xl bg-[#F4F6F5] px-3 py-2 text-xs dark:bg-[#091514]">
                    {order.itemsSummary} · <strong className="font-mono">{formatXof(order.totalXof)}</strong>
                  </p>

                  {order.status !== 'in_transit' ? (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateOrderStatus(order.id, 'in_transit', user?.displayName || 'Coursier NokaPharma')
                      }
                      className="w-full rounded-full bg-[#052E2B] py-2.5 text-xs font-bold text-[#D9F976]"
                    >
                      Démarrer la livraison
                    </button>
                  ) : (
                    <div className="space-y-2 border-t border-[#EEF3F1] pt-3 dark:border-[#1A312E]">
                      <div className="flex items-center gap-2">
                        <KeyRound className="h-4 w-4 text-[#052E2B] dark:text-[#D9F976]" />
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={otpInputs[order.id] ?? ''}
                          onChange={(e) =>
                            setOtpInputs((p) => ({
                              ...p,
                              [order.id]: e.target.value.replace(/\D/g, ''),
                            }))
                          }
                          placeholder="Code OTP à 6 chiffres"
                          className="flex-1 rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2 font-mono text-sm tracking-widest outline-none dark:border-[#21403C] dark:bg-[#091514]"
                        />
                      </div>
                      <input
                        type="text"
                        value={proofNotes[order.id] ?? ''}
                        onChange={(e) =>
                          setProofNotes((p) => ({ ...p, [order.id]: e.target.value }))
                        }
                        placeholder="Preuve de remise (ex. remis au destinataire)"
                        className="w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2 text-xs outline-none dark:border-[#21403C] dark:bg-[#091514]"
                      />
                      <button
                        type="button"
                        disabled={verifyingId === order.id}
                        onClick={() => handleVerifyOtp(order)}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#D9F976] py-2.5 text-xs font-bold text-[#052E2B] disabled:opacity-60"
                      >
                        <ShieldCheck className="h-4 w-4" />
                        {verifyingId === order.id
                          ? 'Vérification serveur…'
                          : 'Vérifier OTP & clôturer'}
                      </button>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>

      {/* Delivery history */}
      <section className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <h3 className="mb-3 text-base font-bold">Historique des livraisons ({completedOrders.length})</h3>
        <div className="divide-y divide-[#EEF3F1] dark:divide-[#18302C]">
          {completedOrders.map((o) => (
            <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs">
              <div>
                <p className="font-bold">
                  {o.reference} · {o.patientName}
                </p>
                <p className="text-[#5E7470]">
                  {o.deliveryAddress} · {formatDateTime(o.createdAtIso)}
                </p>
                {o.deliveryProofNote && (
                  <p className="mt-0.5 text-emerald-700 dark:text-emerald-300">{o.deliveryProofNote}</p>
                )}
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {o.otpVerified ? 'OTP validé' : 'Livrée'}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
