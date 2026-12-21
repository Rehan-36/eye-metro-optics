import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Briefcase,
  ChevronDown,
  Heart,
  LoaderCircle,
  LogOut,
  Menu,
  Search,
  User,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { PREVIEW_PRODUCTS } from '@/data/devPreviewFixtures';
import { useStorefront } from '@/context/StorefrontContext';
import { formatFirebaseError, logFirebaseError } from '@/lib/firebase-error';
import { getPublishedFrameProducts } from '@/lib/frames';
import { cn, formatInr } from '@/lib/utils';
import { isFirebaseConfigured } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { AccountAvatar } from '@/components/ui/AccountAvatar';
import { Modal } from '@/components/ui/Modal';
import { CustomerAccountPage } from '@/pages/public/CustomerAccountPage';

interface SearchProduct {
  id: string;
  name: string;
  brand: string;
  frameCode: string;
  frameShape: string;
  frameColour: string;
  categoryName: string;
  categories?: string[];
  audience: string;
  eyewearType: string;
  eyewearTypes?: string[];
  supportsPrescription?: boolean;
  isNewArrival: boolean;
  isBestSeller: boolean;
  isTrending: boolean;
  frameOnlyPriceInr: number;
  images: Array<{ imageUrl: string }>;
  slug: string;
}

const NAV_ITEMS = [
  { label: 'Home', to: '/' },
  { label: 'Shop Eyewear', to: '/eyewear' },
  { label: 'Sunglasses', to: '/eyewear?type=SUNGLASSES' },
  { label: 'Prescription Glasses', to: '/prescription-lenses?view=prescription' },
  { label: 'Contact Lenses', to: '/prescription-lenses?view=contact' },
  { label: 'Our Showroom', to: '/showroom' },
  { label: 'Offers & Benefits', to: '/offers' },
  { label: 'Contact', to: '/contact' },
];

