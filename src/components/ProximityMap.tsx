import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { getPharmacyOpenStatus } from '../lib/format';
import { getCityCoords } from '../lib/referenceData';
import type { GeoPoint } from '../hooks/useLiveLocation';
import type { CityName, LiveLocation, Pharmacy } from '../types';

interface PharmacyMapItem {
  pharmacy: Pharmacy;
  distanceKm: number;
  inStockCount: number;
}

export interface DeliveryMapPin {
  orderId: string;
  userId?: string;
  reference: string;
  patientName: string;
  address: string;
  lat: number;
  lng: number;
  isLive: boolean;
  statusLabel: string;
}

interface ProximityMapProps {
  city: CityName;
  radiusKm: number;
  items: PharmacyMapItem[];
  selectedPharmacyId: string | null;
  onSelectPharmacy: (id: string) => void;
  userPosition: GeoPoint;
  userLabel?: string;
  liveParticipants?: LiveLocation[];
  deliveryPins?: DeliveryMapPin[];
  onSelectDeliveryPin?: (orderId: string) => void;
  repositionMode?: boolean;
  onPickPosition?: (mapX: number, mapY: number) => void;
  onPickLatLng?: (lat: number, lng: number) => void;
  heightClassName?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isValidLatLng(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function ProximityMap({
  city,
  radiusKm,
  items,
  selectedPharmacyId,
  onSelectPharmacy,
  userPosition,
  userLabel = 'Vous',
  liveParticipants = [],
  deliveryPins = [],
  onSelectDeliveryPin,
  repositionMode = false,
  onPickPosition,
  onPickLatLng,
  heightClassName = 'h-[310px] sm:h-[390px] lg:h-[430px]',
}: ProximityMapProps) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const overlayLayerRef = useRef<L.LayerGroup | null>(null);
  const lastCityRef = useRef<CityName | null>(null);
  const hasFitRealGpsRef = useRef(false);

  const repositionModeRef = useRef(repositionMode);
  const onPickLatLngRef = useRef(onPickLatLng);
  const onPickPositionRef = useRef(onPickPosition);
  const onSelectPharmacyRef = useRef(onSelectPharmacy);
  const onSelectDeliveryPinRef = useRef(onSelectDeliveryPin);
  const cityRef = useRef(city);

  useEffect(() => {
    repositionModeRef.current = repositionMode;
  }, [repositionMode]);
  useEffect(() => {
    onPickLatLngRef.current = onPickLatLng;
  }, [onPickLatLng]);
  useEffect(() => {
    onPickPositionRef.current = onPickPosition;
  }, [onPickPosition]);
  useEffect(() => {
    onSelectPharmacyRef.current = onSelectPharmacy;
  }, [onSelectPharmacy]);
  useEffect(() => {
    onSelectDeliveryPinRef.current = onSelectDeliveryPin;
  }, [onSelectDeliveryPin]);
  useEffect(() => {
    cityRef.current = city;
  }, [city]);

  const selectedItem = items.find((i) => i.pharmacy.id === selectedPharmacyId) || items[0] || null;

  // Initialisation de la vraie carte OpenStreetMap / Leaflet
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;
    const center = getCityCoords(city);
    const startLat = isValidLatLng(userPosition.lat, userPosition.lng) ? userPosition.lat : center.lat;
    const startLng = isValidLatLng(userPosition.lat, userPosition.lng) ? userPosition.lng : center.lng;

    const map = L.map(mapElRef.current, {
      center: [startLat, startLng],
      zoom: userPosition.source === 'city' ? 13 : 15,
      zoomControl: true,
      attributionControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);

    overlayLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    lastCityRef.current = city;

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (!repositionModeRef.current) return;
      const lat = Math.round(e.latlng.lat * 1000000) / 1000000;
      const lng = Math.round(e.latlng.lng * 1000000) / 1000000;
      if (onPickLatLngRef.current) {
        onPickLatLngRef.current(lat, lng);
      } else if (onPickPositionRef.current) {
        const c = getCityCoords(cityRef.current);
        const cosLat = Math.max(0.2, Math.cos((c.lat * Math.PI) / 180));
        const dxKm = (lng - c.lng) * 111.32 * cosLat;
        const dyKm = (lat - c.lat) * 111.32;
        const x = Math.min(95, Math.max(5, 50 + (dxKm / 25) * 42));
        const y = Math.min(95, Math.max(5, 50 - (dyKm / 25) * 42));
        onPickPositionRef.current(x, y);
      }
    });

