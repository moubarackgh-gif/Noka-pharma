import {
  AlertOctagon,
  Clock,
  FileText,
  Heart,
  MapPin,
  MessageCircle,
  MessageSquare,
  Navigation,
  Package,
  Phone,
  Plus,
  QrCode,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  buildGoogleMapsDirectionsUrl,
  buildMedicationInquiryMessage,
  buildPharmacyCallUrl,
  buildPharmacySmsUrl,
  buildPharmacyWhatsAppUrl,
  formatClockTime,
  formatShortDate,
  formatXof,
  getMedicationStockState,
  getPharmacyOpenStatus,
} from '../lib/format';
import type { Medication, Pharmacy } from '../types';

interface MedicationDetailSheetProps {
  medication: Medication | null;
  pharmacy: Pharmacy | null;
  isFavorite: boolean;
  onToggleFavorite: (medId: string) => void;
  onAddToCart: (medication: Medication, pharmacy: Pharmacy) => void;
  onOpenQr: (med: Medication) => void;
  onClose: () => void;
}

export function MedicationDetailSheet({
  medication,
  pharmacy,
  isFavorite,
  onToggleFavorite,
  onAddToCart,
  onOpenQr,
  onClose,
}: MedicationDetailSheetProps) {
  if (!medication || !pharmacy) return null;

  const state = getMedicationStockState(medication);
  const blocked = state === 'expired' || state === 'out';
  const openInfo = getPharmacyOpenStatus(pharmacy);
  const clockedAt = formatClockTime(pharmacy.statusChangedAt);
  const inquiryMessage = buildMedicationInquiryMessage(medication, pharmacy);
  const callUrl = buildPharmacyCallUrl(pharmacy.phoneBusiness);
  const whatsappUrl = buildPharmacyWhatsAppUrl(pharmacy, inquiryMessage);
  const smsUrl = buildPharmacySmsUrl(pharmacy.phoneBusiness, inquiryMessage);
  const mapsUrl = buildGoogleMapsDirectionsUrl(pharmacy);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={medication.name}
    >
      <div className="fixed inset-0 bg-black/50 backdrop-blur-xs" onClick={onClose} />
      <div className="relative z-10 flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] border border-[#DCE5E1] bg-white shadow-2xl sm:rounded-3xl dark:border-[#1E3B37] dark:bg-[#0D1E1C]">
        {/* iOS grab handle */}
        <div className="flex justify-center pt-2.5 sm:hidden">
          <span className="h-1 w-10 rounded-full bg-[#CBD7D3] dark:bg-[#2A4A45]" />
        </div>

        <div className="flex items-start justify-between gap-3 border-b border-[#EEF3F1] px-4 py-3.5 sm:px-6 sm:py-4 dark:border-[#1A312E]">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#5E7470] dark:text-[#8FB0AA]">
              {medication.category}
            </p>
            <h2 className="mt-0.5 text-xl font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              {medication.name}
            </h2>
            <p className="text-xs text-[#5E7470] dark:text-[#8FB0AA]">
              {medication.dosage} · {medication.form}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => onToggleFavorite(medication.id)}
              aria-label={isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
              className={`flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border transition active:scale-95 ${
                isFavorite
                  ? 'border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-400'
                  : 'border-[#DCE5E1] text-[#5E7470] dark:border-[#21403C]'
              }`}
            >
              <Heart className={`h-4.5 w-4.5 ${isFavorite ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer"
              className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-[#F2F6F4] text-[#4C6460] transition active:scale-95 dark:bg-[#17312E] dark:text-[#C5E0DA]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:space-y-5 sm:px-6 sm:py-5">
          {/* Product Photo */}
          {medication.photoDataUrl ? (
            <div className="overflow-hidden rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] dark:border-[#1E3B37] dark:bg-[#091514]">
              <img
                src={medication.photoDataUrl}
                alt={medication.name}
                referrerPolicy="no-referrer"
                className="max-h-56 w-full object-contain"
              />
            </div>
          ) : (
            <div className="flex items-center gap-3 rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] px-4 py-3 text-xs text-[#5E7470] dark:border-[#21403C] dark:bg-[#091514] dark:text-[#8FB0AA]">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#8AA09B] dark:bg-[#0D1E1C]">
                <Package className="h-5 w-5" />
              </span>
              <p>
                Pas de photo disponible. Vous pouvez appeler ou écrire à la pharmacie si vous avez un doute.
              </p>
            </div>
          )}

          {/* Price & Availability */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#F4F6F5] p-4 dark:bg-[#091514]">
            <div>
              <p className="text-xs font-medium text-[#5E7470] dark:text-[#8FB0AA]">
                Prix
              </p>
              <p className="font-mono text-2xl font-bold tabular-nums text-[#0E2421] dark:text-[#ECF4F2]">
                {formatXof(medication.priceXof)}
              </p>
            </div>
            <div className="flex flex-col items-end gap-1">
              {state === 'expired' && (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 dark:text-rose-300">
                  <AlertOctagon className="h-4 w-4" />
                  Indisponible (périmé)
                </span>
              )}
              {state === 'out' && (
                <span className="text-xs font-bold text-rose-700 dark:text-rose-300">
                  Rupture de stock
                </span>
              )}
              {state === 'low' && (
                <span className="text-xs font-bold text-amber-800 dark:text-amber-300">
                  Stock faible ({medication.stockQty} restant{medication.stockQty > 1 ? 's' : ''})
                </span>
              )}
              {state === 'in_stock' && (
                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                  En stock ({medication.stockQty} disponible{medication.stockQty > 1 ? 's' : ''})
                </span>
              )}
              {medication.requiresPrescription && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 dark:text-amber-300">
                  <FileText className="h-3.5 w-3.5" />
                  Ordonnance demandée
                </span>
              )}
            </div>
          </div>

          {/* Pharmacy Info & Direct Contact */}
          <div className="space-y-3 rounded-2xl border border-[#CBE0DA] bg-[#F4FAF8] p-4 dark:border-[#1E4742] dark:bg-[#0B201D]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#052E2B] dark:text-[#D9F976]">
                  Vendu par
                </p>
                <p className="flex items-center gap-1.5 truncate text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                  {pharmacy.name}
                  {pharmacy.verified && (
                    <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" aria-label="Pharmacie vérifiée" />
                  )}
                </p>
              </div>
              <span
                className={`text-xs font-bold ${
                  openInfo.isOpen
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-rose-700 dark:text-rose-300'
                }`}
              >
                {openInfo.label}
              </span>
            </div>

            <div className="space-y-1.5 text-xs text-[#314A46] dark:text-[#B8CFCA]">
              <p className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#052E2B] dark:text-[#D9F976]" />
                <span>{pharmacy.address}, {pharmacy.district} ({pharmacy.city})</span>
              </p>
              <p className="flex items-center gap-2">
                <Clock className="h-3.5 w-3.5 shrink-0 text-[#5E7470]" />
                <span>
                  {pharmacy.hours}
                  {clockedAt ? ` · mis à jour à ${clockedAt}` : ''}
                </span>
              </p>
              <p className="text-xs font-medium text-[#0E2421] dark:text-[#ECF4F2]">
                Livraison estimée : ~{pharmacy.deliveryTimeMin} min ({formatXof(pharmacy.deliveryFeeXof)}) · Retrait gratuit
              </p>
            </div>

            {/* Direct Call / WhatsApp / SMS / Directions */}
            <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-4">
              {callUrl && (
                <a
                  href={callUrl}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#052E2B] px-3 text-xs font-bold text-[#D9F976] transition hover:bg-[#0B3F3B]"
                >
                  <Phone className="h-3.5 w-3.5" />
                  Appeler
                </a>
              )}
              {whatsappUrl && (
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white transition hover:bg-emerald-700"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  WhatsApp
                </a>
              )}
              {smsUrl && (
                <a
                  href={smsUrl}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#CBE0DA] bg-white px-3 text-xs font-bold text-[#052E2B] transition hover:bg-[#EAF5F2] dark:border-[#21403C] dark:bg-[#0D1E1C] dark:text-[#ECF4F2]"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  SMS
                </a>
              )}
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#CBE0DA] bg-white px-3 text-xs font-bold text-[#052E2B] transition hover:bg-[#EAF5F2] dark:border-[#21403C] dark:bg-[#0D1E1C] dark:text-[#ECF4F2]"
              >
                <Navigation className="h-3.5 w-3.5" />
                Itinéraire
              </a>
            </div>

            {openInfo.state === 'closed' && (
              <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-200">
                Cette pharmacie est actuellement fermée. Appelez avant de vous déplacer.
              </p>
            )}
          </div>

          {medication.description && (
            <p className="rounded-2xl bg-[#F8FAF9] px-4 py-3 text-sm leading-relaxed text-[#4C6460] dark:bg-[#091514] dark:text-[#A4C0BA]">
              {medication.description}
            </p>
          )}

          {/* Collapsible Technical Details */}
          <details className="rounded-2xl border border-[#E3EAE6] bg-white dark:border-[#1E3B37] dark:bg-[#0D1E1C]">
            <summary className="cursor-pointer list-none px-4 py-3 text-xs font-semibold text-[#5E7470] hover:text-[#0E2421] dark:text-[#8FB0AA] dark:hover:text-[#ECF4F2]">
              Plus de détails (principe actif, lot, péremption)
            </summary>
            <div className="divide-y divide-[#EEF3F1] border-t border-[#EEF3F1] dark:divide-[#1A312E] dark:border-[#1A312E]">
              <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                <span className="text-[#5E7470] dark:text-[#8FB0AA]">Principe actif (DCI)</span>
                <span className="font-semibold text-[#0E2421] dark:text-[#ECF4F2]">{medication.genericName}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                <span className="text-[#5E7470] dark:text-[#8FB0AA]">Dosage</span>
                <span className="font-semibold text-[#0E2421] dark:text-[#ECF4F2]">{medication.dosage}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                <span className="text-[#5E7470] dark:text-[#8FB0AA]">Format</span>
                <span className="font-semibold text-[#0E2421] dark:text-[#ECF4F2]">{medication.form}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                <span className="text-[#5E7470] dark:text-[#8FB0AA]">Numéro de lot</span>
                <span className="font-mono font-bold text-[#0E2421] dark:text-[#ECF4F2]">{medication.batchNumber}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                <span className="text-[#5E7470] dark:text-[#8FB0AA]">Date limite</span>
                <span className="font-mono font-semibold text-[#0E2421] dark:text-[#ECF4F2]">
                  {formatShortDate(medication.expiryDate)}
                </span>
              </div>
              <div className="px-4 py-2.5">
                <button
                  type="button"
                  onClick={() => onOpenQr(medication)}
                  className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#DCE5E1] px-3 text-xs font-semibold text-[#0E2421] hover:border-[#052E2B] dark:border-[#21403C] dark:text-[#ECF4F2]"
                >
                  <QrCode className="h-4 w-4" />
                  Afficher le code QR du lot
                </button>
              </div>
            </div>
          </details>
        </div>

        {/* Sticky Primary Action Bar */}
        <div className="border-t border-[#EEF3F1] bg-white/95 px-4 pb-[max(16px,env(safe-area-inset-bottom,16px))] pt-3.5 backdrop-blur-md sm:px-6 sm:pt-4 dark:border-[#1A312E] dark:bg-[#0D1E1C]/95">
          <button
            type="button"
            disabled={blocked}
            onClick={() => {
              onAddToCart(medication, pharmacy);
              onClose();
            }}
            className={`flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl text-sm font-bold transition active:scale-[0.98] ${
              blocked
                ? 'cursor-not-allowed bg-[#E8ECEA] text-[#6F8580] dark:bg-[#172B28]'
                : 'cursor-pointer bg-[#D9F976] text-[#052E2B] hover:bg-[#CCF25A]'
            }`}
          >
            <Plus className="h-5 w-5" />
            {state === 'expired'
              ? 'Indisponible (lot périmé)'
              : state === 'out'
              ? 'Indisponible'
              : `Ajouter au panier · ${formatXof(medication.priceXof)}`}
          </button>
        </div>
      </div>
    </div>
  );
}
