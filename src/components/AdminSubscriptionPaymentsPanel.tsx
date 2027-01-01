import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  Plus,
  Power,
  Smartphone,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { formatDateTime } from '../lib/format';
import { formatPlanCurrency } from '../lib/plans';
import type { AdminPaymentMethod, SubscriptionPaymentRequest } from '../types';

interface AdminSubscriptionPaymentsPanelProps {
  methods: AdminPaymentMethod[];
  requests: SubscriptionPaymentRequest[];
  onSaveMethod: (
    method: Omit<AdminPaymentMethod, 'createdAtIso' | 'updatedAtIso'>,
    isNew: boolean
  ) => Promise<void>;
  onToggleMethodActive: (method: AdminPaymentMethod) => Promise<void>;
  onDeleteMethod: (methodId: string) => Promise<void>;
  onApproveRequest: (req: SubscriptionPaymentRequest, adminNote: string) => Promise<void>;
  onRejectRequest: (req: SubscriptionPaymentRequest, adminNote: string) => Promise<void>;
}

const PROVIDER_PRESETS: Array<{
  type: AdminPaymentMethod['providerType'];
  label: string;
}> = [
  { type: 'mtn_momo', label: 'MTN MoMo' },
  { type: 'moov_money', label: 'Moov Money' },
  { type: 'orange_money', label: 'Orange Money' },
  { type: 'wave', label: 'Wave' },
  { type: 'mpesa', label: 'M-Pesa' },
  { type: 'airtel_money', label: 'Airtel Money' },
  { type: 'other', label: 'Autre' },
];

