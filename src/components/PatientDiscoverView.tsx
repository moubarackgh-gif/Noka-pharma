import { useMemo, useState } from 'react';
import {
  AlarmClock,
  AlertOctagon,
  Building2,
  ChevronDown,
  ChevronUp,
  FileText,
  Heart,
  MapPin,
  MessageCircle,
  Navigation,
  Package,
  Phone,
  Plus,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Truck,
} from 'lucide-react';
import { DEFAULT_COUNTRIES_CONFIG } from '../lib/countryEngine';
import { getCityCoords, IMAGES, MEDICATION_CATEGORIES } from '../lib/referenceData';
import {
  buildGoogleMapsDirectionsUrl,
  buildMedicationInquiryMessage,
  buildPharmacyCallUrl,
  buildPharmacyWhatsAppUrl,
  computeDistanceKm,
  formatXof,
  getMedicationStockState,
  getPharmacyOpenStatus,
} from '../lib/format';
import type { GeoPoint } from '../hooks/useLiveLocation';
import type {
  CityName,
  CountryConfig,
  LiveLocation,
  Medication,
  MedicationCategory,
  Pharmacy,
} from '../types';
import { LiveLocationBar } from './LiveLocationBar';
import { ProximityMap } from './ProximityMap';
import { ResilientImage } from './ResilientImage';

interface PatientDiscoverViewProps {
  pharmacies: Pharmacy[];
  medications: Medication[];
  loadingCatalog: boolean;
  selectedCity: CityName;
  onChangeCity: (city: CityName) => void;
  globalSearch: string;
  onGlobalSearchChange: (val: string) => void;
  favoriteIds: string[];
  onToggleFavorite: (medicationId: string) => void;
  cartCount: number;
  cartTotalXof: number;
  onOpenCart: () => void;
  onOpenPrescriptions: () => void;
  onOpenCareTools: () => void;
  onOpenAssistant: () => void;
  onSelectMedication: (medication: Medication, pharmacy: Pharmacy) => void;
  onAddToCart: (medication: Medication, pharmacy: Pharmacy) => void;
  onOpenPharmacistDashboard: () => void;
  userPosition: GeoPoint;
  isSharingLive: boolean;
  isOutsideCity: boolean;
  gpsError: string | null;
  liveParticipants: LiveLocation[];
  isSignedIn: boolean;
  onToggleLiveLocation: () => void;
  onPickManualPosition: (mapX: number, mapY: number) => void;
  onPickManualLatLng?: (lat: number, lng: number) => void;
  initialCategory?: MedicationCategory | 'Toutes';
  seoBanner?: { eyebrow: string; title: string; description: string } | null;
  countryConfigs?: CountryConfig[];
}

const QUICK_QUERIES = ['Paracétamol', 'Amoxicilline', 'Artéméther', 'SRO', 'Metformine'];

