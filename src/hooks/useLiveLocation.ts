import { useCallback, useEffect, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { CITY_COORDS, getCityCoords } from '../lib/referenceData';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { computeDistanceKm } from '../lib/format';
import type { CityName, LiveLocation, UserRole } from '../types';

export interface GeoPoint {
  lat: number;
  lng: number;
  accuracyM: number;
  mapX: number;
  mapY: number;
  source: 'gps' | 'manual' | 'city';
  updatedAtIso: string;
}

function roundCoord(val: number): number {
  return Math.round(val * 1000000) / 1000000;
}

/**
 * Projection de compatibilité (0–100) autour du centre de la ville.
 * Les cartes Leaflet utilisent désormais directement les vraies coordonnées lat/lng.
 */
export function projectLatLngToMap(
  lat: number,
  lng: number,
  city: CityName
): { mapX: number; mapY: number; isOutsideCity: boolean } {
  const center = getCityCoords(city);
  const distKm = computeDistanceKm(center.lat, center.lng, lat, lng);
  if (distKm > 120) {
    return { mapX: 50, mapY: 50, isOutsideCity: true };
  }
  const cosLat = Math.max(0.2, Math.cos((center.lat * Math.PI) / 180));
  const kmPerDegLat = 111.32;
  const kmPerDegLng = 111.32 * cosLat;
  const dxKm = (lng - center.lng) * kmPerDegLng;
  const dyKm = (lat - center.lat) * kmPerDegLat;
  // ~25 km demi-largeur pour conserver une échelle métrique réaliste
  const scaleKm = 25;
  const rawX = 50 + (dxKm / scaleKm) * 42;
  const rawY = 50 - (dyKm / scaleKm) * 42;
  return {
    mapX: Math.round(Math.min(95, Math.max(5, rawX)) * 10) / 10,
    mapY: Math.round(Math.min(95, Math.max(5, rawY)) * 10) / 10,
    isOutsideCity: distKm > 60,
  };
}

/**
 * Conversion inverse de compatibilité (0–100 -> lat/lng).
 */
export function unprojectMapToLatLng(
  mapX: number,
  mapY: number,
  city: CityName
): { lat: number; lng: number } {
  const center = getCityCoords(city);
  const cosLat = Math.max(0.2, Math.cos((center.lat * Math.PI) / 180));
  const kmPerDegLat = 111.32;
  const kmPerDegLng = 111.32 * cosLat;
  const scaleKm = 25;
  const dxKm = ((mapX - 50) / 42) * scaleKm;
  const dyKm = ((50 - mapY) / 42) * scaleKm;
  return {
    lat: roundCoord(center.lat + dyKm / kmPerDegLat),
    lng: roundCoord(center.lng + dxKm / kmPerDegLng),
  };
}

function tsToIso(value: unknown): string {
  if (value && typeof value === 'object' && 'toDate' in value) {
    return (value as Timestamp).toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

export function findNearestSupportedCity(lat: number, lng: number): {
  city: CityName;
  distanceKm: number;
} {
  const entries = Object.entries(CITY_COORDS) as [CityName, (typeof CITY_COORDS)[CityName]][];
  let bestCity: CityName = entries[0][0];
  let bestDist = Infinity;
  for (const [cityName, coords] of entries) {
    const d = computeDistanceKm(coords.lat, coords.lng, lat, lng);
    if (d < bestDist) {
      bestDist = d;
      bestCity = cityName;
    }
  }
  return { city: bestCity, distanceKm: Math.round(bestDist * 10) / 10 };
}

interface UseLiveLocationOptions {
  user: User | null;
  city: CityName;
  activeRole: UserRole;
  displayLabel: string;
  pharmacyId?: string;
  activeOrderRef?: string;
  autoLocateOnConnect?: boolean;
  onAutoDetectCity?: (city: CityName) => void;
}

export function useLiveLocation({
  user,
  city,
  activeRole,
  displayLabel,
  pharmacyId,
  activeOrderRef,
  autoLocateOnConnect = true,
  onAutoDetectCity,
}: UseLiveLocationOptions) {
  const [myPosition, setMyPosition] = useState<GeoPoint>(() => {
    const center = getCityCoords(city);
    return {
      lat: center.lat,
      lng: center.lng,
      accuracyM: 2000,
      mapX: 50,
      mapY: 50,
      source: 'city',
      updatedAtIso: new Date().toISOString(),
    };
  });
  const [isTrackingGps, setIsTrackingGps] = useState(false);
  const [isOutsideCity, setIsOutsideCity] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [isSharingLive, setIsSharingLive] = useState(false);
  const [remoteLocations, setRemoteLocations] = useState<LiveLocation[]>([]);
  const [detectedCity, setDetectedCity] = useState<CityName | null>(null);
  const [lastSyncedAtIso, setLastSyncedAtIso] = useState<string | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const lastWriteMsRef = useRef<number>(0);
  const lastWrittenPosRef = useRef<{ lat: number; lng: number } | null>(null);
  const bestAccuracyRef = useRef<{ accuracyM: number; atMs: number } | null>(null);
  const userPausedRef = useRef<boolean>(false);
  const autoCityAppliedRef = useRef<boolean>(false);
  const lastConnectedUidRef = useRef<string | null>(null);
  const cityRef = useRef<CityName>(city);
  const onAutoDetectCityRef = useRef(onAutoDetectCity);

  useEffect(() => {
    cityRef.current = city;
  }, [city]);

  useEffect(() => {
    onAutoDetectCityRef.current = onAutoDetectCity;
  }, [onAutoDetectCity]);

  // Recentre sur le centre-ville uniquement si l'utilisateur n'a pas de position GPS ou manuelle réelle
  useEffect(() => {
    if (myPosition.source === 'city') {
      const center = getCityCoords(city);
      setMyPosition({
        lat: center.lat,
        lng: center.lng,
        accuracyM: 2000,
        mapX: 50,
        mapY: 50,
        source: 'city',
        updatedAtIso: new Date().toISOString(),
      });
      setIsOutsideCity(false);
    }
  }, [city, myPosition.source]);

  // Synchronisation Firestore en temps réel (positions partagées actives dans la ville)
  useEffect(() => {
    const q = query(
      collection(db, 'liveLocations'),
      where('isSharing', '==', true),
      where('city', '==', city),
      limit(40)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: LiveLocation[] = snapshot.docs.map((d) => {
          const raw = d.data();
          const role: UserRole =
            raw.role === 'pharmacist'
              ? 'pharmacist'
              : raw.role === 'courier'
              ? 'courier'
              : 'patient';
          return {
            userId: raw.userId || d.id,
            role,
            displayLabel: String(raw.displayLabel || 'Utilisateur').slice(0, 80),
            city: raw.city,
            lat: Number(raw.lat),
            lng: Number(raw.lng),
            mapX: Number(raw.mapX),
            mapY: Number(raw.mapY),
            accuracyM: Number(raw.accuracyM || 0),
            isSharing: Boolean(raw.isSharing),
            pharmacyId: raw.pharmacyId,
            orderRef: raw.orderRef,
            updatedAtIso: tsToIso(raw.updatedAt),
          };
        });
        setRemoteLocations(list);
      },
      (err) => {
        console.warn('Écoute liveLocations interrompue:', err.message);
      }
    );

    return unsubscribe;
  }, [city]);

  const publishLocationToFirestore = useCallback(
    async (point: GeoPoint, sharing: boolean, force = false) => {
      if (!user) return;
      // Ne jamais publier un centre-ville fictif comme une position GPS en direct
      if (sharing && point.source === 'city' && !force) return;

      const now = Date.now();
      if (!force && sharing) {
        const elapsed = now - lastWriteMsRef.current;
        const movedKm = lastWrittenPosRef.current
          ? computeDistanceKm(
              lastWrittenPosRef.current.lat,
              lastWrittenPosRef.current.lng,
              point.lat,
              point.lng
            )
          : 999;
        // Quota Firestore : écriture max toutes les 6s ou déplacement >= 15m
        if (elapsed < 6000 && movedKm < 0.015) {
          return;
        }
      }

      lastWriteMsRef.current = now;
      lastWrittenPosRef.current = { lat: point.lat, lng: point.lng };

      const payload: Record<string, unknown> = {
        userId: user.uid,
        role: activeRole,
        displayLabel: (displayLabel || (activeRole === 'pharmacist' ? 'Officine' : 'Client')).slice(
          0,
          80
        ),
        city,
        lat: roundCoord(point.lat),
        lng: roundCoord(point.lng),
        mapX: point.mapX,
        mapY: point.mapY,
        accuracyM: Math.min(100000, Math.max(0, Math.round(point.accuracyM))),
        isSharing: sharing && point.source !== 'city',
        updatedAt: serverTimestamp(),
      };
      if (pharmacyId) payload.pharmacyId = pharmacyId.slice(0, 128);
      if (activeOrderRef) payload.orderRef = activeOrderRef.slice(0, 40);

      try {
        await setDoc(doc(db, 'liveLocations', user.uid), payload);
        setLastSyncedAtIso(new Date().toISOString());
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `liveLocations/${user.uid}`);
      }
    },
    [user, activeRole, displayLabel, city, pharmacyId, activeOrderRef]
  );

  const stopGpsTracking = useCallback(async (markPaused = true) => {
    if (markPaused) {
      userPausedRef.current = true;
    }
    if (watchIdRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setIsTrackingGps(false);
    setIsSharingLive(false);
    if (user && myPosition.source !== 'city') {
      try {
        await publishLocationToFirestore(myPosition, false, true);
      } catch {
        // Silencieux à l'arrêt
      }
    }
  }, [user, myPosition, publishLocationToFirestore]);

  const startGpsTracking = useCallback(
    (options?: { silent?: boolean; forceShare?: boolean }) => {
      const silent = options?.silent ?? false;
      const forceShare = options?.forceShare ?? true;
      userPausedRef.current = false;
      if (!silent) {
        setGpsError(null);
      }
      if (!('geolocation' in navigator)) {
        if (!silent) {
          setGpsError(
            'Votre navigateur ne prend pas en charge la géolocalisation GPS. Ajustez votre repère directement sur la carte.'
          );
        }
        return;
      }

      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }

      setIsTrackingGps(true);
      if (forceShare) {
        setIsSharingLive(true);
      }

      const handleSuccess = (pos: GeolocationPosition) => {
        const lat = roundCoord(pos.coords.latitude);
        const lng = roundCoord(pos.coords.longitude);
        const accuracyM = Math.max(1, Math.round(pos.coords.accuracy || 25));
        const nowMs = Date.now();

        // Filtrage progressif : ne pas écraser une position GPS précise (<60m) par un signal réseau grossier (>250m) récent
        const prevBest = bestAccuracyRef.current;
        if (
          prevBest &&
          nowMs - prevBest.atMs < 45_000 &&
          prevBest.accuracyM <= 60 &&
          accuracyM > Math.max(250, prevBest.accuracyM * 4)
        ) {
          return;
        }
        if (!prevBest || accuracyM <= prevBest.accuracyM || nowMs - prevBest.atMs >= 45_000) {
          bestAccuracyRef.current = { accuracyM, atMs: nowMs };
        }

        const nearest = findNearestSupportedCity(lat, lng);
        setDetectedCity(nearest.city);

        let targetCity = cityRef.current;
        if (!autoCityAppliedRef.current && nearest.distanceKm <= 120) {
          autoCityAppliedRef.current = true;
          if (nearest.city !== cityRef.current) {
            targetCity = nearest.city;
            onAutoDetectCityRef.current?.(nearest.city);
          }
        }

        const projected = projectLatLngToMap(lat, lng, targetCity);

        const nextPoint: GeoPoint = {
          lat,
          lng,
          accuracyM,
          mapX: projected.mapX,
          mapY: projected.mapY,
          source: 'gps',
          updatedAtIso: new Date().toISOString(),
        };
        setIsOutsideCity(projected.isOutsideCity);
        setMyPosition(nextPoint);
        setGpsError(null);

        if (user && !userPausedRef.current && forceShare) {
          publishLocationToFirestore(nextPoint, true).catch((e) => console.warn(e));
        }
      };

      const handleError = (err: GeolocationPositionError) => {
        setIsTrackingGps(false);
        setIsSharingLive(false);
        if (silent) return;
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError(
            'Accès GPS refusé. Autorisez la localisation dans votre navigateur ou cliquez sur la carte pour placer votre position exacte.'
          );
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGpsError(
            'Signal GPS indisponible actuellement. Cliquez sur la carte pour positionner votre repère exact.'
          );
        } else {
          setGpsError(
            'Délai de localisation dépassé. Réessayez à l’extérieur ou placez votre repère manuellement sur la carte.'
          );
        }
      };

      // Tentative immédiate haute précision sans cache périmé
      navigator.geolocation.getCurrentPosition(handleSuccess, () => {}, {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 15000,
      });

      watchIdRef.current = navigator.geolocation.watchPosition(handleSuccess, handleError, {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 20000,
      });
    },
    [user, publishLocationToFirestore]
  );

  // Localisation automatique à la connexion (sans publier de faux centre-ville avant le vrai GPS)
  useEffect(() => {
    if (!autoLocateOnConnect) return;
    if (!user) {
      lastConnectedUidRef.current = null;
      return;
    }
    if (lastConnectedUidRef.current === user.uid) return;
    lastConnectedUidRef.current = user.uid;
    userPausedRef.current = false;
    autoCityAppliedRef.current = false;
    bestAccuracyRef.current = null;
    startGpsTracking({ silent: true, forceShare: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, autoLocateOnConnect]);

  // Recalcule la projection si l'utilisateur change manuellement de ville (sans altérer lat/lng réels)
  useEffect(() => {
    if (myPosition.source === 'city') return;
    const projected = projectLatLngToMap(myPosition.lat, myPosition.lng, city);
    setIsOutsideCity(projected.isOutsideCity);
    if (projected.mapX !== myPosition.mapX || projected.mapY !== myPosition.mapY) {
      setMyPosition((prev) => ({
        ...prev,
        mapX: projected.mapX,
        mapY: projected.mapY,
      }));
    }
  }, [city, myPosition.source, myPosition.lat, myPosition.lng, myPosition.mapX, myPosition.mapY]);

  const setManualLatLng = useCallback(
    (lat: number, lng: number, shareNow = isSharingLive) => {
      const safeLat = roundCoord(Math.min(90, Math.max(-90, lat)));
      const safeLng = roundCoord(Math.min(180, Math.max(-180, lng)));
      const projected = projectLatLngToMap(safeLat, safeLng, city);
      const nextPoint: GeoPoint = {
        lat: safeLat,
        lng: safeLng,
        accuracyM: 10,
        mapX: projected.mapX,
        mapY: projected.mapY,
        source: 'manual',
        updatedAtIso: new Date().toISOString(),
      };
      setIsOutsideCity(projected.isOutsideCity);
      setMyPosition(nextPoint);
      setGpsError(null);
      if (user && shareNow) {
        setIsSharingLive(true);
        publishLocationToFirestore(nextPoint, true, true).catch((e) => console.warn(e));
      }
      return nextPoint;
    },
    [city, user, isSharingLive, publishLocationToFirestore]
  );

  const setManualPositionFromMap = useCallback(
    (mapX: number, mapY: number, shareNow = isSharingLive) => {
      const clampedX = Math.round(Math.min(95, Math.max(5, mapX)) * 10) / 10;
      const clampedY = Math.round(Math.min(95, Math.max(5, mapY)) * 10) / 10;
      const { lat, lng } = unprojectMapToLatLng(clampedX, clampedY, city);
      setManualLatLng(lat, lng, shareNow);
    },
    [city, isSharingLive, setManualLatLng]
  );

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const toggleShareCurrentPosition = useCallback(async () => {
    if (!isSharingLive) {
      bestAccuracyRef.current = null;
      startGpsTracking({ silent: false, forceShare: true });
      if (user && myPosition.source !== 'city') {
        await publishLocationToFirestore(myPosition, true, true).catch(() => {});
      }
    } else {
      await stopGpsTracking(true);
    }
  }, [isSharingLive, startGpsTracking, stopGpsTracking, user, myPosition, publishLocationToFirestore]);

  const refreshLocationNow = useCallback(() => {
    autoCityAppliedRef.current = false;
    bestAccuracyRef.current = null;
    startGpsTracking({ silent: false, forceShare: isSharingLive || Boolean(user) });
  }, [startGpsTracking, isSharingLive, user]);

  // Exclut le doublon de l'utilisateur courant
  const sharedOthers = remoteLocations.filter((loc) => !user || loc.userId !== user.uid);

  return {
    myPosition,
    isTrackingGps,
    isSharingLive,
    isOutsideCity,
    gpsError,
    detectedCity,
    lastSyncedAtIso,
    remoteLocations: sharedOthers,
    startGpsTracking,
    stopGpsTracking,
    refreshLocationNow,
    setManualLatLng,
    setManualPositionFromMap,
    toggleShareCurrentPosition,
    publishLocationToFirestore,
  };
}
