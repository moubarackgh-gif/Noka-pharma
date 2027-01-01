import { useEffect, useRef } from 'react';
import L from 'leaflet';

interface LocationPickerMapProps {
  lat: number;
  lng: number;
  accuracyM?: number | null;
  deliveryRadiusKm?: number;
  onChangeLatLng: (lat: number, lng: number) => void;
  heightClassName?: string;
}

export function LocationPickerMap({
  lat,
  lng,
  accuracyM = null,
  deliveryRadiusKm = 0,
  onChangeLatLng,
  heightClassName = 'h-48 sm:h-52',
}: LocationPickerMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const radiusCircleRef = useRef<L.Circle | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);
  const onChangeRef = useRef(onChangeLatLng);

  useEffect(() => {
    onChangeRef.current = onChangeLatLng;
  }, [onChangeLatLng]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const safeLat = Number.isFinite(lat) ? lat : 6.3703;
    const safeLng = Number.isFinite(lng) ? lng : 2.3912;

    const map = L.map(containerRef.current, {
      center: [safeLat, safeLng],
      zoom: 15,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);

    const icon = L.divIcon({
      className: 'noka-picker-pin',
      html: `<div style="width:28px;height:28px;border-radius:9999px;background:#D9F976;border:3px solid #052E2B;box-shadow:0 3px 10px rgba(0,0,0,0.4);display:flex;align-items:center;justify-content:center;transform:translate(-50%,-50%);">
        <div style="width:8px;height:8px;border-radius:9999px;background:#052E2B;"></div>
      </div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });

    const marker = L.marker([safeLat, safeLng], { icon, draggable: true }).addTo(map);
    marker.on('dragend', () => {
      const pos = marker.getLatLng();
      onChangeRef.current(
        Math.round(pos.lat * 1000000) / 1000000,
        Math.round(pos.lng * 1000000) / 1000000
      );
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      onChangeRef.current(
        Math.round(e.latlng.lat * 1000000) / 1000000,
        Math.round(e.latlng.lng * 1000000) / 1000000
      );
    });

    mapRef.current = map;
    markerRef.current = marker;

    window.setTimeout(() => map.invalidateSize(), 150);

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      radiusCircleRef.current = null;
      accuracyCircleRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker || !Number.isFinite(lat) || !Number.isFinite(lng)) return;

    marker.setLatLng([lat, lng]);
    const currentCenter = map.getCenter();
    const movedDeg = Math.hypot(currentCenter.lat - lat, currentCenter.lng - lng);
    if (movedDeg > 0.002) {
      map.setView([lat, lng], Math.max(map.getZoom(), 15), { animate: true });
    }

    if (radiusCircleRef.current) {
      radiusCircleRef.current.remove();
      radiusCircleRef.current = null;
    }
    if (deliveryRadiusKm > 0) {
      radiusCircleRef.current = L.circle([lat, lng], {
        radius: Math.max(200, deliveryRadiusKm * 1000),
        color: '#D9F976',
        weight: 1.5,
        dashArray: '5 4',
        fillColor: '#D9F976',
        fillOpacity: 0.1,
        interactive: false,
      }).addTo(map);
    }

    if (accuracyCircleRef.current) {
      accuracyCircleRef.current.remove();
      accuracyCircleRef.current = null;
    }
    if (accuracyM && accuracyM > 0) {
      accuracyCircleRef.current = L.circle([lat, lng], {
        radius: Math.min(1500, Math.max(5, accuracyM)),
        color: '#0284C7',
        weight: 1.2,
        fillColor: '#0284C7',
        fillOpacity: 0.16,
        interactive: false,
      }).addTo(map);
    }
  }, [lat, lng, accuracyM, deliveryRadiusKm]);

  return (
    <div className={`relative mt-3 w-full ${heightClassName} overflow-hidden rounded-xl border border-white/20 bg-[#083834]`}>
      <div ref={containerRef} className="h-full w-full z-0" />
      <div className="pointer-events-none absolute bottom-1.5 left-2 right-2 z-[450] flex items-center justify-between gap-2 text-[10px]">
        <span className="rounded-full bg-[#052E2B]/90 px-2 py-0.5 font-mono text-[#D9F976] backdrop-blur-xs">
          {lat.toFixed(6)}, {lng.toFixed(6)}
        </span>
        <span className="rounded-full bg-[#052E2B]/90 px-2 py-0.5 text-white/90 backdrop-blur-xs">
          Touchez ou glissez le repère
        </span>
      </div>
    </div>
  );
}
