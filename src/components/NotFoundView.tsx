import { ArrowLeft, Building2, Search } from 'lucide-react';
import { getCountrySlug } from '../lib/seo';
import type { CountryConfig } from '../types';

interface NotFoundViewProps {
  countryConfigs: CountryConfig[];
  onNavigatePath: (path: string) => void;
}

export function NotFoundView({ countryConfigs, onNavigatePath }: NotFoundViewProps) {
  const activeCountries = countryConfigs.filter((c) => c.active !== false);

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onNavigatePath(path);
  };

  return (
    <section className="mx-auto max-w-2xl rounded-3xl border border-[#DCE5E1] bg-white p-6 text-center sm:p-10 dark:border-[#1B3431] dark:bg-[#0D1E1C]">
      <p className="font-mono text-xs font-bold uppercase tracking-widest text-[#0D5C46] dark:text-[#D9F976]">
        Erreur 404
      </p>
      <h2 className="mt-2 font-display text-2xl font-bold text-[#0E2421] sm:text-3xl dark:text-[#ECF4F2]">
        Page introuvable
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-[#526B66] dark:text-[#96B3AD]">
        L’adresse demandée n’existe pas, n’est pas encore activée ou a été déplacée. Vous pouvez
        revenir à l’accueil ou consulter l’annuaire des pharmacies partenaires.
      </p>

      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <a
          href="/"
          onClick={(e) => handleLinkClick(e, '/')}
          className="inline-flex items-center gap-2 rounded-full bg-[#052E2B] px-5 py-2.5 text-sm font-bold text-[#D9F976] transition hover:bg-[#0B3F3B] dark:bg-[#D9F976] dark:text-[#052E2B]"
        >
          <Search className="h-4 w-4" />
          Accueil &amp; recherche
        </a>
        <a
          href="/pharmacies"
          onClick={(e) => handleLinkClick(e, '/pharmacies')}
          className="inline-flex items-center gap-2 rounded-full border border-[#DCE5E1] px-5 py-2.5 text-sm font-semibold text-[#0E2421] transition hover:border-[#052E2B] dark:border-[#21403C] dark:text-[#ECF4F2]"
        >
          <Building2 className="h-4 w-4" />
          Pharmacies
        </a>
        <a
          href="/a-propos"
          onClick={(e) => handleLinkClick(e, '/a-propos')}
          className="inline-flex items-center gap-2 rounded-full border border-[#DCE5E1] px-5 py-2.5 text-sm font-semibold text-[#0E2421] transition hover:border-[#052E2B] dark:border-[#21403C] dark:text-[#ECF4F2]"
        >
          <ArrowLeft className="h-4 w-4" />
          À propos
        </a>
      </div>

      {activeCountries.length > 0 && (
        <div className="mt-7 border-t border-[#EEF3F1] pt-5 dark:border-[#1A312E]">
          <p className="text-xs font-semibold text-[#5E7470] dark:text-[#8FB0AA]">
            Pays disponibles :
          </p>
          <div className="mt-2.5 flex flex-wrap justify-center gap-2">
            {activeCountries.map((c) => {
              const path = `/pays/${getCountrySlug(c)}`;
              return (
                <a
                  key={c.code}
                  href={path}
                  onClick={(e) => handleLinkClick(e, path)}
                  className="rounded-full bg-[#F4F6F5] px-3 py-1 text-xs font-semibold text-[#233E39] hover:bg-[#D9F976] hover:text-[#052E2B] dark:bg-[#132926] dark:text-[#CFE0DC]"
                >
                  {c.name} ({c.city})
                </a>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
