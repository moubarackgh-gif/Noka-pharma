import { useState } from 'react';
import { LogOut, Menu, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AppView } from '../types';
import { BrandLogo } from './BrandLogo';

interface TopBarProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  user: User | null;
  authLoading: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
}

const NAV_ITEMS: { id: AppView; label: string }[] = [
  { id: 'discover', label: 'Trouver' },
  { id: 'pharmacies', label: 'Pharmacies' },
  { id: 'orders', label: 'Commandes' },
  { id: 'dashboard', label: 'Espace Pharmacien' },
];

export function TopBar({
  activeView,
  onNavigate,
  user,
  authLoading,
  onSignIn,
  onSignOut,
}: TopBarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleSelectView = (view: AppView) => {
    onNavigate(view);
    setMobileMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-[#DCE3DF]">
      <div className="max-w-[1320px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1 : Marque seule, une ligne */}
        <button
          onClick={() => handleSelectView('discover')}
          className="whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0D5C46] rounded-md"
          aria-label="Accueil NokaPharma"
        >
          <BrandLogo size="md" />
        </button>

        {/* Zone 2 : Navigation textuelle épurée (4 liens) */}
        <nav className="hidden md:flex items-center gap-7" aria-label="Navigation principale">
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleSelectView(item.id)}
                className={`relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0D5C46] ${
                  isActive
                    ? 'text-[#0D5C46]'
                    : 'text-[#4C6058] hover:text-[#0F1F1A]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    className="absolute inset-x-0 -bottom-[19px] h-[2px] bg-[#0D5C46]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3 : Une action principale */}
        <div className="flex items-center gap-3 shrink-0">
          {user ? (
            <button
              onClick={onSignOut}
              title={`Déconnecter ${user.displayName || user.email || ''}`}
              className="hidden sm:inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#0F1F1A] bg-[#EEF2F0] hover:bg-[#E1E7E4] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="max-w-[130px] truncate">
                {user.displayName || 'Mon compte'}
              </span>
              <LogOut className="w-3.5 h-3.5 text-[#4C6058]" />
            </button>
          ) : (
            <button
              onClick={onSignIn}
              disabled={authLoading}
              className="hidden sm:inline-flex items-center justify-center px-4 py-2 text-sm font-medium text-white bg-[#0D5C46] hover:bg-[#094534] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {authLoading ? 'Chargement...' : 'Connexion'}
            </button>
          )}

          <button
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg text-[#0F1F1A] hover:bg-[#EEF2F0] transition-colors cursor-pointer"
            aria-label={mobileMenuOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Menu mobile */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-[#DCE3DF] bg-white px-5 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleSelectView(item.id)}
                className={`w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#E6F2EE] text-[#0D5C46]'
                    : 'text-[#4C6058] hover:bg-[#EEF2F0] hover:text-[#0F1F1A]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
          <div className="pt-3 mt-2 border-t border-[#EEF2F0]">
            {user ? (
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  onSignOut();
                }}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-[#0F1F1A] bg-[#EEF2F0] rounded-lg cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Déconnexion ({user.displayName || 'Compte'})
              </button>
            ) : (
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  onSignIn();
                }}
                className="w-full px-4 py-2.5 text-sm font-medium text-white bg-[#0D5C46] rounded-lg cursor-pointer"
              >
                Connexion Google
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
