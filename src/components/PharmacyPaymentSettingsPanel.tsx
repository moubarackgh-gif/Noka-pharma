import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  CreditCard,
  Edit3,
  Plus,
  Power,
  ShieldCheck,
  Smartphone,
  Trash2,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import {
  createDefaultPharmacyPaymentConfig,
  resolvePharmacyCountry,
} from '../lib/countryEngine';
import { MOBILE_MONEY_META } from '../lib/format';
import { fetchPublicPaymentConfig } from '../lib/kkiapayWidget';
import type { PaymentPublicConfigResponse } from '../shared/apiContracts';
import type {
  CountryConfig,
  ManualMobileMoneyAccount,
  MobileMoneyProvider,
  Pharmacy,
  PharmacyCustomPaymentMethod,
  PharmacyPaymentConfig,
} from '../types';

interface PharmacyPaymentSettingsPanelProps {
  pharmacy: Pharmacy;
  countryConfigs: CountryConfig[];
  disabledProviders?: MobileMoneyProvider[];
  onSavePaymentConfig: (config: PharmacyPaymentConfig) => Promise<void>;
}

const LOCAL_MOMO_IDS: MobileMoneyProvider[] = [
  'mtn_momo',
  'moov_money',
  'orange_money',
  'wave',
  'mpesa',
  'airtel_money',
];

interface QuickPreset {
  label: string;
  category: 'mobile_money' | 'bank' | 'other';
  backingProvider: MobileMoneyProvider;
  placeholder: string;
}

const QUICK_METHOD_PRESETS: QuickPreset[] = [
  { label: 'MTN MoMo', category: 'mobile_money', backingProvider: 'mtn_momo', placeholder: 'Ex. +229 01 97 00 00 00' },
  { label: 'Moov Money', category: 'mobile_money', backingProvider: 'moov_money', placeholder: 'Ex. +229 01 95 00 00 00' },
  { label: 'Celtiis Cash', category: 'mobile_money', backingProvider: 'mtn_momo', placeholder: 'Ex. +229 01 40 00 00 00' },
  { label: 'Wave', category: 'mobile_money', backingProvider: 'wave', placeholder: 'Ex. +221 77 000 00 00' },
  { label: 'Orange Money', category: 'mobile_money', backingProvider: 'orange_money', placeholder: 'Ex. +225 07 00 00 00 00' },
  { label: 'Mixx / TMoney', category: 'mobile_money', backingProvider: 'moov_money', placeholder: 'Ex. +228 90 00 00 00' },
  { label: 'M-Pesa', category: 'mobile_money', backingProvider: 'mpesa', placeholder: 'Ex. +254 700 000 000' },
  { label: 'Airtel Money', category: 'mobile_money', backingProvider: 'airtel_money', placeholder: 'Ex. +243 99 000 00 00' },
  { label: 'Virement bancaire / RIB', category: 'bank', backingProvider: 'card', placeholder: 'IBAN, RIB ou N° de compte bancaire' },
  { label: 'Autre moyen', category: 'other', backingProvider: 'mtn_momo', placeholder: 'Numéro de compte, identifiant ou téléphone' },
];

function normalizePaymentConfig(
  raw: Partial<PharmacyPaymentConfig> | undefined,
  country: CountryConfig
): PharmacyPaymentConfig {
  const base = createDefaultPharmacyPaymentConfig(country);
  if (!raw) return base;
  return {
    enabledProviders: Array.isArray(raw.enabledProviders) ? [...raw.enabledProviders] : base.enabledProviders,
    kkiapayEnabled: typeof raw.kkiapayEnabled === 'boolean' ? raw.kkiapayEnabled : base.kkiapayEnabled,
    kkiapayMerchantId: raw.kkiapayMerchantId || '',
    kkiapaySubaccountId: raw.kkiapaySubaccountId || '',
    fedapayEnabled: typeof raw.fedapayEnabled === 'boolean' ? raw.fedapayEnabled : base.fedapayEnabled,
    fedapayMerchantId: raw.fedapayMerchantId || '',
    fedapaySubaccountId: raw.fedapaySubaccountId || '',
    cardEnabled: typeof raw.cardEnabled === 'boolean' ? raw.cardEnabled : base.cardEnabled,
    cashOnDeliveryEnabled:
      typeof raw.cashOnDeliveryEnabled === 'boolean'
        ? raw.cashOnDeliveryEnabled
        : base.cashOnDeliveryEnabled,
    manualTransferAllowed:
      typeof raw.manualTransferAllowed === 'boolean'
        ? raw.manualTransferAllowed
        : base.manualTransferAllowed,
    manualNumbers:
      raw.manualNumbers && typeof raw.manualNumbers === 'object'
        ? structuredClone(raw.manualNumbers)
        : {},
    customMethods: Array.isArray(raw.customMethods)
      ? raw.customMethods.map((m) => ({ ...m }))
      : [],
    ...(raw.updatedAtIso ? { updatedAtIso: raw.updatedAtIso } : {}),
  };
}

