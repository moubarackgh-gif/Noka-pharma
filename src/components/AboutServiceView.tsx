import { ArrowRight, Building2, Globe2, Lock, Percent, ShieldCheck } from 'lucide-react';
import { getCategorySlug, getCountrySlug } from '../lib/seo';
import { MEDICATION_CATEGORIES } from '../lib/referenceData';
import type { CountryConfig } from '../types';

interface AboutServiceViewProps {
  countryConfigs: CountryConfig[];
  pharmaciesCount: number;
  onNavigatePath: (path: string) => void;
}

export function AboutServiceView({
  countryConfigs,
  pharmaciesCount,
  onNavigatePath,
}: AboutServiceViewProps) {
  const activeCountries = countryConfigs.filter((c) => c.active !== false);

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onNavigatePath(path);
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <section className="rounded-[26px] border border-[#DCE5E1] bg-[#052E2B] p-6 text-white sm:rounded-3xl sm:p-9">
        <p className="text-xs font-bold uppercase tracking-wider text-[#D9F976]">
          À propos de NokaPharma
        </p>
        <h2 className="mt-2 max-w-3xl font-display text-2xl font-bold leading-tight sm:text-4xl">
          Trouver une pharmacie ouverte et un médicament disponible, sans commission
        </h2>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/80 sm:text-base">
          NokaPharma aide les utilisateurs au Bénin à rechercher un médicament, à repérer les pharmacies qui le proposent et à vérifier les informations utiles avant de se déplacer. Les pharmacies partenaires restent responsables de l’exactitude de leurs stocks et de leurs prix.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, '/')}
            className="inline-flex items-center gap-2 rounded-full bg-[#D9F976] px-5 py-2.5 text-sm font-bold text-[#052E2B] transition hover:bg-[#CCF25A]"
          >
            Rechercher un médicament
            <ArrowRight className="h-4 w-4" />
          </a>
          <a
            href="/pharmacies"
            onClick={(e) => handleLinkClick(e, '/pharmacies')}
            className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-white/20"
          >
            <Building2 className="h-4 w-4" />
            Voir l’annuaire ({pharmaciesCount})
          </a>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <article className="rounded-3xl border border-[#E3EAE6] bg-white p-5 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-[#EBF7F2] text-[#0D5C46] dark:bg-[#132E2A] dark:text-[#D9F976]">
            <Percent className="h-5 w-5" />
          </span>
          <h3 className="mt-3 text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
            0 % de commission NokaPharma
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-[#526B66] dark:text-[#96B3AD]">
            Les ventes réalisées auprès des officines partenaires ne supportent aucune commission
            NokaPharma. Seuls les éventuels frais propres aux prestataires de paiement restent
            séparément identifiés.
          </p>
        </article>

        <article className="rounded-3xl border border-[#E3EAE6] bg-white p-5 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-[#EBF7F2] text-[#0D5C46] dark:bg-[#132E2A] dark:text-[#D9F976]">
            <Lock className="h-5 w-5" />
          </span>
          <h3 className="mt-3 text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
            Confidentialité médicale stricte
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-[#526B66] dark:text-[#96B3AD]">
            Les ordonnances, commandes personnelles, comptes utilisateurs et tableaux de bord
            officinaux sont privés, protégés par authentification et exclus de l’indexation des
            moteurs de recherche.
          </p>
        </article>

        <article className="rounded-3xl border border-[#E3EAE6] bg-white p-5 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-[#EBF7F2] text-[#0D5C46] dark:bg-[#132E2A] dark:text-[#D9F976]">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <h3 className="mt-3 text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
            Paiements et fiscalité adaptés au pays
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-[#526B66] dark:text-[#96B3AD]">
            Chaque officine utilise la devise de son pays et uniquement les moyens de paiement
            réellement disponibles localement (API vérifiée, transfert manuel indiqué clairement ou
            paiement à la livraison).
          </p>
        </article>
      </section>

      <section className="rounded-3xl border border-[#E3EAE6] bg-white p-5 sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <div className="flex items-center gap-2">
          <Globe2 className="h-5 w-5 text-[#0D5C46] dark:text-[#D9F976]" />
          <h3 className="text-lg font-bold text-[#0E2421] dark:text-[#ECF4F2]">
            Pays actuellement activés sur NokaPharma
          </h3>
        </div>
        <p className="mt-1.5 text-sm text-[#526B66] dark:text-[#96B3AD]">
          Sélectionnez un pays configuré pour consulter les pharmacies partenaires, la devise et
          les moyens de paiement disponibles.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {activeCountries.map((country) => {
            const path = `/pays/${getCountrySlug(country)}`;
            return (
              <a
                key={country.code}
                href={path}
                onClick={(e) => handleLinkClick(e, path)}
                className="group flex flex-col justify-between rounded-2xl border border-[#DCE5E1] bg-[#F8FAF9] p-4 transition hover:border-[#0D5C46] dark:border-[#21403C] dark:bg-[#102421] dark:hover:border-[#D9F976]"
              >
                <div>
                  <p className="text-sm font-bold text-[#0E2421] group-hover:text-[#0D5C46] dark:text-[#ECF4F2] dark:group-hover:text-[#D9F976]">
                    {country.name} · {country.city}
                  </p>
                  <p className="mt-1 text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                    Devise : {country.currency} · {country.regulator}
                  </p>
                </div>
                <p className="mt-3 text-xs font-semibold text-[#0D5C46] dark:text-[#D9F976]">
                  {country.providers.length} moyen(s) de paiement configuré(s) →
                </p>
              </a>
            );
          })}
        </div>
      </section>

      <section className="rounded-3xl border border-[#E3EAE6] bg-white p-5 sm:p-6 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
        <h3 className="text-lg font-bold text-[#0E2421] dark:text-[#ECF4F2]">
          Catégories de médicaments référencées
        </h3>
        <div className="mt-3 flex flex-wrap gap-2">
          {MEDICATION_CATEGORIES.map((cat) => {
            const path = `/categories/${getCategorySlug(cat)}`;
            return (
              <a
                key={cat}
                href={path}
                onClick={(e) => handleLinkClick(e, path)}
                className="rounded-full border border-[#DCE5E1] bg-[#F8FAF9] px-4 py-2 text-xs font-semibold text-[#233E39] transition hover:border-[#052E2B] hover:bg-[#052E2B] hover:text-[#D9F976] dark:border-[#21403C] dark:bg-[#102421] dark:text-[#DCEAE6] dark:hover:border-[#D9F976] dark:hover:bg-[#D9F976] dark:hover:text-[#052E2B]"
              >
                {cat}
              </a>
            );
          })}
        </div>
      </section>
    </div>
  );
}
