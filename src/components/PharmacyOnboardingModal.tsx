import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Crosshair,
  Loader2,
  MapPin,
  Navigation,
  Radio,
  Sparkles,
  X,
} from 'lucide-react';
import {
  findNearestSupportedCity,
  projectLatLngToMap,
  type GeoPoint,
} from '../hooks/useLiveLocation';
import { DEFAULT_COUNTRIES_CONFIG } from '../lib/countryEngine';
import { getCityCoords } from '../lib/referenceData';
import { formatPlanCurrency, resolveVisiblePlans } from '../lib/plans';
import type { CityName, CountryConfig, PharmacyPlan, SubscriptionPlan } from '../types';
import { LocationPickerMap } from './LocationPickerMap';

interface PharmacyOnboardingModalProps {
  open: boolean;
  onClose: () => void;
  defaultCity: CityName;
  subscriptionPlans?: SubscriptionPlan[];
  defaultPlanId?: string;
  registrationsOpen?: boolean;
  countryConfigs?: CountryConfig[];
  livePosition?: GeoPoint;
  isTrackingGps?: boolean;
  onRequestLiveGps?: () => void;
  onSubmit: (payload: {
    name: string;
    city: CityName;
    district: string;
    address: string;
    phoneBusiness: string;
    hours: string;
    isOnDuty: boolean;
    deliveryFeeXof: number;
    deliveryTimeMin: number;
    deliveryRadiusKm: number;
    plan: PharmacyPlan;
    countryCode: string;
    lat: number;
    lng: number;
    mapX: number;
    mapY: number;
  }) => Promise<void>;
}

type LocationSource = 'gps' | 'manual' | 'city';