export function PatientDiscoverView({
  pharmacies,
  medications,
  loadingCatalog,
  selectedCity,
  onChangeCity,
  globalSearch,
  onGlobalSearchChange,
  favoriteIds,
  onToggleFavorite,
  cartCount,
  cartTotalXof,
  onOpenCart,
  onOpenPrescriptions,
  onOpenCareTools,
  onOpenAssistant,
  onSelectMedication,
  onAddToCart,
  onOpenPharmacistDashboard,
  userPosition,
  isSharingLive,
  isOutsideCity,
  gpsError,
  liveParticipants,
  isSignedIn,
  onToggleLiveLocation,
  onPickManualPosition,
  onPickManualLatLng,
  initialCategory = 'Toutes',
  seoBanner = null,
  countryConfigs = DEFAULT_COUNTRIES_CONFIG,
}: PatientDiscoverViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<MedicationCategory | 'Toutes'>(initialCategory);
  const [radiusKm, setRadiusKm] = useState(15);
  const [onlyOnDuty, setOnlyOnDuty] = useState(false);
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [selectedPharmacyId, setSelectedPharmacyId] = useState<string | null>(null);
  const [repositionMode, setRepositionMode] = useState(false);
  const [showMapSection, setShowMapSection] = useState(false);
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  const activeCountries = useMemo(
    () =>
      countryConfigs
        .filter((c) => c.active !== false)
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    [countryConfigs]
  );

  const cityCenter = getCityCoords(selectedCity);
  const originLat = userPosition.source !== 'city' && !isOutsideCity ? userPosition.lat : cityCenter.lat;
  const originLng = userPosition.source !== 'city' && !isOutsideCity ? userPosition.lng : cityCenter.lng;

  const pharmacyById = useMemo(() => {
    const map = new Map<string, Pharmacy>();
    pharmacies.forEach((p) => map.set(p.id, p));
    return map;
  }, [pharmacies]);

  const nearbyPharmacies = useMemo(() => {
    return pharmacies
      .filter((p) => p.city === selectedCity)
      .map((pharmacy) => {
        const distanceKm = computeDistanceKm(originLat, originLng, pharmacy.lat, pharmacy.lng);
        const inStockCount = medications.filter(
          (m) => m.pharmacyId === pharmacy.id && getMedicationStockState(m) === 'in_stock'
        ).length;
        return { pharmacy, distanceKm, inStockCount };
      })
      .filter((entry) => {
        if (entry.distanceKm > radiusKm) return false;
        if (onlyOnDuty && !entry.pharmacy.isOnDuty) return false;
        if (onlyOpen && !getPharmacyOpenStatus(entry.pharmacy).isOpen) return false;
        return true;
      })
      .sort((a, b) => a.distanceKm - b.distanceKm);
  }, [pharmacies, medications, selectedCity, originLat, originLng, radiusKm, onlyOnDuty, onlyOpen]);

  const openStats = useMemo(() => {
    let open = 0;
    let closed = 0;
    for (const item of nearbyPharmacies) {
      const st = getPharmacyOpenStatus(item.pharmacy);
      if (st.isOpen) open += 1;
      else if (st.state === 'closed') closed += 1;
    }
    return { open, closed };
  }, [nearbyPharmacies]);

  const effectiveSelectedPharmacyId = useMemo(() => {
    if (selectedPharmacyId && nearbyPharmacies.some((p) => p.pharmacy.id === selectedPharmacyId)) {
      return selectedPharmacyId;
    }
    return nearbyPharmacies[0]?.pharmacy.id ?? null;
  }, [selectedPharmacyId, nearbyPharmacies]);

  const matchingMedications = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return medications
      .map((med) => {
        const pharmacy = pharmacyById.get(med.pharmacyId);
        if (!pharmacy) return null;
        const distanceKm = computeDistanceKm(originLat, originLng, pharmacy.lat, pharmacy.lng);
        return { medication: med, pharmacy, distanceKm };
      })
      .filter((item): item is { medication: Medication; pharmacy: Pharmacy; distanceKm: number } => {
        if (!item) return false;
        if (!onlyFavorites && item.pharmacy.city !== selectedCity) return false;
        if (!onlyFavorites && item.distanceKm > radiusKm) return false;
        if (onlyOnDuty && !item.pharmacy.isOnDuty) return false;
        if (onlyOpen && !getPharmacyOpenStatus(item.pharmacy).isOpen) return false;
        if (onlyFavorites && !favoriteIds.includes(item.medication.id)) return false;
        const state = getMedicationStockState(item.medication);
        if (onlyInStock && (state === 'out' || state === 'expired')) return false;
        if (selectedCategory !== 'Toutes' && item.medication.category !== selectedCategory) {
          return false;
        }
        if (selectedPharmacyId && item.pharmacy.id !== selectedPharmacyId) {
          return false;
        }
        if (!q) return true;
        return (
          item.medication.name.toLowerCase().includes(q) ||
          item.medication.genericName.toLowerCase().includes(q) ||
          item.medication.category.toLowerCase().includes(q) ||
          item.medication.batchNumber.toLowerCase().includes(q) ||
          item.pharmacy.name.toLowerCase().includes(q) ||
          item.pharmacy.district.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const sa = getMedicationStockState(a.medication);
        const sb = getMedicationStockState(b.medication);
        const rank = (s: string) => (s === 'in_stock' ? 0 : s === 'low' ? 1 : s === 'out' ? 2 : 3);
        if (rank(sa) !== rank(sb)) return rank(sa) - rank(sb);
        return a.distanceKm - b.distanceKm;
      });
  }, [
    medications,
    pharmacyById,
    selectedCity,
    originLat,
    originLng,
    radiusKm,
    onlyOnDuty,
    onlyOpen,
    onlyInStock,
    onlyFavorites,
    favoriteIds,
    selectedCategory,
    selectedPharmacyId,
    globalSearch,
  ]);

  const activeFiltersCount =
    (onlyOpen ? 1 : 0) +
    (onlyOnDuty ? 1 : 0) +
    (onlyInStock ? 1 : 0) +
    (selectedPharmacyId ? 1 : 0) +
    (radiusKm !== 15 ? 1 : 0);

  const selectedPharmacyName = selectedPharmacyId
    ? pharmacyById.get(selectedPharmacyId)?.name || null
    : null;

  const scrollToResults = () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    window.requestAnimationFrame(() => {
      document
        .getElementById('resultats-medicaments')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  return (
    <div className="w-full min-w-0 space-y-6 sm:space-y-8">
      {/* 1. Simple, Welcoming Hero with Big Search */}
      <section className="overflow-hidden rounded-[24px] border border-[#E3EAE6] bg-white shadow-xs sm:rounded-[28px] dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          <div className="flex min-w-0 flex-col justify-center p-5 sm:p-8 lg:col-span-7">
            <p className="text-xs font-semibold text-[#0D5C46] dark:text-[#D9F976]">
              {seoBanner ? seoBanner.eyebrow : `Pharmacies près de vous · ${selectedCity}`}
            </p>
            <h2 className="mt-2 text-[26px] font-bold leading-[1.15] tracking-tight text-[#0E2421] sm:text-4xl dark:text-[#ECF4F2]">
              {seoBanner ? seoBanner.title : 'Trouvez votre médicament près de vous.'}
            </h2>
            <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-[#4C6460] sm:text-[15px] dark:text-[#A4C1BB]">
              {seoBanner
                ? seoBanner.description
                : 'Recherchez un médicament, consultez les pharmacies qui le proposent et contactez directement l’officine pour confirmer sa disponibilité.'}
            </p>

            {/* Primary Search Box */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSelectedPharmacyId(null);
                setSelectedCategory('Toutes');
                setOnlyFavorites(false);
                scrollToResults();
              }}
              className="mt-5 flex flex-col gap-2 rounded-2xl border-2 border-[#052E2B]/15 bg-[#F8FAF9] p-2 transition focus-within:border-[#052E2B] sm:flex-row dark:border-[#244A44] dark:bg-[#091514] dark:focus-within:border-[#D9F976]"
            >
              <div className="flex min-h-[46px] flex-1 items-center gap-2.5 px-3">
                <Search className="h-5 w-5 shrink-0 text-[#5E7470] dark:text-[#8FB0AA]" />
                <input
                  type="search"
                  value={globalSearch}
                  onChange={(e) => onGlobalSearchChange(e.target.value)}
                  placeholder="Ex. Paracétamol, Amoxicilline, sirop…"
                  aria-label="Chercher un médicament"
                  className="w-full bg-transparent text-[15px] text-[#0E2421] placeholder:text-[#6F8580] focus:outline-none dark:text-[#ECF4F2] dark:placeholder:text-[#789690]"
                />
              </div>
              <div className="flex min-h-[44px] items-center border-t border-[#E3EAE6] px-3 sm:w-52 sm:border-l sm:border-t-0 dark:border-[#1E3A36]">
                <MapPin className="mr-1.5 h-4 w-4 shrink-0 text-[#5E7470] dark:text-[#8FB0AA]" />
                <select
                  value={selectedCity}
                  disabled={activeCountries.length === 0}
                  onChange={(e) => {
                    onChangeCity(e.target.value as CityName);
                    setSelectedPharmacyId(null);
                  }}
                  aria-label="Choisir votre pays et ville"
                  className="w-full cursor-pointer bg-transparent text-sm font-semibold text-[#0E2421] focus:outline-none disabled:opacity-60 dark:text-[#ECF4F2]"
                >
                  {activeCountries.length === 0 ? (
                    <option value={selectedCity} className="dark:bg-[#0D1E1C]">
                      Aucun pays ouvert
                    </option>
                  ) : (
                    activeCountries.map((c) => (
                      <option key={c.code} value={c.city} className="dark:bg-[#0D1E1C]">
                        {c.name} ({c.city})
                      </option>
                    ))
                  )}
                </select>
              </div>
              <button
                type="submit"
                className="min-h-[46px] shrink-0 cursor-pointer rounded-xl bg-[#052E2B] px-6 text-sm font-bold text-[#D9F976] transition active:scale-[0.98] hover:bg-[#0B3F3B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#052E2B] dark:bg-[#D9F976] dark:text-[#052E2B]"
              >
                Chercher
              </button>
            </form>

            {/* Quick search shortcuts */}
            <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-2 text-xs text-[#5E7470] dark:text-[#8FB0AA]">
              <span className="font-medium">Souvent cherchés :</span>
              {QUICK_QUERIES.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => {
                    onGlobalSearchChange(term);
                    setSelectedPharmacyId(null);
                    setSelectedCategory('Toutes');
                    setOnlyFavorites(false);
                    scrollToResults();
                  }}
                  className="min-h-[32px] cursor-pointer rounded-lg border border-[#DCE5E1] bg-white px-2.5 py-1 text-xs font-medium text-[#0E2421] transition hover:border-[#052E2B] hover:bg-[#F1F8E5] dark:border-[#21403C] dark:bg-[#132926] dark:text-[#ECF4F2] dark:hover:border-[#D9F976]"
                >
                  {term}
                </button>
              ))}
            </div>
          </div>

          <div className="relative min-h-[200px] overflow-hidden sm:min-h-[260px] lg:col-span-5 lg:min-h-[360px]">
            <ResilientImage
              src={IMAGES.heroPharmacy}
              alt="Pharmacienne accueillant une patiente dans une pharmacie partenaire NokaPharma"
              className="h-full w-full object-cover object-center"
              fallbackLabel="Pharmacie partenaire NokaPharma"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#052E2B]/70 via-transparent to-transparent" />
            <div className="absolute bottom-3.5 left-3.5 right-3.5 flex items-center justify-between gap-3 rounded-2xl bg-[#052E2B]/90 px-4 py-3 text-white backdrop-blur-sm">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#D9F976]">Votre médicament nécessite une ordonnance ?</p>
                <p className="text-[11px] text-white/85">Présentez votre ordonnance directement au pharmacien.</p>
              </div>
              <button
                type="button"
                onClick={onOpenPrescriptions}
                className="min-h-[38px] shrink-0 cursor-pointer rounded-xl bg-[#D9F976] px-3.5 text-xs font-bold text-[#052E2B] transition hover:bg-[#CCF25A]"
              >
                Voir les informations
              </button>
            </div>
          </div>
        </div>

        {/* Clean 3-step ordering guide */}
        <div className="grid grid-cols-1 divide-y divide-[#E3EAE6] border-t border-[#E3EAE6] bg-[#F8FAF9] sm:grid-cols-3 sm:divide-x sm:divide-y-0 dark:divide-[#1B3431] dark:border-[#1B3431] dark:bg-[#091514]">
          <div className="flex items-start gap-3 px-5 py-3.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#052E2B] text-xs font-bold tabular-nums text-[#D9F976] dark:bg-[#D9F976] dark:text-[#052E2B]">
              1
            </span>
            <div>
              <p className="text-sm font-bold text-[#0E2421] dark:text-[#ECF4F2]">Cherchez</p>
              <p className="text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                Trouvez votre médicament disponible près de chez vous.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3 px-5 py-3.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#052E2B] text-xs font-bold tabular-nums text-[#D9F976] dark:bg-[#D9F976] dark:text-[#052E2B]">
              2
            </span>
            <div>
              <p className="text-sm font-bold text-[#0E2421] dark:text-[#ECF4F2]">Ajoutez au panier</p>
              <p className="text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                Appuyez sur « Ajouter » puis sur « Voir mon panier ».
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3 px-5 py-3.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#052E2B] text-xs font-bold tabular-nums text-[#D9F976] dark:bg-[#D9F976] dark:text-[#052E2B]">
              3
            </span>
            <div>
              <p className="text-sm font-bold text-[#0E2421] dark:text-[#ECF4F2]">Contactez la pharmacie</p>
              <p className="text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                Appelez la pharmacie pour confirmer le stock et le prix avant de vous déplacer.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Medications Catalog — Immediately Visible & Easy to Order */}
      <section
        id="resultats-medicaments"
        className="w-full min-w-0 scroll-mt-20 space-y-4 sm:scroll-mt-24"
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-xl font-bold tracking-tight text-[#0E2421] sm:text-2xl dark:text-[#ECF4F2]">
              Médicaments disponibles à {selectedCity}
            </h3>
            <p className="mt-0.5 text-sm text-[#5E7470] dark:text-[#8FB0AA]">
              {matchingMedications.length} produit{matchingMedications.length > 1 ? 's' : ''}
              {selectedPharmacyName ? ` · ${selectedPharmacyName}` : ''}
              {globalSearch.trim() ? ` · recherche « ${globalSearch.trim()} »` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowMoreFilters((v) => !v)}
              className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl border border-[#DCE5E1] bg-white px-3.5 text-xs font-semibold text-[#0E2421] transition hover:border-[#052E2B] dark:border-[#21403C] dark:bg-[#0D1E1C] dark:text-[#ECF4F2]"
            >
              <SlidersHorizontal className="h-4 w-4 text-[#052E2B] dark:text-[#D9F976]" />
              <span>Filtres{activeFiltersCount > 0 ? ` (${activeFiltersCount})` : ''}</span>
              {showMoreFilters ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={onOpenCart}
              className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl bg-[#D9F976] px-4 text-xs font-bold text-[#052E2B] transition active:scale-[0.98] hover:bg-[#CCF25A]"
            >
              <ShoppingBag className="h-4 w-4" />
              <span>Panier ({cartCount})</span>
              {cartTotalXof > 0 && (
                <span className="font-mono tabular-nums">· {formatXof(cartTotalXof)}</span>
              )}
            </button>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="no-scrollbar flex min-w-0 items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => {
              setSelectedCategory('Toutes');
              setOnlyFavorites(false);
            }}
            className={`min-h-[38px] shrink-0 cursor-pointer whitespace-nowrap rounded-xl px-3.5 text-xs font-semibold transition ${
              selectedCategory === 'Toutes' && !onlyFavorites
                ? 'bg-[#052E2B] text-[#D9F976] dark:bg-[#D9F976] dark:text-[#052E2B]'
                : 'border border-[#DCE5E1] bg-white text-[#314A46] hover:border-[#052E2B] dark:border-[#21403C] dark:bg-[#0D1E1C] dark:text-[#B8CFCA]'
            }`}
          >
            Tous
          </button>
          <button
            type="button"
            onClick={() => setOnlyFavorites((v) => !v)}
            className={`inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 text-xs font-semibold transition ${
              onlyFavorites
                ? 'bg-rose-600 text-white'
                : 'border border-[#DCE5E1] bg-white text-[#314A46] hover:border-rose-400 dark:border-[#21403C] dark:bg-[#0D1E1C] dark:text-[#B8CFCA]'
            }`}
          >
            <Heart className="h-3.5 w-3.5" />
            Favoris ({favoriteIds.length})
          </button>
          {MEDICATION_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`min-h-[38px] shrink-0 cursor-pointer whitespace-nowrap rounded-xl px-3.5 text-xs font-semibold transition ${
                selectedCategory === cat
                  ? 'bg-[#052E2B] text-[#D9F976] dark:bg-[#D9F976] dark:text-[#052E2B]'
                  : 'border border-[#DCE5E1] bg-white text-[#314A46] hover:border-[#052E2B] dark:border-[#21403C] dark:bg-[#0D1E1C] dark:text-[#B8CFCA]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Optional Simple Filters Panel */}
        {showMoreFilters && (
          <div className="flex flex-col gap-4 rounded-2xl border border-[#DCE5E1] bg-white p-4 sm:flex-row sm:items-center sm:justify-between dark:border-[#1B3431] dark:bg-[#0D1E1C]">
            <div className="flex flex-wrap items-center gap-4 text-sm text-[#0E2421] dark:text-[#ECF4F2]">
              <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={onlyInStock}
                  onChange={(e) => setOnlyInStock(e.target.checked)}
                  className="h-4 w-4 accent-[#052E2B]"
                />
                En stock uniquement
              </label>
              <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={onlyOpen}
                  onChange={(e) => setOnlyOpen(e.target.checked)}
                  className="h-4 w-4 accent-[#052E2B]"
                />
                Pharmacies ouvertes
              </label>
              <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={onlyOnDuty}
                  onChange={(e) => setOnlyOnDuty(e.target.checked)}
                  className="h-4 w-4 accent-[#052E2B]"
                />
                De garde 24h/24
              </label>
            </div>

            <div className="flex items-center gap-3">
              <label htmlFor="simple-radius" className="whitespace-nowrap text-xs font-semibold text-[#5E7470] dark:text-[#8FB0AA]">
                Distance max : <span className="font-mono text-[#0E2421] dark:text-[#ECF4F2]">{radiusKm} km</span>
              </label>
              <input
                id="simple-radius"
                type="range"
                min={2}
                max={25}
                value={radiusKm}
                onChange={(e) => setRadiusKm(Number(e.target.value))}
                className="w-28 cursor-pointer accent-[#052E2B] dark:accent-[#D9F976]"
              />
              {activeFiltersCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setOnlyOpen(false);
                    setOnlyOnDuty(false);
                    setOnlyInStock(false);
                    setSelectedPharmacyId(null);
                    setRadiusKm(15);
                  }}
                  className="whitespace-nowrap text-xs font-semibold text-[#0D5C46] underline dark:text-[#D9F976]"
                >
                  Réinitialiser
                </button>
              )}
            </div>
          </div>
        )}

        {/* Active search / pharmacy reset bar */}
        {(selectedPharmacyName || globalSearch.trim()) && (
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#4C6460] dark:text-[#A4C1BB]">
            <span>
              Filtré par :{' '}
              {globalSearch.trim() && <strong className="text-[#0E2421] dark:text-[#ECF4F2]">« {globalSearch.trim()} »</strong>}
              {globalSearch.trim() && selectedPharmacyName ? ' · ' : ''}
              {selectedPharmacyName && <strong className="text-[#0E2421] dark:text-[#ECF4F2]">{selectedPharmacyName}</strong>}
            </span>
            <button
              type="button"
              onClick={() => {
                onGlobalSearchChange('');
                setSelectedPharmacyId(null);
              }}
              className="font-semibold text-[#0D5C46] underline dark:text-[#D9F976]"
            >
              Tout afficher
            </button>
          </div>
        )}

        {/* Clean Uniform Card Grid (Mobile 1 col · Tablet 2 col · Desktop 3 col) */}
        {loadingCatalog ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-72 rounded-2xl border border-[#E3EAE6] bg-white p-4 dark:border-[#1B3431] dark:bg-[#0D1E1C]"
              >
                <div className="h-32 w-full rounded-xl bg-[#EEF2F0] dark:bg-[#142926]" />
                <div className="mt-4 h-4 w-2/3 rounded bg-[#EEF2F0] dark:bg-[#142926]" />
                <div className="mt-2 h-3 w-1/2 rounded bg-[#EEF2F0] dark:bg-[#142926]" />
                <div className="mt-6 h-10 w-full rounded-xl bg-[#EEF2F0] dark:bg-[#142926]" />
              </div>
            ))}
          </div>
        ) : matchingMedications.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[#CBD7D3] bg-white px-5 py-12 text-center dark:border-[#21403C] dark:bg-[#0D1E1C]">
            <Package className="mx-auto mb-3 h-10 w-10 text-[#8AA09B]" />
            <p className="text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              Aucun médicament trouvé pour cette recherche
            </p>
            <p className="mx-auto mt-1 max-w-md text-sm text-[#5E7470] dark:text-[#8FB0AA]">
              Essayez un autre nom, changez de ville ou retirez les filtres actifs.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              {(globalSearch.trim() || selectedCategory !== 'Toutes' || activeFiltersCount > 0 || onlyFavorites) && (
                <button
                  type="button"
                  onClick={() => {
                    onGlobalSearchChange('');
                    setSelectedCategory('Toutes');
                    setOnlyFavorites(false);
                    setOnlyOpen(false);
                    setOnlyOnDuty(false);
                    setOnlyInStock(false);
                    setSelectedPharmacyId(null);
                    setRadiusKm(15);
                  }}
                  className="min-h-[44px] cursor-pointer rounded-xl bg-[#052E2B] px-5 text-sm font-bold text-[#D9F976] dark:bg-[#D9F976] dark:text-[#052E2B]"
                >
                  Voir tous les médicaments
                </button>
              )}
              <button
                type="button"
                onClick={onOpenPrescriptions}
                className="min-h-[44px] cursor-pointer rounded-xl border border-[#DCE5E1] bg-white px-5 text-sm font-semibold text-[#0E2421] hover:border-[#052E2B] dark:border-[#21403C] dark:bg-[#132926] dark:text-[#ECF4F2]"
              >
                Envoyer mon ordonnance
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
            {matchingMedications.map(({ medication, pharmacy, distanceKm }) => {
              const state = getMedicationStockState(medication);
              const blocked = state === 'expired' || state === 'out';
              const isFav = favoriteIds.includes(medication.id);
              const openInfo = getPharmacyOpenStatus(pharmacy);
              const msg = buildMedicationInquiryMessage(medication, pharmacy);
              const callUrl = buildPharmacyCallUrl(pharmacy.phoneBusiness);
              const waUrl = buildPharmacyWhatsAppUrl(pharmacy, msg);

              const availabilityText =
                state === 'expired'
                  ? 'Indisponible (lot périmé)'
                  : state === 'out'
                  ? 'Rupture de stock'
                  : state === 'low'
                  ? `Stock faible (${medication.stockQty})`
                  : 'En stock';

              const availabilityClass =
                state === 'expired' || state === 'out'
                  ? 'text-rose-700 dark:text-rose-300'
                  : state === 'low'
                  ? 'text-amber-800 dark:text-amber-300'
                  : 'text-emerald-700 dark:text-emerald-300';

              return (
                <article
                  key={medication.id}
                  onClick={() => onSelectMedication(medication, pharmacy)}
                  className="group flex h-full cursor-pointer flex-col overflow-hidden rounded-2xl border border-[#E3EAE6] bg-white transition hover:-translate-y-0.5 hover:border-[#052E2B]/35 hover:shadow-md dark:border-[#1B3431] dark:bg-[#0D1E1C] dark:hover:border-[#D9F976]/40"
                >
                  {/* Clean Image Backdrop */}
                  <div className="relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden bg-[#F2F5F3] dark:bg-[#091514]">
                    {medication.photoDataUrl ? (
                      <img
                        src={medication.photoDataUrl}
                        alt={medication.name}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 text-[#8AA09B]">
                        <Package className="h-9 w-9" />
                        <span className="text-[11px] font-medium">{medication.category}</span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(medication.id);
                      }}
                      aria-label={isFav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                      className={`absolute right-2.5 top-2.5 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white/92 shadow-xs backdrop-blur-xs transition active:scale-95 dark:bg-[#0D1E1C]/90 ${
                        isFav ? 'text-rose-600' : 'text-[#5E7470] hover:text-rose-600'
                      }`}
                    >
                      <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                    </button>
                  </div>

                  {/* Card Body — Identical Field Order */}
                  <div className="flex flex-1 flex-col p-4">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5E7470] dark:text-[#8FB0AA]">
                      {medication.category}
                      {medication.requiresPrescription ? ' · Ordonnance demandée' : ''}
                    </p>

                    <h4 className="mt-1 line-clamp-1 text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                      {medication.name}
                    </h4>

                    <p className="mt-0.5 line-clamp-1 text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                      {medication.dosage} · {medication.form}
                    </p>

                    <div className="mt-2.5 border-t border-[#EEF3F1] pt-2.5 text-xs text-[#314A46] dark:border-[#1A312E] dark:text-[#B8CFCA]">
                      <p className="flex items-center gap-1.5 font-semibold">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-[#052E2B] dark:text-[#D9F976]" />
                        <span className="truncate">{pharmacy.name}</span>
                      </p>
                      <p className="mt-0.5 truncate text-[#5E7470] dark:text-[#8FB0AA]">
                        {pharmacy.district} · {distanceKm} km ·{' '}
                        <span className={openInfo.isOpen ? 'font-semibold text-emerald-700 dark:text-emerald-300' : 'font-semibold text-rose-700 dark:text-rose-300'}>
                          {openInfo.shortLabel}
                        </span>
                      </p>
                    </div>

                    <div className="mt-auto pt-3.5">
                      <div className="mb-2.5 flex items-baseline justify-between gap-2">
                        <span className="font-mono text-lg font-bold tabular-nums text-[#0E2421] dark:text-[#ECF4F2]">
                          {formatXof(medication.priceXof)}
                        </span>
                        <span className={`inline-flex items-center gap-1 text-xs font-semibold ${availabilityClass}`}>
                          {state === 'expired' && <AlertOctagon className="h-3.5 w-3.5" />}
                          {availabilityText}
                        </span>
                      </div>

                      <button
                        type="button"
                        disabled={blocked}
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddToCart(medication, pharmacy);
                        }}
                        className={`flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl text-sm font-bold transition active:scale-[0.98] ${
                          blocked
                            ? 'cursor-not-allowed bg-[#ECEFED] text-[#6F8580] dark:bg-[#172B28] dark:text-[#6B8782]'
                            : 'cursor-pointer bg-[#D9F976] text-[#052E2B] hover:bg-[#CCF25A]'
                        }`}
                      >
                        <Plus className="h-4 w-4" />
                        {state === 'expired'
                          ? 'Lot bloqué'
                          : state === 'out'
                          ? 'Indisponible'
                          : 'Ajouter au panier'}
                      </button>

                      {/* Simple direct help links */}
                      {(callUrl || waUrl) && (
                        <div className="mt-2 flex items-center justify-center gap-4 text-xs font-medium text-[#5E7470] dark:text-[#8FB0AA]">
                          {callUrl && (
                            <a
                              href={callUrl}
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex min-h-[32px] items-center gap-1 hover:text-[#052E2B] hover:underline dark:hover:text-[#D9F976]"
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
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex min-h-[32px] items-center gap-1 hover:text-emerald-700 hover:underline dark:hover:text-emerald-300"
                            >
                              <MessageCircle className="h-3 w-3" />
                              WhatsApp
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Nearby Pharmacies & Optional Map (Kept Below So Ordering Comes First) */}
      <section
        id="recherche-proximite"
        className="scroll-mt-24 overflow-hidden rounded-[24px] border border-[#E3EAE6] bg-white p-5 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-[#0E2421] sm:text-xl dark:text-[#ECF4F2]">
              Pharmacies à {selectedCity}
            </h3>
            <p className="text-xs text-[#5E7470] sm:text-sm dark:text-[#8FB0AA]">
              {nearbyPharmacies.length} pharmacie{nearbyPharmacies.length > 1 ? 's' : ''} proche{nearbyPharmacies.length > 1 ? 's' : ''}
              {openStats.open > 0 ? ` · ${openStats.open} ouverte${openStats.open > 1 ? 's' : ''}` : ''}
              {openStats.closed > 0 ? ` · ${openStats.closed} fermée${openStats.closed > 1 ? 's' : ''}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowMapSection((v) => !v)}
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-4 text-xs font-bold text-[#0E2421] transition hover:border-[#052E2B] dark:border-[#21403C] dark:bg-[#132926] dark:text-[#ECF4F2]"
          >
            <Navigation className="h-4 w-4 text-[#052E2B] dark:text-[#D9F976]" />
            {showMapSection ? 'Masquer la carte' : 'Voir sur la carte'}
          </button>
        </div>

        {/* Simple pharmacy chooser list */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {nearbyPharmacies.length === 0 ? (
            <p className="col-span-full py-6 text-center text-sm text-[#5E7470] dark:text-[#8FB0AA]">
              Aucune pharmacie enregistrée à {selectedCity} pour le moment.
            </p>
          ) : (
            nearbyPharmacies.slice(0, 6).map(({ pharmacy, distanceKm, inStockCount }) => {
              const isActive = selectedPharmacyId === pharmacy.id;
              const openInfo = getPharmacyOpenStatus(pharmacy);
              const mapsUrl = buildGoogleMapsDirectionsUrl(pharmacy);
              return (
                <div
                  key={pharmacy.id}
                  onClick={() => {
                    setSelectedPharmacyId((prev) => (prev === pharmacy.id ? null : pharmacy.id));
                    scrollToResults();
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedPharmacyId((prev) => (prev === pharmacy.id ? null : pharmacy.id));
                      scrollToResults();
                    }
                  }}
                  className={`cursor-pointer rounded-2xl border p-4 text-left transition ${
                    isActive
                      ? 'border-[#052E2B] bg-[#F1F8E5] dark:border-[#D9F976] dark:bg-[#17332C]'
                      : 'border-[#E3EAE6] bg-[#F8FAF9] hover:border-[#052E2B]/40 dark:border-[#1E3B37] dark:bg-[#091514]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="truncate text-sm font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                      {pharmacy.name}
                    </p>
                    <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-[#052E2B] dark:text-[#D9F976]">
                      {distanceKm} km
                    </span>
                  </div>
                  <p className="mt-1 truncate text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                    {pharmacy.district} ·{' '}
                    <span className={openInfo.isOpen ? 'font-semibold text-emerald-700 dark:text-emerald-300' : 'font-semibold text-rose-700 dark:text-rose-300'}>
                      {openInfo.shortLabel}
                    </span>
                    {pharmacy.isOnDuty ? ' · De garde' : ''}
                  </p>
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                    <span>{inStockCount} réf. en stock · ~{pharmacy.deliveryTimeMin} min</span>
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="font-semibold text-[#0D5C46] hover:underline dark:text-[#D9F976]"
                    >
                      Itinéraire
                    </a>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Optional Interactive Map & GPS controls */}
        {showMapSection && (
          <div className="mt-5 space-y-4 border-t border-[#EEF3F1] pt-5 dark:border-[#1A312E]">
            <LiveLocationBar
              position={userPosition}
              isSharingLive={isSharingLive}
              isOutsideCity={isOutsideCity}
              gpsError={gpsError}
              activePeersCount={liveParticipants.length}
              repositionMode={repositionMode}
              roleLabel="patient"
              isSignedIn={isSignedIn}
              onToggleLive={onToggleLiveLocation}
              onToggleReposition={() => setRepositionMode((prev) => !prev)}
            />

            <ProximityMap
              city={selectedCity}
              radiusKm={radiusKm}
              items={nearbyPharmacies}
              selectedPharmacyId={effectiveSelectedPharmacyId}
              onSelectPharmacy={(id) =>
                setSelectedPharmacyId((prev) => (prev === id ? null : id))
              }
              userPosition={userPosition}
              userLabel={userPosition.source === 'gps' ? 'Votre position' : 'Vous'}
              liveParticipants={liveParticipants}
              repositionMode={repositionMode}
              onPickLatLng={
                onPickManualLatLng
                  ? (lat, lng) => {
                      onPickManualLatLng(lat, lng);
                      setRepositionMode(false);
                    }
                  : undefined
              }
              onPickPosition={(x, y) => {
                onPickManualPosition(x, y);
                setRepositionMode(false);
              }}
            />
          </div>
        )}
      </section>

      {/* 4. Helpful Extras — Prescriptions, Delivery & Assistance */}
      <section className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-2">
        <article className="flex min-w-0 flex-col overflow-hidden rounded-[24px] border border-[#E3EAE6] bg-white dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <div className="aspect-[16/9] overflow-hidden bg-[#EAF1EE] dark:bg-[#132926]">
            <ResilientImage
              src={IMAGES.prescriptionMobile}
              alt="Patient prenant en photo une ordonnance médicale avec son téléphone"
              className="h-full w-full object-cover object-center"
              fallbackLabel="Ordonnance"
            />
          </div>
          <div className="flex flex-1 flex-col p-5">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0D5C46] dark:text-[#D9F976]">
              <FileText className="h-4 w-4" />
              Ordonnance médicale
            </p>
            <h3 className="mt-1.5 text-lg font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              Envoyez votre ordonnance en photo
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-[#526B66] dark:text-[#96B3AD]">
              Prenez une photo claire de votre ordonnance. Seule la pharmacie choisie la consulte pour préparer votre commande.
            </p>
            <div className="mt-auto flex flex-wrap gap-2.5 pt-4">
              <button
                type="button"
                onClick={onOpenPrescriptions}
                className="min-h-[44px] cursor-pointer rounded-xl bg-[#052E2B] px-5 text-sm font-bold text-[#D9F976] transition hover:bg-[#0B3F3B] dark:bg-[#D9F976] dark:text-[#052E2B]"
              >
                Envoyer une ordonnance
              </button>
              <button
                type="button"
                onClick={onOpenCareTools}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#DCE5E1] px-4 text-sm font-semibold text-[#0E2421] hover:border-[#052E2B] dark:border-[#21403C] dark:text-[#ECF4F2]"
              >
                <AlarmClock className="h-4 w-4" />
                Rappels &amp; Urgences
              </button>
            </div>
          </div>
        </article>

        <article className="flex min-w-0 flex-col overflow-hidden rounded-[24px] border border-[#E3EAE6] bg-white dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <div className="aspect-[16/9] overflow-hidden bg-[#EAF1EE] dark:bg-[#132926]">
            <ResilientImage
              src={IMAGES.deliveryCourier}
              alt="Livreur remettant une commande de pharmacie à domicile"
              className="h-full w-full object-cover object-center"
              fallbackLabel="Livraison et aide"
            />
          </div>
          <div className="flex flex-1 flex-col p-5">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0D5C46] dark:text-[#D9F976]">
              <Truck className="h-4 w-4" />
              Livraison &amp; accompagnement
            </p>
            <h3 className="mt-1.5 text-lg font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              Payez à la livraison ou par mobile
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-[#526B66] dark:text-[#96B3AD]">
              Choisissez la livraison chez vous ou le retrait gratuit. Un doute sur un médicament ? Posez votre question avant de commander.
            </p>
            <div className="mt-auto flex flex-wrap gap-2.5 pt-4">
              <button
                type="button"
                onClick={onOpenAssistant}
                className="min-h-[44px] cursor-pointer rounded-xl bg-[#D9F976] px-5 text-sm font-bold text-[#052E2B] transition hover:bg-[#CCF25A]"
              >
                Poser une question
              </button>
              <button
                type="button"
                onClick={onOpenPharmacistDashboard}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#DCE5E1] px-4 text-sm font-semibold text-[#0E2421] hover:border-[#052E2B] dark:border-[#21403C] dark:text-[#ECF4F2]"
              >
                <Building2 className="h-4 w-4" />
                Je suis pharmacien
              </button>
            </div>
          </div>
        </article>
      </section>
    </div>
  );
}