    window.setTimeout(() => map.invalidateSize(), 120);

    return () => {
      map.remove();
      mapRef.current = null;
      overlayLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Recentre quand la ville change (si utilisateur en mode centre-ville)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || lastCityRef.current === city) return;
    lastCityRef.current = city;
    if (userPosition.source === 'city') {
      const center = getCityCoords(city);
      map.setView([center.lat, center.lng], 13, { animate: true });
    }
  }, [city, userPosition.source]);

  // Recentre une première fois sur la vraie position GPS dès qu'elle est obtenue
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (userPosition.source === 'gps' && !hasFitRealGpsRef.current && isValidLatLng(userPosition.lat, userPosition.lng)) {
      hasFitRealGpsRef.current = true;
      map.setView([userPosition.lat, userPosition.lng], 15, { animate: true });
    }
    if (userPosition.source === 'city') {
      hasFitRealGpsRef.current = false;
    }
  }, [userPosition.source, userPosition.lat, userPosition.lng]);

  // Dessine les marqueurs exacts (utilisateur, pharmacies, participants live, rayon & précision)
  useEffect(() => {
    const map = mapRef.current;
    const layer = overlayLayerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();

    const cityCenter = getCityCoords(city);
    const uLat = isValidLatLng(userPosition.lat, userPosition.lng) ? userPosition.lat : cityCenter.lat;
    const uLng = isValidLatLng(userPosition.lat, userPosition.lng) ? userPosition.lng : cityCenter.lng;

    // Cercle du rayon de recherche réel (en mètres)
    L.circle([uLat, uLng], {
      radius: Math.max(500, radiusKm * 1000),
      color: '#052E2B',
      weight: 1.5,
      dashArray: '6 5',
      fillColor: '#D9F976',
      fillOpacity: 0.08,
      interactive: false,
    }).addTo(layer);

    // Cercle de précision GPS réelle (en mètres)
    if (userPosition.source !== 'city' && userPosition.accuracyM > 0) {
      L.circle([uLat, uLng], {
        radius: Math.min(2000, Math.max(8, userPosition.accuracyM)),
        color: '#0284C7',
        weight: 1.2,
        fillColor: '#0284C7',
        fillOpacity: 0.14,
        interactive: false,
      }).addTo(layer);
    }

    // Ligne de liaison vers l'officine sélectionnée
    if (
      selectedItem &&
      isValidLatLng(selectedItem.pharmacy.lat, selectedItem.pharmacy.lng)
    ) {
      L.polyline(
        [
          [uLat, uLng],
          [selectedItem.pharmacy.lat, selectedItem.pharmacy.lng],
        ],
        {
          color: '#052E2B',
          weight: 2.2,
          dashArray: '6 6',
          opacity: 0.8,
          interactive: false,
        }
      ).addTo(layer);
    }

    // Marqueur exact de l'utilisateur
    const userDotColor =
      userPosition.source === 'gps' ? '#0284C7' : userPosition.source === 'manual' ? '#059669' : '#052E2B';
    const userIcon = L.divIcon({
      className: 'noka-map-marker',
      html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);white-space:nowrap;">
        <div style="width:18px;height:18px;border-radius:9999px;background:#ffffff;border:3px solid ${userDotColor};box-shadow:0 2px 8px rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;">
          <div style="width:6px;height:6px;border-radius:9999px;background:${userDotColor};"></div>
        </div>
        <span style="margin-top:2px;background:#052E2B;color:#D9F976;font-size:10px;font-weight:700;padding:1px 6px;border-radius:9999px;box-shadow:0 1px 4px rgba(0,0,0,0.25);">${escapeHtml(userLabel)}</span>
      </div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });
    L.marker([uLat, uLng], { icon: userIcon, zIndexOffset: 900 })
      .bindTooltip(
        `${escapeHtml(userLabel)} · ${uLat.toFixed(5)}, ${uLng.toFixed(5)}${
          userPosition.source === 'gps' ? ` (±${Math.round(userPosition.accuracyM)} m)` : ''
        }`,
        { direction: 'top' }
      )
      .addTo(layer);

    // Identifiants déjà affichés comme clients de livraison (évite les doublons empilés)
    const deliveryUserIds = new Set(
      deliveryPins.map((p) => p.userId).filter((uid): uid is string => Boolean(uid))
    );

    // Autres participants en direct (livreurs / pharmaciens / clients)
    liveParticipants.forEach((loc) => {
      if (!isValidLatLng(loc.lat, loc.lng)) return;
      if (loc.role === 'patient' && deliveryUserIds.has(loc.userId)) return;
      const bg =
        loc.role === 'pharmacist' ? '#047857' : loc.role === 'courier' ? '#d97706' : '#0284c7';
      const rolePrefix =
        loc.role === 'pharmacist' ? 'Officine' : loc.role === 'courier' ? 'Livreur' : 'Client';
      const icon = L.divIcon({
        className: 'noka-map-marker',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);white-space:nowrap;">
          <span style="background:${bg};color:#fff;font-size:10px;font-weight:600;padding:1px 6px;border-radius:9999px;box-shadow:0 2px 6px rgba(0,0,0,0.25);max-width:130px;overflow:hidden;text-overflow:ellipsis;">${rolePrefix} · ${escapeHtml(loc.displayLabel)}</span>
          <span style="margin-top:2px;width:10px;height:10px;border-radius:9999px;background:${bg};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,0.3);"></span>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      L.marker([loc.lat, loc.lng], { icon, zIndexOffset: 500 }).addTo(layer);
    });

    // Clients des commandes de livraison actives (GPS en direct ou GPS enregistré lors de la commande)
    deliveryPins.forEach((pin) => {
      if (!isValidLatLng(pin.lat, pin.lng)) return;
      const pinColor = pin.isLive ? '#0284C7' : '#059669';
      const badgeText = pin.isLive ? 'LIVE' : 'CMD';

      // Ligne pointillée entre l'officine et le client à livrer
      L.polyline(
        [
          [uLat, uLng],
          [pin.lat, pin.lng],
        ],
        {
          color: pinColor,
          weight: 2,
          dashArray: '5 6',
          opacity: 0.72,
          interactive: false,
        }
      ).addTo(layer);

      const icon = L.divIcon({
        className: 'noka-map-marker',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);cursor:pointer;white-space:nowrap;">
          <span style="background:${pinColor};color:#ffffff;border:1.5px solid #ffffff;font-size:10px;font-weight:800;padding:2px 7px;border-radius:9999px;box-shadow:0 2px 8px rgba(0,0,0,0.3);max-width:175px;overflow:hidden;text-overflow:ellipsis;">${badgeText} · ${escapeHtml(pin.patientName)}</span>
          <span style="margin-top:2px;width:15px;height:15px;border-radius:9999px;background:${pinColor};border:2.5px solid #ffffff;box-shadow:0 2px 8px rgba(2,132,199,0.5);"></span>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const tooltipLines = [
        `<strong>${escapeHtml(pin.reference)} · ${escapeHtml(pin.patientName)}</strong>`,
        `${escapeHtml(pin.statusLabel)} · ${pin.isLive ? 'GPS en direct' : 'GPS enregistré'}`,
        pin.address ? escapeHtml(pin.address) : '',
        'Cliquez pour ouvrir l’itinéraire',
      ].filter(Boolean);

      const marker = L.marker([pin.lat, pin.lng], { icon, zIndexOffset: 760 });
      marker.bindTooltip(tooltipLines.join('<br/>'), { direction: 'top' });
      marker.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        onSelectDeliveryPinRef.current?.(pin.orderId);
      });
      marker.addTo(layer);
    });

    // Pharmacies positionnées selon leurs VRAIES coordonnées GPS lat/lng
    items.forEach(({ pharmacy, distanceKm }) => {
      if (!isValidLatLng(pharmacy.lat, pharmacy.lng)) return;
      const isSelected = selectedItem?.pharmacy.id === pharmacy.id;
      const openInfo = getPharmacyOpenStatus(pharmacy);
      const dotColor = isSelected
        ? '#D9F976'
        : openInfo.state === 'closed'
        ? '#e11d48'
        : openInfo.state === 'on_duty'
        ? '#f59e0b'
        : openInfo.state === 'open'
        ? '#10b981'
        : '#052E2B';
      const pillBg = isSelected
        ? '#052E2B'
        : openInfo.state === 'closed'
        ? '#fff1f2'
        : '#ffffff';
      const pillColor = isSelected
        ? '#D9F976'
        : openInfo.state === 'closed'
        ? '#be123c'
        : '#0E2421';
      const pillBorder = isSelected ? '#052E2B' : openInfo.state === 'closed' ? '#fda4af' : '#cbd5cf';

      const icon = L.divIcon({
        className: 'noka-map-marker',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);cursor:pointer;white-space:nowrap;">
          <span style="background:${pillBg};color:${pillColor};border:1px solid ${pillBorder};font-size:10px;font-weight:700;padding:2px 7px;border-radius:9999px;box-shadow:0 2px 6px rgba(0,0,0,0.22);max-width:160px;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(pharmacy.name)} · ${distanceKm} km</span>
          <span style="margin-top:2px;width:${isSelected ? 15 : 12}px;height:${isSelected ? 15 : 12}px;border-radius:9999px;background:${dotColor};border:2px solid #fff;box-shadow:0 1px 5px rgba(0,0,0,0.35);"></span>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const marker = L.marker([pharmacy.lat, pharmacy.lng], {
        icon,
        zIndexOffset: isSelected ? 800 : 400,
      });
      marker.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        onSelectPharmacyRef.current(pharmacy.id);
      });
      marker.addTo(layer);
    });
  }, [city, radiusKm, items, selectedItem, userPosition, userLabel, liveParticipants, deliveryPins]);

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    if (isValidLatLng(userPosition.lat, userPosition.lng)) {
      map.setView([userPosition.lat, userPosition.lng], userPosition.source === 'city' ? 13 : 16, {
        animate: true,
      });
    }
  };

  const handleFitDeliveries = () => {
    const map = mapRef.current;
    if (!map || deliveryPins.length === 0) return;
    const pts: Array<[number, number]> = [];
    if (isValidLatLng(userPosition.lat, userPosition.lng)) {
      pts.push([userPosition.lat, userPosition.lng]);
    }
    deliveryPins.forEach((p) => {
      if (isValidLatLng(p.lat, p.lng)) {
        pts.push([p.lat, p.lng]);
      }
    });
    if (pts.length >= 2) {
      map.fitBounds(L.latLngBounds(pts), { padding: [46, 46], maxZoom: 16 });
    } else if (pts.length === 1) {
      map.setView(pts[0], 15, { animate: true });
    }
  };

  return (
    <div
      className={`relative w-full ${heightClassName} overflow-hidden rounded-3xl border border-[#DCE5E1] bg-[#ECF3EF] dark:border-[#1E3B37] dark:bg-[#0B1B19] ${
        repositionMode ? 'ring-2 ring-[#052E2B]/50 dark:ring-[#D9F976]/60' : ''
      }`}
    >
      <div
        ref={mapElRef}
        className={`h-full w-full z-0 ${repositionMode ? 'cursor-crosshair' : ''}`}
        aria-label={`Carte interactive GPS des pharmacies à ${city}`}
      />

      {repositionMode && (
        <div className="pointer-events-none absolute left-2.5 right-2.5 top-2.5 z-[450] rounded-full bg-[#052E2B] px-3 py-1.5 text-center text-[11px] font-bold text-[#D9F976] shadow-md sm:left-14 sm:right-auto sm:px-3.5 sm:text-xs">
          Cliquez exactement sur votre emplacement sur la carte
        </div>
      )}

      <div className="absolute bottom-11 right-2.5 z-[450] flex items-center gap-1.5">
        {deliveryPins.length > 0 && (
          <button
            type="button"
            onClick={handleFitDeliveries}
            className="rounded-full border border-[#052E2B] bg-[#052E2B] px-2.5 py-1 text-[10.5px] font-bold text-[#D9F976] shadow-sm transition hover:bg-[#0B3F3B]"
          >
            Voir livraisons ({deliveryPins.length})
          </button>
        )}
        <button
          type="button"
          onClick={handleRecenter}
          className="rounded-full border border-[#DCE5E1] bg-white/95 px-2.5 py-1 text-[10.5px] font-bold text-[#052E2B] shadow-sm backdrop-blur-md transition hover:bg-white dark:border-[#1F3A36] dark:bg-[#0D1E1C]/95 dark:text-[#D9F976]"
        >
          Recentrer
        </button>
      </div>

      <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-[450] flex max-w-[calc(100%-96px)] flex-wrap items-center gap-x-2.5 gap-y-1 rounded-2xl border border-[#DCE5E1]/90 bg-white/92 px-2.5 py-1.5 text-[10px] font-medium text-[#4C6460] backdrop-blur-md sm:gap-3 sm:px-3 sm:text-[11px] dark:border-[#1F3A36] dark:bg-[#0D1E1C]/92 dark:text-[#9BB9B3]">
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          Ouverte
        </span>
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          <span className="h-2 w-2 rounded-full bg-rose-500" />
          Fermée
        </span>
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          <span className="h-2 w-2 rounded-full bg-amber-500" />
          De garde
        </span>
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          <span className="h-2 w-2 rounded-full bg-sky-600" />
          GPS exact
        </span>
        {deliveryPins.length > 0 && (
          <span className="inline-flex items-center gap-1 whitespace-nowrap font-bold text-[#052E2B] dark:text-[#D9F976]">
            <span className="h-2 w-2 rounded-full bg-emerald-600 ring-2 ring-white" />
            Clients à livrer ({deliveryPins.length})
          </span>
        )}
      </div>

      {selectedItem && !repositionMode && (() => {
        const selStatus = getPharmacyOpenStatus(selectedItem.pharmacy);
        return (
          <div className="absolute left-12 right-2.5 top-2.5 z-[450] rounded-2xl border border-[#DCE5E1]/90 bg-white/94 px-3 py-2 shadow-sm backdrop-blur-md sm:left-auto sm:right-3 sm:top-3 sm:max-w-[255px] sm:px-3.5 sm:py-2.5 dark:border-[#1F3A36] dark:bg-[#0D1E1C]/94">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-xs font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                {selectedItem.pharmacy.name}
              </p>
              <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[9.5px] font-bold ${selStatus.badgeClass}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${selStatus.dotClass}`} />
                {selStatus.shortLabel}
              </span>
            </div>
            <p className="mt-0.5 truncate text-[10.5px] tabular-nums text-[#5E7470] sm:text-[11px] dark:text-[#8FB0AA]">
              {selectedItem.distanceKm} km · ~{selectedItem.pharmacy.deliveryTimeMin} min · {selectedItem.inStockCount} réf.
            </p>
            <p className="mt-0.5 truncate font-mono text-[9.5px] text-[#7A918C]">
              {selectedItem.pharmacy.lat.toFixed(5)}, {selectedItem.pharmacy.lng.toFixed(5)}
            </p>
          </div>
        );
      })()}
    </div>
  );
}