function makeCustomMethodId(): string {
  return `pm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function PharmacyPaymentSettingsPanel({
  pharmacy,
  countryConfigs,
  disabledProviders = [],
  onSavePaymentConfig,
}: PharmacyPaymentSettingsPanelProps) {
  const country = resolvePharmacyCountry(pharmacy, countryConfigs);
  const [publicCfg, setPublicCfg] = useState<PaymentPublicConfigResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Inline custom method creator / editor state (ALWAYS accessible!)
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [editingCustomId, setEditingCustomId] = useState<string | null>(null);
  const [customLabel, setCustomLabel] = useState('MTN MoMo');
  const [customCategory, setCustomCategory] = useState<'mobile_money' | 'bank' | 'other'>('mobile_money');
  const [customBacking, setCustomBacking] = useState<MobileMoneyProvider>('mtn_momo');
  const [customAccount, setCustomAccount] = useState('');
  const [customHolder, setCustomHolder] = useState(pharmacy.name);
  const [customInstructions, setCustomInstructions] = useState('');
  const [customEnabled, setCustomEnabled] = useState(true);
  const [confirmDeleteCustomId, setConfirmDeleteCustomId] = useState<string | null>(null);

  const [form, setForm] = useState<PharmacyPaymentConfig>(() =>
    normalizePaymentConfig(pharmacy.paymentConfig, country)
  );

  // Only reset when switching to a different pharmacy so live onSnapshot updates never wipe edits
  useEffect(() => {
    setForm(normalizePaymentConfig(pharmacy.paymentConfig, country));
    setCustomHolder(pharmacy.name);
    setCreatorOpen(false);
    setEditingCustomId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pharmacy.id]);

  useEffect(() => {
    fetchPublicPaymentConfig(true).then((cfg) => {
      if (cfg) setPublicCfg(cfg);
    });
  }, []);

  const disabledSet = new Set(disabledProviders);
  const supportsKkiapay = !disabledSet.has('kkiapay');
  const supportsFedapay = !disabledSet.has('fedapay');
  const supportsCard = !disabledSet.has('card');
  const supportsCod = !disabledSet.has('cash_on_delivery');

  const safeManualNumbers = form.manualNumbers || {};
  const customMethods = Array.isArray(form.customMethods) ? form.customMethods : [];

  const visibleOperators = LOCAL_MOMO_IDS.filter((op) => {
    if (disabledSet.has(op)) return false;
    return country.providers.includes(op) || Boolean(safeManualNumbers[op]);
  });

  const buildPayload = (
    draft: PharmacyPaymentConfig
  ): { payload: PharmacyPaymentConfig | null; error: string | null } => {
    const enabledProviders: MobileMoneyProvider[] = [];
    if (supportsKkiapay && draft.kkiapayEnabled) enabledProviders.push('kkiapay');
    if (supportsFedapay && draft.fedapayEnabled) enabledProviders.push('fedapay');
    if (supportsCard && draft.cardEnabled) enabledProviders.push('card');
    if (supportsCod && draft.cashOnDeliveryEnabled) enabledProviders.push('cash_on_delivery');

    const cleanedManualNumbers: Partial<Record<MobileMoneyProvider, ManualMobileMoneyAccount>> = {};
    const invalidOps: string[] = [];

    for (const op of LOCAL_MOMO_IDS) {
      const acc = (draft.manualNumbers || {})[op];
      if (!acc) continue;
      const phoneTrimmed = acc.phone.trim();
      const digits = phoneTrimmed.replace(/\D/g, '');
      if (acc.enabled && digits.length < 7) {
        invalidOps.push(MOBILE_MONEY_META[op]?.name || op);
      }
      if (phoneTrimmed || acc.enabled) {
        cleanedManualNumbers[op] = {
          phone: phoneTrimmed,
          accountName: (acc.accountName || pharmacy.name).trim(),
          instructions: (acc.instructions || '').trim(),
          enabled: Boolean(acc.enabled && digits.length >= 7),
        };
        if (acc.enabled && digits.length >= 7 && !enabledProviders.includes(op)) {
          enabledProviders.push(op);
        }
      }
    }

    if (invalidOps.length > 0) {
      return {
        payload: null,
        error: `Veuillez saisir un numéro valide (au moins 7 chiffres) pour : ${invalidOps.join(', ')}.`,
      };
    }

    const cleanedCustom: PharmacyCustomPaymentMethod[] = (draft.customMethods || [])
      .filter((m) => m.label.trim().length >= 2 && m.accountValue.trim().length >= 4)
      .map((m) => {
        if (m.enabled && !enabledProviders.includes(m.backingProvider)) {
          enabledProviders.push(m.backingProvider);
        }
        return {
          id: m.id || makeCustomMethodId(),
          label: m.label.trim().slice(0, 60),
          category: m.category || 'mobile_money',
          backingProvider: m.backingProvider || 'mtn_momo',
          accountValue: m.accountValue.trim().slice(0, 80),
          accountName: (m.accountName || pharmacy.name).trim().slice(0, 80),
          instructions: (m.instructions || '').trim().slice(0, 180),
          enabled: Boolean(m.enabled),
        };
      });

    return {
      error: null,
      payload: {
        enabledProviders,
        kkiapayEnabled: Boolean(supportsKkiapay && draft.kkiapayEnabled),
        ...(draft.kkiapayMerchantId?.trim() ? { kkiapayMerchantId: draft.kkiapayMerchantId.trim() } : {}),
        ...(draft.kkiapaySubaccountId?.trim() ? { kkiapaySubaccountId: draft.kkiapaySubaccountId.trim() } : {}),
        fedapayEnabled: Boolean(supportsFedapay && draft.fedapayEnabled),
        ...(draft.fedapayMerchantId?.trim() ? { fedapayMerchantId: draft.fedapayMerchantId.trim() } : {}),
        ...(draft.fedapaySubaccountId?.trim() ? { fedapaySubaccountId: draft.fedapaySubaccountId.trim() } : {}),
        cardEnabled: Boolean(supportsCard && draft.cardEnabled),
        cashOnDeliveryEnabled: Boolean(supportsCod && draft.cashOnDeliveryEnabled),
        manualTransferAllowed: Boolean(draft.manualTransferAllowed),
        manualNumbers: cleanedManualNumbers,
        customMethods: cleanedCustom,
        updatedAtIso: new Date().toISOString(),
      },
    };
  };

  const persistDraft = async (nextDraft: PharmacyPaymentConfig, successMessage: string) => {
    setSaving(true);
    setSavedMsg(null);
    setErrorMsg(null);
    const { payload, error } = buildPayload(nextDraft);
    if (error || !payload) {
      setSaving(false);
      setErrorMsg(error || 'Configuration invalide.');
      return false;
    }
    try {
      await onSavePaymentConfig(payload);
      setForm(normalizePaymentConfig(payload, country));
      setSavedMsg(successMessage);
      return true;
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Impossible d’enregistrer vos moyens de paiement pour le moment.'
      );
      return false;
    } finally {
      setSaving(false);
    }
  };

  const openNewMethodForm = (preset?: QuickPreset) => {
    setSavedMsg(null);
    setErrorMsg(null);
    setEditingCustomId(null);
    const chosen = preset || QUICK_METHOD_PRESETS[0];
    setCustomLabel(chosen.label === 'Autre moyen' ? '' : chosen.label);
    setCustomCategory(chosen.category);
    setCustomBacking(chosen.backingProvider);
    setCustomAccount('');
    setCustomHolder(pharmacy.name);
    setCustomInstructions('');
    setCustomEnabled(true);
    setCreatorOpen(true);
  };

  const openEditMethodForm = (item: PharmacyCustomPaymentMethod) => {
    setSavedMsg(null);
    setErrorMsg(null);
    setEditingCustomId(item.id);
    setCustomLabel(item.label);
    setCustomCategory(item.category);
    setCustomBacking(item.backingProvider);
    setCustomAccount(item.accountValue);
    setCustomHolder(item.accountName || pharmacy.name);
    setCustomInstructions(item.instructions || '');
    setCustomEnabled(item.enabled);
    setCreatorOpen(true);
  };

  const handleSaveCustomMethod = async () => {
    setErrorMsg(null);
    setSavedMsg(null);
    const label = customLabel.trim();
    const account = customAccount.trim();
    if (label.length < 2) {
      setErrorMsg('Indiquez le nom du moyen de paiement (ex. MTN MoMo, Celtiis Cash, Ecobank).');
      return;
    }
    if (account.length < 4) {
      setErrorMsg('Saisissez le numéro Mobile Money, compte ou RIB complet.');
      return;
    }

    const entry: PharmacyCustomPaymentMethod = {
      id: editingCustomId || makeCustomMethodId(),
      label,
      category: customCategory,
      backingProvider: customBacking,
      accountValue: account,
      accountName: customHolder.trim() || pharmacy.name,
      instructions: customInstructions.trim(),
      enabled: customEnabled,
    };

    const nextMethods = editingCustomId
      ? customMethods.map((m) => (m.id === editingCustomId ? entry : m))
      : [...customMethods, entry];

    const nextDraft: PharmacyPaymentConfig = {
      ...form,
      manualTransferAllowed: true,
      customMethods: nextMethods,
    };

    const ok = await persistDraft(
      nextDraft,
      editingCustomId
        ? `« ${label} » a été mis à jour et publié pour vos clients.`
        : `« ${label} » a été ajouté et enregistré ! Vos clients peuvent désormais l’utiliser.`
    );
    if (ok) {
      setCreatorOpen(false);
      setEditingCustomId(null);
    }
  };

  const handleToggleCustomMethod = async (id: string) => {
    const target = customMethods.find((m) => m.id === id);
    if (!target) return;
    const nextDraft: PharmacyPaymentConfig = {
      ...form,
      customMethods: customMethods.map((m) =>
        m.id === id ? { ...m, enabled: !m.enabled } : m
      ),
    };
    await persistDraft(
      nextDraft,
      `« ${target.label} » est maintenant ${!target.enabled ? 'actif' : 'désactivé'}.`
    );
  };

  const handleDeleteCustomMethod = async (id: string) => {
    const target = customMethods.find((m) => m.id === id);
    if (!target) return;
    const nextDraft: PharmacyPaymentConfig = {
      ...form,
      customMethods: customMethods.filter((m) => m.id !== id),
    };
    setConfirmDeleteCustomId(null);
    await persistDraft(nextDraft, `« ${target.label} » a été retiré de votre officine.`);
  };

  const updateManualNumber = (
    provider: MobileMoneyProvider,
    patch: Partial<ManualMobileMoneyAccount>
  ) => {
    setSavedMsg(null);
    setErrorMsg(null);
    setForm((prev) => {
      const currentMap = prev.manualNumbers || {};
      const current: ManualMobileMoneyAccount = currentMap[provider] || {
        phone: '',
        accountName: pharmacy.name,
        instructions: '',
        enabled: true,
      };
      return {
        ...prev,
        manualNumbers: {
          ...currentMap,
          [provider]: { ...current, ...patch },
        },
      };
    });
  };

  const handleRemoveOperator = (op: MobileMoneyProvider) => {
    setSavedMsg(null);
    setErrorMsg(null);
    setForm((prev) => {
      const nextMap = { ...(prev.manualNumbers || {}) };
      delete nextMap[op];
      return {
        ...prev,
        manualNumbers: nextMap,
      };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistDraft(
      form,
      'Vos moyens de paiement ont été enregistrés et sont visibles par vos clients.'
    );
  };

  const activePresetPlaceholder =
    QUICK_METHOD_PRESETS.find((p) => p.label === customLabel)?.placeholder ||
    `${country.phonePrefix} XX XX XX XX ou N° de compte / RIB`;

  const inputClass =
    'w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2 text-xs text-[#0E2421] outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514] dark:text-[#ECF4F2]';

  const activeCustomCount = customMethods.filter((m) => m.enabled).length;
  const activePresetCount = visibleOperators.filter((op) => safeManualNumbers[op]?.enabled).length;

  return (
    <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5">
      {/* Header + ALWAYS-VISIBLE Add Payment Method CTA */}
      <div className="rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              Mes moyens de paiement — {country.name}
            </h3>
            <p className="mt-1 text-xs text-[#5E7470] dark:text-[#8FB0AA]">
              Ajoutez ici vos propres numéros Mobile Money (MTN, Moov, Celtiis Cash, Wave, Orange, Mixx…), vos coordonnées bancaires ou vos comptes marchands (Kkiapay, FedaPay) pour encaisser les commandes clients.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold ${
                pharmacy.merchantVerified
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {pharmacy.merchantVerified ? 'Marchand vérifié' : 'Vérification en attente'}
            </span>
            <button
              type="button"
              onClick={() => openNewMethodForm()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#052E2B] px-4 py-2 text-xs font-bold text-[#D9F976] shadow-sm transition hover:bg-[#0B3F3B] dark:bg-[#D9F976] dark:text-[#052E2B]"
            >
              <Plus className="h-4 w-4" />
              Ajouter un moyen de paiement
            </button>
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-[#D9F976]" />
          <div>
            <p className="font-bold">Commission NokaPharma : 0 % sur vos ventes</p>
            <p className="mt-0.5 text-[11px] leading-relaxed opacity-90">
              Vos moyens de paiement enregistrés ({activeCustomCount + activePresetCount} numéro{activeCustomCount + activePresetCount > 1 ? 's' : ''} actif{activeCustomCount + activePresetCount > 1 ? 's' : ''}) s’affichent directement lors du paiement client pour <strong>{pharmacy.name}</strong>.
            </p>
          </div>
        </div>
      </div>

      {/* Inline Status Feedback */}
      {errorMsg && (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {savedMsg && (
        <div className="flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{savedMsg}</span>
        </div>
      )}

      {/* Custom Payment Methods Section (ALWAYS visible with Add button & Creator form!) */}
      <div className="space-y-4 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wallet className="h-4.5 w-4.5 text-[#052E2B] dark:text-[#D9F976]" />
            <div>
              <h4 className="text-sm font-bold">
                Mes comptes personnalisés ajoutés ({customMethods.length})
              </h4>
              <p className="text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
                Ajoutez autant de numéros ou comptes que nécessaire (ex. second MTN, Celtiis Cash, Mixx, Wave, RIB bancaire…).
              </p>
            </div>
          </div>
          {!creatorOpen && (
            <button
              type="button"
              onClick={() => openNewMethodForm()}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#052E2B] bg-[#F4FBF6] px-3.5 py-1.5 text-xs font-bold text-[#052E2B] transition hover:bg-[#EAF5DE] dark:border-[#D9F976] dark:bg-[#132926] dark:text-[#D9F976]"
            >
              <Plus className="h-3.5 w-3.5" />
              Nouveau compte
            </button>
          )}
        </div>

        {/* Inline Creator / Editor Form */}
        {creatorOpen && (
          <div className="space-y-3.5 rounded-2xl border-2 border-[#052E2B]/25 bg-[#F4FBF6] p-4 dark:border-[#D9F976]/40 dark:bg-[#0F2421]">
            <div className="flex items-center justify-between gap-2">
              <h5 className="text-xs font-bold text-[#052E2B] dark:text-[#D9F976]">
                {editingCustomId ? 'Modifier ce moyen de paiement' : 'Nouveau moyen de paiement de l’officine'}
              </h5>
              <button
                type="button"
                onClick={() => {
                  setCreatorOpen(false);
                  setEditingCustomId(null);
                }}
                aria-label="Fermer le formulaire"
                className="flex h-7 w-7 items-center justify-center rounded-full text-[#5E7470] hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Quick pick chips */}
            <div>
              <p className="mb-1.5 text-[10.5px] font-bold uppercase tracking-wide text-[#5E7470] dark:text-[#8FB0AA]">
                Choix rapide
              </p>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_METHOD_PRESETS.map((preset) => {
                  const selected =
                    customLabel.trim().toLowerCase() === preset.label.toLowerCase() ||
                    (preset.label === 'Autre moyen' && customCategory === 'other');
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setCustomLabel(preset.label === 'Autre moyen' ? '' : preset.label);
                        setCustomCategory(preset.category);
                        setCustomBacking(preset.backingProvider);
                      }}
                      className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                        selected
                          ? 'bg-[#052E2B] text-[#D9F976] dark:bg-[#D9F976] dark:text-[#052E2B]'
                          : 'border border-[#DCE5E1] bg-white text-[#2D4540] hover:bg-[#EAF5DE] dark:border-[#21403C] dark:bg-[#0D1E1C] dark:text-[#CFE0DC]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[#2D4540] dark:text-[#CFE0DC]">
                  Nom affiché au client *
                </label>
                <input
                  type="text"
                  value={customLabel}
                  onChange={(e) => setCustomLabel(e.target.value)}
                  placeholder="Ex. MTN MoMo, Celtiis Cash, Ecobank…"
                  className={inputClass}
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[#2D4540] dark:text-[#CFE0DC]">
                  Numéro Mobile Money / RIB / Compte *
                </label>
                <input
                  type="text"
                  value={customAccount}
                  onChange={(e) => setCustomAccount(e.target.value)}
                  placeholder={activePresetPlaceholder}
                  className={`${inputClass} font-mono`}
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[#2D4540] dark:text-[#CFE0DC]">
                  Nom du titulaire du compte
                </label>
                <input
                  type="text"
                  value={customHolder}
                  onChange={(e) => setCustomHolder(e.target.value)}
                  placeholder={`Ex. ${pharmacy.name}`}
                  className={inputClass}
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[#2D4540] dark:text-[#CFE0DC]">
                  Catégorie
                </label>
                <select
                  value={customCategory}
                  onChange={(e) => {
                    const cat = e.target.value as 'mobile_money' | 'bank' | 'other';
                    setCustomCategory(cat);
                    if (cat === 'bank') setCustomBacking('card');
                    else if (customBacking === 'card') setCustomBacking('mtn_momo');
                  }}
                  className={inputClass}
                >
                  <option value="mobile_money">Mobile Money (dépôt / transfert)</option>
                  <option value="bank">Virement bancaire / RIB / IBAN</option>
                  <option value="other">Autre moyen de paiement</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold text-[#2D4540] dark:text-[#CFE0DC]">
                Instructions pour le client (optionnel)
              </label>
              <input
                type="text"
                value={customInstructions}
                onChange={(e) => setCustomInstructions(e.target.value)}
                placeholder="Ex. Indiquez la référence NK-XXXX dans le motif puis validez"
                className={inputClass}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={customEnabled}
                  onChange={(e) => setCustomEnabled(e.target.checked)}
                  className="accent-[#052E2B]"
                />
                Activer immédiatement pour les clients
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCreatorOpen(false);
                    setEditingCustomId(null);
                  }}
                  className="rounded-full border border-[#DCE5E1] bg-white px-4 py-2 text-xs font-semibold text-[#3B544F] dark:border-[#21403C] dark:bg-[#0D1E1C] dark:text-[#CFE0DC]"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveCustomMethod}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#D9F976] px-5 py-2 text-xs font-bold text-[#052E2B] transition hover:bg-[#CCF25A] disabled:opacity-60"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {saving ? 'Enregistrement…' : editingCustomId ? 'Mettre à jour' : 'Enregistrer ce moyen'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Saved Custom Methods List */}
        {customMethods.length === 0 ? (
          !creatorOpen && (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#C7D6D1] bg-[#F8FAF9] px-4 py-6 text-center dark:border-[#244540] dark:bg-[#091514]">
              <Smartphone className="mb-2 h-6 w-6 text-[#5E7470]" />
              <p className="text-xs font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                Aucun compte personnalisé ajouté pour le moment
              </p>
              <p className="mt-1 max-w-md text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
                Cliquez sur <strong>« Ajouter un moyen de paiement »</strong> pour ajouter MTN MoMo, Moov Money, Celtiis Cash, Wave, Orange Money, Mixx ou un compte bancaire.
              </p>
              <button
                type="button"
                onClick={() => openNewMethodForm()}
                className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#052E2B] px-4 py-2 text-xs font-bold text-[#D9F976] dark:bg-[#D9F976] dark:text-[#052E2B]"
              >
                <Plus className="h-3.5 w-3.5" />
                Ajouter mon premier moyen de paiement
              </button>
            </div>
          )
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {customMethods.map((item) => {
              const Icon = item.category === 'bank' ? Building2 : Smartphone;
              const confirmingDelete = confirmDeleteCustomId === item.id;
              return (
                <div
                  key={item.id}
                  className={`space-y-2 rounded-2xl border p-3.5 transition ${
                    item.enabled
                      ? 'border-emerald-300 bg-emerald-50/40 dark:border-emerald-800/70 dark:bg-emerald-950/20'
                      : 'border-[#E3EAE6] bg-[#F8FAF9] opacity-80 dark:border-[#1E3B37] dark:bg-[#091514]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#052E2B] text-[#D9F976]">
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                          {item.label}
                        </p>
                        <p className="truncate font-mono text-[11px] font-semibold text-[#052E2B] dark:text-[#D9F976]">
                          {item.accountValue}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleToggleCustomMethod(item.id)}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold transition ${
                        item.enabled
                          ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                          : 'bg-slate-200 text-slate-700 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      <Power className="h-3 w-3" />
                      {item.enabled ? 'Actif' : 'Désactivé'}
                    </button>
                  </div>
                  <p className="text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
                    Titulaire : <strong className="text-[#0E2421] dark:text-[#ECF4F2]">{item.accountName}</strong>
                  </p>
                  {item.instructions && (
                    <p className="text-[11px] italic text-[#5E7470] dark:text-[#8FB0AA]">
                      {item.instructions}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-[#E3EAE6] pt-2 dark:border-[#1E3B37]">
                    {confirmingDelete ? (
                      <>
                        <span className="mr-auto text-[10.5px] font-bold text-rose-700 dark:text-rose-300">
                          Supprimer ce moyen ?
                        </span>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCustomId(null)}
                          className="rounded-full border border-[#DCE5E1] px-2.5 py-1 text-[10.5px] font-semibold dark:border-[#21403C]"
                        >
                          Annuler
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleDeleteCustomMethod(item.id)}
                          className="rounded-full bg-rose-600 px-3 py-1 text-[10.5px] font-bold text-white hover:bg-rose-700"
                        >
                          Confirmer
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditMethodForm(item)}
                          className="inline-flex items-center gap-1 rounded-full border border-[#DCE5E1] bg-white px-2.5 py-1 text-[10.5px] font-semibold text-[#2D4540] hover:bg-[#EAF5DE] dark:border-[#21403C] dark:bg-[#0D1E1C] dark:text-[#CFE0DC]"
                        >
                          <Edit3 className="h-3 w-3" />
                          Modifier
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCustomId(item.id)}
                          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-3 w-3" />
                          Supprimer
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Automatic API Gateways / Merchant Accounts */}
      <div className="space-y-3 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <div className="flex items-center gap-2">
          <CreditCard className="h-4.5 w-4.5 text-[#052E2B] dark:text-[#D9F976]" />
          <h4 className="text-sm font-bold">Mes comptes marchands &amp; passerelles</h4>
        </div>
        <p className="text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
          Si votre pharmacie dispose d’un compte marchand Kkiapay ou FedaPay, activez-le et renseignez vos identifiants publics ci-dessous.
        </p>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {supportsKkiapay && (
            <div className="space-y-2.5 rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-4 dark:border-[#1E3B37] dark:bg-[#091514]">
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold">
                  <input
                    type="checkbox"
                    checked={form.kkiapayEnabled}
                    onChange={(e) => setForm((p) => ({ ...p, kkiapayEnabled: e.target.checked }))}
                    className="accent-[#052E2B]"
                  />
                  Kkiapay
                </label>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    publicCfg?.kkiapay.enabled
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  }`}
                >
                  {publicCfg?.kkiapay.enabled
                    ? publicCfg.kkiapay.sandbox
                      ? 'API Sandbox prête'
                      : 'API Live prête'
                    : 'Clé serveur requise'}
                </span>
              </div>
              <input
                type="text"
                value={form.kkiapayMerchantId || ''}
                onChange={(e) => setForm((p) => ({ ...p, kkiapayMerchantId: e.target.value }))}
                placeholder="ID compte marchand Kkiapay (optionnel)"
                className={inputClass}
              />
              <input
                type="text"
                value={form.kkiapaySubaccountId || ''}
                onChange={(e) => setForm((p) => ({ ...p, kkiapaySubaccountId: e.target.value }))}
                placeholder="ID sous-compte direct Kkiapay (si autorisé)"
                className={inputClass}
              />
            </div>
          )}

          {supportsFedapay && (
            <div className="space-y-2.5 rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-4 dark:border-[#1E3B37] dark:bg-[#091514]">
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold">
                  <input
                    type="checkbox"
                    checked={form.fedapayEnabled}
                    onChange={(e) => setForm((p) => ({ ...p, fedapayEnabled: e.target.checked }))}
                    className="accent-[#052E2B]"
                  />
                  FedaPay
                </label>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    publicCfg?.fedapay.enabled
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  }`}
                >
                  {publicCfg?.fedapay.enabled
                    ? publicCfg.fedapay.sandbox
                      ? 'API Sandbox prête'
                      : 'API Live prête'
                    : 'Clé serveur requise'}
                </span>
              </div>
              <input
                type="text"
                value={form.fedapayMerchantId || ''}
                onChange={(e) => setForm((p) => ({ ...p, fedapayMerchantId: e.target.value }))}
                placeholder="ID compte marchand FedaPay (optionnel)"
                className={inputClass}
              />
              <input
                type="text"
                value={form.fedapaySubaccountId || ''}
                onChange={(e) => setForm((p) => ({ ...p, fedapaySubaccountId: e.target.value }))}
                placeholder="ID sous-compte direct FedaPay (si autorisé)"
                className={inputClass}
              />
            </div>
          )}

          {supportsCard && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-4 dark:border-[#1E3B37] dark:bg-[#091514]">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold">
                <input
                  type="checkbox"
                  checked={form.cardEnabled}
                  onChange={(e) => setForm((p) => ({ ...p, cardEnabled: e.target.checked }))}
                  className="accent-[#052E2B]"
                />
                Cartes bancaires (Visa / Mastercard)
              </label>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {publicCfg?.providers?.card?.enabled ? 'Passerelle prête' : 'Clé serveur requise'}
              </span>
            </div>
          )}

          {supportsCod && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-4 dark:border-[#1E3B37] dark:bg-[#091514]">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold">
                <input
                  type="checkbox"
                  checked={form.cashOnDeliveryEnabled}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, cashOnDeliveryEnabled: e.target.checked }))
                  }
                  className="accent-[#052E2B]"
                />
                <Truck className="h-3.5 w-3.5 text-emerald-700 dark:text-[#D9F976]" />
                Paiement à la livraison
              </label>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  form.cashOnDeliveryEnabled
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {form.cashOnDeliveryEnabled ? 'Actif' : 'Désactivé'}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Country Preset Mobile Money Numbers */}
      <div className="space-y-3 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Smartphone className="h-4.5 w-4.5 text-[#052E2B] dark:text-[#D9F976]" />
            <h4 className="text-sm font-bold">Numéros rapides ({country.name})</h4>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
            <input
              type="checkbox"
              checked={form.manualTransferAllowed}
              onChange={(e) =>
                setForm((p) => ({ ...p, manualTransferAllowed: e.target.checked }))
              }
              className="accent-[#052E2B]"
            />
            Autoriser le paiement manuel
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {visibleOperators.map((op) => {
            const meta = MOBILE_MONEY_META[op];
            const acc = safeManualNumbers[op] || {
              phone: '',
              accountName: pharmacy.name,
              instructions: '',
              enabled: false,
            };
            const isExtra = !country.providers.includes(op);
            return (
              <div
                key={op}
                className={`space-y-2 rounded-2xl border p-3.5 transition ${
                  acc.enabled
                    ? 'border-emerald-300 bg-emerald-50/35 dark:border-emerald-800/70 dark:bg-emerald-950/20'
                    : 'border-[#E3EAE6] bg-[#F8FAF9] opacity-85 dark:border-[#1E3B37] dark:bg-[#091514]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-2 text-xs font-bold">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: meta?.color || '#052E2B' }}
                    />
                    {meta?.name || op}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateManualNumber(op, { enabled: !acc.enabled })}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold transition ${
                        acc.enabled
                          ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                          : 'bg-slate-200 text-slate-700 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      <Power className="h-3 w-3" />
                      {acc.enabled ? 'Actif' : 'Désactivé'}
                    </button>
                    {(isExtra || Boolean(safeManualNumbers[op])) && (
                      <button
                        type="button"
                        onClick={() => handleRemoveOperator(op)}
                        title="Retirer ce numéro"
                        aria-label={`Retirer ${meta?.name || op}`}
                        className="flex h-6 w-6 items-center justify-center rounded-full text-rose-600 transition hover:bg-rose-100 dark:text-rose-400 dark:hover:bg-rose-950/50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="tel"
                  value={acc.phone}
                  onChange={(e) => updateManualNumber(op, { phone: e.target.value })}
                  placeholder={`${country.phonePrefix} XX XX XX XX`}
                  className={`${inputClass} font-mono`}
                />
                <input
                  type="text"
                  value={acc.accountName}
                  onChange={(e) => updateManualNumber(op, { accountName: e.target.value })}
                  placeholder="Nom affiché sur le compte Mobile Money"
                  className={inputClass}
                />
                <input
                  type="text"
                  value={acc.instructions || ''}
                  onChange={(e) => updateManualNumber(op, { instructions: e.target.value })}
                  placeholder="Note client (ex. Indiquez la réf. NK en motif)"
                  className={inputClass}
                />
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-full bg-[#D9F976] px-6 py-2.5 text-xs font-bold text-[#052E2B] transition hover:bg-[#CCF25A] disabled:opacity-60 sm:w-auto"
        >
          {saving ? 'Enregistrement…' : 'Enregistrer mes moyens de paiement'}
        </button>
      </div>
    </form>
  );
}