function roundCoord(val: number): number {
  return Math.round(val * 1000000) / 1000000;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

interface ReverseGeoResult {
  district?: string;
  address?: string;
  label?: string;
}

async function reverseGeocode(lat: number, lng: number, signal?: AbortSignal): Promise<ReverseGeoResult | null> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat
    )}&lon=${encodeURIComponent(lng)}&zoom=18&accept-language=fr`;
    const res = await fetch(url, {
      signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      display_name?: string;
      address?: Record<string, string | undefined>;
    };
    const addr = data.address || {};
    const district =
      addr.neighbourhood ||
      addr.suburb ||
      addr.quarter ||
      addr.city_district ||
      addr.town ||
      addr.village;
    const roadParts = [addr.house_number, addr.road || addr.pedestrian || addr.residential].filter(
      Boolean
    );
    const landmark = addr.amenity || addr.building || addr.shop;
    const addressLine = [landmark, roadParts.join(' '), district]
      .filter((part, idx, arr) => Boolean(part) && arr.indexOf(part) === idx)
      .join(', ');

    return {
      district: district?.slice(0, 80),
      address: (addressLine || data.display_name || '').slice(0, 200),
      label: data.display_name?.split(',').slice(0, 3).join(', '),
    };
  } catch {
    return null;
  }
}

export function PharmacyOnboardingModal({
  open,
  onClose,
  defaultCity,
  subscriptionPlans = [],
  defaultPlanId = 'pro',
  registrationsOpen = true,
  countryConfigs = DEFAULT_COUNTRIES_CONFIG,
  livePosition,
  onRequestLiveGps,
  onSubmit,
}: PharmacyOnboardingModalProps) {
  const activePlans = resolveVisiblePlans(subscriptionPlans);
  const activeCountries = countryConfigs
    .filter((c) => c.active !== false)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const [name, setName] = useState('');
  const [city, setCity] = useState<CityName>(defaultCity);
  const [district, setDistrict] = useState('');
  const [address, setAddress] = useState('');
  const [phoneBusiness, setPhoneBusiness] = useState('');
  const [hours, setHours] = useState('08h00 – 22h00');
  const [isOnDuty, setIsOnDuty] = useState(false);
  const [deliveryFeeXof, setDeliveryFeeXof] = useState('1000');
  const [deliveryTimeMin, setDeliveryTimeMin] = useState('30');
  const [deliveryRadiusKm, setDeliveryRadiusKm] = useState('8');
  const [plan, setPlan] = useState<PharmacyPlan>(defaultPlanId);

  // Live GPS & map pin state
  const [lat, setLat] = useState<number>(getCityCoords(defaultCity).lat);
  const [lng, setLng] = useState<number>(getCityCoords(defaultCity).lng);
  const [mapX, setMapX] = useState<number>(50);
  const [mapY, setMapY] = useState<number>(52);
  const [accuracyM, setAccuracyM] = useState<number | null>(null);
  const [locSource, setLocSource] = useState<LocationSource>('city');
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'locating' | 'watching' | 'error'>('idle');
  const [isLiveWatchOn, setIsLiveWatchOn] = useState(false);
  const [gpsMessage, setGpsMessage] = useState<string | null>(null);
  const [geoLabel, setGeoLabel] = useState<string | null>(null);
  const [geocoding, setGeocoding] = useState(false);
  const [showManualCoords, setShowManualCoords] = useState(false);
  const [outsideCityInfo, setOutsideCityInfo] = useState<{ nearest: CityName; distKm: number } | null>(null);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const geoAbortRef = useRef<AbortController | null>(null);
  const districtRef = useRef('');
  const addressRef = useRef('');
  const initializedForOpenRef = useRef(false);

  useEffect(() => {
    districtRef.current = district;
  }, [district]);

  useEffect(() => {
    addressRef.current = address;
  }, [address]);

  const stopLocalWatch = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setIsLiveWatchOn(false);
    setGpsStatus((curr) => (curr === 'watching' ? 'idle' : curr));
  }, []);

  const runReverseGeocode = useCallback(async (targetLat: number, targetLng: number, forceFill = false) => {
    geoAbortRef.current?.abort();
    const controller = new AbortController();
    geoAbortRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    setGeocoding(true);
    try {
      const result = await reverseGeocode(targetLat, targetLng, controller.signal);
      if (controller.signal.aborted || !result) return;
      if (result.label) setGeoLabel(result.label);
      if (result.district && (forceFill || districtRef.current.trim().length < 2)) {
        setDistrict(result.district);
      }
      if (result.address && (forceFill || addressRef.current.trim().length < 4)) {
        setAddress(result.address);
      }
    } finally {
      window.clearTimeout(timeout);
      if (!controller.signal.aborted) {
        setGeocoding(false);
      }
    }
  }, []);

  const applyGpsCoordinates = useCallback(
    (
      nextLat: number,
      nextLng: number,
      nextAccuracyM: number | null,
      source: LocationSource,
      options: { autoDetectCity?: boolean; fetchAddress?: boolean; forceAddress?: boolean } = {}
    ) => {
      const safeLat = roundCoord(clamp(nextLat, -90, 90));
      const safeLng = roundCoord(clamp(nextLng, -180, 180));
      setLat(safeLat);
      setLng(safeLng);
      setAccuracyM(nextAccuracyM !== null ? Math.max(1, Math.round(nextAccuracyM)) : null);
      setLocSource(source);

      let targetCity = city;
      if (options.autoDetectCity) {
        const nearest = findNearestSupportedCity(safeLat, safeLng);
        targetCity = nearest.city;
        setCity(nearest.city);
        if (nearest.distanceKm > 35) {
          setOutsideCityInfo({ nearest: nearest.city, distKm: nearest.distanceKm });
        } else {
          setOutsideCityInfo(null);
        }
      }

      const projected = projectLatLngToMap(safeLat, safeLng, targetCity);
      setMapX(projected.mapX);
      setMapY(projected.mapY);

      if (options.fetchAddress) {
        runReverseGeocode(safeLat, safeLng, options.forceAddress);
      }
    },
    [city, runReverseGeocode]
  );

  // Initialize plan & location when modal opens
  useEffect(() => {
    if (!open) {
      stopLocalWatch();
      geoAbortRef.current?.abort();
      initializedForOpenRef.current = false;
      return;
    }

    if (activePlans.length > 0 && !activePlans.some((p) => p.id === defaultPlanId)) {
      setPlan(activePlans[0].id);
    } else {
      setPlan(defaultPlanId);
    }

    if (!initializedForOpenRef.current) {
      initializedForOpenRef.current = true;
      setErrorMsg(null);
      setGpsMessage(null);
      if (livePosition && livePosition.source === 'gps') {
        const nearest = findNearestSupportedCity(livePosition.lat, livePosition.lng);
        setCity(nearest.city);
        const projected = projectLatLngToMap(livePosition.lat, livePosition.lng, nearest.city);
        setLat(roundCoord(livePosition.lat));
        setLng(roundCoord(livePosition.lng));
        setMapX(projected.mapX);
        setMapY(projected.mapY);
        setAccuracyM(Math.max(1, Math.round(livePosition.accuracyM || 15)));
        setLocSource('gps');
        setOutsideCityInfo(
          nearest.distanceKm > 35 ? { nearest: nearest.city, distKm: nearest.distanceKm } : null
        );
        runReverseGeocode(livePosition.lat, livePosition.lng, false);
      } else {
        const center = getCityCoords(defaultCity);
        setCity(defaultCity);
        setLat(center.lat);
        setLng(center.lng);
        setMapX(50);
        setMapY(52);
        setAccuracyM(null);
        setLocSource('city');
        setOutsideCityInfo(null);
        setGeoLabel(null);
      }
    }
  }, [open, defaultPlanId, defaultCity, subscriptionPlans, livePosition, stopLocalWatch, runReverseGeocode]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      geoAbortRef.current?.abort();
    };
  }, []);

  if (!open) return null;

  const handleCityChange = (nextCity: CityName) => {
    setCity(nextCity);
    if (locSource === 'city') {
      const center = getCityCoords(nextCity);
      setLat(center.lat);
      setLng(center.lng);
      setMapX(50);
      setMapY(52);
      setOutsideCityInfo(null);
    } else {
      const projected = projectLatLngToMap(lat, lng, nextCity);
      setMapX(projected.mapX);
      setMapY(projected.mapY);
      const nearest = findNearestSupportedCity(lat, lng);
      setOutsideCityInfo(
        projected.isOutsideCity ? { nearest: nearest.city, distKm: nearest.distanceKm } : null
      );
    }
  };

  const handleCaptureGpsOnce = () => {
    setErrorMsg(null);
    setGpsMessage(null);
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsStatus('error');
      setGpsMessage('La géolocalisation GPS n’est pas disponible sur cet appareil.');
      return;
    }
    setGpsStatus('locating');
    onRequestLiveGps?.();
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsStatus(isLiveWatchOn ? 'watching' : 'idle');
        applyGpsCoordinates(
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.accuracy,
          'gps',
          { autoDetectCity: true, fetchAddress: true, forceAddress: false }
        );
        setGpsMessage(
          `Position GPS verrouillée (±${Math.max(1, Math.round(pos.coords.accuracy))} m).`
        );
      },
      (err) => {
        setGpsStatus('error');
        if (err.code === err.PERMISSION_DENIED) {
          setGpsMessage('Autorisez l’accès à la localisation dans votre navigateur pour positionner votre pharmacie.');
        } else if (err.code === err.TIMEOUT) {
          setGpsMessage('Signal GPS lent. Réessayez ou placez le repère directement sur la carte.');
        } else {
          setGpsMessage('Position GPS temporairement indisponible. Vous pouvez cliquer sur la carte.');
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const handleToggleLiveWatch = () => {
    if (isLiveWatchOn) {
      stopLocalWatch();
      setGpsMessage('Suivi GPS en direct mis en pause.');
      return;
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsStatus('error');
      setGpsMessage('La géolocalisation GPS n’est pas disponible sur cet appareil.');
      return;
    }
    setGpsMessage(null);
    setGpsStatus('watching');
    setIsLiveWatchOn(true);
    onRequestLiveGps?.();

    const id = navigator.geolocation.watchPosition(
      (pos) => {
        applyGpsCoordinates(
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.accuracy,
          'gps',
          { autoDetectCity: true, fetchAddress: !geoLabel, forceAddress: false }
        );
        setGpsMessage(
          `Suivi en direct actif — précision ±${Math.max(1, Math.round(pos.coords.accuracy))} m.`
        );
      },
      (err) => {
        stopLocalWatch();
        setGpsStatus('error');
        setGpsMessage(
          err.code === err.PERMISSION_DENIED
            ? 'Autorisation GPS refusée. Placez le repère sur la carte ci-dessous.'
            : 'Interruption du signal GPS en direct.'
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 2000 }
    );
    watchIdRef.current = id;
  };

  const handlePickExactLatLng = (nextLat: number, nextLng: number) => {
    stopLocalWatch();
    applyGpsCoordinates(nextLat, nextLng, 10, 'manual', {
      autoDetectCity: true,
      fetchAddress: true,
      forceAddress: false,
    });
    setGpsMessage('Emplacement exact placé sur la carte OpenStreetMap.');
  };

  const handleManualCoordApply = (nextLatStr: string, nextLngStr: string) => {
    const parsedLat = Number(nextLatStr);
    const parsedLng = Number(nextLngStr);
    if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) return;
    stopLocalWatch();
    applyGpsCoordinates(parsedLat, parsedLng, null, 'manual', {
      autoDetectCity: true,
      fetchAddress: false,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (name.trim().length < 2 || district.trim().length < 2 || address.trim().length < 4) {
      setErrorMsg('Renseignez le nom, le quartier et l’adresse complète de l’officine.');
      return;
    }
    if (phoneBusiness.trim().length < 6) {
      setErrorMsg('Indiquez un numéro de téléphone professionnel valide.');
      return;
    }
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      setErrorMsg('Les coordonnées GPS sont invalides.');
      return;
    }

    const country =
      activeCountries.find((c) => c.city === city) ||
      countryConfigs.find((c) => c.city === city);
    if (country && country.active === false) {
      setErrorMsg(`Les inscriptions sont temporairement indisponibles pour ${country.name}.`);
      return;
    }
    const safeMapX = clamp(Math.round(mapX * 10) / 10, 0, 100);
    const safeMapY = clamp(Math.round(mapY * 10) / 10, 0, 100);

    setSaving(true);
    try {
      await onSubmit({
        name: name.trim(),
        city,
        district: district.trim(),
        address: address.trim(),
        phoneBusiness: phoneBusiness.trim(),
        hours: hours.trim() || '08h00 – 22h00',
        isOnDuty,
        deliveryFeeXof: Math.max(0, Math.round(Number(deliveryFeeXof) || 0)),
        deliveryTimeMin: Math.min(180, Math.max(5, Math.round(Number(deliveryTimeMin) || 30))),
        deliveryRadiusKm: Math.min(50, Math.max(1, Math.round(Number(deliveryRadiusKm) || 8))),
        plan,
        countryCode: country?.code || 'SN',
        lat: roundCoord(lat),
        lng: roundCoord(lng),
        mapX: safeMapX,
        mapY: safeMapY,
      });
      stopLocalWatch();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setErrorMsg(
        msg && msg.length < 140
          ? msg
          : 'Impossible d’enregistrer l’officine dans Firebase. Vérifiez votre connexion.'
      );
    } finally {
      setSaving(false);
    }
  };

  const radiusNum = Math.min(50, Math.max(1, Number(deliveryRadiusKm) || 8));

  const inputClass =
    'w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2.5 text-sm text-[#0E2421] outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514] dark:text-[#ECF4F2]';

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <div className="fixed inset-0 bg-black/50 backdrop-blur-xs" onClick={onClose} />
      <div className="relative z-10 flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-[28px] border border-[#DCE5E1] bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl sm:rounded-3xl sm:pb-0 dark:border-[#1E3B37] dark:bg-[#0D1E1C]">
        <div className="flex justify-center pt-2.5 sm:hidden">
          <span className="h-1 w-10 rounded-full bg-[#CBD7D3] dark:bg-[#2A4A45]" />
        </div>
        <div className="flex items-center justify-between border-b border-[#E3EAE6] px-4 py-3.5 sm:px-6 sm:py-4 dark:border-[#1E3B37]">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#052E2B] text-[#D9F976]">
              <Building2 className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                Enregistrer mon officine
              </h2>
              <p className="text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                Positionnement GPS réel &amp; publication immédiate
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F2F6F4] text-[#4C6460] dark:bg-[#17312E]"
            aria-label="Fermer"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto p-4 sm:p-6">
          <div>
            <label className="mb-1 block text-xs font-semibold">Nom de la pharmacie *</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex. Pharmacie Centrale du Plateau"
              className={inputClass}
              required
            />
          </div>

          {/* Localisation GPS en temps réel */}
          <div className="rounded-2xl border border-[#0D5C46]/20 bg-[#052E2B] p-3.5 text-white sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-[#D9F976]">
                  {locSource === 'gps' ? (
                    <Navigation className="h-4 w-4" />
                  ) : (
                    <MapPin className="h-4 w-4" />
                  )}
                </span>
                <div>
                  <p className="text-xs font-bold text-white">Localisation GPS de l’officine</p>
                  <p className="text-[11px] text-white/65">
                    {locSource === 'gps'
                      ? `GPS réel${accuracyM ? ` (±${accuracyM} m)` : ''}`
                      : locSource === 'manual'
                      ? 'Repère ajusté manuellement'
                      : `Centre de ${city} (touchez GPS)`}
                  </p>
                </div>
              </div>

              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold ${
                  isLiveWatchOn
                    ? 'bg-[#D9F976] text-[#052E2B]'
                    : locSource === 'gps'
                    ? 'bg-emerald-500/20 text-emerald-200'
                    : 'bg-white/10 text-white/75'
                }`}
              >
                {isLiveWatchOn ? (
                  <>
                    <Radio className="h-3 w-3 animate-pulse" />
                    Direct
                  </>
                ) : locSource === 'gps' ? (
                  <>
                    <CheckCircle2 className="h-3 w-3" />
                    GPS actif
                  </>
                ) : (
                  'À positionner'
                )}
              </span>
            </div>

            {/* Action buttons */}
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleCaptureGpsOnce}
                disabled={gpsStatus === 'locating'}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#D9F976] px-3 py-2 text-xs font-bold text-[#052E2B] transition hover:bg-[#CCF25A] active:scale-[0.98] disabled:opacity-65"
              >
                {gpsStatus === 'locating' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Crosshair className="h-3.5 w-3.5" />
                )}
                {gpsStatus === 'locating' ? 'Localisation…' : 'Utiliser ma position GPS'}
              </button>

              <button
                type="button"
                onClick={handleToggleLiveWatch}
                className={`inline-flex items-center justify-center gap-1.5 rounded-full border px-3 py-2 text-xs font-semibold transition ${
                  isLiveWatchOn
                    ? 'border-[#D9F976] bg-[#D9F976]/20 text-[#D9F976]'
                    : 'border-white/20 bg-white/10 text-white hover:bg-white/15'
                }`}
              >
                <Radio className={`h-3.5 w-3.5 ${isLiveWatchOn ? 'animate-pulse' : ''}`} />
                {isLiveWatchOn ? 'Arrêter direct' : 'Suivi direct'}
              </button>
            </div>

            {/* Real OpenStreetMap pin picker */}
            <LocationPickerMap
              lat={lat}
              lng={lng}
              accuracyM={locSource === 'gps' ? accuracyM : null}
              deliveryRadiusKm={radiusNum}
              onChangeLatLng={handlePickExactLatLng}
            />

            {/* Live feedback & reverse geocoding helper */}
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="min-w-0 flex-1 text-white/80">
                {geocoding ? (
                  <span className="inline-flex items-center gap-1.5 text-[#D9F976]">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Recherche de l’adresse exacte…
                  </span>
                ) : gpsMessage ? (
                  <span>{gpsMessage}</span>
                ) : geoLabel ? (
                  <span className="truncate block">Repère : {geoLabel}</span>
                ) : (
                  <span>Placez le repère sur l’entrée de votre officine.</span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {locSource !== 'city' && (
                  <button
                    type="button"
                    onClick={() => runReverseGeocode(lat, lng, true)}
                    disabled={geocoding}
                    className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 font-semibold text-[#D9F976] transition hover:bg-white/20 disabled:opacity-50"
                  >
                    <Sparkles className="h-3 w-3" />
                    Déduire l’adresse
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowManualCoords((prev) => !prev)}
                  className="text-white/75 underline underline-offset-2 hover:text-white"
                >
                  {showManualCoords ? 'Masquer' : 'Lat/Lng'}
                </button>
              </div>
            </div>

            {outsideCityInfo && (
              <p className="mt-2 rounded-xl bg-amber-500/20 px-2.5 py-1.5 text-[11px] font-medium text-amber-100">
                Position détectée à {outsideCityInfo.distKm} km de {outsideCityInfo.nearest}. Vos vraies coordonnées GPS seront bien conservées.
              </p>
            )}

            {showManualCoords && (
              <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-white/10 pt-2.5">
                <div>
                  <label className="mb-1 block text-[10px] font-semibold text-white/70">Latitude</label>
                  <input
                    type="number"
                    step="0.00001"
                    min={-90}
                    max={90}
                    value={lat}
                    onChange={(e) => handleManualCoordApply(e.target.value, String(lng))}
                    className="w-full rounded-lg border border-white/20 bg-black/25 px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-[#D9F976]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-semibold text-white/70">Longitude</label>
                  <input
                    type="number"
                    step="0.00001"
                    min={-180}
                    max={180}
                    value={lng}
                    onChange={(e) => handleManualCoordApply(String(lat), e.target.value)}
                    className="w-full rounded-lg border border-white/20 bg-black/25 px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-[#D9F976]"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Pays &amp; Ville *</label>
              <select
                value={city}
                disabled={activeCountries.length === 0}
                onChange={(e) => handleCityChange(e.target.value as CityName)}
                className={inputClass}
              >
                {activeCountries.length === 0 ? (
                  <option value={city}>Aucun pays disponible</option>
                ) : (
                  activeCountries.map((c) => (
                    <option key={c.code} value={c.city}>
                      {c.name} — {c.city}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Quartier *</label>
              <input
                type="text"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                placeholder="Ex. Cocody II Plateaux"
                className={inputClass}
                required
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">Adresse complète *</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Avenue, rue, repère"
              className={inputClass}
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Téléphone professionnel *</label>
              <input
                type="tel"
                value={phoneBusiness}
                onChange={(e) => setPhoneBusiness(e.target.value)}
                placeholder="+221 33 000 00 00"
                className={inputClass}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Horaires</label>
              <input
                type="text"
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                placeholder="08h00 – 22h00"
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold">Frais (FCFA)</label>
              <input
                type="number"
                min={0}
                value={deliveryFeeXof}
                onChange={(e) => setDeliveryFeeXof(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Délai (min)</label>
              <input
                type="number"
                min={5}
                max={180}
                value={deliveryTimeMin}
                onChange={(e) => setDeliveryTimeMin(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Rayon (km)</label>
              <input
                type="number"
                min={1}
                max={50}
                value={deliveryRadiusKm}
                onChange={(e) => setDeliveryRadiusKm(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={isOnDuty}
                onChange={(e) => setIsOnDuty(e.target.checked)}
                className="accent-[#052E2B]"
              />
              De garde 24h/24
            </label>
            <select
              value={plan}
              onChange={(e) => setPlan(e.target.value)}
              className="rounded-full border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-1.5 text-xs font-semibold dark:border-[#21403C] dark:bg-[#091514]"
            >
              {activePlans.length > 0 ? (
                activePlans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {formatPlanCurrency(p.monthlyPriceXof, p.currency)}/mois
                  </option>
                ))
              ) : (
                <>
                  <option value="essentiel">Formule Essentiel</option>
                  <option value="pro">Formule Pro — IA Gemini</option>
                  <option value="gemini-max">Formule Gemini IA Max (complète)</option>
                  <option value="reseau">Formule Réseau</option>
                </>
              )}
            </select>
          </div>

          {!registrationsOpen && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
              Les nouvelles inscriptions d’officines sont momentanément fermées par l’administration.
            </p>
          )}

          {errorMsg && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {errorMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={saving || !registrationsOpen}
            className="w-full rounded-full bg-[#D9F976] py-3 text-sm font-bold text-[#052E2B] transition hover:bg-[#CCF25A] active:scale-[0.98] disabled:opacity-60"
          >
            {saving ? 'Création en cours…' : 'Créer mon officine'}
          </button>
        </form>
      </div>
    </div>
  );
}