export function AdminSubscriptionPaymentsPanel({
  methods,
  requests,
  onSaveMethod,
  onToggleMethodActive,
  onDeleteMethod,
  onApproveRequest,
  onRejectRequest,
}: AdminSubscriptionPaymentsPanelProps) {
  // Method CRUD state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [providerType, setProviderType] = useState<AdminPaymentMethod['providerType']>('mtn_momo');
  const [label, setLabel] = useState('MTN MoMo');
  const [phone, setPhone] = useState('');
  const [accountName, setAccountName] = useState('');
  const [instructions, setInstructions] = useState('');
  const [savingMethod, setSavingMethod] = useState(false);
  const [methodFeedback, setMethodFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Requests review state
  const [reqFilter, setReqFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [processingReqId, setProcessingReqId] = useState<string | null>(null);
  const [zoomedProof, setZoomedProof] = useState<SubscriptionPaymentRequest | null>(null);
  const [reqFeedback, setReqFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const pendingCount = useMemo(
    () => requests.filter((r) => r.status === 'pending').length,
    [requests]
  );

  const filteredRequests = useMemo(() => {
    if (reqFilter === 'all') return requests;
    return requests.filter((r) => r.status === reqFilter);
  }, [requests, reqFilter]);

  const sortedMethods = useMemo(
    () => [...methods].sort((a, b) => a.sortOrder - b.sortOrder),
    [methods]
  );

  const resetForm = () => {
    setEditingId(null);
    setProviderType('mtn_momo');
    setLabel('MTN MoMo');
    setPhone('');
    setAccountName('');
    setInstructions('');
  };

  const handleStartEdit = (m: AdminPaymentMethod) => {
    setEditingId(m.id);
    setProviderType(m.providerType);
    setLabel(m.label);
    setPhone(m.phone);
    setAccountName(m.accountName);
    setInstructions(m.instructions || '');
    setMethodFeedback(null);
  };

  const handleSubmitMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    setMethodFeedback(null);
    if (label.trim().length < 2) {
      setMethodFeedback({ type: 'err', text: 'Indiquez un nom de moyen de paiement valide.' });
      return;
    }
    if (phone.trim().length < 4) {
      setMethodFeedback({ type: 'err', text: 'Indiquez le numéro de réception Mobile Money.' });
      return;
    }
    if (accountName.trim().length < 2) {
      setMethodFeedback({ type: 'err', text: 'Indiquez le nom du titulaire du compte.' });
      return;
    }

    const isNew = !editingId;
    const id = editingId || `adm-pay-${Date.now().toString(36)}`;
    const existing = editingId ? methods.find((m) => m.id === editingId) : null;

    setSavingMethod(true);
    try {
      await onSaveMethod(
        {
          id,
          label: label.trim(),
          providerType,
          phone: phone.trim(),
          accountName: accountName.trim(),
          ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
          active: existing ? existing.active : true,
          sortOrder: existing ? existing.sortOrder : methods.length,
        },
        isNew
      );
      setMethodFeedback({
        type: 'ok',
        text: isNew
          ? `Moyen de paiement « ${label.trim()} » ajouté et visible par les abonnés.`
          : `Moyen de paiement « ${label.trim()} » mis à jour.`,
      });
      resetForm();
    } catch (err) {
      setMethodFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur lors de l’enregistrement.',
      });
    } finally {
      setSavingMethod(false);
    }
  };

  const handleApprove = async (req: SubscriptionPaymentRequest) => {
    setProcessingReqId(req.id);
    setReqFeedback(null);
    try {
      await onApproveRequest(
        req,
        (reviewNotes[req.id] || 'Paiement vérifié et abonnement activé.').trim()
      );
      setReqFeedback({
        type: 'ok',
        text: `Abonnement ${req.planName} activé pour ${req.pharmacyName}.`,
      });
    } catch (err) {
      setReqFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de valider cette demande.',
      });
    } finally {
      setProcessingReqId(null);
    }
  };

  const handleReject = async (req: SubscriptionPaymentRequest) => {
    setProcessingReqId(req.id);
    setReqFeedback(null);
    try {
      await onRejectRequest(
        req,
        (reviewNotes[req.id] || 'Capture non lisible ou paiement non reçu.').trim()
      );
      setReqFeedback({
        type: 'ok',
        text: `Demande ${req.reference} refusée et utilisateur notifié.`,
      });
    } catch (err) {
      setReqFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de refuser cette demande.',
      });
    } finally {
      setProcessingReqId(null);
    }
  };

  const inputClass =
    'w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2 text-xs text-[#0E2421] outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514] dark:text-[#ECF4F2]';

  return (
    <div className="space-y-5">
      {/* 1. Admin's own payment methods (Full CRUD: Add, Edit, Enable/Disable, Delete) */}
      <section className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="inline-flex items-center gap-2 text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              <Smartphone className="h-4.5 w-4.5 text-[#052E2B] dark:text-[#D9F976]" />
              Mes moyens de paiement (Abonnements)
            </h3>
            <p className="mt-0.5 text-xs text-[#5E7470] dark:text-[#8FB0AA]">
              Ajoutez vos propres numéros Mobile Money (MTN MoMo, Moov Money, Wave, etc.). Aucun prestataire FedaPay/Kkiapay n’est imposé pour les abonnements. Les pharmaciens conservent leurs propres comptes marchands pour les commandes clients.
            </p>
          </div>
          <span className="rounded-full bg-[#F1F8E5] px-3 py-1 text-[11px] font-bold text-[#052E2B] dark:bg-[#17332C] dark:text-[#D9F976]">
            {methods.filter((m) => m.active).length} actif(s) / {methods.length}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Add / Edit form */}
          <form
            onSubmit={handleSubmitMethod}
            className="space-y-3 rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-4 lg:col-span-5 dark:border-[#1E3B37] dark:bg-[#091514]"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                {editingId ? 'Modifier le moyen de paiement' : 'Ajouter un moyen de paiement'}
              </p>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-[11px] font-semibold text-[#5E7470] hover:underline"
                >
                  Annuler
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {PROVIDER_PRESETS.map((preset) => (
                <button
                  key={preset.type}
                  type="button"
                  onClick={() => {
                    setProviderType(preset.type);
                    if (!editingId || PROVIDER_PRESETS.some((p) => p.label === label)) {
                      setLabel(preset.label);
                    }
                  }}
                  className={`rounded-full border px-2.5 py-1 text-[10.5px] font-semibold transition ${
                    providerType === preset.type
                      ? 'border-[#052E2B] bg-[#052E2B] text-[#D9F976]'
                      : 'border-[#DCE5E1] bg-white text-[#4C6460] hover:border-[#052E2B] dark:border-[#21403C] dark:bg-[#0D1E1C] dark:text-[#B8CFCA]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold">Nom affiché *</label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Ex. MTN MoMo Bénin"
                className={inputClass}
                required
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold">Numéro de réception *</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Ex. +229 01 97 00 00 00"
                className={`${inputClass} font-mono`}
                required
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold">Nom du titulaire *</label>
              <input
                type="text"
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                placeholder="Nom affiché lors du transfert"
                className={inputClass}
                required
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold">Instructions (optionnel)</label>
              <textarea
                rows={2}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="Ex. Envoyez le montant exact puis joignez la capture SMS/reçu."
                className={inputClass}
              />
            </div>

            {methodFeedback && (
              <p
                className={`rounded-xl px-3 py-2 text-[11px] font-semibold ${
                  methodFeedback.type === 'ok'
                    ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
                    : 'bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200'
                }`}
              >
                {methodFeedback.text}
              </p>
            )}

            <button
              type="submit"
              disabled={savingMethod}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#D9F976] py-2.5 text-xs font-bold text-[#052E2B] transition hover:bg-[#CCF25A] disabled:opacity-60"
            >
              <Plus className="h-3.5 w-3.5" />
              {savingMethod
                ? 'Enregistrement…'
                : editingId
                ? 'Enregistrer les modifications'
                : 'Ajouter ce moyen de paiement'}
            </button>
          </form>

          {/* Existing methods list */}
          <div className="space-y-2.5 lg:col-span-7">
            {sortedMethods.length === 0 ? (
              <div className="flex h-full min-h-[180px] flex-col items-center justify-center rounded-2xl border border-dashed border-[#DCE5E1] px-4 py-8 text-center dark:border-[#21403C]">
                <Smartphone className="h-8 w-8 text-[#9BB2AC]" />
                <p className="mt-2 text-sm font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                  Aucun numéro configuré pour le moment
                </p>
                <p className="mt-1 max-w-xs text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                  Ajoutez votre numéro MTN MoMo, Moov Money ou autre à gauche pour que les abonnés puissent vous payer directement.
                </p>
              </div>
            ) : (
              sortedMethods.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col gap-3 rounded-2xl border p-3.5 transition sm:flex-row sm:items-center sm:justify-between ${
                    m.active
                      ? 'border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/60 dark:bg-emerald-950/25'
                      : 'border-[#E3EAE6] bg-[#F4F6F5] opacity-75 dark:border-[#1E3B37] dark:bg-[#0A1715]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                        {m.label}
                      </p>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          m.active
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                            : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {m.active ? 'Actif (visible)' : 'Désactivé (masqué)'}
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-sm font-bold text-[#052E2B] dark:text-[#D9F976]">
                      {m.phone}
                    </p>
                    <p className="text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
                      Titulaire : {m.accountName}
                      {m.instructions ? ` · ${m.instructions}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={togglingId === m.id}
                      onClick={async () => {
                        setTogglingId(m.id);
                        try {
                          await onToggleMethodActive(m);
                        } finally {
                          setTogglingId(null);
                        }
                      }}
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold transition ${
                        m.active
                          ? 'bg-amber-100 text-amber-900 hover:bg-amber-200 dark:bg-amber-950/70 dark:text-amber-200'
                          : 'bg-emerald-600 text-white hover:bg-emerald-700'
                      }`}
                    >
                      <Power className="h-3 w-3" />
                      {m.active ? 'Désactiver' : 'Activer'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartEdit(m)}
                      className="inline-flex items-center gap-1 rounded-full border border-[#DCE5E1] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#0E2421] hover:bg-[#F2F6F4] dark:border-[#21403C] dark:bg-[#0D1E1C] dark:text-[#ECF4F2]"
                    >
                      <Edit3 className="h-3 w-3" />
                      Modifier
                    </button>
                    {confirmDeleteId === m.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteMethod(m.id);
                            if (editingId === m.id) resetForm();
                            setConfirmDeleteId(null);
                          }}
                          className="rounded-full bg-rose-600 px-2.5 py-1.5 text-[10.5px] font-bold text-white"
                        >
                          Confirmer
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-full bg-slate-200 px-2 py-1.5 text-[10.5px] font-semibold text-slate-800"
                        >
                          Non
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(m.id)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/60 dark:text-rose-300"
                        aria-label={`Supprimer ${m.label}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* 2. Incoming Subscription Payment Proof Requests (Real-time) */}
      <section className="min-w-0 rounded-[24px] border border-[#E3EAE6] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="inline-flex items-center gap-2 text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              <CheckCircle2 className="h-4.5 w-4.5 text-[#052E2B] dark:text-[#D9F976]" />
              Captures de paiement d’abonnement (temps réel)
              {pendingCount > 0 && (
                <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white">
                  {pendingCount}
                </span>
              )}
            </h3>
            <p className="mt-0.5 text-xs text-[#5E7470] dark:text-[#8FB0AA]">
              Vérifiez les captures envoyées par les abonnés puis validez pour activer immédiatement leur formule.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {(
              [
                ['pending', `En attente (${pendingCount})`],
                ['approved', 'Validées'],
                ['rejected', 'Refusées'],
                ['all', `Toutes (${requests.length})`],
              ] as const
            ).map(([key, text]) => (
              <button
                key={key}
                type="button"
                onClick={() => setReqFilter(key)}
                className={`rounded-full px-3 py-1.5 font-semibold transition ${
                  reqFilter === key
                    ? 'bg-[#052E2B] text-[#D9F976]'
                    : 'bg-[#F2F6F4] text-[#4C6460] hover:text-[#052E2B] dark:bg-[#132926] dark:text-[#9BB9B3]'
                }`}
              >
                {text}
              </button>
            ))}
          </div>
        </div>

        {reqFeedback && (
          <p
            className={`mb-3 rounded-xl px-3.5 py-2.5 text-xs font-semibold ${
              reqFeedback.type === 'ok'
                ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
                : 'bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200'
            }`}
          >
            {reqFeedback.text}
          </p>
        )}

        {filteredRequests.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#DCE5E1] py-8 text-center text-xs text-[#5E7470] dark:border-[#21403C]">
            Aucune demande dans cette catégorie pour le moment.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredRequests.map((req) => (
              <article
                key={req.id}
                className="flex flex-col gap-3 rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-3.5 sm:flex-row sm:items-start sm:p-4 dark:border-[#1E3B37] dark:bg-[#091514]"
              >
                {/* Screenshot thumbnail */}
                <button
                  type="button"
                  onClick={() => setZoomedProof(req)}
                  className="group relative h-28 w-full shrink-0 overflow-hidden rounded-xl border border-[#DCE5E1] bg-white sm:h-24 sm:w-24 dark:border-[#21403C]"
                  title="Agrandir la capture"
                >
                  <img
                    src={req.proofDataUrl}
                    alt={`Preuve ${req.reference}`}
                    className="h-full w-full object-cover"
                  />
                  <span className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition group-hover:opacity-100">
                    <Eye className="h-5 w-5 text-white" />
                  </span>
                </button>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] text-[#5E7470]">
                        {req.reference} · {formatDateTime(req.createdAtIso)}
                      </p>
                      <h4 className="truncate text-sm font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                        {req.pharmacyName} — {req.planName} ({req.billingCycle === 'annual' ? 'Annuel' : 'Mensuel'})
                      </h4>
                      <p className="text-xs text-[#4C6460] dark:text-[#9BB9B3]">
                        {req.requesterName} {req.requesterEmail ? `(${req.requesterEmail})` : ''} · Tél. expéditeur :{' '}
                        <span className="font-mono font-semibold">{req.senderPhone}</span>
                      </p>
                      <p className="text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
                        Envoyé vers : <strong>{req.paymentMethodLabel}</strong> ({req.paymentMethodPhone})
                        {req.transferRef ? ` · Réf: ${req.transferRef}` : ''}
                      </p>
                      {req.note && (
                        <p className="text-[11px] italic text-[#5E7470]">« {req.note} »</p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="font-mono text-sm font-black text-[#052E2B] dark:text-[#D9F976]">
                        {formatPlanCurrency(req.amountXof, req.currency)}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${
                          req.status === 'approved'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : req.status === 'rejected'
                            ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        {req.status === 'approved' && <CheckCircle2 className="h-3 w-3" />}
                        {req.status === 'rejected' && <XCircle className="h-3 w-3" />}
                        {req.status === 'pending' && <Clock className="h-3 w-3" />}
                        {req.status === 'approved'
                          ? 'Validée'
                          : req.status === 'rejected'
                          ? 'Refusée'
                          : 'En attente'}
                      </span>
                    </div>
                  </div>

                  {req.status === 'pending' ? (
                    <div className="flex flex-col gap-2 border-t border-[#E3EAE6] pt-2.5 sm:flex-row dark:border-[#1E3B37]">
                      <input
                        type="text"
                        value={reviewNotes[req.id] ?? ''}
                        onChange={(e) =>
                          setReviewNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        placeholder="Note admin (optionnel : motif de refus ou confirmation)…"
                        className="min-w-0 flex-1 rounded-xl border border-[#DCE5E1] bg-white px-3 py-1.5 text-xs outline-none dark:border-[#21403C] dark:bg-[#0D1E1C]"
                      />
                      <div className="flex shrink-0 gap-2">
                        <button
                          type="button"
                          disabled={processingReqId === req.id}
                          onClick={() => handleApprove(req)}
                          className="inline-flex items-center gap-1 rounded-full bg-[#052E2B] px-3.5 py-1.5 text-xs font-bold text-[#D9F976] transition hover:bg-[#0B3F3B] disabled:opacity-60"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Valider &amp; activer
                        </button>
                        <button
                          type="button"
                          disabled={processingReqId === req.id}
                          onClick={() => handleReject(req)}
                          className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-rose-700 disabled:opacity-60"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Refuser
                        </button>
                      </div>
                    </div>
                  ) : (
                    req.adminNote && (
                      <p className="rounded-xl bg-white px-3 py-1.5 text-[11px] text-[#4C6460] dark:bg-[#0D1E1C] dark:text-[#9BB9B3]">
                        <strong>Note admin :</strong> {req.adminNote}
                      </p>
                    )
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Zoom modal for screenshot proof */}
      {zoomedProof && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomedProof(null)}
        >
          <div className="fixed inset-0 bg-black/75 backdrop-blur-xs" />
          <div
            className="relative z-10 flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white p-4 shadow-2xl dark:bg-[#0D1E1C]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                  Capture · {zoomedProof.pharmacyName} ({zoomedProof.reference})
                </p>
                <p className="text-xs text-[#5E7470]">
                  {formatPlanCurrency(zoomedProof.amountXof, zoomedProof.currency)} · {zoomedProof.paymentMethodLabel} ({zoomedProof.paymentMethodPhone})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setZoomedProof(null)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F2F6F4] text-[#4C6460] dark:bg-[#17312E]"
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto rounded-2xl bg-[#F8FAF9] p-2 dark:bg-[#091514]">
              <img
                src={zoomedProof.proofDataUrl}
                alt={`Capture paiement ${zoomedProof.reference}`}
                className="mx-auto max-h-[70dvh] rounded-xl object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
