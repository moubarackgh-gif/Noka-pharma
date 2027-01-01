import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  LocateFixed,
  MapPin,
  Navigation,
  Phone,
  Radio,
  Store,
  User,
  X,
} from 'lucide-react';
import {
  buildRouteDirectionsUrl,
  computeDistanceKm,
  formatClockTime,
  getPharmacyOpenStatus,
  normalizePhoneForDial,
} from '../lib/format';
import { CITY_COORDS } from '../lib/referenceData';
import type { GeoPoint } from '../hooks/useLiveLocation';
import type { LiveLocation, OrderRecord, Pharmacy } from '../types';

interface OrderTrackingMapModalProps {
  open: boolean;
  mode: 'patient_for_pharmacy' | 'pharmacy_for_patient';
  order: OrderRecord | null;
  pharmacy: Pharmacy | null;
  userPosition: GeoPoint;
  liveParticipants: LiveLocation[];
  onClose: () => void;
  onRefreshLocation?: () => void;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isValidLatLng(lat?: number, lng?: number): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    (Math.abs(lat) > 0.001 || Math.abs(lng) > 0.001)
  );
}

export function OrderTrackingMapModal({
  open,
  mode,
  order,
  pharmacy,
  userPosition,
  liveParticipants,
  onClose,
  onRefreshLocation,
}: OrderTrackingMapModalProps) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const overlayRef = useRef<L.LayerGroup | null>(null);
  const hasFittedRef = useRef(false);
  const [travelMode, setTravelMode] = useState<'driving' | 'walking'>('driving');

  // Resolve real-time coordinates for both endpoints
  const resolved = useMemo(() => {
    if (!order) return null;

    // Pharmacy coordinates: live share from owner if active, else official published pharmacy lat/lng
    const livePharmacyLoc = liveParticipants.find(
      (loc) =>
        loc.isSharing &&
        ((pharmacy && loc.pharmacyId === pharmacy.id) ||
          loc.userId === order.pharmacyOwnerId)
    );
    const hasOfficialPharmacyCoords =
      pharmacy && isValidLatLng(pharmacy.lat, pharmacy.lng);
    const cityFallback = CITY_COORDS[order.city] || CITY_COORDS.Cotonou;
    const pharmacyPoint = livePharmacyLoc && isValidLatLng(livePharmacyLoc.lat, livePharmacyLoc.lng)
      ? {
          lat: livePharmacyLoc.lat,
          lng: livePharmacyLoc.lng,
          accuracyM: livePharmacyLoc.accuracyM || 0,
          source: 'live' as const,
          updatedAtIso: livePharmacyLoc.updatedAtIso,
        }
      : hasOfficialPharmacyCoords && pharmacy
      ? {
          lat: pharmacy.lat,
          lng: pharmacy.lng,
          accuracyM: 0,
          source: 'official' as const,
          updatedAtIso: pharmacy.statusChangedAt || '',
        }
      : {
          lat: cityFallback.lat,
          lng: cityFallback.lng,
          accuracyM: 2000,
          source: 'fallback' as const,
          updatedAtIso: '',
        };

    // Customer coordinates: live share if active, else order snapshot saved at checkout / manual send
    const livePatientLoc = liveParticipants.find(
      (loc) => loc.isSharing && loc.userId === order.patientId
    );
    const hasSavedPatientCoords = isValidLatLng(order.patientLat, order.patientLng);
    const patientPoint =
      livePatientLoc && isValidLatLng(livePatientLoc.lat, livePatientLoc.lng)
        ? {
            lat: livePatientLoc.lat,
            lng: livePatientLoc.lng,
            accuracyM: livePatientLoc.accuracyM || 0,
            source: 'live' as const,
            updatedAtIso: livePatientLoc.updatedAtIso,
          }
        : hasSavedPatientCoords
        ? {
            lat: order.patientLat!,
            lng: order.patientLng!,
            accuracyM: order.patientAccuracyM || 0,
            source: 'saved' as const,
            updatedAtIso: order.patientLocationUpdatedAt || order.createdAtIso,
          }
        : null;

    // For customer viewing pharmacy route, use customer's own current GPS (when real)
    const viewerIsRealGps = userPosition.source !== 'city' && isValidLatLng(userPosition.lat, userPosition.lng);

    const origin =
      mode === 'patient_for_pharmacy'
        ? { lat: pharmacyPoint.lat, lng: pharmacyPoint.lng }
        : viewerIsRealGps
        ? { lat: userPosition.lat, lng: userPosition.lng }
        : null;

    const destination =
      mode === 'patient_for_pharmacy'
        ? patientPoint
          ? { lat: patientPoint.lat, lng: patientPoint.lng }
          : null
        : { lat: pharmacyPoint.lat, lng: pharmacyPoint.lng };

    const distanceKm =
      origin && destination
        ? computeDistanceKm(origin.lat, origin.lng, destination.lat, destination.lng)
        : null;

    const etaMin =
      distanceKm !== null
        ? Math.max(
            2,
            Math.round(
              travelMode === 'walking'
                ? (distanceKm / 4.5) * 60
                : (distanceKm / 24) * 60 + 2
            )
          )
        : null;

    return {
      pharmacyPoint,
      patientPoint,
      viewerIsRealGps,
      origin,
      destination,
      distanceKm,
      etaMin,
    };
  }, [order, pharmacy, liveParticipants, userPosition, mode, travelMode]);

  useEffect(() => {
    hasFittedRef.current = false;
  }, [open, order?.id, mode]);

  // Mount Leaflet map inside modal
  useEffect(() => {
    if (!open || !order || !mapElRef.current || mapRef.current) return;
    const center = CITY_COORDS[order.city] || CITY_COORDS.Cotonou;
    const startLat = resolved?.destination?.lat ?? resolved?.pharmacyPoint.lat ?? center.lat;
    const startLng = resolved?.destination?.lng ?? resolved?.pharmacyPoint.lng ?? center.lng;

    const map = L.map(mapElRef.current, {
      center: [startLat, startLng],
      zoom: 14,
      zoomControl: true,
      attributionControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);

    overlayRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    window.setTimeout(() => map.invalidateSize(), 160);

    return () => {
      map.remove();
      mapRef.current = null;
      overlayRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, order?.id]);

  // Render live markers & connecting route
  useEffect(() => {
    const map = mapRef.current;
    const layer = overlayRef.current;
    if (!open || !order || !map || !layer || !resolved) return;
    layer.clearLayers();

    const boundsPoints: Array<[number, number]> = [];

    const phLat = resolved.pharmacyPoint.lat;
    const phLng = resolved.pharmacyPoint.lng;
    const phStatus = pharmacy ? getPharmacyOpenStatus(pharmacy) : null;
    const phDotColor =
      resolved.pharmacyPoint.source === 'live'
        ? '#10b981'
        : phStatus?.state === 'closed'
        ? '#e11d48'
        : phStatus?.state === 'on_duty'
        ? '#f59e0b'
        : '#052E2B';

    const phIcon = L.divIcon({
      className: 'noka-order-map-marker',
      html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);white-space:nowrap;">
        <span style="background:#052E2B;color:#D9F976;font-size:10.5px;font-weight:700;padding:2px 8px;border-radius:9999px;box-shadow:0 2px 8px rgba(0,0,0,0.28);max-width:170px;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(order.pharmacyName)}</span>
        <span style="margin-top:2px;width:14px;height:14px;border-radius:9999px;background:${phDotColor};border:2.5px solid #D9F976;box-shadow:0 2px 6px rgba(0,0,0,0.35);"></span>
      </div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });
    L.marker([phLat, phLng], { icon: phIcon, zIndexOffset: 700 }).addTo(layer);
    boundsPoints.push([phLat, phLng]);

    // Patient marker
    const clientPos =
      mode === 'patient_for_pharmacy'
        ? resolved.patientPoint
        : resolved.viewerIsRealGps
        ? {
            lat: userPosition.lat,
            lng: userPosition.lng,
            accuracyM: userPosition.accuracyM,
            source: 'live' as const,
          }
        : null;

    if (clientPos) {
      const clientLabel =
        mode === 'patient_for_pharmacy' ? order.patientName || 'Client' : 'Vous';
      const isLive = clientPos.source === 'live';
      const dotBg = isLive ? '#0284C7' : '#0D9488';

      if (clientPos.accuracyM > 0) {
        L.circle([clientPos.lat, clientPos.lng], {
          radius: Math.min(1200, Math.max(10, clientPos.accuracyM)),
          color: dotBg,
          weight: 1.2,
          fillColor: dotBg,
          fillOpacity: 0.14,
          interactive: false,
        }).addTo(layer);
      }

      const clientIcon = L.divIcon({
        className: 'noka-order-map-marker',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);white-space:nowrap;">
          <span style="background:${dotBg};color:#fff;font-size:10.5px;font-weight:700;padding:2px 8px;border-radius:9999px;box-shadow:0 2px 8px rgba(0,0,0,0.28);max-width:155px;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(clientLabel)}${isLive ? ' · Direct' : ''}</span>
          <span style="margin-top:2px;width:14px;height:14px;border-radius:9999px;background:${dotBg};border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);"></span>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      L.marker([clientPos.lat, clientPos.lng], { icon: clientIcon, zIndexOffset: 800 }).addTo(layer);
      boundsPoints.push([clientPos.lat, clientPos.lng]);

      L.polyline(
        [
          [phLat, phLng],
          [clientPos.lat, clientPos.lng],
        ],
        {
          color: '#052E2B',
          weight: 3,
          dashArray: '7 7',
          opacity: 0.85,
          interactive: false,
        }
      ).addTo(layer);
    }

    if (!hasFittedRef.current && boundsPoints.length > 0) {
      hasFittedRef.current = true;
      if (boundsPoints.length >= 2) {
        const bounds = L.latLngBounds(boundsPoints);
        map.fitBounds(bounds, { padding: [46, 46], maxZoom: 16, animate: false });
      } else {
        map.setView(boundsPoints[0], 15, { animate: false });
      }
    }
  }, [open, order, pharmacy, mode, resolved, userPosition.lat, userPosition.lng, userPosition.accuracyM]);

  if (!open || !order || !resolved) return null;

  const isPharmacyViewingClient = mode === 'patient_for_pharmacy';
  const contactPhone = isPharmacyViewingClient
    ? order.patientPhone
    : pharmacy?.phoneBusiness || '';
  const dialHref = normalizePhoneForDial(contactPhone);

  const directionsUrl = resolved.destination
    ? buildRouteDirectionsUrl({
        destinationLat: resolved.destination.lat,
        destinationLng: resolved.destination.lng,
        originLat: resolved.origin?.lat,
        originLng: resolved.origin?.lng,
        travelMode,
      })
    : null;

  const handleRecenterBoth = () => {
    const map = mapRef.current;
    if (!map) return;
    const pts: Array<[number, number]> = [[resolved.pharmacyPoint.lat, resolved.pharmacyPoint.lng]];
    if (isPharmacyViewingClient && resolved.patientPoint) {
      pts.push([resolved.patientPoint.lat, resolved.patientPoint.lng]);
    } else if (!isPharmacyViewingClient && resolved.viewerIsRealGps) {
      pts.push([userPosition.lat, userPosition.lng]);
    }
    if (pts.length >= 2) {
      map.fitBounds(L.latLngBounds(pts), { padding: [46, 46], maxZoom: 16, animate: true });
    } else {
      map.setView(pts[0], 15, { animate: true });
    }
  };

  const phStatus = pharmacy ? getPharmacyOpenStatus(pharmacy) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={
        isPharmacyViewingClient
          ? `Localisation du client ${order.patientName}`
          : `Localisation de ${order.pharmacyName}`
      }
    >
      <div className="flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[28px] border border-[#DCE5E1] bg-white shadow-2xl sm:rounded-3xl dark:border-[#1E3B37] dark:bg-[#0D1E1C]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E3EAE6] px-4 py-3.5 sm:px-6 sm:py-4 dark:border-[#1E3B37]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#052E2B] px-2.5 py-0.5 text-[10px] font-bold text-[#D9F976]">
                {isPharmacyViewingClient ? (
                  <>
                    <User className="h-3 w-3" />
                    Client · Livraison
                  </>
                ) : (
                  <>
                    <Store className="h-3 w-3" />
                    Retrait en pharmacie
                  </>
                )}
              </span>
              <span className="font-mono text-[11px] font-semibold text-[#5E7470] dark:text-[#8FB0AA]">
                {order.reference}
              </span>
              {((isPharmacyViewingClient && resolved.patientPoint?.source === 'live') ||
                (!isPharmacyViewingClient && resolved.pharmacyPoint.source === 'live')) && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <Radio className="h-3 w-3 animate-pulse" />
                  Temps réel
                </span>
              )}
            </div>
            <h3 className="mt-1 truncate text-base font-bold text-[#0E2421] sm:text-lg dark:text-[#ECF4F2]">
              {isPharmacyViewingClient
                ? `Position de ${order.patientName}`
                : order.pharmacyName}
            </h3>
            <p className="truncate text-xs text-[#5E7470] dark:text-[#8FB0AA]">
              {isPharmacyViewingClient
                ? order.deliveryAddress || order.city
                : pharmacy
                ? `${pharmacy.address}, ${pharmacy.district}, ${pharmacy.city}`
                : order.city}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la carte"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#5E7470] hover:bg-[#F2F6F4] dark:hover:bg-[#17312E]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Map */}
        <div className="relative h-[300px] w-full shrink-0 bg-[#ECF3EF] sm:h-[360px] dark:bg-[#0B1B19]">
          <div ref={mapElRef} className="z-0 h-full w-full" />

          <button
            type="button"
            onClick={handleRecenterBoth}
            className="absolute bottom-3 right-3 z-[450] rounded-full border border-[#DCE5E1] bg-white/95 px-3 py-1.5 text-[11px] font-bold text-[#052E2B] shadow-sm backdrop-blur-md hover:bg-white dark:border-[#1F3A36] dark:bg-[#0D1E1C]/95 dark:text-[#D9F976]"
          >
            Tout afficher
          </button>

          {resolved.distanceKm !== null && (
            <div className="absolute left-3 top-3 z-[450] rounded-2xl border border-[#DCE5E1]/90 bg-white/95 px-3 py-1.5 text-[11px] shadow-sm backdrop-blur-md dark:border-[#1F3A36] dark:bg-[#0D1E1C]/95">
              <p className="font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                {resolved.distanceKm} km · ~{resolved.etaMin} min
                {travelMode === 'walking' ? ' à pied' : ' en véhicule'}
              </p>
            </div>
          )}

          {isPharmacyViewingClient && !resolved.patientPoint && (
            <div className="pointer-events-none absolute inset-x-3 bottom-12 z-[450] rounded-2xl border border-amber-300 bg-amber-50/95 px-3.5 py-2.5 text-center text-xs font-semibold text-amber-900 shadow-md dark:border-amber-800 dark:bg-amber-950/90 dark:text-amber-200">
              Le client n’a pas encore partagé son point GPS exact. Adresse indiquée :{' '}
              <strong>{order.deliveryAddress}</strong>.
            </div>
          )}
        </div>

        {/* Details & Actions */}
        <div className="space-y-3 overflow-y-auto px-4 pb-[max(env(safe-area-inset-bottom),16px)] pt-3.5 sm:px-6 sm:py-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-3 text-xs dark:border-[#1E3B37] dark:bg-[#091514]">
            <div className="min-w-0 space-y-0.5">
              {isPharmacyViewingClient ? (
                <>
                  <p className="font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                    {resolved.patientPoint?.source === 'live'
                      ? 'GPS client actif en temps réel'
                      : resolved.patientPoint?.source === 'saved'
                      ? 'Position GPS enregistrée avec la commande'
                      : 'Adresse texte uniquement (GPS non partagé)'}
                  </p>
                  {resolved.patientPoint && (
                    <p className="font-mono text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
                      {resolved.patientPoint.lat.toFixed(5)}, {resolved.patientPoint.lng.toFixed(5)}
                      {resolved.patientPoint.accuracyM > 0
                        ? ` · ±${Math.round(resolved.patientPoint.accuracyM)} m`
                        : ''}
                      {resolved.patientPoint.updatedAtIso
                        ? ` · Màj ${formatClockTime(resolved.patientPoint.updatedAtIso)}`
                        : ''}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                      {resolved.pharmacyPoint.source === 'live'
                        ? 'Position officine en direct'
                        : resolved.pharmacyPoint.source === 'official'
                        ? 'Position officielle synchronisée'
                        : 'Position approximative (centre-ville)'}
                    </p>
                    {phStatus && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${phStatus.badgeClass}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${phStatus.dotClass}`} />
                        {phStatus.shortLabel}
                      </span>
                    )}
                  </div>
                  <p className="font-mono text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
                    {resolved.pharmacyPoint.lat.toFixed(5)}, {resolved.pharmacyPoint.lng.toFixed(5)}
                    {pharmacy?.hours ? ` · ${pharmacy.hours}` : ''}
                  </p>
                </>
              )}
            </div>

            {!isPharmacyViewingClient && (
              <div className="flex shrink-0 items-center rounded-full border border-[#DCE5E1] bg-white p-0.5 text-[11px] font-bold dark:border-[#21403C] dark:bg-[#0D1E1C]">
                <button
                  type="button"
                  onClick={() => setTravelMode('driving')}
                  className={`rounded-full px-2.5 py-1 transition ${
                    travelMode === 'driving'
                      ? 'bg-[#052E2B] text-[#D9F976]'
                      : 'text-[#5E7470]'
                  }`}
                >
                  Moto / Voiture
                </button>
                <button
                  type="button"
                  onClick={() => setTravelMode('walking')}
                  className={`rounded-full px-2.5 py-1 transition ${
                    travelMode === 'walking'
                      ? 'bg-[#052E2B] text-[#D9F976]'
                      : 'text-[#5E7470]'
                  }`}
                >
                  À pied
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {directionsUrl && (
              <a
                href={directionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-[#D9F976] px-4 py-2.5 text-xs font-bold text-[#052E2B] transition hover:bg-[#CCF25A]"
              >
                <Navigation className="h-4 w-4" />
                {isPharmacyViewingClient
                  ? 'Itinéraire vers le client'
                  : 'Suivre l’itinéraire pour y aller'}
              </a>
            )}
            {dialHref && (
              <a
                href={`tel:${dialHref}`}
                className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#052E2B] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#0B3F3B]"
              >
                <Phone className="h-3.5 w-3.5" />
                Appeler
              </a>
            )}
            {onRefreshLocation && (
              <button
                type="button"
                onClick={() => {
                  hasFittedRef.current = false;
                  onRefreshLocation();
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[#DCE5E1] px-3.5 py-2.5 text-xs font-bold text-[#0E2421] hover:bg-[#F2F6F4] dark:border-[#21403C] dark:text-[#ECF4F2] dark:hover:bg-[#17312E]"
              >
                <LocateFixed className="h-3.5 w-3.5" />
                Actualiser GPS
              </button>
            )}
          </div>

          {!isPharmacyViewingClient && !resolved.viewerIsRealGps && (
            <p className="flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-300">
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              Activez votre GPS (« Actualiser GPS ») pour voir la distance exacte depuis votre position actuelle.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
