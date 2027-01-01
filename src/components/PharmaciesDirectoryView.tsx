import { useMemo, useState } from 'react';
import { CheckCircle2, Clock, MapPin, MessageCircle, Navigation, Phone, Star } from 'lucide-react';
import { getCityCoords } from '../lib/referenceData';
import {
  buildGoogleMapsDirectionsUrl,
  buildPharmacyCallUrl,
  buildPharmacyWhatsAppUrl,
  computeDistanceKm,
  formatClockTime,
  formatXof,
  getMedicationStockState,
  getPharmacyOpenStatus,
} from '../lib/format';
import type { CityName, Medication, Pharmacy } from '../types';

interface PharmaciesDirectoryViewProps {
  pharmacies: Pharmacy[];
  medications: Medication[];
  onExplorePharmacy: (city: CityName) => void;
  focusedPharmacyId?: string | null;
  onNavigatePath?: (path: string) => void;
}

type StatusFilter = 'all' | 'open' | 'closed' | 'on_duty';

export function PharmaciesDirectoryView({
  pharmacies,
  medications,
  onExplorePharmacy,
  focusedPharmacyId,
  onNavigatePath,
}: PharmaciesDirectoryViewProps) {
  const [cityFilter, setCityFilter] = useState<CityName | 'Toutes'>('Toutes');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const focusedPharmacy = useMemo(
    () => (focusedPharmacyId ? pharmacies.find((p) => p.id === focusedPharmacyId) || null : null),
    [pharmacies, focusedPharmacyId]
  );

  const availableCities = useMemo(() => {
    const unique = Array.from(new Set(pharmacies.map((p) => p.city).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b, 'fr')
    );
    return ['Toutes', ...unique];
  }, [pharmacies]);

  const cityScoped = useMemo(() => {
    return pharmacies.filter((p) => cityFilter === 'Toutes' || p.city === cityFilter);
  }, [pharmacies, cityFilter]);

  const counts = useMemo(() => {
    let open = 0;
    let closed = 0;
    let onDuty = 0;
    for (const p of cityScoped) {
      const st = getPharmacyOpenStatus(p);
      if (st.isOpen) open += 1;
      if (st.state === 'closed') closed += 1;
      if (p.isOnDuty) onDuty += 1;
    }
    return { all: cityScoped.length, open, closed, onDuty };
  }, [cityScoped]);

  const filtered = useMemo(() => {
    return cityScoped
      .filter((p) => {
        const st = getPharmacyOpenStatus(p);
        if (statusFilter === 'open') return st.isOpen;
        if (statusFilter === 'closed') return st.state === 'closed';
        if (statusFilter === 'on_duty') return p.isOnDuty;
        return true;
      })
      .sort((a, b) => {
        const sa = getPharmacyOpenStatus(a);
        const sb = getPharmacyOpenStatus(b);
        if (sa.isOpen !== sb.isOpen) return sa.isOpen ? -1 : 1;
        return a.name.localeCompare(b.name, 'fr');
      });
  }, [cityScoped, statusFilter]);

  return (
    <div className="space-y-5 sm:space-y-6">
      {focusedPharmacy && (
        <section className="rounded-3xl border border-[#0D5C46]/30 bg-[#F1F8E5] p-5 dark:border-[#D9F976]/30 dark:bg-[#122B25]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#0D5C46] dark:text-[#D9F976]">
                Fiche publique de l’officine
              </p>
              <h2 className="mt-1 text-xl font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                {focusedPharmacy.name}
              </h2>
              <p className="mt-1 text-xs text-[#3C5852] dark:text-[#B4CCC6]">
                {focusedPharmacy.address} · {focusedPharmacy.district}, {focusedPharmacy.city} · Horaires : {focusedPharmacy.hours}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                href="/pharmacies"
                onClick={(e) => {
                  if (!onNavigatePath || e.metaKey || e.ctrlKey) return;
                  e.preventDefault();
                  onNavigatePath('/pharmacies');
                }}
                className="rounded-full border border-[#052E2B]/25 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#052E2B] dark:border-white/20 dark:bg-[#0D1E1C] dark:text-[#ECF4F2]"
              >
                Tout l’annuaire
              </a>
              <button
                type="button"
                onClick={() => onExplorePharmacy(focusedPharmacy.city)}
                className="rounded-full bg-[#052E2B] px-4 py-1.5 text-xs font-bold text-[#D9F976] dark:bg-[#D9F976] dark:text-[#052E2B]"
              >
                Voir les stocks à {focusedPharmacy.city}
              </button>
            </div>
          </div>
        </section>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="no-scrollbar flex min-w-0 max-w-full items-center gap-1.5 overflow-x-auto pb-1">
          {availableCities.map((city) => (
            <button
              key={city}
              type="button"
              onClick={() => setCityFilter(city)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                cityFilter === city
                  ? 'bg-[#052E2B] text-[#D9F976] dark:bg-[#D9F976] dark:text-[#052E2B]'
                  : 'border border-[#E3EAE6] bg-white text-[#4C6460] dark:border-[#1B3431] dark:bg-[#0D1E1C] dark:text-[#9BB9B3]'
              }`}
            >
              {city}
            </button>
          ))}
        </div>

        <div className="no-scrollbar flex min-w-0 max-w-full items-center gap-1.5 overflow-x-auto pb-1">
          {(
            [
              { id: 'all', label: `Toutes (${counts.all})` },
              { id: 'open', label: `Ouvertes (${counts.open})`, dot: 'bg-emerald-500' },
              { id: 'closed', label: `Fermées (${counts.closed})`, dot: 'bg-rose-500' },
              { id: 'on_duty', label: `De garde (${counts.onDuty})`, dot: 'bg-amber-500' },
            ] as const
          ).map((item) => {
            const active = statusFilter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setStatusFilter(item.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'border-[#052E2B] bg-[#052E2B] text-[#D9F976] dark:border-[#D9F976] dark:bg-[#D9F976] dark:text-[#052E2B]'
                    : 'border-[#E3EAE6] bg-white text-[#4C6460] hover:border-[#052E2B]/40 dark:border-[#1B3431] dark:bg-[#0D1E1C] dark:text-[#9BB9B3]'
                }`}
              >
                {'dot' in item && (
                  <span className={`h-2 w-2 rounded-full ${item.dot}`} />
                )}
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#DCE5E1] bg-white px-4 py-12 text-center dark:border-[#21403C] dark:bg-[#0D1E1C]">
          <p className="text-sm font-bold text-[#0E2421] dark:text-[#ECF4F2]">
            Aucune officine ne correspond à ce filtre
          </p>
          <p className="mt-1 text-xs text-[#5E7470] dark:text-[#8FB0AA]">
            Modifiez la ville ou le statut (Ouvertes / Fermées) pour afficher davantage de pharmacies.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 sm:gap-5 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((pharmacy) => {
            const refCount = medications.filter(
              (m) => m.pharmacyId === pharmacy.id && getMedicationStockState(m) === 'in_stock'
            ).length;
            const cityCoords = getCityCoords(pharmacy.city);
            const dist = computeDistanceKm(
              cityCoords.lat,
              cityCoords.lng,
              pharmacy.lat,
              pharmacy.lng
            );
            const openInfo = getPharmacyOpenStatus(pharmacy);
            const clockedAt = formatClockTime(pharmacy.statusChangedAt);
            const isClosed = openInfo.state === 'closed';

            return (
              <article
                key={pharmacy.id}
                className={`flex min-w-0 flex-col justify-between rounded-[24px] border bg-white p-4 transition sm:rounded-3xl sm:p-6 dark:bg-[#0D1E1C] ${
                  isClosed
                    ? 'border-rose-200/80 opacity-90 dark:border-rose-900/50'
                    : 'border-[#E3EAE6] dark:border-[#1B3431]'
                }`}
              >
                <div>
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${openInfo.badgeClass}`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${openInfo.dotClass} ${
                          openInfo.isOpen ? 'animate-pulse' : ''
                        }`}
                      />
                      {openInfo.label}
                    </span>

                    {pharmacy.verified && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" />
                        Vérifiée
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                    {pharmacy.city} · {pharmacy.district}
                    {clockedAt ? ` · Pointée à ${clockedAt}` : ''}
                  </p>
                  <h2 className="mt-0.5 text-lg font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                    {pharmacy.name}
                  </h2>
                  <p className="mt-1.5 flex items-start gap-1.5 text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#052E2B] dark:text-[#D9F976]" />
                    <span>{pharmacy.address}</span>
                  </p>

                  <div className="mt-4 space-y-1.5 border-t border-[#EEF3F1] pt-3 text-xs text-[#5E7470] dark:border-[#1A312E] dark:text-[#8FB0AA]">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <span className="inline-flex min-w-0 items-center gap-1">
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{pharmacy.hours}</span>
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                        <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
                        {pharmacy.rating.toFixed(1)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <span className="inline-flex min-w-0 items-center gap-1">
                        <Phone className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{pharmacy.phoneBusiness}</span>
                      </span>
                      <span className="shrink-0 whitespace-nowrap">{dist} km du centre</span>
                    </div>
                  </div>
                </div>

                {(() => {
                  const callUrl = buildPharmacyCallUrl(pharmacy.phoneBusiness);
                  const waUrl = buildPharmacyWhatsAppUrl(
                    pharmacy,
                    `Bonjour ${pharmacy.name}, je souhaite vérifier la disponibilité d’un médicament / organiser une livraison via NokaPharma.`
                  );
                  const mapsUrl = buildGoogleMapsDirectionsUrl(pharmacy);
                  return (
                    <div className="mt-3.5 flex flex-wrap items-center gap-1.5 border-t border-[#EEF3F1] pt-3 dark:border-[#1A312E]">
                      {callUrl && (
                        <a
                          href={callUrl}
                          className="inline-flex items-center gap-1 rounded-full bg-[#052E2B] px-3 py-1 text-[11px] font-bold text-[#D9F976] transition hover:bg-[#0B3F3B]"
                        >
                          <Phone className="h-3 w-3" />
                          Appeler
                        </a>
                      )}
                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white transition hover:bg-emerald-700"
                        >
                          <MessageCircle className="h-3 w-3" />
                          WhatsApp
                        </a>
                      )}
                      <a
                        href={mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-full border border-[#DCE5E1] px-2.5 py-1 text-[11px] font-semibold text-[#0E2421] transition hover:border-[#052E2B] dark:border-[#21403C] dark:text-[#ECF4F2]"
                      >
                        <Navigation className="h-3 w-3" />
                        Itinéraire
                      </a>
                    </div>
                  );
                })()}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EEF3F1] pt-3 dark:border-[#1A312E]">
                  <span className="text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                    <strong className="text-[#0E2421] dark:text-[#ECF4F2]">{refCount} réf.</strong> ·{' '}
                    {formatXof(pharmacy.deliveryFeeXof)}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <a
                      href={`/pharmacie/${encodeURIComponent(pharmacy.id)}`}
                      onClick={(e) => {
                        if (!onNavigatePath || e.metaKey || e.ctrlKey) return;
                        e.preventDefault();
                        onNavigatePath(`/pharmacie/${encodeURIComponent(pharmacy.id)}`);
                      }}
                      className="shrink-0 whitespace-nowrap rounded-full border border-[#DCE5E1] px-3 py-1.5 text-xs font-semibold text-[#0E2421] transition hover:border-[#052E2B] dark:border-[#21403C] dark:text-[#ECF4F2]"
                    >
                      Fiche
                    </a>
                    <button
                      type="button"
                      onClick={() => onExplorePharmacy(pharmacy.city)}
                      className="shrink-0 whitespace-nowrap rounded-full bg-[#D9F976] px-4 py-1.5 text-xs font-bold text-[#052E2B] hover:bg-[#CCF25A]"
                    >
                      Voir le stock
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
