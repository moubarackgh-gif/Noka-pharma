import { useEffect, useState } from 'react';
import { CreditCard, Plus, Trash2, X } from 'lucide-react';
import { computeAnnualSavingsPercent, slugifyPlanId } from '../lib/plans';
import type { SubscriptionPlan } from '../types';

interface SubscriptionPlanModalProps {
  open: boolean;
  editing: SubscriptionPlan | null;
  existingIds: string[];
  defaultSortOrder: number;
  defaultCurrency?: string;
  onClose: () => void;
  onSave: (plan: SubscriptionPlan, isNew: boolean) => Promise<void>;
}

const CURRENCIES = ['XOF', 'XAF', 'KES', 'CDF', 'EUR', 'USD'] as const;

export function SubscriptionPlanModal({
  open,
  editing,
  existingIds,
  defaultSortOrder,
  defaultCurrency = 'XOF',
  onClose,
  onSave,
}: SubscriptionPlanModalProps) {
  const [name, setName] = useState('');
  const [planId, setPlanId] = useState('');
  const [idTouched, setIdTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [monthlyPrice, setMonthlyPrice] = useState('0');
  const [annualPrice, setAnnualPrice] = useState('0');
  const [currency, setCurrency] = useState<string>(defaultCurrency);
  const [maxMedications, setMaxMedications] = useState('1000');
  const [maxEmployees, setMaxEmployees] = useState('5');
  const [maxBranches, setMaxBranches] = useState('1');
  const [_commissionPercent, setCommissionPercent] = useState('0');
  const [badgeLabel, setBadgeLabel] = useState('');
  const [sortOrder, setSortOrder] = useState(String(defaultSortOrder));
  const [active, setActive] = useState(true);
  const [highlighted, setHighlighted] = useState(false);
  const [features, setFeatures] = useState<string[]>([]);
  const [featureDraft, setFeatureDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setFeatureDraft('');
    if (editing) {
      setName(editing.name);
      setPlanId(editing.id);
      setIdTouched(true);
      setDescription(editing.description);
      setMonthlyPrice(String(editing.monthlyPriceXof));
      setAnnualPrice(String(editing.annualPriceXof));
      setCurrency(editing.currency || defaultCurrency);
      setMaxMedications(String(editing.maxMedications));
      setMaxEmployees(String(editing.maxEmployees));
      setMaxBranches(String(editing.maxBranches));
      setCommissionPercent(String(editing.commissionPercent));
      setBadgeLabel(editing.badgeLabel || '');
      setSortOrder(String(editing.sortOrder));
      setActive(editing.active);
      setHighlighted(editing.highlighted);
      setFeatures(editing.features || []);
    } else {
      setName('');
      setPlanId('');
      setIdTouched(false);
      setDescription('');
      setMonthlyPrice('25000');
      setAnnualPrice('250000');
      setCurrency(defaultCurrency);
      setMaxMedications('1000');
      setMaxEmployees('5');
      setMaxBranches('1');
      setCommissionPercent('0');
      setBadgeLabel('');
      setSortOrder(String(defaultSortOrder));
      setActive(true);
      setHighlighted(false);
      setFeatures(['Catalogue & stock en temps réel', 'Gestion des ordonnances privées']);
    }
  }, [open, editing, defaultSortOrder, defaultCurrency]);

  if (!open) return null;

  const isNew = !editing;
  const computedMonthly = Math.max(0, Math.round(Number(monthlyPrice) || 0));
  const computedAnnual = Math.max(0, Math.round(Number(annualPrice) || 0));
  const savingsPct = computeAnnualSavingsPercent(computedMonthly, computedAnnual);

  const handleNameChange = (val: string) => {
    setName(val);
    if (isNew && !idTouched) {
      setPlanId(slugifyPlanId(val));
    }
  };

  const handleAddFeature = () => {
    const clean = featureDraft.trim().slice(0, 120);
    if (!clean) return;
    if (features.length >= 15) {
      setErrorMsg('Maximum 15 fonctionnalités par formule.');
      return;
    }
    setFeatures((prev) => [...prev, clean]);
    setFeatureDraft('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanName = name.trim();
    const cleanId = slugifyPlanId(planId || cleanName);
    if (cleanName.length < 2) {
      setErrorMsg('Le nom de l’offre doit contenir au moins 2 caractères.');
      return;
    }
    if (!/^[a-zA-Z0-9_-]{1,48}$/.test(cleanId)) {
      setErrorMsg('Identifiant invalide (lettres, chiffres, tirets uniquement).');
      return;
    }
    if (isNew && existingIds.includes(cleanId)) {
      setErrorMsg(`L’identifiant « ${cleanId} » existe déjà. Choisissez un autre slug.`);
      return;
    }

    const plan: SubscriptionPlan = {
      id: editing ? editing.id : cleanId,
      name: cleanName.slice(0, 80),
      description: description.trim().slice(0, 280),
      monthlyPriceXof: Math.min(50_000_000, computedMonthly),
      annualPriceXof: Math.min(500_000_000, computedAnnual),
      currency,
      maxMedications: Math.min(1_000_000, Math.max(0, Math.round(Number(maxMedications) || 0))),
      maxEmployees: Math.min(10_000, Math.max(0, Math.round(Number(maxEmployees) || 0))),
      maxBranches: Math.min(1_000, Math.max(0, Math.round(Number(maxBranches) || 0))),
      commissionPercent: 0,
      features: features.filter((f) => f.trim().length > 0).slice(0, 15),
      ...(badgeLabel.trim() ? { badgeLabel: badgeLabel.trim().slice(0, 32) } : {}),
      active,
      highlighted,
      sortOrder: Math.min(999, Math.max(0, Math.round(Number(sortOrder) || 0))),
    };

    setSaving(true);
    try {
      await onSave(plan, isNew);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erreur lors de l’enregistrement du tarif.'
      );
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2 text-sm text-[#0E2421] outline-none transition focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514] dark:text-[#ECF4F2]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="fixed inset-0 bg-black/50 backdrop-blur-xs" onClick={onClose} />
      <div className="relative z-10 flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[28px] border border-[#DCE5E1] bg-white shadow-2xl sm:rounded-3xl dark:border-[#1E3B37] dark:bg-[#0D1E1C]">
        <div className="flex justify-center pt-3 sm:hidden">
          <span className="h-1.5 w-11 rounded-full bg-[#CBD7D3] dark:bg-[#2A4A45]" />
        </div>

        <div className="flex items-center justify-between gap-2 border-b border-[#E3EAE6] px-4 py-3.5 sm:px-6 sm:py-4 dark:border-[#1E3B37]">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[#052E2B] text-[#D9F976] sm:h-10 sm:w-10">
              <CreditCard className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                {isNew ? 'Nouveau tarif d’abonnement' : `Modifier « ${editing.name} »`}
              </h2>
              <p className="text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                Synchronisé immédiatement dans Firestore pour l’inscription des officines
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F2F6F4] text-[#4C6460] dark:bg-[#17312E] dark:text-[#B9CFCB]"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto p-4 pb-[calc(env(safe-area-inset-bottom)+16px)] sm:p-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Nom de la formule *</label>
              <input
                type="text"
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="Ex. Starter, Pro, Réseau…"
                className={inputClass}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Identifiant technique (slug)</label>
              <input
                type="text"
                value={planId}
                disabled={!isNew}
                onChange={(e) => {
                  setIdTouched(true);
                  setPlanId(e.target.value);
                }}
                placeholder="ex. pro-plus"
                className={`${inputClass} font-mono text-xs disabled:opacity-60`}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">Description courte</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="À qui s’adresse cette formule ?"
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold">Tarif mensuel *</label>
              <input
                type="number"
                min={0}
                value={monthlyPrice}
                onChange={(e) => setMonthlyPrice(e.target.value)}
                className={`${inputClass} font-mono`}
                required
              />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-semibold">Tarif annuel *</label>
                {savingsPct > 0 && (
                  <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                    -{savingsPct}%
                  </span>
                )}
              </div>
              <input
                type="number"
                min={0}
                value={annualPrice}
                onChange={(e) => setAnnualPrice(e.target.value)}
                className={`${inputClass} font-mono`}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Devise</label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className={inputClass}
              >
                {CURRENCIES.map((cur) => (
                  <option key={cur} value={cur}>
                    {cur}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold">Produits (0 = ∞)</label>
              <input
                type="number"
                min={0}
                value={maxMedications}
                onChange={(e) => setMaxMedications(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Employés (0 = ∞)</label>
              <input
                type="number"
                min={0}
                value={maxEmployees}
                onChange={(e) => setMaxEmployees(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Officines (0 = ∞)</label>
              <input
                type="number"
                min={0}
                value={maxBranches}
                onChange={(e) => setMaxBranches(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Commission NokaPharma</label>
              <input
                type="text"
                readOnly
                value="0 % (garanti)"
                className={`${inputClass} font-mono font-bold text-emerald-700 opacity-80 dark:text-emerald-300`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Badge commercial (optionnel)</label>
              <input
                type="text"
                value={badgeLabel}
                onChange={(e) => setBadgeLabel(e.target.value)}
                placeholder="Ex. Populaire, Recommandé…"
                className={inputClass}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Ordre d’affichage</label>
              <input
                type="number"
                min={0}
                max={999}
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>

          {/* Features list editor */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold">
              Fonctionnalités incluses ({features.length}/15)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={featureDraft}
                onChange={(e) => setFeatureDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddFeature();
                  }
                }}
                placeholder="Ajouter un avantage et appuyer sur Entrée…"
                className={inputClass}
              />
              <button
                type="button"
                onClick={handleAddFeature}
                className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#052E2B] px-3.5 text-xs font-bold text-[#D9F976]"
              >
                <Plus className="h-4 w-4" />
                Ajouter
              </button>
            </div>
            {features.length > 0 && (
              <ul className="mt-2.5 space-y-1.5">
                {features.map((feat, idx) => (
                  <li
                    key={`${feat}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[#F4F6F5] px-3 py-1.5 text-xs dark:bg-[#091514]"
                  >
                    <span className="truncate">{feat}</span>
                    <button
                      type="button"
                      onClick={() => setFeatures((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-rose-600 hover:text-rose-800"
                      aria-label="Retirer cette fonctionnalité"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-5 rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] px-4 py-3 text-xs dark:border-[#1E3B37] dark:bg-[#091514]">
            <label className="inline-flex cursor-pointer items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
                className="accent-[#052E2B]"
              />
              Formule active (visible à l’inscription)
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={highlighted}
                onChange={(e) => setHighlighted(e.target.checked)}
                className="accent-[#052E2B]"
              />
              Mettre en avant
            </label>
          </div>

          {errorMsg && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-[#DCE5E1] px-5 py-2.5 text-xs font-bold text-[#4C6460] dark:border-[#21403C] dark:text-[#B9CFCB]"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-full bg-[#D9F976] px-6 py-2.5 text-xs font-bold text-[#052E2B] transition hover:bg-[#CCF25A] active:scale-[0.98] disabled:opacity-60"
            >
              {saving
                ? 'Enregistrement…'
                : isNew
                ? 'Créer la formule'
                : 'Enregistrer les modifications'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
