import { useState } from 'react';
import {
  AlertTriangle,
  FileCheck2,
  Lock,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { APP_RELEASE_DATE, APP_VERSION } from '../shared/appVersion';
import type { PlatformSettings } from '../types';

type LegalTab = 'cgu' | 'privacy' | 'mentions' | 'medical';

interface LegalViewProps {
  appSettings: PlatformSettings;
}

export function LegalView({ appSettings }: LegalViewProps) {
  const [tab, setTab] = useState<LegalTab>('cgu');

  const tabs: { id: LegalTab; label: string; icon: typeof Scale }[] = [
    { id: 'cgu', label: 'Conditions (CGU)', icon: FileCheck2 },
    { id: 'privacy', label: 'Confidentialité & Santé', icon: Lock },
    { id: 'mentions', label: 'Mentions légales', icon: Scale },
    { id: 'medical', label: 'Avertissement médical', icon: AlertTriangle },
  ];

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="min-w-0 rounded-[24px] border border-[#DCE5E1] bg-white p-4 sm:rounded-3xl sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#052E2B] text-[#D9F976] sm:h-11 sm:w-11">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold leading-snug text-[#0E2421] sm:text-lg dark:text-[#ECF4F2]">
                Cadre légal, confidentialité &amp; conformité santé
              </h2>
              <p className="mt-0.5 text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                {appSettings.appName || 'NokaPharma'} · Version {APP_VERSION} · Dernière mise à jour : {APP_RELEASE_DATE}
              </p>
            </div>
          </div>
        </div>

        <div className="no-scrollbar mt-4 flex min-w-0 max-w-full gap-2 overflow-x-auto pb-1 sm:mt-5">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-xs font-bold transition ${
                  active
                    ? 'bg-[#052E2B] text-[#D9F976] dark:bg-[#D9F976] dark:text-[#052E2B]'
                    : 'border border-[#DCE5E1] bg-[#F8FAF9] text-[#3B544F] hover:bg-[#EDF3F0] dark:border-[#21403C] dark:bg-[#132926] dark:text-[#CFE0DC]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      <article className="min-w-0 space-y-3.5 rounded-[24px] border border-[#E3EAE6] bg-white p-4 text-[13px] leading-relaxed text-[#2D4540] sm:space-y-4 sm:rounded-3xl sm:p-7 sm:text-sm dark:border-[#1B3431] dark:bg-[#0D1E1C] dark:text-[#CFE0DC]">
        {tab === 'cgu' && (
          <>
            <h3 className="text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              1. Objet de la plateforme
            </h3>
            <p>
              NokaPharma met en relation les patients, les officines pharmaceutiques partenaires et les livreurs habilités afin de faciliter la recherche de médicaments disponibles, la transmission privée d’ordonnances et le suivi de livraison sécurisé.
            </p>
            <h3 className="pt-2 text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              2. Commandes &amp; ordonnances obligatoires
            </h3>
            <p>
              Tout médicament soumis à prescription médicale est strictement bloqué à la commande tant qu’une ordonnance conforme n’a pas été transmise et validée par le pharmacien habilité de l’officine destinataire. Les lots périmés ou mis en quarantaine sont automatiquement bloqués.
            </p>
            <h3 className="pt-2 text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              3. Paiements commandes &amp; abonnements
            </h3>
            <p>
              Chaque pharmacie partenaire encaisse directement ses ventes (0 % de commission NokaPharma) via les moyens qu’elle active : numéros Mobile Money directs, comptes personnalisés (ex. Celtiis, Wave, virement), paiement à la livraison ou comptes marchands compatibles (FedaPay, Kkiapay). Les abonnements à la plateforme sont réglés directement sur les numéros officiels affichés par l’administrateur avec vérification manuelle du justificatif de transfert.
            </p>
            <h3 className="pt-2 text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              4. Remise sécurisée par OTP
            </h3>
            <p>
              La livraison est confirmée par un code OTP à 6 chiffres à usage unique, communiqué au patient et vérifié côté serveur par le livreur affecté ou la pharmacie propriétaire.
            </p>
          </>
        )}

        {tab === 'privacy' && (
          <>
            <h3 className="text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              1. Protection des données de santé &amp; ordonnances
            </h3>
            <p>
              Les ordonnances déposées sur NokaPharma sont stockées dans un espace privé chiffré et soumises à un contrôle d’accès strict : seuls le patient propriétaire, l’officine destinataire désignée et l’administrateur habilité peuvent y accéder. Aucun document médical n’est rendu public.
            </p>
            <h3 className="pt-2 text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              2. Géolocalisation en temps réel
            </h3>
            <p>
              La géolocalisation permet d’orienter chaque utilisateur vers les pharmacies les plus proches de sa zone et d’améliorer le suivi de livraison. Aucune adresse email ni numéro de téléphone n’est diffusé sur la carte publique. Le partage en direct peut être masqué à tout moment depuis l’indicateur de position et s’arrête automatiquement à la déconnexion.
            </p>
            <h3 className="pt-2 text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              3. Données collectées &amp; finalités
            </h3>
            <ul className="list-disc space-y-1 pl-5">
              <li><strong>Compte &amp; identité</strong> : nom affiché, adresse e-mail, numéro de téléphone et rôle (patient, pharmacien ou livreur) pour l’authentification sécurisée et le suivi des commandes.</li>
              <li><strong>Données de santé fournies volontairement</strong> : ordonnances et médicaments demandés, accessibles uniquement au patient, à l’officine destinataire et à l’administrateur habilité.</li>
              <li><strong>Justificatifs de paiement</strong> : références de transfert et captures d’écran d’abonnement transmises pour validation.</li>
              <li><strong>Position GPS (optionnelle)</strong> : utilisée uniquement avec votre autorisation pour trouver les pharmacies les plus proches et suivre les livraisons.</li>
            </ul>
            <h3 className="pt-2 text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              4. Suppression de compte &amp; des données personnelles
            </h3>
            <p>
              Conformément aux exigences Google Play et Apple App Store, vous pouvez demander à tout moment l’export, la rectification ou la suppression définitive de votre compte et de vos données personnelles (hors obligations légales de conservation comptable ou pharmaceutique) en écrivant à{' '}
              <a
                href={`mailto:${appSettings.supportEmail || 'support@nokapharma.app'}?subject=${encodeURIComponent('Demande de suppression de compte NokaPharma')}`}
                className="font-bold text-[#052E2B] underline dark:text-[#D9F976]"
              >
                {appSettings.supportEmail || 'support@nokapharma.app'}
              </a>
              . La demande est traitée dans un délai maximal de 30 jours après vérification d’identité.
            </p>
            <h3 className="pt-2 text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              5. Conformité régionale &amp; droits des utilisateurs
            </h3>
            <p>
              L’exploitation commerciale doit être déclarée et alignée avec les autorités locales de protection des données personnelles et de santé de chaque pays couvert (ex. CDP au Sénégal, ARTCI en Côte d’Ivoire, autorités compétentes au Cameroun, Bénin, Kenya et RD Congo).
            </p>
          </>
        )}

        {tab === 'mentions' && (
          <>
            <h3 className="text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              Éditeur &amp; contact support
            </h3>
            <p>
              Plateforme : <strong>{appSettings.appName || 'NokaPharma'}</strong>
              <br />
              Contact support :{' '}
              <strong>{appSettings.supportEmail || 'support@nokapharma.app'}</strong>
              {appSettings.supportPhone ? (
                <>
                  <br />
                  Téléphone : <strong>{appSettings.supportPhone}</strong>
                </>
              ) : null}
            </p>
            <h3 className="pt-2 text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              Agrément des officines partenaires
            </h3>
            <p>
              NokaPharma n’est pas une pharmacie : la dispensation des médicaments relève exclusivement de la responsabilité des pharmaciens titulaires inscrits et vérifiés auprès de l’autorité de régulation pharmaceutique de leur pays (ARP, AIRP, DPML, ABMed, PPB, ACOREP).
            </p>
            <h3 className="pt-2 text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              Complément avant ouverture commerciale
            </h3>
            <p className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
              Avant votre mise en ligne commerciale définitive, renseignez la raison sociale, l’adresse du siège social, le numéro d’immatriculation (RCCM/NINEA) et les coordonnées du délégué à la protection des données (DPO) dans vos mentions officielles.
            </p>
          </>
        )}

        {tab === 'medical' && (
          <>
            <h3 className="text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              Avertissement médical obligatoire
            </h3>
            <p>
              Les informations affichées sur NokaPharma (fiches produits, génériques, réponses de l’assistant IA) ont une valeur strictement informative et ne constituent jamais un diagnostic médical, une prescription ni un conseil thérapeutique personnalisé.
            </p>
            <p>
              En cas de symptôme inhabituel, d’urgence vitale, de doute sur un dosage ou d’interaction médicamenteuse — notamment chez la femme enceinte, allaitante ou le nourrisson — consultez immédiatement un médecin, un pharmacien habilité ou appelez les secours de votre pays (onglet <strong>Santé &amp; Rappels</strong>).
            </p>
          </>
        )}
      </article>
    </div>
  );
}
