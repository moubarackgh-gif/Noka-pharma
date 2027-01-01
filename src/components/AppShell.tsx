import { useState, type ReactNode } from 'react';
import {
  AlarmClock,
  Bell,
  BellRing,
  Bot,
  Building2,
  Check,
  FileText,
  HardDrive,
  LayoutDashboard,
  LocateFixed,
  LocateOff,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  Moon,
  Package,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Sun,
  Truck,
  X,
} from 'lucide-react';
import type { AppNotification, AppView, CityName, CountryConfig, UserProfile } from '../types';
import type { PushSupportState } from '../lib/pushNotifications';
import { BrandLogo } from './BrandLogo';
import { PWAInstallButton } from './AppUpdateBanner';
import { APP_VERSION } from './updateUtils';
import { formatDateTime, isAdminEmail } from '../lib/format';
import { IMAGES, MEDICATION_CATEGORIES } from '../lib/referenceData';
import { getCategorySlug, getCountrySlug } from '../lib/seo';
import type { GeoPoint } from '../hooks/useLiveLocation';

interface AppShellProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  globalSearch: string;
  onGlobalSearchChange: (val: string) => void;
  cartCount: number;
  onOpenCart: () => void;
  user: UserProfile | null;
  authLoading: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  notifications: AppNotification[];
  onMarkAllNotificationsRead: () => void;
  onMarkNotificationRead: (id: string) => void;
  currentCity: CityName;
  userPosition: GeoPoint;
  isSharingLive: boolean;
  isOutsideCity: boolean;
  activePeersCount: number;
  nearestPharmacyInfo?: { name: string; distanceKm: number } | null;
  gpsError: string | null;
  lastSyncedAtIso: string | null;
  onToggleLiveLocation: () => void;
  onRefreshLocation: () => void;
  pushPermission?: PushSupportState;
  onEnablePush?: () => void;
  onTestPush?: () => void;
  onOpenPlans?: () => void;
  onOpenSystemStatus?: () => void;
  countryConfigs?: CountryConfig[];
  onNavigatePath?: (path: string) => void;
  children: ReactNode;
}

const VIEW_META: Record<AppView, { title: string; subtitle: string }> = {
  discover: {
    title: 'Commander des médicaments',
    subtitle: 'Cherchez, ajoutez au panier et recevez chez vous',
  },
  about: {
    title: 'À propos de NokaPharma',
    subtitle: 'Pharmacies partenaires et commande simple',
  },
  pharmacies: {
    title: 'Pharmacies proches',
    subtitle: 'Horaires d’ouverture et pharmacies de garde',
  },
  prescriptions: {
    title: 'Mes ordonnances',
    subtitle: 'Envoyez une photo de votre ordonnance',
  },
  care: {
    title: 'Rappels & Urgences',
    subtitle: 'Rappels de prise et numéros utiles',
  },
  orders: {
    title: 'Mes commandes',
    subtitle: 'Suivi simple et code de livraison',
  },
  assistant: {
    title: 'Aide & conseils',
    subtitle: 'Questions sur vos médicaments et commandes',
  },
  dashboard: {
    title: 'Espace pharmacien',
    subtitle: 'Gestion du stock, des ventes et de l’équipe',
  },
  courier: {
    title: 'Espace livreur',
    subtitle: 'Vos livraisons du jour et validation du code',
  },
  admin: {
    title: 'Administration',
    subtitle: 'Pays disponibles, pharmacies et paiements',
  },
  legal: {
    title: 'Confidentialité & règles',
    subtitle: 'Protection de vos données de santé',
  },
  notfound: {
    title: 'Page introuvable',
    subtitle: 'Cette adresse n’existe pas sur NokaPharma',
  },
};

