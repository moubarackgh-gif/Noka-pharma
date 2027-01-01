import { Crosshair, LocateFixed, LocateOff, MapPin } from 'lucide-react';
import type { GeoPoint } from '../hooks/useLiveLocation';

interface LiveLocationBarProps {
  position: GeoPoint;
  isSharingLive: boolean;
  isOutsideCity: boolean;
  gpsError: string | null;
  activePeersCount: number;
  repositionMode: boolean;
  roleLabel: 'patient' | 'pharmacist';
  isSignedIn: boolean;
  onToggleLive: () => void;
  onToggleReposition: () => void;
  onPublishOfficial?: () => void;
}

export function LiveLocationBar({
  position,
  isSharingLive,
  isOutsideCity,
  gpsError,
  activePeersCount,
  repositionMode,
  roleLabel,
  isSignedIn,
  onToggleLive,
  onToggleReposition,
  onPublishOfficial,
}: LiveLocationBarProps) {
  return (
    <div className="w-full min-w-0 space-y-2 rounded-2xl border border-[#E3EAE6] bg-white px-3.5 py-3 sm:px-4 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
      <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center sm:gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <LocateFixed
            className={`mt-0.5 h-4 w-4 shrink-0 ${
              isSharingLive ? 'text-sky-600' : 'text-[#052E2B] dark:text-[#D9F976]'
            }`}
          />
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              {isSharingLive
                ? roleLabel === 'pharmacist'
                  ? 'Position GPS de l’officine partagée en direct'
                  : 'Votre position GPS est partagée en direct'
                : roleLabel === 'pharmacist'
                ? 'Localisation en temps réel de l’officine'
                : 'Localisation en temps réel'}
            </p>
            <p className="mt-0.5 break-words font-mono text-[10.5px] tabular-nums text-[#5E7470] sm:truncate sm:text-[11px] dark:text-[#8FB0AA]">
              {position.lat.toFixed(5)}, {position.lng.toFixed(5)} · ±{Math.round(position.accuracyM)} m ·{' '}
              {position.source === 'gps'
                ? position.accuracyM <= 30
                  ? 'GPS haute précision'
                  : position.accuracyM <= 120
                  ? 'GPS appareil'
                  : 'Position réseau approx.'
                : position.source === 'manual'
                ? 'Repère manuel exact'
                : 'Centre-ville (activez le GPS)'}
              {activePeersCount > 0 ? ` · ${activePeersCount} actif(s)` : ''}
            </p>
          </div>
        </div>

        <div className="flex w-full shrink-0 flex-wrap items-center gap-2 sm:w-auto">
          <button
            type="button"
            onClick={onToggleReposition}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border px-3 py-2 text-xs font-semibold transition active:scale-95 sm:flex-none sm:py-1.5 ${
              repositionMode
                ? 'border-[#052E2B] bg-[#052E2B] text-[#D9F976]'
                : 'border-[#DCE5E1] bg-white text-[#0E2421] hover:bg-[#F4F6F5] dark:border-[#21403C] dark:bg-[#132926] dark:text-[#ECF4F2]'
            }`}
          >
            <Crosshair className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{repositionMode ? 'Terminer' : 'Ajuster carte'}</span>
          </button>

          {onPublishOfficial && roleLabel === 'pharmacist' && (
            <button
              type="button"
              onClick={onPublishOfficial}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#EAF5DE] px-3 py-2 text-xs font-bold text-[#052E2B] active:scale-95 sm:flex-none sm:py-1.5"
            >
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Enregistrer</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleLive}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold transition active:scale-95 sm:flex-none sm:py-1.5 ${
              isSharingLive
                ? 'bg-rose-600 text-white hover:bg-rose-700'
                : 'bg-[#052E2B] text-[#D9F976] hover:bg-[#0B3F3B] dark:bg-[#D9F976] dark:text-[#052E2B]'
            }`}
          >
            {isSharingLive ? <LocateOff className="h-3.5 w-3.5 shrink-0" /> : <LocateFixed className="h-3.5 w-3.5 shrink-0" />}
            <span className="truncate">{isSharingLive ? 'Arrêter' : 'Activer GPS live'}</span>
          </button>
        </div>
      </div>

      {isOutsideCity && (
        <p className="rounded-xl bg-sky-50 px-3 py-1.5 text-[11px] text-sky-800 dark:bg-sky-950/50 dark:text-sky-200">
          Signal GPS hors de la ville sélectionnée : repère affiché au centre-ville pour faciliter la recherche locale.
        </p>
      )}
      {gpsError && (
        <p className="rounded-xl bg-amber-50 px-3 py-1.5 text-[11px] text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
          {gpsError}
        </p>
      )}
      {!isSignedIn && isSharingLive && (
        <p className="text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
          Mode local actif : connectez-vous pour diffuser votre position via Firebase.
        </p>
      )}
    </div>
  );
}
