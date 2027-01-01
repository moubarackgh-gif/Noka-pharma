import { useEffect, useState } from 'react';
import { Bot, Crown, Send, ShieldAlert, Sparkles } from 'lucide-react';
import type { Medication, OrderRecord, Pharmacy, UserProfile } from '../types';
import { apiFetchJson } from '../lib/apiClient';
import { getMedicationStockState, isExpiringSoon } from '../lib/format';
import {
  hasFullGeminiSubscription,
  hasProAiSubscription,
  type AssistantChatResponse,
  type GeminiAccessTier,
  type MySubscriptionsResponse,
} from '../shared/apiContracts';

interface AssistantViewProps {
  user: UserProfile | null;
  isAdmin?: boolean;
  activePharmacy?: Pharmacy | null;
  serverAiTier?: GeminiAccessTier;
  medications: Medication[];
  orders: OrderRecord[];
  onOpenSubscription?: () => void;
  onOpenPlans?: () => void;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  isError?: boolean;
}

function buildWelcomeText(tier: GeminiAccessTier, isPharmacistContext: boolean): string {
  if (tier === 'gemini_max') {
    return isPharmacistContext
      ? 'Bonjour. Mode Gemini IA Max actif : je dispose du raisonnement approfondi et d’une mémoire étendue (20 échanges) pour analyser vos stocks, péremptions, ruptures et tendances. Aucun diagnostic médical n’est formulé.'
      : 'Bonjour. Mode Gemini IA Max actif : bénéficiez de réponses approfondies sur les médicaments, équivalents DCI, démarches ordonnance et suivi de commandes. Pour tout avis clinique personnel, consultez un pharmacien ou un médecin.';
  }
  if (tier === 'pro') {
    return isPharmacistContext
      ? 'Bonjour. Mode Gemini Pro actif : raisonnement amélioré et mémoire étendue (12 échanges) pour prioriser vos ruptures, alertes de péremption et réapprovisionnements. Aucun diagnostic médical n’est formulé.'
      : 'Bonjour. Mode Gemini Pro actif : bénéficiez de réponses structurées et d’une mémoire étendue (12 échanges) sur les médicaments, équivalents DCI et commandes. Pour tout avis clinique, consultez un pharmacien ou un médecin.';
  }
  return isPharmacistContext
    ? 'Bonjour. Je peux analyser vos stocks faibles, lots proches de péremption, alertes et tendances de ventes. Je ne formule aucun diagnostic médical.'
    : 'Bonjour. Je peux vous informer sur les médicaments, leurs équivalents DCI, vous aider à trouver une officine ou suivre vos commandes. Pour tout avis médical ou diagnostic, consultez un pharmacien ou un médecin.';
}

function resolveLocalTier(
  isAdmin: boolean,
  activePharmacy?: Pharmacy | null
): GeminiAccessTier {
  if (isAdmin) return 'gemini_max';
  const plan = activePharmacy?.plan;
  if (hasFullGeminiSubscription(plan)) return 'gemini_max';
  if (hasProAiSubscription(plan)) return 'pro';
  return 'standard';
}

function tierRank(tier: GeminiAccessTier): number {
  if (tier === 'gemini_max') return 3;
  if (tier === 'pro') return 2;
  return 1;
}

