import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Download,
  Eye,
  Loader2,
  Smartphone,
  Sparkles,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { formatDateTime } from '../lib/format';
import {
  computeAnnualSavingsPercent,
  formatPlanCurrency,
  formatQuota,
  getSubscriptionHealth,
  resolveVisiblePlans,
} from '../lib/plans';
import { compressImageToDataUrl } from '../lib/storage';
import {
  hasFullGeminiSubscription,
  hasProAiSubscription,
  type BillingCycle,
} from '../shared/apiContracts';
import type {
  AdminPaymentMethod,
  Pharmacy,
  SubscriptionPaymentRequest,
  SubscriptionPlan,
} from '../types';

interface SubscriptionCheckoutPanelProps {
  pharmacy: Pharmacy;
  subscriptionPlans: SubscriptionPlan[];
  adminPaymentMethods?: AdminPaymentMethod[];
  subscriptionRequests?: SubscriptionPaymentRequest[];
  onSubmitProof?: (payload: {
    plan: SubscriptionPlan;
    billingCycle: BillingCycle;
    periodDays: number;
    amountXof: number;
    paymentMethod: AdminPaymentMethod;
    senderPhone: string;
    transferRef: string;
    note: string;
    proofDataUrl: string;
    proofFileName: string;
  }) => Promise<void>;
  onSubscriptionActivated?: (updates: {
    planId: string;
    cycle: BillingCycle;
    endsAt: string;
    txId: string;
    paidAt: string;
    receiptNumber?: string;
  }) => Promise<void>;
}