export function AppShell({
  activeView,
  onNavigate,
  globalSearch,
  onGlobalSearchChange,
  cartCount,
  onOpenCart,
  user,
  authLoading,
  onSignIn,
  onSignOut,
  isDark,
  onToggleTheme,
  notifications,
  onMarkAllNotificationsRead,
  onMarkNotificationRead,
  currentCity,
  userPosition,
  isSharingLive,
  isOutsideCity,
  activePeersCount,
  nearestPharmacyInfo,
  gpsError,
  lastSyncedAtIso,
  onToggleLiveLocation,
  onRefreshLocation,
  pushPermission,
  onEnablePush,
  onTestPush,
  onOpenPlans,
  onOpenSystemStatus,
  countryConfigs = [],
  onNavigatePath,
  children,
}: AppShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [locOpen, setLocOpen] = useState(false);

  const [showAllFooterCountries, setShowAllFooterCountries] = useState(false);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const isAdmin = Boolean(user && isAdminEmail(user.email));
  const activeFooterCountries = countryConfigs.filter((c) => c.active !== false);
  const displayedFooterCountries = showAllFooterCountries
    ? activeFooterCountries
    : activeFooterCountries.slice(0, 8);

  const navItems: {
    id: AppView;
    label: string;
    icon: typeof Search;
    group: 'patient' | 'pro';
  }[] = [
    { id: 'discover', label: 'Commander', icon: Search, group: 'patient' },
    { id: 'pharmacies', label: 'Pharmacies', icon: Building2, group: 'patient' },
    { id: 'prescriptions', label: 'Ordonnances', icon: FileText, group: 'patient' },
    { id: 'orders', label: 'Mes commandes', icon: Package, group: 'patient' },
    { id: 'care', label: 'Rappels & Urgences', icon: AlarmClock, group: 'patient' },
    { id: 'assistant', label: 'Aide & conseils', icon: Bot, group: 'patient' },
    { id: 'dashboard', label: 'Pharmacien', icon: LayoutDashboard, group: 'pro' },
    { id: 'courier', label: 'Livreur', icon: Truck, group: 'pro' },
    ...(isAdmin ? [{ id: 'admin' as AppView, label: 'Administration', icon: ShieldCheck, group: 'pro' as const }] : []),
  ];

  const mobileTabs: { id: AppView | 'menu'; label: string; icon: typeof Search }[] = [
    { id: 'discover', label: 'Commander', icon: Search },
    { id: 'pharmacies', label: 'Pharmacies', icon: Building2 },
    { id: 'prescriptions', label: 'Ordonn.', icon: FileText },
    { id: 'orders', label: 'Commandes', icon: Package },
    { id: 'menu', label: 'Menu', icon: Menu },
  ];

  const handleSelect = (view: AppView) => {
    onNavigate(view);
    setDrawerOpen(false);
  };

  const renderSidebarContent = () => (
    <div className="flex h-full min-h-0 flex-col bg-[#052E2B] px-3.5 pb-[max(env(safe-area-inset-bottom),14px)] pt-[max(env(safe-area-inset-top),18px)] text-white">
      <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-1 pb-4">
        <BrandLogo variant="inverted" />
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          className="flex h-9 w-9 items-center justify-center rounded-xl text-white/75 hover:bg-white/10 lg:hidden"
          aria-label="Fermer le menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Single smooth scrollable region so all nav links are always accessible & never squished */}
      <div className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 [scrollbar-color:rgba(217,249,118,0.32)_transparent] [scrollbar-width:thin]">
        <nav className="space-y-4 pb-3" aria-label="Navigation principale">
          <div>
            <p className="mb-1.5 px-3 text-[10.5px] font-semibold uppercase tracking-wider text-white/45">
              Espace Patient
            </p>
            <div className="space-y-0.5">
              {navItems
                .filter((i) => i.group === 'patient')
                .map((item) => {
                  const Icon = item.icon;
                  const active = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelect(item.id)}
                      className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-2 text-sm font-semibold transition ${
                        active
                          ? 'bg-[#D9F976] text-[#052E2B] shadow-sm'
                          : 'text-white/80 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Icon className="h-4.5 w-4.5 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
            </div>
          </div>

          <div>
            <p className="mb-1.5 px-3 text-[10.5px] font-semibold uppercase tracking-wider text-white/45">
              Opérations &amp; Pro
            </p>
            <div className="space-y-0.5">
              {navItems
                .filter((i) => i.group === 'pro')
                .map((item) => {
                  const Icon = item.icon;
                  const active = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelect(item.id)}
                      className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-2 text-sm font-semibold transition ${
                        active
                          ? 'bg-[#D9F976] text-[#052E2B] shadow-sm'
                          : 'text-white/80 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Icon className="h-4.5 w-4.5 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
            </div>
          </div>
        </nav>

        {/* Compact Help card inside scroll flow */}
        <div className="mt-2 rounded-2xl border border-white/10 bg-[#0B3F3B] p-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/10 text-[#D9F976]">
              <Sparkles className="h-3.5 w-3.5" />
            </div>
            <p className="text-[13px] font-bold leading-tight text-white">Besoin d’aide ?</p>
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-white/75">
            Posez une question simple pour trouver un médicament ou être guidé pas à pas.
          </p>
          <div className="mt-2.5 space-y-1.5">
            <button
              type="button"
              onClick={() => handleSelect('assistant')}
              className="w-full rounded-full bg-[#D9F976] px-3 py-2 text-xs font-bold text-[#052E2B] transition hover:bg-[#CCF25A]"
            >
              Demander de l’aide
            </button>
            {onOpenPlans && (
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  onOpenPlans();
                }}
                className="w-full rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-white/20"
              >
                Offres pour pharmacies
              </button>
            )}
          </div>
        </div>

        {/* Install prompt + Updates/Cache + Legal links */}
        <div className="mt-3 space-y-1 pb-2">
          <PWAInstallButton />
          {onOpenSystemStatus && (
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false);
                onOpenSystemStatus();
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold text-white/75 transition hover:bg-white/10 hover:text-[#D9F976]"
            >
              <HardDrive className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Mises à jour &amp; Cache · v{APP_VERSION}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => handleSelect('about')}
            className={`flex w-full items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
              activeView === 'about'
                ? 'bg-white/18 text-[#D9F976]'
                : 'text-white/65 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            À propos du service
          </button>
          <button
            type="button"
            onClick={() => handleSelect('legal')}
            className={`flex w-full items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
              activeView === 'legal'
                ? 'bg-white/18 text-[#D9F976]'
                : 'text-white/65 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Scale className="h-3.5 w-3.5 shrink-0" />
            CGU &amp; Confidentialité santé
          </button>
        </div>
      </div>

      {/* Slim pinned auth action */}
      <div className="mt-2 shrink-0 border-t border-white/10 pt-2.5">
        {user ? (
          <button
            type="button"
            onClick={onSignOut}
            className="flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-white/75 transition hover:bg-white/10 hover:text-white"
          >
            <LogOut className="h-4 w-4" />
            <span>Déconnexion</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={authLoading}
            onClick={onSignIn}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-sm font-semibold text-white transition hover:bg-white/18 disabled:opacity-60"
          >
            <LogIn className="h-4 w-4" />
            <span>{authLoading ? 'Connexion…' : 'Se connecter'}</span>
          </button>
        )}
      </div>
    </div>
  );

  const meta = VIEW_META[activeView];

  return (
    <div className="flex min-h-dvh w-full max-w-full overflow-x-clip bg-[#E9EFEC] text-[#0E2421] dark:bg-[#060F0E] dark:text-[#ECF4F2]">
      {/* Desktop fixed Pine-Teal sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 lg:block">
        {renderSidebarContent()}
      </aside>

      {/* Mobile slide-over drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="relative z-10 h-dvh w-72 max-w-[84vw] shadow-2xl">
            {renderSidebarContent()}
          </div>
        </div>
      )}

      {/* Main workspace frame */}
      <div className="flex min-w-0 flex-1 flex-col overflow-x-clip bg-[#F4F6F5] dark:bg-[#0A1715]">
        {/* Top bar */}
        <header className="sticky top-0 z-30 border-b border-[#E3EAE6] bg-[#F4F6F5]/92 px-3 pb-2 pt-[max(env(safe-area-inset-top),8px)] backdrop-blur-xl sm:px-5 sm:pb-3 sm:pt-[max(env(safe-area-inset-top),10px)] lg:px-7 dark:border-[#182E2B] dark:bg-[#0A1715]/92">
          <div className="flex min-w-0 items-center justify-between gap-2 sm:gap-3">
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#DCE5E1] bg-white text-[#052E2B] active:scale-95 sm:h-10 sm:w-10 lg:hidden dark:border-[#1F3A36] dark:bg-[#0E201D] dark:text-[#ECF4F2]"
                aria-label="Ouvrir le menu"
              >
                <Menu className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-[15px] font-bold leading-tight tracking-tight text-[#0E2421] sm:text-xl dark:text-[#ECF4F2]">
                  {meta.title}
                </h1>
                <p className="hidden truncate text-xs text-[#5E7470] dark:text-[#8FB0AA] sm:block">
                  {meta.subtitle}
                </p>
              </div>
            </div>

            {/* Global pill search on md+ */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (activeView !== 'discover') {
                  onNavigate('discover');
                }
                if (document.activeElement instanceof HTMLElement) {
                  document.activeElement.blur();
                }
                window.setTimeout(() => {
                  document
                    .getElementById('resultats-medicaments')
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 60);
              }}
              className="relative hidden max-w-sm flex-1 md:block"
            >
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6F8580]" />
              <input
                type="search"
                value={globalSearch}
                onChange={(e) => {
                  onGlobalSearchChange(e.target.value);
                  if (activeView !== 'discover' && e.target.value.trim().length === 1) {
                    onNavigate('discover');
                  }
                }}
                placeholder="Rechercher un médicament ou DCI…"
                className="w-full rounded-full border border-[#DCE5E1] bg-white py-2.5 pl-10 pr-4 text-sm text-[#0E2421] outline-none transition placeholder:text-[#7E948F] focus:border-[#052E2B] focus:ring-2 focus:ring-[#D9F976]/60 dark:border-[#1F3A36] dark:bg-[#0E201D] dark:text-[#ECF4F2] dark:placeholder:text-[#6C8C86] dark:focus:border-[#D9F976]"
              />
            </form>

            {/* Actions */}
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {/* Live position indicator */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen(false);
                    setLocOpen((o) => !o);
                  }}
                  className="flex h-9 items-center gap-1.5 rounded-full border border-[#DCE5E1] bg-white px-2.5 text-xs font-semibold text-[#0E2421] transition active:scale-95 hover:border-[#052E2B] sm:h-10 sm:px-3 dark:border-[#1F3A36] dark:bg-[#0E201D] dark:text-[#ECF4F2]"
                  aria-label={`Position en temps réel : ${currentCity}`}
                >
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-[#052E2B] dark:text-[#D9F976]" />
                  <span className="max-w-[90px] truncate sm:max-w-[130px]">
                    {currentCity}
                  </span>
                </button>

                {locOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setLocOpen(false)}
                    />
                    <div className="fixed inset-x-3 top-[calc(env(safe-area-inset-top)+58px)] z-50 overflow-hidden rounded-2xl border border-[#DCE5E1] bg-white p-4 shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-80 dark:border-[#1E3B37] dark:bg-[#0D1E1C]">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`flex h-8 w-8 items-center justify-center rounded-xl ${
                              isSharingLive
                                ? 'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300'
                                : 'bg-[#EAF5DE] text-[#052E2B] dark:bg-[#16332D] dark:text-[#D9F976]'
                            }`}
                          >
                            <LocateFixed className="h-4 w-4" />
                          </span>
                          <div>
                            <p className="text-xs font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                              {isSharingLive ? 'Position en direct active' : 'Position locale'}
                            </p>
                            <p className="text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
                              {currentCity} ·{' '}
                              {userPosition.source === 'gps'
                                ? 'GPS appareil'
                                : userPosition.source === 'manual'
                                ? 'Repère manuel'
                                : 'Centre-ville'}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setLocOpen(false)}
                          className="rounded-full p-1 text-[#6F8580] hover:bg-[#F2F6F4] dark:hover:bg-[#17312E]"
                          aria-label="Fermer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="mt-3 space-y-1.5 rounded-xl bg-[#F4F6F5] p-3 text-xs dark:bg-[#091514]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#5E7470] dark:text-[#8FB0AA]">Ville choisie</span>
                          <span className="font-semibold text-[#0E2421] dark:text-[#ECF4F2]">
                            {currentCity}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#5E7470] dark:text-[#8FB0AA]">Partage position</span>
                          <span className="font-semibold">
                            {isSharingLive ? 'Activé' : 'Désactivé (privé)'}
                          </span>
                        </div>
                        {nearestPharmacyInfo && (
                          <div className="flex items-center justify-between gap-2 border-t border-[#E3EAE6] pt-1.5 dark:border-[#1E3B37]">
                            <span className="text-[#5E7470] dark:text-[#8FB0AA]">Plus proche</span>
                            <span className="truncate font-semibold text-[#052E2B] dark:text-[#D9F976]">
                              {nearestPharmacyInfo.name} · {nearestPharmacyInfo.distanceKm} km
                            </span>
                          </div>
                        )}
                        {activePeersCount > 0 && isSharingLive && (
                          <p className="pt-1 text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
                            Position mise à jour {lastSyncedAtIso ? `(${formatDateTime(lastSyncedAtIso)})` : ''}
                          </p>
                        )}
                      </div>

                      {isOutsideCity && (
                        <p className="mt-2.5 rounded-xl bg-sky-50 px-2.5 py-1.5 text-[10.5px] text-sky-800 dark:bg-sky-950/50 dark:text-sky-200">
                          Position hors zone couverte : centré sur {currentCity} pour vous orienter.
                        </p>
                      )}
                      {gpsError && (
                        <p className="mt-2.5 rounded-xl bg-amber-50 px-2.5 py-1.5 text-[10.5px] text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                          {gpsError}
                        </p>
                      )}

                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => onRefreshLocation()}
                          className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[#DCE5E1] px-3 py-2 text-[11px] font-bold text-[#0E2421] hover:bg-[#F4F6F5] dark:border-[#21403C] dark:text-[#ECF4F2] dark:hover:bg-[#17312E]"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Actualiser
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleLiveLocation()}
                          className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-2 text-[11px] font-bold ${
                            isSharingLive
                              ? 'bg-rose-600 text-white'
                              : 'bg-[#052E2B] text-[#D9F976] dark:bg-[#D9F976] dark:text-[#052E2B]'
                          }`}
                        >
                          {isSharingLive ? (
                            <>
                              <LocateOff className="h-3.5 w-3.5" />
                              Masquer
                            </>
                          ) : (
                            <>
                              <LocateFixed className="h-3.5 w-3.5" />
                              Partager
                            </>
                          )}
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setLocOpen(false);
                          onNavigate('discover');
                        }}
                        className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#EAF5DE] px-3 py-2 text-[11px] font-bold text-[#052E2B] dark:bg-[#16332D] dark:text-[#D9F976]"
                      >
                        <MapPin className="h-3.5 w-3.5" />
                        Voir ma position &amp; officines proches
                      </button>
                    </div>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={onOpenCart}
                className="relative flex h-9 items-center gap-1.5 rounded-full border border-[#DCE5E1] bg-white px-2.5 text-sm font-semibold text-[#052E2B] transition active:scale-95 hover:border-[#052E2B] sm:h-10 sm:gap-2 sm:px-3.5 dark:border-[#1F3A36] dark:bg-[#0E201D] dark:text-[#ECF4F2]"
                aria-label="Ouvrir le panier"
              >
                <ShoppingBag className="h-4 w-4" />
                <span className="hidden sm:inline">Panier</span>
                {cartCount > 0 && (
                  <span className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-[#D9F976] px-1 text-[10px] font-bold text-[#052E2B] sm:h-5 sm:min-w-5 sm:text-[11px]">
                    {cartCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={onToggleTheme}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#DCE5E1] bg-white text-[#314A46] transition active:scale-95 hover:bg-[#EEF3F0] sm:h-10 sm:w-10 dark:border-[#1F3A36] dark:bg-[#0E201D] dark:text-[#D9F976] dark:hover:bg-[#142D29]"
                aria-label={isDark ? 'Activer le mode clair' : 'Activer le mode sombre'}
              >
                {isDark ? <Sun className="h-4 w-4 sm:h-4.5 sm:w-4.5" /> : <Moon className="h-4 w-4 sm:h-4.5 sm:w-4.5" />}
              </button>

              {/* Notifications popover */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setLocOpen(false);
                    setNotifOpen((o) => !o);
                  }}
                  className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#DCE5E1] bg-white text-[#314A46] transition active:scale-95 hover:bg-[#EEF3F0] sm:h-10 sm:w-10 dark:border-[#1F3A36] dark:bg-[#0E201D] dark:text-[#ECF4F2] dark:hover:bg-[#142D29]"
                  aria-label="Notifications"
                >
                  <Bell className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
                  {unreadCount > 0 && (
                    <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white sm:right-2 sm:top-2 sm:h-2.5 sm:w-2.5 dark:ring-[#0E201D]" />
                  )}
                </button>

                {notifOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setNotifOpen(false)}
                    />
                    <div className="fixed inset-x-3 top-[calc(env(safe-area-inset-top)+58px)] z-50 overflow-hidden rounded-2xl border border-[#DCE5E1] bg-white shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-80 dark:border-[#1E3B37] dark:bg-[#0D1E1C]">
                      <div className="flex items-center justify-between border-b border-[#E7EEEC] px-4 py-3 dark:border-[#1E3B37]">
                        <p className="text-sm font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                          Notifications ({unreadCount})
                        </p>
                        {unreadCount > 0 && (
                          <button
                            type="button"
                            onClick={onMarkAllNotificationsRead}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#052E2B] hover:underline dark:text-[#D9F976]"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Tout lire
                          </button>
                        )}
                      </div>
                      {pushPermission && onEnablePush && (
                        <div className="flex items-center justify-between gap-2 border-b border-[#E7EEEC] bg-[#F7FAF8] px-4 py-2 text-[11px] dark:border-[#1E3B37] dark:bg-[#091614]">
                          <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-[#36514C] dark:text-[#A4C1BB]">
                            <BellRing className="h-3.5 w-3.5 shrink-0 text-[#052E2B] dark:text-[#D9F976]" />
                            <span className="truncate">
                              {pushPermission === 'granted'
                                ? 'Alertes push actives'
                                : pushPermission === 'denied'
                                ? 'Push bloquées (navigateur)'
                                : pushPermission === 'ios_install_required'
                                ? 'iOS : ajoutez à l’écran d’accueil'
                                : pushPermission === 'unsupported'
                                ? 'Push non supportées ici'
                                : 'Activer les alertes push'}
                            </span>
                          </span>
                          {pushPermission === 'default' && (
                            <button
                              type="button"
                              onClick={onEnablePush}
                              className="shrink-0 rounded-full bg-[#052E2B] px-2.5 py-1 text-[10px] font-bold text-[#D9F976] hover:bg-[#0B3F3B]"
                            >
                              Activer
                            </button>
                          )}
                          {pushPermission === 'granted' && onTestPush && (
                            <button
                              type="button"
                              onClick={onTestPush}
                              className="shrink-0 rounded-full border border-[#DCE5E1] bg-white px-2.5 py-0.5 text-[10px] font-bold text-[#052E2B] hover:bg-[#EEF3F0] dark:border-[#23433E] dark:bg-[#0F2421] dark:text-[#D9F976]"
                            >
                              Tester
                            </button>
                          )}
                        </div>
                      )}
                      <div className="max-h-80 divide-y divide-[#EEF3F1] overflow-y-auto dark:divide-[#17302C]">
                        {notifications.length === 0 ? (
                          <p className="px-4 py-8 text-center text-xs text-[#6B827D]">
                            Aucune notification pour le moment.
                          </p>
                        ) : (
                          notifications.slice(0, 8).map((n) => (
                            <button
                              key={n.id}
                              type="button"
                              onClick={() => onMarkNotificationRead(n.id)}
                              className={`block w-full px-4 py-3 text-left transition hover:bg-[#F6F9F7] dark:hover:bg-[#132926] ${
                                !n.read ? 'bg-[#F4FAEB]/70 dark:bg-[#122620]' : ''
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <p className="text-xs font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                                  {n.title}
                                </p>
                                {!n.read && (
                                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#052E2B] dark:bg-[#D9F976]" />
                                )}
                              </div>
                              <p className="mt-1 text-xs leading-relaxed text-[#526B66] dark:text-[#96B3AD]">
                                {n.body}
                              </p>
                              <p className="mt-1.5 text-[11px] text-[#7A918C]">
                                {formatDateTime(n.createdAtIso)}
                              </p>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Profile chip */}
              {user ? (
                <div className="hidden items-center gap-2.5 rounded-full border border-[#DCE5E1] bg-white py-1 pl-1 pr-3 sm:flex dark:border-[#1F3A36] dark:bg-[#0E201D]">
                  <img
                    src={IMAGES.pharmacistAvatar}
                    alt={user.displayName}
                    referrerPolicy="no-referrer"
                    className="h-8 w-8 rounded-full object-cover object-top"
                  />
                  <div className="min-w-0 leading-tight">
                    <p className="max-w-28 truncate text-xs font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                      {user.displayName}
                    </p>
                    <p className="max-w-28 truncate text-[11px] text-[#66807B] dark:text-[#8FB0AA]">
                      {isAdmin ? 'Admin' : user.role === 'pharmacist' ? 'Pharmacien' : user.role === 'courier' ? 'Livreur' : 'Patient'}
                    </p>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={onSignIn}
                  className="hidden items-center gap-2 rounded-full bg-[#052E2B] px-4 py-2 text-xs font-bold text-[#D9F976] transition hover:bg-[#0B3F3B] sm:inline-flex dark:bg-[#D9F976] dark:text-[#052E2B]"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span>Connexion</span>
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Main view content */}
        <main className="mx-auto w-full min-w-0 max-w-[1380px] flex-1 overflow-x-clip px-3 pb-[calc(env(safe-area-inset-bottom)+84px)] pt-3 sm:px-5 sm:pt-5 lg:px-7 lg:pb-10">
          {children}

          {/* Semantic public SEO footer with real crawlable links (no private links) */}
          <footer className="mt-10 rounded-3xl border border-[#E3EAE6] bg-white px-5 py-6 text-xs text-[#526B66] dark:border-[#1B3431] dark:bg-[#0D1E1C] dark:text-[#96B3AD]">
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <BrandLogo size="sm" />
                <p className="mt-2.5 leading-relaxed">
                  Recherche de médicaments en pharmacie, paiements adaptés aux pays actifs et 0 %
                  de commission NokaPharma.
                </p>
              </div>
              <nav aria-label="Liens publics">
                <p className="font-bold text-[#0E2421] dark:text-[#ECF4F2]">Plateforme</p>
                <ul className="mt-2 space-y-1.5">
                  <li>
                    <a
                      href="/"
                      onClick={(e) => {
                        if (!onNavigatePath || e.metaKey || e.ctrlKey) return;
                        e.preventDefault();
                        onNavigatePath('/');
                      }}
                      className="hover:text-[#0D5C46] hover:underline dark:hover:text-[#D9F976]"
                    >
                      Recherche médicaments
                    </a>
                  </li>
                  <li>
                    <a
                      href="/pharmacies"
                      onClick={(e) => {
                        if (!onNavigatePath || e.metaKey || e.ctrlKey) return;
                        e.preventDefault();
                        onNavigatePath('/pharmacies');
                      }}
                      className="hover:text-[#0D5C46] hover:underline dark:hover:text-[#D9F976]"
                    >
                      Annuaire des pharmacies
                    </a>
                  </li>
                  <li>
                    <a
                      href="/a-propos"
                      onClick={(e) => {
                        if (!onNavigatePath || e.metaKey || e.ctrlKey) return;
                        e.preventDefault();
                        onNavigatePath('/a-propos');
                      }}
                      className="hover:text-[#0D5C46] hover:underline dark:hover:text-[#D9F976]"
                    >
                      À propos de NokaPharma
                    </a>
                  </li>
                  <li>
                    <a
                      href="/sante"
                      onClick={(e) => {
                        if (!onNavigatePath || e.metaKey || e.ctrlKey) return;
                        e.preventDefault();
                        onNavigatePath('/sante');
                      }}
                      className="hover:text-[#0D5C46] hover:underline dark:hover:text-[#D9F976]"
                    >
                      Urgences &amp; outils santé
                    </a>
                  </li>
                  <li>
                    <a
                      href="/mentions-legales"
                      onClick={(e) => {
                        if (!onNavigatePath || e.metaKey || e.ctrlKey) return;
                        e.preventDefault();
                        onNavigatePath('/mentions-legales');
                      }}
                      className="hover:text-[#0D5C46] hover:underline dark:hover:text-[#D9F976]"
                    >
                      Mentions légales &amp; confidentialité
                    </a>
                  </li>
                </ul>
              </nav>
              <nav aria-label="Pays disponibles">
                <p className="font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                  Pays disponibles ({activeFooterCountries.length})
                </p>
                {activeFooterCountries.length === 0 ? (
                  <p className="mt-2 text-[11px] text-[#6F8580]">
                    Aucun pays ouvert pour le moment.
                  </p>
                ) : (
                  <>
                    <ul className="mt-2 space-y-1.5">
                      {displayedFooterCountries.map((c) => {
                        const path = `/pays/${getCountrySlug(c)}`;
                        return (
                          <li key={c.code}>
                            <a
                              href={path}
                              onClick={(e) => {
                                if (!onNavigatePath || e.metaKey || e.ctrlKey) return;
                                e.preventDefault();
                                onNavigatePath(path);
                              }}
                              className="hover:text-[#0D5C46] hover:underline dark:hover:text-[#D9F976]"
                            >
                              {c.name} ({c.city})
                            </a>
                          </li>
                        );
                      })}
                    </ul>
                    {activeFooterCountries.length > 8 && (
                      <button
                        type="button"
                        onClick={() => setShowAllFooterCountries((v) => !v)}
                        className="mt-2 font-semibold text-[#052E2B] hover:underline dark:text-[#D9F976]"
                      >
                        {showAllFooterCountries
                          ? 'Réduire la liste'
                          : `Voir les ${activeFooterCountries.length} pays`}
                      </button>
                    )}
                  </>
                )}
              </nav>
              <nav aria-label="Catégories de médicaments">
                <p className="font-bold text-[#0E2421] dark:text-[#ECF4F2]">Catégories</p>
                <ul className="mt-2 space-y-1.5">
                  {MEDICATION_CATEGORIES.map((cat) => {
                    const path = `/categories/${getCategorySlug(cat)}`;
                    return (
                      <li key={cat}>
                        <a
                          href={path}
                          onClick={(e) => {
                            if (!onNavigatePath || e.metaKey || e.ctrlKey) return;
                            e.preventDefault();
                            onNavigatePath(path);
                          }}
                          className="hover:text-[#0D5C46] hover:underline dark:hover:text-[#D9F976]"
                        >
                          {cat}
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </nav>
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#EEF3F1] pt-4 text-[11px] text-[#6F8580] dark:border-[#1A312E] dark:text-[#7FA09A]">
              <span>© {new Date().getFullYear()} NokaPharma — Commission NokaPharma : 0 %</span>
              <span className="flex items-center gap-3">
                <a href="/sitemap.xml" className="hover:underline">
                  Plan du site
                </a>
                <a href="/robots.txt" className="hover:underline">
                  Robots
                </a>
              </span>
            </div>
          </footer>
        </main>
      </div>

      {/* iOS-like translucent mobile bottom tab bar */}
      <nav
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-[#DCE5E1]/90 bg-white/92 px-1.5 pb-[max(env(safe-area-inset-bottom),8px)] pt-1.5 backdrop-blur-xl lg:hidden dark:border-[#1D3834] dark:bg-[#091514]/94"
        aria-label="Navigation mobile"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 gap-0.5 sm:gap-1">
          {mobileTabs.map((tab) => {
            const Icon = tab.icon;
            const active = tab.id === 'menu' ? drawerOpen : activeView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (tab.id === 'menu') {
                    setDrawerOpen(true);
                  } else {
                    handleSelect(tab.id);
                  }
                }}
                className={`flex min-h-[46px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 py-1 text-[10px] font-semibold leading-tight transition active:scale-95 ${
                  active
                    ? 'bg-[#D9F976] text-[#052E2B] shadow-xs'
                    : 'text-[#5A726D] hover:bg-[#F1F5F3] dark:text-[#8FB0AA] dark:hover:bg-[#132926]'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 transition-transform sm:h-4.5 sm:w-4.5 ${active ? 'scale-105' : ''}`} />
                <span className="max-w-full truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
