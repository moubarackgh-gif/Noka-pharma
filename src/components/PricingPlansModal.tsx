import { useMemo, useState } from 'react';
import { CheckCircle2, Crown, Sparkles, X } from 'lucide-react';
import {
  computeAnnualSavingsPercent,
  formatPlanCurrency,
  formatQuota,
  resolveVisiblePlans,
} from '../lib/plans';
import { hasFullGeminiSubscription, hasProAiSubscription, type BillingCycle } from '../shared/apiContracts';
import type { SubscriptionPlan } from '../types';

interface PricingPlansModalProps {
  open: boolean;
  onClose: () => void;
  subscriptionPlans: SubscriptionPlan[];
  hasPharmacy: boolean;
  currentPlanId?: string;
  onSelectForPharmacy: () => void;
  onSelectPersonalPlan?: (planId: string, cycle: BillingCycle) => void;
  onCreatePharmacy: () => void;
}

export function PricingPlansModal({
  open,
  onClose,
  subscriptionPlans,
  hasPharmacy,
  currentPlanId,
  onSelectForPharmacy,
  onSelectPersonalPlan,
  onCreatePharmacy,
}: PricingPlansModalProps) {
  const [cycle, setCycle] = useState<BillingCycle>('monthly');
  const plans = useMemo(() => resolveVisiblePlans(subscriptionPlans), [subscriptionPlans]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Tarifs et offres NokaPharma">
      <div className="fixed inset-0 bg-black/55 backdrop-blur-xs" onClick={onClose} />
      <div className="relative z-10 flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-t-[28px] border border-[#DCE5E1] bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl sm:rounded-3xl sm:pb-0 dark:border-[#1E3B37] dark:bg-[#0D1E1C]">
        <div className="flex justify-center pt-2.5 sm:hidden">
          <span className="h-1 w-10 rounded-full bg-[#CBD7D3] dark:bg-[#2A4A45]" />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E3EAE6] px-4 py-3.5 sm:px-6 sm:py-4 dark:border-[#1E3B37]">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#0E2421] sm:text-lg dark:text-[#ECF4F2]">
              Tarifs &amp; offres NokaPharma
            </h2>
            <p className="text-[11px] text-[#5E7470] sm:text-xs dark:text-[#8FB0AA]">
              Découvrez Essentiel, Pro, Gemini IA Max (plein potentiel) et Réseau
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-full border border-[#DCE5E1] bg-[#F8FAF9] p-0.5 text-[11px] font-bold dark:border-[#21403C] dark:bg-[#091514]">
              <button
                type="button"
                onClick={() => setCycle('monthly')}
                className={`rounded-full px-3 py-1 transition ${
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
                className={`rounded-full px-3 py-1 transition ${
                  cycle === 'annual'
                    ? 'bg-[#052E2B] text-[#D9F976]'
                    : 'text-[#5E7470] hover:text-[#052E2B] dark:text-[#8FB0AA]'
                }`}
              >
                Annuel
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#5E7470] hover:bg-[#F2F6F4] dark:hover:bg-[#17312E]"
              aria-label="Fermer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-4 sm:p-6">
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-4">
            {plans.map((plan) => {
              const price = cycle === 'annual' ? plan.annualPriceXof : plan.monthlyPriceXof;
              const savings = computeAnnualSavingsPercent(plan.monthlyPriceXof, plan.annualPriceXof);
              const isCurrent = Boolean(
                currentPlanId && currentPlanId.toLowerCase() === plan.id.toLowerCase()
              );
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
                      : 'border-[#E3EAE6] bg-white dark:border-[#1E3B37] dark:bg-[#091514]'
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
                    onClick={() => {
                      onClose();
                      if (hasPharmacy) onSelectForPharmacy();
                      else if (onSelectPersonalPlan) onSelectPersonalPlan(plan.id, cycle);
                      else onCreatePharmacy();
                    }}
                    className={`mt-4 w-full rounded-full py-2 text-xs font-bold transition active:scale-[0.98] ${
                      isMaxHighlight
                        ? 'bg-[#D9F976] text-[#052E2B] hover:bg-[#CCF25A]'
                        : 'bg-[#052E2B] text-white hover:bg-[#0B4640] dark:bg-[#D9F976] dark:text-[#052E2B]'
                    }`}
                  >
                    {isCurrent
                      ? 'Gérer mon offre'
                      : hasPharmacy || onSelectPersonalPlan
                      ? 'Choisir cette offre'
                      : 'Ouvrir une officine'}
                  </button>
                </div>
              );
            })}
          </div>

          <p className="mt-4 text-center text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
            Paiement direct par Mobile Money (numéros officiels affichés lors de la souscription). Envoyez votre capture d’écran de transaction pour activation par l’administrateur.
          </p>
        </div>
      </div>
    </div>
  );
}