export function AssistantView({
  user,
  isAdmin = false,
  activePharmacy,
  serverAiTier,
  medications,
  orders,
  onOpenSubscription,
  onOpenPlans,
}: AssistantViewProps) {
  const role = user?.role || 'patient';
  const isPharmacistContext = role === 'pharmacist' || Boolean(activePharmacy);
  const localTier = resolveLocalTier(isAdmin, activePharmacy);
  const [fetchedTier, setFetchedTier] = useState<GeminiAccessTier | null>(null);

  // Sync real-time entitlement from the server immediately on load & user/pharmacy change
  useEffect(() => {
    let active = true;
    if (!user?.uid) {
      setFetchedTier(null);
      return;
    }
    apiFetchJson<MySubscriptionsResponse>('/api/subscriptions/me', {
      method: 'GET',
      auth: 'required',
    })
      .then((res) => {
        if (active && res?.aiTier) {
          setFetchedTier(res.aiTier);
        }
      })
      .catch(() => {
        // Keep local/prop fallback silently when offline
      });
    return () => {
      active = false;
    };
  }, [user?.uid, activePharmacy?.id, activePharmacy?.plan]);

  // Pick the highest verified tier among admin/local/parent/server so upgrades reflect instantly
  const effectiveTier: GeminiAccessTier = [localTier, serverAiTier, fetchedTier]
    .filter((t): t is GeminiAccessTier => Boolean(t))
    .reduce<GeminiAccessTier>(
      (best, curr) => (tierRank(curr) > tierRank(best) ? curr : best),
      'standard'
    );

  const isFullGemini = effectiveTier === 'gemini_max';
  const isProGemini = effectiveTier === 'pro';

  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'welcome',
      role: 'assistant',
      text: buildWelcomeText(effectiveTier, isPharmacistContext),
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  // Update the welcome banner message in real time whenever the active tier changes
  useEffect(() => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === 'welcome'
          ? { ...m, text: buildWelcomeText(effectiveTier, isPharmacistContext) }
          : m
      )
    );
  }, [effectiveTier, isPharmacistContext]);

  const quickPrompts =
    isPharmacistContext
      ? isFullGemini
        ? [
            'Établis un plan de réapprovisionnement prioritaire détaillé.',
            'Analyse mes risques de péremption à 120 jours et propose des actions.',
            'Résume mes ventes, ruptures et opportunités de rotation.',
          ]
        : isProGemini
        ? [
            'Priorise mes ruptures et lots proches de péremption.',
            'Propose des actions concrètes sur mes stocks faibles.',
            'Résume l’activité de mes ventes et commandes.',
          ]
        : [
            'Quels sont les lots à surveiller en priorité ?',
            'Résume la situation de mes ventes et commandes.',
            'Quelles alertes stock dois-je traiter aujourd’hui ?',
          ]
      : [
          'Quelle différence entre nom commercial et DCI ?',
          'Comment fonctionne la validation d’ordonnance sur NokaPharma ?',
          'Comment payer avec FedaPay ou Kkiapay en sécurité ?',
        ];

  const sendMessage = async (textOverride?: string) => {
    const prompt = (textOverride ?? input).trim();
    if (!prompt || loading) return;
    setInput('');

    const historyLimit = isFullGemini ? 20 : isProGemini ? 12 : 6;
    const historyPayload = messages
      .filter((m) => m.id !== 'welcome' && !m.isError)
      .slice(-historyLimit)
      .map((m) => ({ role: m.role, text: m.text }));

    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: 'user', text: prompt };
    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);

    const lowStock = medications.filter((m) => getMedicationStockState(m) === 'low').length;
    const outStock = medications.filter((m) => getMedicationStockState(m) === 'out').length;
    const expired = medications.filter((m) => getMedicationStockState(m) === 'expired').length;
    const expiringSoon = medications.filter((m) => isExpiringSoon(m.expiryDate, 120)).length;

    const contextSummary =
      isPharmacistContext || isAdmin
        ? `Rôle: ${isPharmacistContext ? 'pharmacist' : role}. Officine: ${activePharmacy?.name || 'N/A'} (formule: ${activePharmacy?.plan || effectiveTier}). Catalogue: ${medications.length} références. Stock faible: ${lowStock}. Ruptures: ${outStock}. Lots périmés bloqués: ${expired}. Expiration < 4 mois: ${expiringSoon}. Commandes listées: ${orders.length}.`
        : `Rôle: ${role}. Formule IA: ${effectiveTier}. Références disponibles: ${medications.length}. Commandes utilisateur: ${orders.length}.`;

    try {
      const data = await apiFetchJson<Partial<AssistantChatResponse>>('/api/assistant', {
        method: 'POST',
        auth: 'optional',
        body: {
          message: prompt,
          contextSummary,
          history: historyPayload,
          ...(activePharmacy?.id ? { pharmacyId: activePharmacy.id } : {}),
        },
      });
      if (data.aiTier) {
        setFetchedTier(data.aiTier);
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.reply || 'Aucune réponse générée.',
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text:
            err instanceof Error
              ? err.message
              : 'L’assistant IA est indisponible côté serveur (vérifiez GEMINI_API_KEY).',
          isError: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-3 sm:gap-4">
      <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[11px] leading-relaxed text-amber-900 sm:px-4 sm:py-3 sm:text-xs dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          <strong>Garde-fou médical :</strong> NokaPharma Assistant ne fournit ni diagnostic, ni prescription, ni conseil posologique dangereux. Pour toute question clinique personnelle, consultez un pharmacien ou un médecin habilité.
        </p>
      </div>

      {!isFullGemini && (onOpenSubscription || onOpenPlans) && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#052E2B]/15 bg-[#F7FBEA] px-3.5 py-2.5 text-xs dark:border-[#D9F976]/30 dark:bg-[#112622]">
          <div className="flex min-w-0 items-center gap-2 text-[#0E2421] dark:text-[#ECF4F2]">
            <Crown className="h-4 w-4 shrink-0 text-[#052E2B] dark:text-[#D9F976]" />
            <p className="min-w-0 leading-snug">
              {isProGemini ? (
                <>
                  <strong>Mode Gemini Pro actif :</strong> raisonnement amélioré et mémoire 12 échanges. Passez à <strong>Gemini IA Max</strong> pour le plein potentiel (20 échanges, raisonnement approfondi).
                </>
              ) : (
                <>
                  <strong>Débloquez Gemini Pro ou IA Max :</strong> raisonnement amélioré/approfondi, mémoire étendue (12 à 20 échanges) et quota supérieur en temps réel.
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (activePharmacy && onOpenSubscription) onOpenSubscription();
              else if (onOpenPlans) onOpenPlans();
              else if (onOpenSubscription) onOpenSubscription();
            }}
            className="shrink-0 rounded-full bg-[#052E2B] px-3.5 py-1.5 text-[11px] font-bold text-[#D9F976] transition hover:bg-[#0B4640]"
          >
            {isProGemini ? 'Passer en Max' : activePharmacy ? 'Choisir une offre' : 'Voir les tarifs'}
          </button>
        </div>
      )}

      <div className="flex h-[calc(100dvh-250px)] min-h-[340px] max-h-[620px] flex-col overflow-hidden rounded-[24px] border border-[#E3EAE6] bg-white sm:h-[calc(100dvh-280px)] sm:rounded-3xl dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EEF3F1] bg-[#052E2B] px-4 py-3.5 text-white sm:px-6 sm:py-4 dark:border-[#1A312E]">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[#D9F976] text-[#052E2B] sm:h-10 sm:w-10">
              <Bot className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold">Assistant NokaPharma</h2>
              <p className="truncate text-[11px] text-white/75 sm:text-xs">
                {isFullGemini
                  ? 'Gemini IA Max · Raisonnement approfondi · Mémoire 20 échanges'
                  : isProGemini
                  ? 'Gemini Pro · Raisonnement amélioré · Mémoire 12 échanges'
                  : 'Mode standard · Connecté côté serveur'}
              </p>
            </div>
          </div>
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold ${
              isFullGemini
                ? 'bg-[#D9F976] text-[#052E2B]'
                : isProGemini
                ? 'bg-emerald-300 text-[#052E2B]'
                : 'bg-white/10 text-white/85'
            }`}
          >
            <Sparkles className="h-3 w-3" />
            {isFullGemini ? 'Gemini IA Max' : isProGemini ? 'Gemini Pro' : 'Standard'}
          </span>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-3.5 sm:space-y-4 sm:p-5">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[88%] break-words rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap sm:max-w-[82%] sm:px-4 sm:py-3 sm:text-sm ${
                  m.role === 'user'
                    ? 'bg-[#052E2B] text-white'
                    : m.isError
                    ? 'border border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200'
                    : 'bg-[#F4F6F5] text-[#0E2421] dark:bg-[#132926] dark:text-[#ECF4F2]'
                }`}
              >
                {m.text}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex justify-start">
              <div className="inline-flex items-center gap-2 rounded-2xl bg-[#F4F6F5] px-4 py-3 text-xs font-medium text-[#5E7470] dark:bg-[#132926]">
                <Sparkles className="h-3.5 w-3.5 animate-pulse text-[#052E2B] dark:text-[#D9F976]" />
                {isFullGemini
                  ? 'Analyse approfondie en cours…'
                  : isProGemini
                  ? 'Analyse Gemini Pro en cours…'
                  : 'Analyse en cours…'}
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-[#EEF3F1] bg-[#F8FAF9] p-3 sm:p-4 dark:border-[#1A312E] dark:bg-[#091514]">
          <div className="no-scrollbar mb-2.5 flex flex-nowrap gap-1.5 overflow-x-auto pb-0.5 sm:mb-3 sm:flex-wrap sm:overflow-visible">
            {quickPrompts.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => sendMessage(p)}
                className="shrink-0 rounded-full border border-[#DCE5E1] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#314A46] hover:border-[#052E2B] sm:py-1 dark:border-[#21403C] dark:bg-[#0D1E1C] dark:text-[#B8CFCA]"
              >
                {p}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Posez une question…"
              className="min-w-0 flex-1 rounded-full border border-[#DCE5E1] bg-white px-4 py-2.5 text-sm outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#0D1E1C]"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#D9F976] text-[#052E2B] transition active:scale-95 hover:bg-[#CCF25A] disabled:opacity-50"
              aria-label="Envoyer"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
