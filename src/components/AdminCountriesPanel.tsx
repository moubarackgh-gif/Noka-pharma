import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Globe2,
  Plus,
  Power,
  Save,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { createEmptyTaxRule, DEFAULT_COUNTRIES_CONFIG } from '../lib/countryEngine';
import { getPaymentProviderName } from '../lib/format';
import { MEDICATION_CATEGORIES } from '../lib/referenceData';
import { ALLOWED_CURRENCIES, ALLOWED_PROVIDERS, type HealthResponse } from '../shared/apiContracts';
import type {
  CountryConfig,
  MedicationCategory,
  MobileMoneyProvider,
  PlatformSettings,
} from '../types';

interface AdminCountriesPanelProps {
  countryConfigs: CountryConfig[];
  appSettings: PlatformSettings;
  health: HealthResponse | null;
  onSaveCountryConfig: (config: CountryConfig) => Promise<void>;
  onSaveAppSettings: (settings: PlatformSettings) => Promise<void>;
}

type CountryStatusFilter = 'all' | 'active' | 'inactive';

export function AdminCountriesPanel({
  countryConfigs = DEFAULT_COUNTRIES_CONFIG,
  appSettings,
  health,
  onSaveCountryConfig,
  onSaveAppSettings,
}: AdminCountriesPanelProps) {
  const [selectedCode, setSelectedCode] = useState<string>(countryConfigs[0]?.code || 'SN');
  const [draft, setDraft] = useState<CountryConfig>(countryConfigs[0] || DEFAULT_COUNTRIES_CONFIG[0]);
  const [saving, setSaving] = useState(false);
  const [togglingCode, setTogglingCode] = useState<string | null>(null);
  const [savingGlobal, setSavingGlobal] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [addingNew, setAddingNew] = useState(false);

  const [countrySearch, setCountrySearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<CountryStatusFilter>('all');

  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newCity, setNewCity] = useState('');
  const [newCurrency, setNewCurrency] = useState('XOF');
  const [newPrefix, setNewPrefix] = useState('+228');
  const [newRegulator, setNewRegulator] = useState('');
  const [newTaxAuthority, setNewTaxAuthority] = useState('');

  useEffect(() => {
    const found = countryConfigs.find((c) => c.code === selectedCode) || countryConfigs[0];
    if (found) {
      setDraft({
        ...found,
        providers: [...found.providers],
        apiProviders: [...found.apiProviders],
        manualProviders: [...found.manualProviders],
        taxRule: {
          ...found.taxRule,
          exemptCategories: [...found.taxRule.exemptCategories],
          exemptTaxCategories: [...found.taxRule.exemptTaxCategories],
        },
      });
    }
  }, [selectedCode, countryConfigs]);

  const activeCount = useMemo(
    () => countryConfigs.filter((c) => c.active !== false).length,
    [countryConfigs]
  );
  const inactiveCount = countryConfigs.length - activeCount;

  const filteredCountries = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    return countryConfigs.filter((c) => {
      const isAvail = c.active !== false;
      if (statusFilter === 'active' && !isAvail) return false;
      if (statusFilter === 'inactive' && isAvail) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q) ||
        c.currency.toLowerCase().includes(q)
      );
    });
  }, [countryConfigs, countrySearch, statusFilter]);

  const disabledSet = new Set<MobileMoneyProvider>(appSettings.disabledProviders || []);

  const toggleGlobalProvider = async (prov: MobileMoneyProvider) => {
    setSavingGlobal(true);
    setFeedback(null);
    try {
      const nextDisabled = new Set<MobileMoneyProvider>(appSettings.disabledProviders || []);
      if (nextDisabled.has(prov)) {
        nextDisabled.delete(prov);
      } else {
        nextDisabled.add(prov);
      }
      await onSaveAppSettings({
        ...appSettings,
        disabledProviders: Array.from(nextDisabled),
        zeroCommissionEnforced: true,
      });
      setFeedback({
        type: 'ok',
        text: `${getPaymentProviderName(prov)} ${
          nextDisabled.has(prov) ? 'désactivé' : 'activé'
        } globalement.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur lors de la mise à jour du prestataire.',
      });
    } finally {
      setSavingGlobal(false);
    }
  };

  const handleToggleCountryAvailability = async (country: CountryConfig) => {
    const nextActive = country.active === false;
    setTogglingCode(country.code);
    setFeedback(null);
    try {
      const updated: CountryConfig = {
        ...country,
        active: nextActive,
      };
      await onSaveCountryConfig(updated);
      if (draft.code === country.code) {
        setDraft((prev) => ({ ...prev, active: nextActive }));
      }
      setFeedback({
        type: 'ok',
        text: `${country.name} est maintenant ${nextActive ? 'disponible' : 'indisponible'} sur NokaPharma.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : `Impossible de changer la disponibilité de ${country.name}.`,
      });
    } finally {
      setTogglingCode(null);
    }
  };

  const toggleCountryProvider = (prov: MobileMoneyProvider) => {
    setDraft((prev) => {
      const exists = prev.providers.includes(prov);
      const nextProviders = exists
        ? prev.providers.filter((p) => p !== prov)
        : [...prev.providers, prov];
      return {
        ...prev,
        providers: nextProviders,
        supportsCod: nextProviders.includes('cash_on_delivery'),
      };
    });
  };

  const toggleExemptCategory = (cat: MedicationCategory) => {
    setDraft((prev) => {
      const exists = prev.taxRule.exemptCategories.includes(cat);
      const next = exists
        ? prev.taxRule.exemptCategories.filter((c) => c !== cat)
        : [...prev.taxRule.exemptCategories, cat];
      return {
        ...prev,
        taxRule: { ...prev.taxRule, exemptCategories: next },
      };
    });
  };

  const handleSaveCountry = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      await onSaveCountryConfig({
        ...draft,
        code: draft.code.toUpperCase(),
        city: draft.city.trim() || 'Centre',
        defaultDeliveryFee: Math.max(0, Math.round(Number(draft.defaultDeliveryFee) || 0)),
        defaultDeliveryRadiusKm: Math.max(1, Number(draft.defaultDeliveryRadiusKm) || 8),
        taxRule: {
          ...draft.taxRule,
          standardVatPercent: Math.max(0, Math.min(40, Number(draft.taxRule.standardVatPercent) || 0)),
          reducedVatPercent: Math.max(0, Math.min(40, Number(draft.taxRule.reducedVatPercent) || 0)),
          additionalTaxPercent: Math.max(0, Math.min(25, Number(draft.taxRule.additionalTaxPercent) || 0)),
          verifiedAtIso: draft.taxRule.verifiedByAdmin ? new Date().toISOString() : undefined,
        },
      });
      setFeedback({ type: 'ok', text: `Configuration ${draft.name} (${draft.code}) enregistrée.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Sauvegarde du pays impossible.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCountry = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = newCode.trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2);
    if (code.length !== 2 || newName.trim().length < 2 || newCity.trim().length < 2) {
      setFeedback({
        type: 'err',
        text: 'Indiquez un code ISO-2 (ex. TG), le nom du pays et sa ville principale.',
      });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const cfg: CountryConfig = {
        code,
        name: newName.trim(),
        city: newCity.trim(),
        currency: newCurrency,
        phonePrefix: newPrefix.trim() || '+228',
        regulator: newRegulator.trim() || 'Autorité sanitaire locale',
        taxAuthority: newTaxAuthority.trim() || 'Administration fiscale locale',
        providers: ['fedapay', 'kkiapay', 'card', 'cash_on_delivery'],
        apiProviders: ['fedapay', 'kkiapay', 'card'],
        manualProviders: [],
        supportsCod: true,
        defaultDeliveryFee: 1000,
        defaultDeliveryRadiusKm: 8,
        taxRule: createEmptyTaxRule(),
        active: true,
      };
      await onSaveCountryConfig(cfg);
      setSelectedCode(code);
      setAddingNew(false);
      setNewCode('');
      setNewName('');
      setNewCity('');
      setNewRegulator('');
      setNewTaxAuthority('');
      setFeedback({
        type: 'ok',
        text: `Nouveau pays ${cfg.name} (${code}) ajouté sans modifier le parcours de commande.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible d’ajouter le pays.',
      });
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2 text-xs text-[#0E2421] outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514] dark:text-[#ECF4F2]';

  const providerHealthMap = new Map(
    (health?.providers || []).map((p) => [p.id, p])
  );

  return (
    <div className="space-y-5">
      {/* Zero commission banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-200">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-700 dark:text-[#D9F976]" />
          <div>
            <p className="font-bold">Politique commerciale active : Commission NokaPharma 0 %</p>
            <p className="text-[11px] opacity-90">
              Les frais facturés par les prestataires de paiement restent clairement distingués de la commission plateforme (0 %).
            </p>
          </div>
        </div>
        <span className="rounded-full bg-[#052E2B] px-3 py-1 font-mono text-[11px] font-bold text-[#D9F976]">
          0 % VENTES
        </span>
      </div>

      {feedback && (
        <div
          className={`rounded-2xl border px-4 py-2.5 text-xs font-semibold ${
            feedback.type === 'ok'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
              : 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Countries availability & management */}
      <section className="rounded-3xl border border-[#E3EAE6] bg-white p-5 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="inline-flex items-center gap-2 text-base font-bold">
              <Globe2 className="h-4.5 w-4.5 text-[#052E2B] dark:text-[#D9F976]" />
              Pays d’Afrique : disponibilité &amp; règles locales
            </h3>
            <p className="mt-1 text-xs text-[#5E7470] dark:text-[#9BB2AC]">
              Cliquez sur <strong>Disponible</strong> ou <strong>Indisponible</strong> pour ouvrir ou fermer un pays en un clic.
              Un pays indisponible est immédiatement masqué pour les commandes et l’inscription des pharmacies.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAddingNew((v) => !v)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#052E2B] px-4 py-2 text-xs font-bold text-[#D9F976] hover:bg-[#0B3F3B]"
          >
            {addingNew ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {addingNew ? 'Fermer' : 'Ajouter un pays'}
          </button>
        </div>

        {/* Summary counters + filter bar */}
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`min-h-[38px] rounded-full border px-3.5 py-1.5 transition tabular-nums ${
                statusFilter === 'all'
                  ? 'border-[#052E2B] bg-[#052E2B] text-[#D9F976]'
                  : 'border-[#DCE5E1] bg-[#F8FAF9] text-[#0E2421] dark:border-[#21403C] dark:bg-[#091514] dark:text-[#ECF4F2]'
              }`}
            >
              Tous ({countryConfigs.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('active')}
              className={`min-h-[38px] rounded-full border px-3.5 py-1.5 transition tabular-nums ${
                statusFilter === 'active'
                  ? 'border-emerald-700 bg-emerald-700 text-white'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-200'
              }`}
            >
              Disponibles ({activeCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('inactive')}
              className={`min-h-[38px] rounded-full border px-3.5 py-1.5 transition tabular-nums ${
                statusFilter === 'inactive'
                  ? 'border-rose-700 bg-rose-700 text-white'
                  : 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-800/60 dark:bg-rose-950/35 dark:text-rose-200'
              }`}
            >
              Indisponibles ({inactiveCount})
            </button>
          </div>

          <div className="relative w-full lg:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5E7470]" />
            <input
              type="search"
              value={countrySearch}
              onChange={(e) => setCountrySearch(e.target.value)}
              placeholder="Rechercher un pays, ville, devise…"
              className="min-h-[40px] w-full rounded-full border border-[#DCE5E1] bg-[#F8FAF9] py-2 pl-9 pr-4 text-xs text-[#0E2421] outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514] dark:text-[#ECF4F2]"
            />
          </div>
        </div>

        {addingNew && (
          <form
            onSubmit={handleCreateCountry}
            className="mb-5 space-y-3 rounded-2xl border border-[#052E2B]/20 bg-[#EAF5DE]/50 p-4 dark:border-[#D9F976]/25 dark:bg-[#17332C]/50"
          >
            <p className="text-xs font-bold">Ajouter un pays ou une zone personnalisée</p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
              <input
                type="text"
                maxLength={2}
                value={newCode}
                onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                placeholder="Code ISO (ex. RE)"
                className={`${inputClass} font-mono uppercase`}
                required
              />
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Nom du pays"
                className={inputClass}
                required
              />
              <input
                type="text"
                value={newCity}
                onChange={(e) => setNewCity(e.target.value)}
                placeholder="Ville principale"
                className={inputClass}
                required
              />
              <select
                value={newCurrency}
                onChange={(e) => setNewCurrency(e.target.value)}
                className={inputClass}
              >
                {ALLOWED_CURRENCIES.map((cur) => (
                  <option key={cur} value={cur}>{cur}</option>
                ))}
              </select>
              <input
                type="text"
                value={newPrefix}
                onChange={(e) => setNewPrefix(e.target.value)}
                placeholder="Préfixe (+262)"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                value={newRegulator}
                onChange={(e) => setNewRegulator(e.target.value)}
                placeholder="Autorité sanitaire locale"
                className={inputClass}
              />
              <input
                type="text"
                value={newTaxAuthority}
                onChange={(e) => setNewTaxAuthority(e.target.value)}
                placeholder="Autorité fiscale locale"
                className={inputClass}
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[40px] rounded-full bg-[#D9F976] px-5 py-2 text-xs font-bold text-[#052E2B]"
            >
              Créer ce pays
            </button>
          </form>
        )}

        {/* Scrollable grid of countries with 1-click availability toggle */}
        <div className="mb-5 max-h-[380px] overflow-y-auto pr-1">
          {filteredCountries.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#DCE5E1] py-8 text-center text-xs text-[#5E7470] dark:border-[#21403C]">
              Aucun pays ne correspond à votre recherche.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
              {filteredCountries.map((c) => {
                const isSelected = c.code === draft.code;
                const isAvailable = c.active !== false;
                const isToggling = togglingCode === c.code;
                return (
                  <div
                    key={c.code}
                    className={`flex items-center justify-between gap-2.5 rounded-2xl border p-3 transition ${
                      isSelected
                        ? 'border-[#052E2B] bg-[#EAF5DE]/60 dark:border-[#D9F976] dark:bg-[#17332C]/65'
                        : isAvailable
                        ? 'border-[#E3EAE6] bg-[#F8FAF9] hover:border-[#052E2B]/40 dark:border-[#1E3B37] dark:bg-[#091514]'
                        : 'border-rose-200/80 bg-rose-50/40 dark:border-rose-900/50 dark:bg-rose-950/20'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedCode(c.code)}
                      className="min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-[#052E2B]"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[11px] font-bold text-[#5E7470] dark:text-[#9BB2AC]">
                          {c.code}
                        </span>
                        <span className="truncate text-sm font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                          {c.name}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-[#5E7470] dark:text-[#9BB2AC]">
                        {c.city} · {c.currency} · {c.phonePrefix}
                        {c.taxRule.verifiedByAdmin ? (
                          <CheckCircle2 className="ml-1 inline h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <AlertTriangle className="ml-1 inline h-3 w-3 text-amber-500" />
                        )}
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={isToggling}
                      onClick={() => handleToggleCountryAvailability(c)}
                      aria-pressed={isAvailable}
                      title={
                        isAvailable
                          ? `Mettre ${c.name} indisponible`
                          : `Rendre ${c.name} disponible`
                      }
                      className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold transition disabled:opacity-60 ${
                        isAvailable
                          ? 'bg-emerald-700 text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500'
                          : 'bg-rose-100 text-rose-900 hover:bg-rose-200 dark:bg-rose-950/80 dark:text-rose-200 dark:hover:bg-rose-900'
                      }`}
                    >
                      <Power className="h-3.5 w-3.5" />
                      {isToggling ? '…' : isAvailable ? 'Disponible' : 'Indisponible'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected country detailed form */}
        <div className="space-y-4 rounded-2xl border border-[#DCE5E1] bg-[#F8FAF9] p-4 dark:border-[#1E3B37] dark:bg-[#091514]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E3EAE6] pb-3 dark:border-[#1E3B37]">
            <div>
              <p className="text-sm font-bold">
                Paramètres détaillés : {draft.name} ({draft.code})
              </p>
              <p className="text-[11px] text-[#5E7470] dark:text-[#9BB2AC]">
                Statut actuel :{' '}
                <strong className={draft.active !== false ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}>
                  {draft.active !== false ? 'Disponible pour les clients' : 'Indisponible (masqué)'}
                </strong>
              </p>
            </div>
            <button
              type="button"
              disabled={togglingCode === draft.code}
              onClick={() => handleToggleCountryAvailability(draft)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold transition ${
                draft.active !== false
                  ? 'border border-rose-300 bg-rose-50 text-rose-900 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200'
                  : 'bg-emerald-700 text-white hover:bg-emerald-800'
              }`}
            >
              <Power className="h-3.5 w-3.5" />
              {draft.active !== false ? 'Mettre indisponible' : 'Rendre disponible'}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label className="mb-1 block text-[11px] font-semibold">Nom</label>
              <input
                type="text"
                value={draft.name}
                onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                className={inputClass}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold">Ville principale</label>
              <input
                type="text"
                value={draft.city}
                onChange={(e) => setDraft((d) => ({ ...d, city: e.target.value }))}
                className={inputClass}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold">Devise officielle</label>
              <select
                value={draft.currency}
                onChange={(e) => setDraft((d) => ({ ...d, currency: e.target.value }))}
                className={inputClass}
              >
                {ALLOWED_CURRENCIES.map((cur) => (
                  <option key={cur} value={cur}>{cur}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold">Livraison défaut ({draft.currency})</label>
              <input
                type="number"
                min={0}
                value={draft.defaultDeliveryFee}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, defaultDeliveryFee: Number(e.target.value) || 0 }))
                }
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold">Autorité fiscale</label>
              <input
                type="text"
                value={draft.taxAuthority}
                onChange={(e) => setDraft((d) => ({ ...d, taxAuthority: e.target.value }))}
                className={inputClass}
              />
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-[#E3EAE6] bg-white p-4 dark:border-[#1E3B37] dark:bg-[#0D1E1C]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold">Règles fiscales par défaut ({draft.name})</p>
              <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] font-bold">
                <input
                  type="checkbox"
                  checked={draft.taxRule.enabled}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      taxRule: { ...d.taxRule, enabled: e.target.checked },
                    }))
                  }
                  className="accent-[#052E2B]"
                />
                Activer le calcul automatique des taxes
              </label>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-semibold">TVA standard (%)</label>
                <input
                  type="number"
                  min={0}
                  max={40}
                  step="0.1"
                  value={draft.taxRule.standardVatPercent}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      taxRule: { ...d.taxRule, standardVatPercent: Number(e.target.value) || 0 },
                    }))
                  }
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold">TVA réduite / essentiels (%)</label>
                <input
                  type="number"
                  min={0}
                  max={40}
                  step="0.1"
                  value={draft.taxRule.reducedVatPercent}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      taxRule: { ...d.taxRule, reducedVatPercent: Number(e.target.value) || 0 },
                    }))
                  }
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold">Libellé taxe additionnelle</label>
                <input
                  type="text"
                  value={draft.taxRule.additionalTaxLabel}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      taxRule: { ...d.taxRule, additionalTaxLabel: e.target.value },
                    }))
                  }
                  placeholder="Ex. Centimes add. / e-MECeF"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold">Taxe additionnelle (%)</label>
                <input
                  type="number"
                  min={0}
                  max={25}
                  step="0.1"
                  value={draft.taxRule.additionalTaxPercent}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      taxRule: { ...d.taxRule, additionalTaxPercent: Number(e.target.value) || 0 },
                    }))
                  }
                  className={`${inputClass} font-mono`}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-4 text-[11px]">
              <label className="inline-flex cursor-pointer items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={draft.taxRule.applyTaxToDelivery}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      taxRule: { ...d.taxRule, applyTaxToDelivery: e.target.checked },
                    }))
                  }
                  className="accent-[#052E2B]"
                />
                Appliquer la TVA aux frais de livraison
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300">
                <input
                  type="checkbox"
                  checked={draft.taxRule.verifiedByAdmin}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      taxRule: { ...d.taxRule, verifiedByAdmin: e.target.checked },
                    }))
                  }
                  className="accent-emerald-700"
                />
                Taux vérifiés auprès de {draft.taxAuthority}
              </label>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold">Référence légale / note fiscale</label>
              <input
                type="text"
                value={draft.taxRule.officialSourceNote || ''}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    taxRule: { ...d.taxRule, officialSourceNote: e.target.value },
                  }))
                }
                className={inputClass}
              />
            </div>
            <div>
              <p className="mb-1.5 text-[11px] font-semibold">Catégories exonérées par défaut</p>
              <div className="flex flex-wrap gap-1.5">
                {MEDICATION_CATEGORIES.map((cat) => {
                  const active = draft.taxRule.exemptCategories.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleExemptCategory(cat)}
                      className={`rounded-full border px-2.5 py-1 text-[10.5px] font-semibold transition ${
                        active
                          ? 'border-emerald-700 bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200'
                          : 'border-[#DCE5E1] text-[#5E7470] dark:border-[#21403C]'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="space-y-2 rounded-2xl border border-[#E3EAE6] bg-white p-4 dark:border-[#1E3B37] dark:bg-[#0D1E1C]">
            <p className="text-xs font-bold">Moyens de paiement autorisés dans {draft.name}</p>
            <div className="flex flex-wrap gap-2">
              {ALLOWED_PROVIDERS.map((provId) => {
                const enabled = draft.providers.includes(provId);
                return (
                  <button
                    key={provId}
                    type="button"
                    onClick={() => toggleCountryProvider(provId)}
                    className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${
                      enabled
                        ? 'border-[#052E2B] bg-[#EAF5DE] text-[#052E2B] dark:border-[#D9F976] dark:bg-[#17332C] dark:text-[#D9F976]'
                        : 'border-[#DCE5E1] text-[#5E7470] opacity-75 dark:border-[#21403C]'
                    }`}
                  >
                    {getPaymentProviderName(provId)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3">
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveCountry}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#D9F976] px-6 py-2.5 text-xs font-bold text-[#052E2B] hover:bg-[#CCF25A] disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Enregistrement…' : `Enregistrer ${draft.name}`}
            </button>
          </div>
        </div>
      </section>

      {/* Global payment providers toggle + real server readiness */}
      <section className="rounded-3xl border border-[#E3EAE6] bg-white p-5 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="inline-flex items-center gap-2 text-base font-bold">
              <CreditCard className="h-4.5 w-4.5 text-[#052E2B] dark:text-[#D9F976]" />
              Prestataires de paiement &amp; état API serveur
            </h3>
            <p className="mt-0.5 text-[11px] text-[#5E7470]">
              Activez ou désactivez globalement chaque prestataire. Les statuts reflètent les variables d’environnement réelles du serveur.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {ALLOWED_PROVIDERS.map((provId) => {
            const info = providerHealthMap.get(provId);
            const disabled = disabledSet.has(provId);
            const status = info?.integrationStatus || (provId === 'cash_on_delivery' ? 'manual_or_offline' : 'missing_credentials');
            return (
              <div
                key={provId}
                className="flex flex-col justify-between gap-2 rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-3 text-xs dark:border-[#1E3B37] dark:bg-[#091514]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-bold">{getPaymentProviderName(provId)}</p>
                    <p className="text-[10.5px] text-[#5E7470]">
                      {status === 'configured'
                        ? 'API serveur configurée'
                        : status === 'manual_or_offline'
                        ? 'Hors ligne / paiement livraison'
                        : 'Clés API manquantes (manuel dispo)'}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[9.5px] font-bold ${
                      status === 'configured'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : status === 'manual_or_offline'
                        ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                        : 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                    }`}
                  >
                    {status === 'configured' ? 'API Prête' : status === 'manual_or_offline' ? 'COD' : 'Sans clé'}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={savingGlobal}
                  onClick={() => toggleGlobalProvider(provId)}
                  className={`min-h-[38px] rounded-full px-3 py-1 text-[11px] font-bold transition ${
                    disabled
                      ? 'bg-rose-100 text-rose-800 hover:bg-rose-200 dark:bg-rose-950/60 dark:text-rose-200'
                      : 'bg-[#052E2B] text-[#D9F976] hover:bg-[#0B3F3B]'
                  }`}
                >
                  {disabled ? 'Désactivé (réactiver)' : 'Actif (désactiver)'}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