function downloadProofReceipt(req: SubscriptionPaymentRequest): void {
  const lines = [
    'REÇU OFFICIEL D’ABONNEMENT — NOKAPHARMA',
    '========================================',
    `Référence : ${req.reference}`,
    `Officine / Compte : ${req.pharmacyName}`,
    `Formule : ${req.planName}`,
    `Cycle : ${req.billingCycle === 'annual' ? 'Annuel (365 jours)' : 'Mensuel (30 jours)'}`,
    `Moyen : ${req.paymentMethodLabel} (${req.paymentMethodPhone})`,
    `Montant : ${formatPlanCurrency(req.amountXof, req.currency)}`,
    `Validé le : ${formatDateTime(req.updatedAtIso)}`,
    ...(req.approvedEndsAt ? [`Valable jusqu’au : ${req.approvedEndsAt.slice(0, 10)}`] : []),
    '========================================',
    'Conservez ce justificatif pour votre comptabilité.',
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `recu-abonnement-${req.reference}.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

export function SubscriptionCheckoutPanel({
  pharmacy,
  subscriptionPlans,
  adminPaymentMethods = [],
  subscriptionRequests = [],
  onSubmitProof,
}: SubscriptionCheckoutPanelProps) {
  const plans = useMemo(() => resolveVisiblePlans(subscriptionPlans), [subscriptionPlans]);
  const activeMethods = useMemo(
    () =>
      [...adminPaymentMethods]
        .filter((m) => m.active)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [adminPaymentMethods]
  );

  const [cycle, setCycle] = useState<BillingCycle>('monthly');
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan | null>(null);
  const [selectedMethodId, setSelectedMethodId] = useState<string>('');
  const [senderPhone, setSenderPhone] = useState(pharmacy.phoneBusiness || '');
  const [transferRef, setTransferRef] = useState('');
  const [note, setNote] = useState('');
  const [proofDataUrl, setProofDataUrl] = useState<string | null>(null);
  const [proofFileName, setProofFileName] = useState('');
  const [preparingProof, setPreparingProof] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [zoomedReq, setZoomedReq] = useState<SubscriptionPaymentRequest | null>(null);

  const health = useMemo(() => getSubscriptionHealth(pharmacy), [pharmacy]);
  const effectiveMethod =
    activeMethods.find((m) => m.id === selectedMethodId) || activeMethods[0] || null;

  const openCheckout = (plan: SubscriptionPlan) => {
    setSelectedPlan(plan);
    setSelectedMethodId(activeMethods[0]?.id || '');
    setSenderPhone(pharmacy.phoneBusiness || '');
    setTransferRef('');
    setNote('');
    setProofDataUrl(null);
    setProofFileName('');
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const handleCopyPhone = (id: string, phone: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(phone).catch(() => {});
    }
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1800);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Veuillez choisir une image (capture d’écran JPG, PNG ou WebP).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg('Image trop volumineuse (max 10 Mo).');
      return;
    }
    setPreparingProof(true);
    try {
      const compressed = await compressImageToDataUrl(file);
      setProofDataUrl(compressed.dataUrl);
      setProofFileName(file.name);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de lire cette capture d’écran.');
    } finally {
      setPreparingProof(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlan || !onSubmitProof) return;
    setErrorMsg(null);
    if (!effectiveMethod) {
      setErrorMsg('Aucun numéro de paiement n’est actuellement activé par l’administrateur.');
      return;
    }
    if (senderPhone.trim().length < 4) {
      setErrorMsg('Indiquez le numéro Mobile Money depuis lequel vous avez effectué le transfert.');
      return;
    }
    if (!proofDataUrl || !proofFileName) {
      setErrorMsg('Joignez obligatoirement la capture d’écran de votre transaction.');
      return;
    }

    const amountXof = cycle === 'annual' ? selectedPlan.annualPriceXof : selectedPlan.monthlyPriceXof;
    const periodDays = cycle === 'annual' ? 365 : 30;

    setSubmitting(true);
    try {
      await onSubmitProof({
        plan: selectedPlan,
        billingCycle: cycle,
        periodDays,
        amountXof,
        paymentMethod: effectiveMethod,
        senderPhone: senderPhone.trim(),
        transferRef: transferRef.trim(),
        note: note.trim(),
        proofDataUrl,
        proofFileName,
      });
      setSuccessMsg(
        `Capture envoyée pour la formule ${selectedPlan.name} ! L’administrateur va vérifier votre paiement et activer votre abonnement en temps réel.`
      );
      setSelectedPlan(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Impossible d’envoyer votre preuve de paiement. Vérifiez votre connexion.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Subscription health & current status */}
      <div
        className={`flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
          health.urgency === 'expired'
            ? 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200'
            : health.urgency === 'critical'
            ? 'border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200'
            : health.urgency === 'warning'
            ? 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200'
            : 'border-[#DCE5E1] bg-white text-[#0E2421] dark:border-[#1E3B37] dark:bg-[#0D1E1C] dark:text-[#ECF4F2]'
        }`}
      >
        <div className="flex items-start gap-2.5">
          {health.urgency !== 'none' ? (
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          ) : (
            <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-[#052E2B] dark:text-[#D9F976]" />
          )}
          <div>
            <p className="text-sm font-bold">
              Formule actuelle : <span className="capitalize">{pharmacy.plan || 'Essentiel'}</span> · {health.label}
            </p>
            <p className="mt-0.5 text-xs opacity-80">
              Paiement direct Mobile Money vers les numéros officiels NokaPharma. Envoyez la capture de votre transaction pour activation rapide.
            </p>
          </div>
        </div>

        <div className="inline-flex shrink-0 rounded-full border border-[#DCE5E1] bg-[#F8FAF9] p-0.5 text-xs font-bold dark:border-[#21403C] dark:bg-[#091514]">
          <button
            type="button"
            onClick={() => setCycle('monthly')}
            className={`rounded-full px-3.5 py-1.5 transition ${
              cycle === 'monthly'
                ? 'bg-[#052E2B] text-[#D9F976]'
                : 'text-[#5E7470] hover:text-[#052E2B] dark:text-[#8FB0AA]'
            }`}
          >
            Mensuel
          </button>
          <button
            type="button"
            onClick={() => setCycle('annual')}
            className={`rounded-full px-3.5 py-1.5 transition ${
              cycle === 'annual'
                ? 'bg-[#052E2B] text-[#D9F976]'
                : 'text-[#5E7470] hover:text-[#052E2B] dark:text-[#8FB0AA]'
            }`}
          >
            Annuel
          </button>
        </div>
      </div>

      {/* Live Admin Payment Numbers Preview */}
      <section className="rounded-2xl border border-[#CBE0DA] bg-[#EAF5F2] p-4 dark:border-[#1E4742] dark:bg-[#0F2724]">
        <p className="inline-flex items-center gap-2 text-xs font-bold text-[#052E2B] dark:text-[#D9F976]">
          <Smartphone className="h-4 w-4" />
          Numéros officiels pour régler votre abonnement
        </p>
        {activeMethods.length === 0 ? (
          <p className="mt-1.5 text-xs text-[#314A46] dark:text-[#B8CFCA]">
            Aucun numéro de paiement d’abonnement n’est encore activé par l’administrateur. Revenez bientôt ou contactez le support NokaPharma.
          </p>
        ) : (
          <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {activeMethods.map((m) => (
              <div
                key={m.id}
                className="flex items-start justify-between gap-2 rounded-xl border border-white/70 bg-white p-3 shadow-xs dark:border-[#21403C] dark:bg-[#0D1E1C]"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                    {m.label}
                  </p>
                  <p className="mt-0.5 font-mono text-sm font-black text-[#052E2B] dark:text-[#D9F976]">
                    {m.phone}
                  </p>
                  <p className="truncate text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
                    {m.accountName}
                  </p>
                  {m.instructions && (
                    <p className="mt-1 text-[10.5px] text-[#5E7470]">{m.instructions}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyPhone(m.id, m.phone)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#EAF5F2] px-2.5 py-1 text-[10.5px] font-bold text-[#052E2B] transition hover:bg-[#D9F976] dark:bg-[#17332C] dark:text-[#D9F976]"
                >
                  {copiedId === m.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedId === m.id ? 'Copié' : 'Copier'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {successMsg && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-semibold text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{successMsg}</p>
        </div>
      )}

      {/* Plans Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {plans.map((plan) => {
          const price = cycle === 'annual' ? plan.annualPriceXof : plan.monthlyPriceXof;
          const savings = computeAnnualSavingsPercent(plan.monthlyPriceXof, plan.annualPriceXof);
          const isCurrent = (pharmacy.plan || '').toLowerCase() === plan.id.toLowerCase();
          const hasFull = hasFullGeminiSubscription(plan.id);
          const hasPro = hasProAiSubscription(plan.id);
          const isMaxHighlight = plan.id.toLowerCase() === 'gemini-max';

          return (
            <div
              key={plan.id}
              className={`flex flex-col rounded-2xl border p-4 transition ${
                isMaxHighlight
                  ? 'border-[#052E2B] bg-[#052E2B] text-white shadow-md dark:border-[#D9F976]'
                  : plan.highlighted
                  ? 'border-[#052E2B]/40 bg-[#F7FBEA] dark:border-[#D9F976]/40 dark:bg-[#112622]'
                  : 'border-[#E3EAE6] bg-white dark:border-[#1E3B37] dark:bg-[#0D1E1C]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className={`text-sm font-extrabold ${isMaxHighlight ? 'text-white' : 'text-[#0E2421] dark:text-[#ECF4F2]'}`}>
                  {plan.name}
                </h3>
                {(plan.badgeLabel || isCurrent) && (
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      isCurrent
                        ? 'bg-emerald-600 text-white'
                        : isMaxHighlight
                        ? 'bg-[#D9F976] text-[#052E2B]'
                        : 'bg-[#052E2B] text-[#D9F976]'
                    }`}
                  >
                    {isCurrent ? 'Actuelle' : plan.badgeLabel}
                  </span>
                )}
              </div>

              <p className={`mt-1.5 text-[11px] leading-relaxed ${isMaxHighlight ? 'text-white/75' : 'text-[#5E7470] dark:text-[#8FB0AA]'}`}>
                {plan.description}
              </p>

              <div className="mt-3">
                <p className={`font-mono text-xl font-black ${isMaxHighlight ? 'text-[#D9F976]' : 'text-[#052E2B] dark:text-[#D9F976]'}`}>
                  {formatPlanCurrency(price, plan.currency)}
                </p>
                <p className={`text-[10.5px] ${isMaxHighlight ? 'text-white/65' : 'text-[#5E7470]'}`}>
                  {cycle === 'annual' ? 'par an' : 'par mois'}
                  {cycle === 'annual' && savings > 0 ? ` · -${savings}% d’économie` : ''}
                </p>
              </div>

              {(hasFull || hasPro) && (
                <div
                  className={`mt-2.5 inline-flex w-fit items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    hasFull
                      ? isMaxHighlight
                        ? 'bg-white/15 text-[#D9F976]'
                        : 'bg-[#052E2B] text-[#D9F976]'
                      : 'bg-[#EAF5DE] text-[#052E2B] dark:bg-[#16332D] dark:text-[#D9F976]'
                  }`}
                >
                  {hasFull ? <Crown className="h-3 w-3" /> : <Sparkles className="h-3 w-3" />}
                  {hasFull ? 'Gemini plein potentiel' : 'Gemini Pro inclus'}
                </div>
              )}

              <div className={`mt-3 border-t pt-2.5 text-[10.5px] font-medium ${isMaxHighlight ? 'border-white/15 text-white/80' : 'border-[#E3EAE6] text-[#4C6460] dark:border-[#1E3B37] dark:text-[#9DBAB4]'}`}>
                <p>{formatQuota(plan.maxMedications, 'produits')} · {formatQuota(plan.maxEmployees, 'comptes')}</p>
                <p>{plan.maxBranches > 1 ? `${plan.maxBranches} officines` : '1 officine'} · Commission NokaPharma : 0 %</p>
              </div>

              <ul className="mt-3 flex-1 space-y-1.5 text-[11px]">
                {plan.features.map((feat) => (
                  <li key={feat} className="flex items-start gap-1.5">
                    <CheckCircle2 className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${isMaxHighlight ? 'text-[#D9F976]' : 'text-emerald-600 dark:text-[#D9F976]'}`} />
                    <span className={isMaxHighlight ? 'text-white/90' : 'text-[#28423E] dark:text-[#D5E6E2]'}>{feat}</span>
                  </li>
                ))}
              </ul>

              <button
                type="button"
                onClick={() => openCheckout(plan)}
                className={`mt-4 w-full rounded-full py-2.5 text-xs font-bold transition active:scale-[0.98] ${
                  isMaxHighlight
                    ? 'bg-[#D9F976] text-[#052E2B] hover:bg-[#CCF25A]'
                    : 'bg-[#052E2B] text-white hover:bg-[#0B4640] dark:bg-[#D9F976] dark:text-[#052E2B]'
                }`}
              >
                {isCurrent ? 'Renouveler / Envoyer preuve' : 'Choisir & envoyer la capture'}
              </button>
            </div>
          );
        })}
      </div>

      {/* Billing & Proof Requests History */}
      <section className="rounded-2xl border border-[#E3EAE6] bg-white p-4 sm:p-5 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <h3 className="mb-3 text-sm font-bold text-[#0E2421] dark:text-[#ECF4F2]">
          Mes demandes &amp; preuves de paiement ({subscriptionRequests.length})
        </h3>
        {subscriptionRequests.length === 0 ? (
          <p className="py-5 text-center text-xs text-[#5E7470]">
            Aucune preuve de paiement d’abonnement envoyée pour le moment.
          </p>
        ) : (
          <div className="space-y-2.5">
            {subscriptionRequests.map((req) => (
              <div
                key={req.id}
                className="flex flex-col gap-3 rounded-2xl border border-[#EEF3F1] bg-[#F8FAF9] p-3 text-xs sm:flex-row sm:items-center sm:justify-between dark:border-[#1A312E] dark:bg-[#091514]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setZoomedReq(req)}
                    className="group relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-[#DCE5E1] bg-white dark:border-[#21403C]"
                  >
                    <img src={req.proofDataUrl} alt={req.reference} className="h-full w-full object-cover" />
                    <span className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition group-hover:opacity-100">
                      <Eye className="h-4 w-4 text-white" />
                    </span>
                  </button>
                  <div className="min-w-0">
                    <p className="truncate font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                      {req.planName} ({req.billingCycle === 'annual' ? 'Annuel' : 'Mensuel'}) ·{' '}
                      <span className="font-mono">{formatPlanCurrency(req.amountXof, req.currency)}</span>
                    </p>
                    <p className="truncate text-[11px] text-[#5E7470]">
                      {req.reference} · {req.paymentMethodLabel} · {formatDateTime(req.createdAtIso)}
                    </p>
                    {req.adminNote && (
                      <p className="mt-0.5 text-[11px] font-medium text-[#314A46] dark:text-[#B8CFCA]">
                        Admin : {req.adminNote}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-bold ${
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
                      ? 'Validé'
                      : req.status === 'rejected'
                      ? 'Refusé'
                      : 'En attente'}
                  </span>
                  {req.status === 'approved' && (
                    <button
                      type="button"
                      onClick={() => downloadProofReceipt(req)}
                      className="inline-flex items-center gap-1 rounded-full border border-[#DCE5E1] bg-white px-2.5 py-1 text-[10.5px] font-semibold text-[#052E2B] dark:border-[#21403C] dark:bg-[#0D1E1C] dark:text-[#D9F976]"
                    >
                      <Download className="h-3 w-3" />
                      Reçu
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Direct Transfer + Screenshot Proof Modal */}
      {selectedPlan && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true">
          <div className="fixed inset-0 bg-black/55 backdrop-blur-xs" onClick={() => !submitting && setSelectedPlan(null)} />
          <form
            onSubmit={handleSubmit}
            className="relative z-10 flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] border border-[#DCE5E1] bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl sm:rounded-3xl sm:pb-0 dark:border-[#1E3B37] dark:bg-[#0D1E1C]"
          >
            <div className="flex items-center justify-between border-b border-[#E3EAE6] px-5 py-4 dark:border-[#1E3B37]">
              <div>
                <h3 className="text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                  Souscrire à {selectedPlan.name}
                </h3>
                <p className="text-xs text-[#5E7470]">
                  {formatPlanCurrency(
                    cycle === 'annual' ? selectedPlan.annualPriceXof : selectedPlan.monthlyPriceXof,
                    selectedPlan.currency
                  )}{' '}
                  · {cycle === 'annual' ? 'Annuel (365 jours)' : 'Mensuel (30 jours)'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !submitting && setSelectedPlan(null)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F2F6F4] text-[#4C6460] dark:bg-[#17312E]"
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-5">
              {activeMethods.length === 0 ? (
                <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs font-semibold text-amber-900">
                  L’administrateur n’a pas encore activé de numéro de paiement d’abonnement. Veuillez réessayer plus tard.
                </div>
              ) : (
                <>
                  <div>
                    <p className="mb-2 text-xs font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                      1. Choisissez le numéro où envoyer le paiement
                    </p>
                    <div className="space-y-2">
                      {activeMethods.map((m) => {
                        const chosen = effectiveMethod?.id === m.id;
                        return (
                          <div
                            key={m.id}
                            onClick={() => setSelectedMethodId(m.id)}
                            className={`flex cursor-pointer items-center justify-between gap-2 rounded-2xl border p-3 transition ${
                              chosen
                                ? 'border-[#052E2B] bg-[#F1F8E5] dark:border-[#D9F976] dark:bg-[#17332C]'
                                : 'border-[#DCE5E1] bg-[#F8FAF9] dark:border-[#21403C] dark:bg-[#091514]'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                                {m.label}
                              </p>
                              <p className="font-mono text-sm font-black text-[#052E2B] dark:text-[#D9F976]">
                                {m.phone}
                              </p>
                              <p className="text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
                                Titulaire : {m.accountName}
                                {m.instructions ? ` · ${m.instructions}` : ''}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                handleCopyPhone(m.id, m.phone);
                              }}
                              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[10.5px] font-bold text-[#052E2B] shadow-xs dark:bg-[#0D1E1C] dark:text-[#D9F976]"
                            >
                              {copiedId === m.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                              {copiedId === m.id ? 'Copié' : 'Copier'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                      2. Votre numéro expéditeur *
                    </label>
                    <input
                      type="tel"
                      value={senderPhone}
                      onChange={(e) => setSenderPhone(e.target.value)}
                      placeholder="Ex. +229 01 97 00 00 00"
                      className="w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2.5 font-mono text-sm outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514]"
                      required
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                      3. Capture d’écran du paiement *
                    </label>
                    <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#CFE0D9] bg-[#F6F9F7] px-4 py-5 text-center transition hover:border-[#052E2B] dark:border-[#254944] dark:bg-[#091514]">
                      <Upload className="h-6 w-6 text-[#052E2B] dark:text-[#D9F976]" />
                      <span className="mt-1.5 text-xs font-semibold text-[#0E2421] dark:text-[#ECF4F2]">
                        {proofFileName || 'Cliquez pour importer la capture d’écran'}
                      </span>
                      <span className="mt-0.5 text-[10.5px] text-[#6B827D]">
                        JPG, PNG ou WebP (compression automatique)
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleFileChange}
                        className="sr-only"
                      />
                    </label>
                    {preparingProof && (
                      <p className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#052E2B] dark:text-[#D9F976]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Compression de la capture…
                      </p>
                    )}
                    {proofDataUrl && (
                      <img
                        src={proofDataUrl}
                        alt="Aperçu capture paiement"
                        className="mt-3 max-h-44 w-full rounded-xl border border-[#DCE5E1] object-contain dark:border-[#21403C]"
                      />
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Référence transaction (optionnel)</label>
                      <input
                        type="text"
                        value={transferRef}
                        onChange={(e) => setTransferRef(e.target.value)}
                        placeholder="Ex. ID SMS MoMo"
                        className="w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2 text-xs outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Note (optionnel)</label>
                      <input
                        type="text"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="Commentaire pour l’admin"
                        className="w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2 text-xs outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514]"
                      />
                    </div>
                  </div>
                </>
              )}

              {errorMsg && (
                <p className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
                  {errorMsg}
                </p>
              )}
            </div>

            <div className="border-t border-[#E3EAE6] p-4 dark:border-[#1E3B37]">
              <button
                type="submit"
                disabled={submitting || preparingProof || activeMethods.length === 0}
                className="w-full rounded-full bg-[#D9F976] py-3 text-sm font-bold text-[#052E2B] transition hover:bg-[#CCF25A] disabled:opacity-60"
              >
                {submitting ? 'Envoi de la capture…' : 'Envoyer la preuve à l’administrateur'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Zoom modal */}
      {zoomedReq && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomedReq(null)}
        >
          <div className="fixed inset-0 bg-black/75 backdrop-blur-xs" />
          <div
            className="relative z-10 flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white p-4 shadow-2xl dark:bg-[#0D1E1C]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <p className="truncate text-sm font-bold">{zoomedReq.reference} · {zoomedReq.planName}</p>
              <button
                type="button"
                onClick={() => setZoomedReq(null)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F2F6F4] text-[#4C6460] dark:bg-[#17312E]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={zoomedReq.proofDataUrl}
              alt={zoomedReq.reference}
              className="mx-auto max-h-[70dvh] rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