export function Header() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, profile, adminVerified, loading: authLoading, logout } = useAuth();
  const adminNameCandidates = [
    user?.displayName,
    profile?.fullName,
    user?.email?.split('@')[0],
  ].map((name) => name?.trim() ?? '');
  const adminName = profile?.role === 'ADMIN'
    ? adminNameCandidates.find((name) => name.length > 0
      && name.toLowerCase() !== 'admin'
      && name.toLowerCase() !== 'administrator') ?? profile.fullName
    : profile?.fullName ?? '';
  const { selectedFrames, wishlistIds, setIsTrayOpen } = useStorefront();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [prescriptionMenuOpen, setPrescriptionMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountError, setAccountError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchError, setSearchError] = useState('');
  const [searchProducts, setSearchProducts] = useState<SearchProduct[]>(
    PREVIEW_PRODUCTS.map((product) => ({ ...product, brand: product.brand ?? '' })),
  );

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    let active = true;
    void getPublishedFrameProducts()
      .then((products) => {
        if (!active) return;
        setSearchProducts(products.map((product) => ({
          ...product,
          brand: product.brand ?? '',
          images: product.images.map(({ imageUrl }) => ({ imageUrl })),
        })));
      })
      .catch((error: unknown) => {
        logFirebaseError('Could not load published frames for search', error);
        if (active) setSearchError(formatFirebaseError(error, 'Frame suggestions could not be loaded.'));
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!profile) {
      setAccountOpen(false);
      setAccountError('');
    }
  }, [profile]);

  const suggestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return searchProducts.filter((p) =>
      [
        p.name,
        p.brand ?? '',
        p.frameCode,
        p.frameShape,
        p.frameColour,
        p.categoryName,
        ...(p.categories ?? []),
        p.audience,
        p.eyewearType,
        ...(p.eyewearTypes ?? []),
        p.supportsPrescription ? 'prescription lenses eligible' : '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(q),
    ).slice(0, 5);
  }, [searchQuery, searchProducts]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    setSearchOpen(false);
    setMobileMenuOpen(false);
    const destination = trimmed ? `/eyewear?q=${encodeURIComponent(trimmed)}` : '/eyewear';
    const backTo = `${location.pathname}${location.search}${location.hash}`;
    navigate(destination, trimmed ? { state: { backTo } } : undefined);
  };
  const handleAccountLogout = async () => {
    setAccountError('');
    try {
      await logout();
      setAccountOpen(false);
      navigate('/', { replace: true });
    } catch (error) {
      logFirebaseError('Could not log out from the account panel', error);
      setAccountError(formatFirebaseError(error, 'Logout could not be completed. Please try again.'));
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#D5C5AA] bg-[#F4EDE0]/95 backdrop-blur-md">
      {/* Subtle Business Model Clarity Strip */}
      <div className="bg-[#1E1B18] px-4 py-1.5 text-center text-[11px] tracking-wide text-[#FBF8F3]">
        <span>Physical Optical Showroom &amp; Eye Care</span>
        <span className="mx-2 text-bronze-500">•</span>
        <span>Frame-Only Orders: Pay Offline at Handover</span>
        <span className="hidden sm:inline">
          <span className="mx-2 text-bronze-500">•</span>
          <span>Prescription Glasses: Fitted In-Store</span>
        </span>
      </div>

      <div className="container-editorial">
        <div className="flex h-16 items-center justify-between gap-2 lg:h-20 lg:gap-4">
          {/* Left: Mobile Trigger + Brand */}
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#D5C5AA] text-charcoal-900 transition hover:bg-[#EAE0CE] lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4 sm:h-5 sm:w-5" />
            </button>

            <Link to="/" className="group inline-flex min-w-0 items-center">
              <img
                alt="Metro Optics — Your Vision, Our Priority"
                className="h-auto max-h-6 w-auto max-w-full object-contain mix-blend-multiply"
                src="/images/metro-optics-logo.png"
              />
            </Link>
          </div>

          {/* Right Utility Actions */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-2.5">
            {!authLoading && adminVerified && profile?.role === 'ADMIN' ? (
              <Link
                to="/admin"
                className="inline-flex h-9 items-center rounded-full bg-[#1E1B18] px-3 text-xs font-semibold text-[#FBF8F3] shadow-sm transition hover:bg-[#2B2621] sm:h-10 sm:px-4"
              >
                Back to Admin
              </Link>
            ) : null}
            <button
              type="button"
              onClick={() => setSearchOpen((v) => !v)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#D5C5AA] bg-white text-xs font-medium text-charcoal-700 transition hover:border-charcoal-900/30 hover:text-charcoal-950 sm:h-10 sm:w-auto sm:gap-2 sm:px-3.5"
              aria-label="Search frames"
            >
              <Search className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">Search frames...</span>
            </button>

            <button
              type="button"
              onClick={() => setIsTrayOpen(true)}
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#D5C5AA] bg-white text-xs font-medium text-charcoal-800 transition hover:border-charcoal-900/30 hover:bg-[#FCFBF8] sm:h-10 sm:w-auto sm:gap-1.5 sm:px-3"
              aria-label="My Selected Frames for showroom visit"
            >
              <Briefcase className="h-4 w-4 shrink-0" />
              <span className="hidden md:inline">Visit Tray</span>
              {selectedFrames.length > 0 ? (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-bronze-600 px-1 text-[10px] font-bold text-white sm:h-5 sm:min-w-5 sm:px-1.5">
                  {selectedFrames.length}
                </span>
              ) : null}
            </button>

            <Link
              to="/wishlist"
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#D5C5AA] bg-white text-charcoal-800 transition hover:border-charcoal-900/30 hover:bg-[#FCFBF8] sm:h-10 sm:w-10"
              aria-label="Wishlist"
            >
              <Heart className="h-4 w-4 shrink-0" />
              {wishlistIds.length > 0 ? (
                <span className="absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-charcoal-950 px-1 text-[10px] font-bold text-white">
                  {wishlistIds.length}
                </span>
              ) : null}
            </Link>

            {profile ? (
              <button
                type="button"
                onClick={() => {
                  setAccountError('');
                  setAccountOpen(true);
                }}
                aria-haspopup="dialog"
                aria-expanded={accountOpen}
                aria-label="Open My Account"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#2D2D2D] bg-[#141414] p-1 text-white transition hover:-translate-y-0.5 hover:border-[#555555] hover:bg-[#202020] sm:h-10 sm:w-10 md:w-auto md:gap-2 md:pl-1.5 md:pr-3"
              >
                <AccountAvatar
                  className="h-7 w-7 text-xs"
                  name={adminName}
                  photoUrl={profile.photoUrl}
                />
                <span className="hidden text-xs font-semibold text-white md:inline">My Account</span>
              </button>
            ) : authLoading ? (
              <button
                aria-label="Loading account"
                aria-busy="true"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#D5C5AA] bg-white text-charcoal-700 sm:h-10 sm:w-10"
                disabled
                type="button"
              >
                <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
              </button>
            ) : (
              <Link
                to="/login"
                aria-label="Login"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#2D2D2D] bg-[#141414] text-white transition hover:-translate-y-0.5 hover:border-[#555555] hover:bg-[#202020] sm:h-10 sm:w-auto sm:gap-1.5 sm:px-3"
              >
                <User className="h-4 w-4 shrink-0" />
                <span className="hidden text-xs font-semibold sm:inline">Login</span>
              </Link>
            )}
          </div>
        </div>

        {/* Desktop Primary Navigation Row */}
        <nav
          aria-label="Main navigation"
          className="hidden items-center justify-between border-t border-[#D5C5AA] py-2.5 lg:flex"
        >
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            {NAV_ITEMS.map((item) =>
              item.label === 'Prescription Glasses' ? (
                <div className="relative" key={item.label}>
                  <button
                    className="inline-flex items-center gap-1 whitespace-nowrap text-[13px] font-medium text-charcoal-700 transition-colors hover:text-charcoal-950"
                    onClick={() => setPrescriptionMenuOpen((open) => !open)}
                    type="button"
                  >
                    {item.label}
                    <ChevronDown className={`h-3.5 w-3.5 transition-transform ${prescriptionMenuOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {prescriptionMenuOpen ? (
                    <div className="absolute left-0 top-[calc(100%+10px)] z-50 min-w-[180px] rounded-xl border border-[#C8B494] bg-[#EAE0CE] p-1.5 shadow-[0_12px_32px_-20px_rgba(24,24,27,0.35)]">
                      {(['Men', 'Women', 'Kids'] as const).map((audience) => (
                        <Link
                          className="block rounded-lg px-3 py-2 text-[13px] font-medium text-charcoal-700 hover:bg-[#FAF7F2] hover:text-charcoal-950"
                          key={audience}
                          onClick={() => setPrescriptionMenuOpen(false)}
                          to={`/prescription-lenses?view=prescription&audience=${audience.toUpperCase()}`}
                        >
                          {audience}
                        </Link>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : (
                <NavLink
                  key={item.label}
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) =>
                    cn(
                      'whitespace-nowrap text-[13px] font-medium transition-colors',
                      isActive && !item.to.includes('?')
                        ? 'text-bronze-700'
                        : 'text-charcoal-700 hover:text-charcoal-950',
                    )
                  }
                >
                  {item.label}
                </NavLink>
              ),
            )}
          </div>
        </nav>
      </div>

      {/* Expandable Search + Autocomplete Bar */}
      <AnimatePresence>
        {searchOpen ? (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden border-t border-[#D5C5AA] bg-[#FCFBF8]"
          >
            <div className="container-editorial py-4">
              <form onSubmit={handleSearchSubmit} className="relative flex items-center gap-2">
                <Search className="pointer-events-none absolute left-4 h-4 w-4 text-charcoal-400" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by frame code (e.g. EM-1625), round eyeglasses, black sunglasses, men's frames..."
                  className="h-11 w-full rounded-full border border-[#E2D7C5] bg-[#FCFBF8] pl-11 pr-24 text-sm text-[#1A1714] placeholder:text-charcoal-400 focus:border-charcoal-900 focus:outline-none"
                  autoFocus
                />
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="mr-1 rounded-full px-2.5 py-1 text-xs font-medium text-charcoal-500 hover:bg-ivory-200"
                  >
                    Clear
                  </button>
                ) : null}
                <button
                  type="submit"
                  className="rounded-full bg-[#1E1B18] px-5 py-2.5 text-xs font-semibold text-[#FBF8F3] hover:bg-[#2B2621]"
                >
                  Search
                </button>
                <button
                  type="button"
                  onClick={() => setSearchOpen(false)}
                  className="rounded-full p-2 text-charcoal-500 hover:bg-ivory-200"
                  aria-label="Close search"
                >
                  <X className="h-4 w-4" />
                </button>
              </form>

              {suggestions.length > 0 ? (
                <div className="mt-3 divide-y divide-ivory-200 rounded-2xl border border-[#D5C5AA] bg-[#FCFBF8]">
                  {suggestions.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        navigate(`/products/${item.slug}`);
                      }}
                      className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-ivory-200/70"
                    >
                      <div className="flex items-center gap-3">
                        <img
                          src={item.images[0]?.imageUrl}
                          alt={item.name}
                          className="h-10 w-14 rounded-lg border border-[#E2D7C5] object-cover"
                        />
                        <div>
                          <p className="text-sm font-medium text-charcoal-950">{item.name}</p>
                          <p className="text-xs text-charcoal-500">
                            {item.frameCode} • {item.frameShape} • {item.frameColour}
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-charcoal-900">
                        {formatInr(item.frameOnlyPriceInr)}{' '}
                        <span className="font-normal text-charcoal-500">(Frame Only)</span>
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
              {searchError ? <p role="alert" className="mt-2 text-xs text-red-700">{searchError}</p> : null}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Mobile Navigation Drawer (Portaled to body so header backdrop-blur never clips fixed height) */}
      {typeof document !== 'undefined'
        ? createPortal(
            <AnimatePresence>
              {mobileMenuOpen ? (
                <div className="fixed inset-0 z-50 lg:hidden">
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={() => setMobileMenuOpen(false)}
                    className="fixed inset-0 bg-charcoal-950/55"
                  />
                  <motion.aside
                    initial={{ x: '-100%' }}
                    animate={{ x: 0 }}
                    exit={{ x: '-100%' }}
                    transition={{ type: 'tween', duration: 0.22 }}
                    className="fixed inset-y-0 left-0 flex h-full w-80 max-w-[85vw] flex-col bg-[#F4EDE0] p-5 shadow-elevated"
                    aria-label="Mobile navigation drawer"
                  >
                    <div className="flex items-center justify-between border-b border-[#D5C5AA] pb-4">
                      <span className="font-display text-xl font-semibold text-charcoal-950">
                        Metro Optics
                      </span>
                      <button
                        type="button"
                        onClick={() => setMobileMenuOpen(false)}
                        className="rounded-full p-2 text-charcoal-600 hover:bg-ivory-200"
                        aria-label="Close navigation menu"
                      >
                        <X className="h-5 w-5" />
                      </button>
                    </div>

                    <form onSubmit={handleSearchSubmit} className="mt-4 flex gap-2">
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search frames or code..."
                        className="h-10 min-w-0 flex-1 rounded-full border border-[#D5C5AA] bg-white px-4 text-sm text-[#1A1714] focus:border-charcoal-900 focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="shrink-0 rounded-full bg-[#1E1B18] px-4 text-xs font-medium text-[#FBF8F3]"
                      >
                        Go
                      </button>
                    </form>

                    <div className="mt-5 flex-1 space-y-1 overflow-y-auto">
                      {NAV_ITEMS.map((item) =>
                        item.label === 'Prescription Glasses' ? (
                          <div key={item.label}>
                            <button
                              className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium text-charcoal-800 transition hover:bg-ivory-200"
                              onClick={() => setPrescriptionMenuOpen((open) => !open)}
                              type="button"
                            >
                              {item.label}
                              <ChevronDown className={`h-4 w-4 transition-transform ${prescriptionMenuOpen ? 'rotate-180' : ''}`} />
                            </button>
                            {prescriptionMenuOpen ? (
                              <div className="ml-3 border-l border-[#E2D7C5] pl-3">
                                {(['Men', 'Women', 'Kids'] as const).map((audience) => (
                                  <Link
                                    className="block rounded-xl px-3 py-2 text-sm text-charcoal-700 transition hover:bg-ivory-200"
                                    key={audience}
                                    onClick={() => {
                                      setPrescriptionMenuOpen(false);
                                      setMobileMenuOpen(false);
                                    }}
                                    to={`/prescription-lenses?view=prescription&audience=${audience.toUpperCase()}`}
                                  >
                                    {audience}
                                  </Link>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <Link
                            key={item.label}
                            to={item.to}
                            onClick={() => setMobileMenuOpen(false)}
                            className="block rounded-xl px-3 py-2.5 text-sm font-medium text-charcoal-800 transition hover:bg-ivory-200"
                          >
                            {item.label}
                          </Link>
                        ),
                      )}
                    </div>

                    <div className="border-t border-[#E2D7C5] pt-4">
                      {profile ? (
                        <button
                          className="flex w-full items-center justify-center gap-2 rounded-full bg-[#1E1B18] py-2.5 text-sm font-medium text-[#FBF8F3]"
                          onClick={() => {
                            setMobileMenuOpen(false);
                            setAccountError('');
                            setAccountOpen(true);
                          }}
                          type="button"
                        >
                          <AccountAvatar
                            className="h-7 w-7 text-xs"
                            name={adminName}
                            photoUrl={profile.photoUrl}
                          />
                          <span>My Account</span>
                        </button>
                      ) : authLoading ? (
                        <div className="flex justify-center py-2.5 text-charcoal-700">
                          <LoaderCircle aria-label="Loading account" className="h-5 w-5 animate-spin" />
                        </div>
                      ) : (
                        <Link
                          to="/login"
                          onClick={() => setMobileMenuOpen(false)}
                          className="flex w-full items-center justify-center gap-2 rounded-full bg-[#1E1B18] py-2.5 text-sm font-medium text-[#FBF8F3]"
                        >
                          <User className="h-4 w-4" />
                          <span>Login</span>
                        </Link>
                      )}
                    </div>
                  </motion.aside>
                </div>
              ) : null}
            </AnimatePresence>,
            document.body,
          )
        : null}

      <Modal
        isOpen={accountOpen}
        onClose={() => setAccountOpen(false)}
        title="My Account"
        subtitle={profile ? adminName : undefined}
        maxWidthClass="max-w-lg"
        portal
      >
        {profile?.role === 'CUSTOMER' ? (
          <CustomerAccountPage embedded onClose={() => setAccountOpen(false)} />
        ) : profile?.role === 'ADMIN' ? (
          <div className="space-y-5">
            <div className="flex items-center gap-4 rounded-2xl border border-[#E3D7C3] bg-white p-5">
              <AccountAvatar
                className="h-14 w-14 text-xl"
                name={adminName}
                photoUrl={profile.photoUrl}
              />
              <div className="min-w-0">
                <h3 className="font-display text-xl font-semibold text-[#1A1714]">{adminName}</h3>
                <p className="mt-1 break-all text-sm text-charcoal-600">{profile.email || profile.authEmail}</p>
                <p className="mt-2 text-xs font-bold tracking-wider text-[#9A5B13]">ADMIN</p>
              </div>
            </div>
            {adminVerified ? (
              <Link
                className="flex w-full items-center justify-center rounded-xl bg-[#1E1B18] px-4 py-3 text-sm font-semibold text-[#F9F6F0] transition hover:bg-[#342E28]"
                onClick={() => setAccountOpen(false)}
                to="/admin"
              >
                Admin Console
              </Link>
            ) : null}
            {accountError ? (
              <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">{accountError}</p>
            ) : null}
            <button
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#2D2D2D] bg-[#111111] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#252525]"
              onClick={() => void handleAccountLogout()}
              type="button"
            >
              <LogOut aria-hidden="true" className="h-4 w-4" />
              Logout
            </button>
          </div>
        ) : null}
      </Modal>
    </header>
  );
}
