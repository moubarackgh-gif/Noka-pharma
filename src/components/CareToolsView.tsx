import { useEffect, useState } from 'react';
import {
  AlarmClock,
  Check,
  Flag,
  PhoneCall,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { EMERGENCY_NUMBERS } from '../lib/referenceData';
import type { MedicationReminder, UserProfile } from '../types';

interface CareToolsViewProps {
  user: UserProfile | null;
  onSubmitReport: (subject: string, description: string) => Promise<void>;
  onSignIn: () => void;
}

const STORAGE_KEY = 'nokapharma_reminders_v1';

export function CareToolsView({ user, onSubmitReport, onSignIn }: CareToolsViewProps) {
  const [reminders, setReminders] = useState<MedicationReminder[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as MedicationReminder[]) : [];
    } catch {
      return [];
    }
  });

  const [medName, setMedName] = useState('');
  const [dosage, setDosage] = useState('');
  const [time, setTime] = useState('08:00');
  const [frequency, setFrequency] = useState<MedicationReminder['frequency']>('Quotidien');

  const [repSubject, setRepSubject] = useState('');
  const [repDesc, setRepDesc] = useState('');
  const [repSending, setRepSending] = useState(false);
  const [repFeedback, setRepFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(reminders));
    } catch {
      // ignore storage errors
    }
  }, [reminders]);

  const handleAddReminder = (e: React.FormEvent) => {
    e.preventDefault();
    if (medName.trim().length < 2) return;
    const item: MedicationReminder = {
      id: `rem-${Date.now()}`,
      name: medName.trim(),
      dosage: dosage.trim() || '1 prise',
      time,
      frequency,
      takenToday: false,
    };
    setReminders((prev) => [item, ...prev].sort((a, b) => a.time.localeCompare(b.time)));
    setMedName('');
    setDosage('');
  };

  const handleToggleTaken = (id: string) => {
    setReminders((prev) =>
      prev.map((r) => (r.id === id ? { ...r, takenToday: !r.takenToday } : r))
    );
  };

  const handleDeleteReminder = (id: string) => {
    setReminders((prev) => prev.filter((r) => r.id !== id));
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRepFeedback(null);
    if (!user) {
      setRepFeedback({ ok: false, text: 'Connectez-vous pour envoyer un signalement vérifié.' });
      return;
    }
    if (repSubject.trim().length < 3 || repDesc.trim().length < 5) {
      setRepFeedback({ ok: false, text: 'Précisez le sujet et la description du signalement.' });
      return;
    }
    setRepSending(true);
    try {
      await onSubmitReport(repSubject.trim(), repDesc.trim());
      setRepSubject('');
      setRepDesc('');
      setRepFeedback({ ok: true, text: 'Signalement transmis à l’équipe NokaPharma.' });
    } catch {
      setRepFeedback({ ok: false, text: 'Impossible d’envoyer le signalement.' });
    } finally {
      setRepSending(false);
    }
  };

  const takenCount = reminders.filter((r) => r.takenToday).length;

  return (
    <div className="space-y-6">
      {/* Top Health summary row */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
        <div className="min-w-0 rounded-[24px] bg-[#052E2B] p-4 text-white sm:rounded-3xl sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-white/75">Rappels du jour</span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#D9F976] text-[#052E2B] sm:h-9 sm:w-9">
              <AlarmClock className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-bold tabular-nums sm:mt-3 sm:text-3xl">
            {takenCount} / {reminders.length}
          </p>
          <p className="mt-1 text-xs text-[#D9F976]">
            {reminders.length === 0 ? 'Aucun traitement planifié' : 'Prises validées aujourd’hui'}
          </p>
        </div>

        <div className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:col-span-2 sm:rounded-3xl sm:p-5 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300">
              <ShieldAlert className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                Outils santé accessibles sans compte
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#526B66] dark:text-[#96B3AD]">
                Planifiez vos heures de prise localement sur votre appareil et accédez aux numéros d’urgence africains en un geste. Suivez toujours la posologie prescrite par votre médecin ou pharmacien.
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Reminders manager */}
        <section className="min-w-0 space-y-4 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 lg:col-span-7 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <div>
            <h3 className="text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              Mes rappels de traitement
            </h3>
            <p className="text-xs text-[#5E7470] dark:text-[#8FB0AA]">
              Stockés en privé sur cet appareil (hors serveur)
            </p>
          </div>

          <form onSubmit={handleAddReminder} className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
            <input
              type="text"
              value={medName}
              onChange={(e) => setMedName(e.target.value)}
              placeholder="Médicament (ex. Metformine)"
              className="rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2.5 text-sm outline-none focus:border-[#052E2B] sm:col-span-5 dark:border-[#21403C] dark:bg-[#091514]"
              required
            />
            <input
              type="text"
              value={dosage}
              onChange={(e) => setDosage(e.target.value)}
              placeholder="Dose (ex. 1 cp)"
              className="rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2.5 text-sm outline-none focus:border-[#052E2B] sm:col-span-3 dark:border-[#21403C] dark:bg-[#091514]"
            />
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2.5 font-mono text-sm outline-none sm:col-span-2 dark:border-[#21403C] dark:bg-[#091514]"
            />
            <button
              type="submit"
              className="inline-flex min-h-[42px] items-center justify-center gap-1 rounded-xl bg-[#D9F976] px-3 text-xs font-bold text-[#052E2B] transition active:scale-95 sm:col-span-2"
            >
              <Plus className="h-4 w-4" />
              Ajouter
            </button>
            <div className="flex flex-wrap gap-1.5 sm:col-span-12">
              {(['Quotidien', 'Matin & Soir', 'Hebdomadaire', 'Si besoin'] as const).map((freq) => (
                <button
                  key={freq}
                  type="button"
                  onClick={() => setFrequency(freq)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                    frequency === freq
                      ? 'bg-[#052E2B] text-[#D9F976]'
                      : 'bg-[#F2F6F4] text-[#5E7470] dark:bg-[#132926] dark:text-[#9BB9B3]'
                  }`}
                >
                  {freq}
                </button>
              ))}
            </div>
          </form>

          {reminders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#DCE5E1] py-10 text-center text-xs text-[#5E7470] dark:border-[#21403C] dark:text-[#8FB0AA]">
              Ajoutez votre premier rappel ci-dessus pour suivre vos prises chaque jour.
            </div>
          ) : (
            <div className="divide-y divide-[#EEF3F1] overflow-hidden rounded-2xl border border-[#E3EAE6] dark:divide-[#1A312E] dark:border-[#1E3B37]">
              {reminders.map((r) => (
                <div
                  key={r.id}
                  className={`flex items-center justify-between gap-2.5 px-3.5 py-3 transition sm:gap-3 sm:px-4 ${
                    r.takenToday ? 'bg-[#F2FAEB]/70 dark:bg-[#112620]' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleToggleTaken(r.id)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left sm:gap-3"
                  >
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition ${
                        r.takenToday
                          ? 'border-[#052E2B] bg-[#052E2B] text-[#D9F976]'
                          : 'border-[#CBD7D3] dark:border-[#2B4B46]'
                      }`}
                    >
                      {r.takenToday && <Check className="h-4 w-4" />}
                    </span>
                    <div className="min-w-0">
                      <p
                        className={`truncate text-sm font-bold ${
                          r.takenToday
                            ? 'line-through opacity-65'
                            : 'text-[#0E2421] dark:text-[#ECF4F2]'
                        }`}
                      >
                        {r.name} — {r.dosage}
                      </p>
                      <p className="text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                        {r.frequency}
                      </p>
                    </div>
                  </button>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="rounded-full bg-[#F2F6F4] px-2.5 py-1 font-mono text-xs font-bold dark:bg-[#132926]">
                      {r.time}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteReminder(r.id)}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-[#7E948F] hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                      aria-label="Supprimer le rappel"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Emergency numbers + Report */}
        <div className="min-w-0 space-y-4 sm:space-y-5 lg:col-span-5">
          <section className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
            <h3 className="mb-3 inline-flex items-center gap-2 text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              <PhoneCall className="h-4.5 w-4.5 shrink-0 text-rose-600" />
              Urgences médicales
            </h3>
            <div className="divide-y divide-[#EEF3F1] dark:divide-[#1A312E]">
              {EMERGENCY_NUMBERS.map((e) => (
                <div key={e.code} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-bold text-[#0E2421] dark:text-[#ECF4F2]">{e.country}</p>
                    <p className="truncate text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
                      Pompiers {e.fire} · Police {e.police}
                    </p>
                  </div>
                  <a
                    href={`tel:${e.samu.split('/')[0].trim()}`}
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-rose-50 px-3 py-1.5 font-mono text-[11px] font-bold text-rose-700 transition active:scale-95 dark:bg-rose-950/60 dark:text-rose-300"
                  >
                    SAMU {e.samu}
                  </a>
                </div>
              ))}
            </div>
          </section>

          <section className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
            <h3 className="mb-2 inline-flex items-center gap-2 text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              <Flag className="h-4 w-4 text-[#052E2B] dark:text-[#D9F976]" />
              Signaler un problème
            </h3>
            <p className="mb-3 text-xs text-[#5E7470] dark:text-[#8FB0AA]">
              Rupture critique, erreur de prix ou anomalie d’officine.
            </p>
            {!user ? (
              <button
                type="button"
                onClick={onSignIn}
                className="w-full rounded-full bg-[#052E2B] py-2.5 text-xs font-bold text-[#D9F976]"
              >
                Se connecter pour envoyer un signalement
              </button>
            ) : (
              <form onSubmit={handleReportSubmit} className="space-y-2.5">
                <input
                  type="text"
                  value={repSubject}
                  onChange={(e) => setRepSubject(e.target.value)}
                  placeholder="Sujet (ex. Rupture insuline)"
                  className="w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2 text-xs outline-none dark:border-[#21403C] dark:bg-[#091514]"
                />
                <textarea
                  rows={2}
                  value={repDesc}
                  onChange={(e) => setRepDesc(e.target.value)}
                  placeholder="Décrivez précisément le problème…"
                  className="w-full resize-none rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2 text-xs outline-none dark:border-[#21403C] dark:bg-[#091514]"
                />
                {repFeedback && (
                  <p
                    className={`rounded-xl px-3 py-2 text-xs font-semibold ${
                      repFeedback.ok
                        ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-rose-50 text-rose-700'
                    }`}
                  >
                    {repFeedback.text}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={repSending}
                  className="w-full rounded-full bg-[#D9F976] py-2.5 text-xs font-bold text-[#052E2B] disabled:opacity-60"
                >
                  {repSending ? 'Envoi…' : 'Transmettre le signalement'}
                </button>
              </form>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
