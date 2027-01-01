import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Download, FileSpreadsheet, History, Receipt } from 'lucide-react';
import { apiFetchJson } from '../lib/apiClient';
import {
  createDefaultPharmacyTaxConfig,
  formatMoney,
  resolvePharmacyCountry,
} from '../lib/countryEngine';
import { downloadCsvFile, formatDateTime } from '../lib/format';
import { MEDICATION_CATEGORIES } from '../lib/referenceData';
import type {
  CountryConfig,
  MedicationCategory,
  OrderRecord,
  Pharmacy,
  PharmacyTaxConfig,
  TaxHistoryEntry,
} from '../types';

interface PharmacyTaxSettingsPanelProps {
  pharmacy: Pharmacy;
  countryConfigs: CountryConfig[];
  orders: OrderRecord[];
  onSaveTaxConfig: (config: PharmacyTaxConfig) => Promise<void>;
}

export function PharmacyTaxSettingsPanel({
  pharmacy,
  countryConfigs,
  orders,
  onSaveTaxConfig,
}: PharmacyTaxSettingsPanelProps) {
  const country = resolvePharmacyCountry(pharmacy, countryConfigs);
  const [form, setForm] = useState<PharmacyTaxConfig>(() =>
    pharmacy.taxConfig
      ? structuredClone(pharmacy.taxConfig)
      : createDefaultPharmacyTaxConfig(pharmacy.id, pharmacy.ownerId, country)
  );
  const [history, setHistory] = useState<TaxHistoryEntry[]>([]);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setForm(
      pharmacy.taxConfig
        ? structuredClone(pharmacy.taxConfig)
        : createDefaultPharmacyTaxConfig(pharmacy.id, pharmacy.ownerId, country)
    );
  }, [pharmacy.id, pharmacy.ownerId, pharmacy.taxConfig, country]);

  useEffect(() => {
    apiFetchJson<{ history: TaxHistoryEntry[] }>(
      `/api/pharmacy/${encodeURIComponent(pharmacy.id)}/tax-history`,
      { auth: 'required' }
    )
      .then((res) => {
        if (Array.isArray(res.history)) setHistory(res.history);
      })
      .catch(() => undefined);
  }, [pharmacy.id]);

  const taxReport = useMemo(() => {
    let subtotalTotal = 0;
    let vatTotal = 0;
    let additionalTotal = 0;
    let deliveryTaxTotal = 0;
    let taxCollectedTotal = 0;
    let ordersWithTax = 0;

    for (const o of orders) {
      if (o.status === 'cancelled') continue;
      subtotalTotal += o.subtotalXof || 0;
      const snap = o.taxRuleSnapshot;
      if (snap) {
        vatTotal += snap.vatAmount || 0;
        additionalTotal += snap.additionalTaxAmount || 0;
        deliveryTaxTotal += snap.deliveryTaxAmount || 0;
        taxCollectedTotal += snap.taxTotal || 0;
        if (snap.taxTotal > 0) ordersWithTax += 1;
      } else if (o.taxTotalXof) {
        taxCollectedTotal += o.taxTotalXof;
        if (o.taxTotalXof > 0) ordersWithTax += 1;
      }
    }

    return {
      subtotalTotal,
      vatTotal,
      additionalTotal,
      deliveryTaxTotal,
      taxCollectedTotal,
      ordersWithTax,
      activeOrders: orders.filter((o) => o.status !== 'cancelled').length,
    };
  }, [orders]);

  const toggleExemptCategory = (cat: MedicationCategory) => {
    setForm((prev) => {
      const exists = prev.exemptCategories.includes(cat);
      return {
        ...prev,
        exemptCategories: exists
          ? prev.exemptCategories.filter((c) => c !== cat)
          : [...prev.exemptCategories, cat],
      };
    });
  };

  const handleExportTaxCsv = () => {
    const rows = orders.map((o) => [
      o.reference,
      formatDateTime(o.createdAtIso),
      o.countryCode || country.code,
      o.currency || country.currency,
      o.subtotalXof,
      o.deliveryFeeXof,
      o.taxRuleSnapshot?.vatRatePercent ?? 0,
      o.taxRuleSnapshot?.vatAmount ?? 0,
      o.taxRuleSnapshot?.additionalTaxLabel ?? '',
      o.taxRuleSnapshot?.additionalTaxAmount ?? 0,
      o.taxRuleSnapshot?.deliveryTaxAmount ?? 0,
      o.taxTotalXof ?? 0,
      o.totalXof,
      0, // Commission NokaPharma toujours 0 %
      o.status,
    ]);
    downloadCsvFile(
      `rapport-fiscal-${pharmacy.id}.csv`,
      [
        'Reference',
        'Date',
        'Pays',
        'Devise',
        'SousTotalHT',
        'Livraison',
        'TauxTVA%',
        'MontantTVA',
        'TaxeSuppLabel',
        'MontantTaxeSupp',
        'TaxeLivraison',
        'TotalTaxes',
        'TotalTTC',
        'CommissionNokaPharma',
        'Statut',
      ],
      rows
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    setErrorMsg(null);

    const payload: PharmacyTaxConfig = {
      ...form,
      pharmacyId: pharmacy.id,
      ownerId: pharmacy.ownerId,
      countryCode: country.code,
      standardVatPercent: Math.max(0, Math.min(40, Number(form.standardVatPercent) || 0)),
      reducedVatPercent: Math.max(0, Math.min(40, Number(form.reducedVatPercent) || 0)),
      additionalTaxPercent: Math.max(0, Math.min(25, Number(form.additionalTaxPercent) || 0)),
      updatedAtIso: new Date().toISOString(),
    };

    try {
      const apiRes = await apiFetchJson<{ taxConfig: PharmacyTaxConfig; historyEntry?: TaxHistoryEntry }>(
        `/api/pharmacy/${encodeURIComponent(pharmacy.id)}/tax-config`,
        {
          method: 'PUT',
          auth: 'required',
          body: payload,
        }
      ).catch(() => null);

      if (apiRes?.historyEntry) {
        setHistory((prev) => [apiRes.historyEntry!, ...prev]);
      }
      await onSaveTaxConfig(payload);
      setSavedMsg('Règles fiscales enregistrées et historisées.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde fiscale.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2 text-xs text-[#0E2421] outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514] dark:text-[#ECF4F2]';

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* KPI Tax Report */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        <div className="rounded-2xl border border-[#E3EAE6] bg-white p-3.5 text-xs dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <p className="text-[#5E7470]">Base HT (hors annul.)</p>
          <p className="mt-1 font-mono text-sm font-bold">{formatMoney(taxReport.subtotalTotal, country.currency)}</p>
        </div>
        <div className="rounded-2xl border border-[#E3EAE6] bg-white p-3.5 text-xs dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <p className="text-[#5E7470]">TVA collectée</p>
          <p className="mt-1 font-mono text-sm font-bold">{formatMoney(taxReport.vatTotal, country.currency)}</p>
        </div>
        <div className="rounded-2xl border border-[#E3EAE6] bg-white p-3.5 text-xs dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <p className="text-[#5E7470]">Taxes supp. &amp; livr.</p>
          <p className="mt-1 font-mono text-sm font-bold">
            {formatMoney(taxReport.additionalTotal + taxReport.deliveryTaxTotal, country.currency)}
          </p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs dark:border-emerald-900 dark:bg-emerald-950/35">
          <p className="text-emerald-800 dark:text-emerald-300">Total taxes</p>
          <p className="mt-1 font-mono text-sm font-bold text-emerald-900 dark:text-emerald-200">
            {formatMoney(taxReport.taxCollectedTotal, country.currency)}
          </p>
        </div>
      </div>

      {/* Config Form */}
      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold">
              <Receipt className="h-4.5 w-4.5 text-[#052E2B] dark:text-[#D9F976]" />
              Taxes &amp; fiscalité — {country.name} ({country.taxAuthority})
            </h3>
            <p className="mt-1 text-xs text-[#5E7470] dark:text-[#8FB0AA]">
              Chaque commande conserve automatiquement la photo exacte des règles fiscales appliquées au moment du paiement.
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportTaxCsv}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#052E2B] px-4 py-2 text-xs font-bold text-[#D9F976]"
          >
            <Download className="h-3.5 w-3.5" />
            Export rapport fiscal CSV
          </button>
        </div>

        {!country.taxRule.verifiedByAdmin && (
          <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              <strong>Aucun taux officiel pré-rempli :</strong> {country.taxRule.officialSourceNote}
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-4 sm:grid-cols-2 dark:border-[#1E3B37] dark:bg-[#091514]">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold">
            <input
              type="checkbox"
              checked={form.useCountryDefaults}
              onChange={(e) => setForm((p) => ({ ...p, useCountryDefaults: e.target.checked }))}
              className="accent-[#052E2B]"
            />
            Utiliser la configuration fiscale pays ({country.code})
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold">
            <input
              type="checkbox"
              checked={form.taxEnabled}
              disabled={form.useCountryDefaults}
              onChange={(e) => setForm((p) => ({ ...p, taxEnabled: e.target.checked }))}
              className="accent-[#052E2B]"
            />
            Appliquer les taxes au Checkout
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold">N° fiscal / IFU (optionnel)</label>
            <input
              type="text"
              value={form.taxRegistrationNumber || ''}
              onChange={(e) => setForm((p) => ({ ...p, taxRegistrationNumber: e.target.value }))}
              placeholder="Ex. IFU / NINEA / NCC"
              className={`${inputClass} font-mono`}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">TVA standard (%)</label>
            <input
              type="number"
              min={0}
              max={40}
              step="0.1"
              disabled={form.useCountryDefaults}
              value={form.useCountryDefaults ? country.taxRule.standardVatPercent : form.standardVatPercent}
              onChange={(e) =>
                setForm((p) => ({ ...p, standardVatPercent: Number(e.target.value) || 0 }))
              }
              className={`${inputClass} font-mono disabled:opacity-60`}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">TVA réduite / essentiels (%)</label>
            <input
              type="number"
              min={0}
              max={40}
              step="0.1"
              disabled={form.useCountryDefaults}
              value={form.useCountryDefaults ? country.taxRule.reducedVatPercent : form.reducedVatPercent}
              onChange={(e) =>
                setForm((p) => ({ ...p, reducedVatPercent: Number(e.target.value) || 0 }))
              }
              className={`${inputClass} font-mono disabled:opacity-60`}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold">Libellé taxe additionnelle légale</label>
            <input
              type="text"
              disabled={form.useCountryDefaults}
              value={form.useCountryDefaults ? country.taxRule.additionalTaxLabel : form.additionalTaxLabel}
              onChange={(e) => setForm((p) => ({ ...p, additionalTaxLabel: e.target.value }))}
              placeholder="Ex. Centimes additionnels, Taxe communale..."
              className={`${inputClass} disabled:opacity-60`}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Taux additionnel (%)</label>
            <input
              type="number"
              min={0}
              max={25}
              step="0.1"
              disabled={form.useCountryDefaults}
              value={form.useCountryDefaults ? country.taxRule.additionalTaxPercent : form.additionalTaxPercent}
              onChange={(e) =>
                setForm((p) => ({ ...p, additionalTaxPercent: Number(e.target.value) || 0 }))
              }
              className={`${inputClass} font-mono disabled:opacity-60`}
            />
          </div>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
          <input
            type="checkbox"
            disabled={form.useCountryDefaults}
            checked={form.useCountryDefaults ? country.taxRule.applyTaxToDelivery : form.applyTaxToDelivery}
            onChange={(e) => setForm((p) => ({ ...p, applyTaxToDelivery: e.target.checked }))}
            className="accent-[#052E2B]"
          />
          Appliquer la TVA aux frais de livraison
        </label>

        <div>
          <p className="mb-2 text-xs font-semibold">Catégories de produits exonérées par défaut</p>
          <div className="flex flex-wrap gap-2">
            {MEDICATION_CATEGORIES.map((cat) => {
              const activeList = form.useCountryDefaults
                ? country.taxRule.exemptCategories
                : form.exemptCategories;
              const checked = activeList.includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  disabled={form.useCountryDefaults}
                  onClick={() => toggleExemptCategory(cat)}
                  className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition disabled:opacity-60 ${
                    checked
                      ? 'border-[#052E2B] bg-[#052E2B] text-[#D9F976]'
                      : 'border-[#DCE5E1] bg-[#F8FAF9] text-[#4C6460] dark:border-[#21403C] dark:bg-[#091514] dark:text-[#9DBAB4]'
                  }`}
                >
                  {checked ? '✓ ' : ''}
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        {errorMsg && (
          <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{errorMsg}</p>
        )}
        {savedMsg && (
          <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">{savedMsg}</p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="rounded-full bg-[#D9F976] px-6 py-2.5 text-xs font-bold text-[#052E2B] hover:bg-[#CCF25A] disabled:opacity-60"
          >
            {saving ? 'Enregistrement…' : 'Enregistrer ma configuration fiscale'}
          </button>
        </div>
      </form>

      {/* Tax History */}
      <div className="rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <h4 className="mb-3 flex items-center gap-2 text-sm font-bold">
          <History className="h-4 w-4 text-[#052E2B] dark:text-[#D9F976]" />
          Historique des règles fiscales ({history.length})
        </h4>
        {history.length === 0 ? (
          <div className="flex items-center gap-2 text-xs text-[#5E7470]">
            <FileSpreadsheet className="h-4 w-4" />
            <span>Les modifications fiscales seront journalisées ici automatiquement.</span>
          </div>
        ) : (
          <div className="space-y-2">
            {history.slice(0, 15).map((entry) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#F4F6F5] px-3.5 py-2.5 text-xs dark:bg-[#091514]"
              >
                <div>
                  <p className="font-semibold">{entry.summary}</p>
                  <p className="text-[11px] text-[#5E7470]">
                    {entry.actorName} · {entry.countryCode}
                  </p>
                </div>
                <span className="font-mono text-[10.5px] text-[#5E7470]">
                  {formatDateTime(entry.createdAtIso)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
