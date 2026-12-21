import { lazy, Suspense, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { StorefrontProvider } from '@/context/StorefrontContext';
import { AuthProvider } from '@/context/AuthContext';
import { MainLayout } from '@/components/layout/MainLayout';
import { HomePage } from '@/pages/public/HomePage';
import { CataloguePage } from '@/pages/public/CataloguePage';
import { ProductDetailPage } from '@/pages/public/ProductDetailPage';
import { WishlistPreviewPage } from '@/pages/public/WishlistPreviewPage';
import { ShowroomPage } from '@/pages/public/ShowroomPage';
import { LoginPage } from '@/pages/public/LoginPage';
import { CustomerAccountPage } from '@/pages/public/CustomerAccountPage';
import { ShowroomBookingPage } from '@/pages/public/ShowroomBookingPage';
import { EyeCarePage } from '@/pages/public/EyeCarePage';
import { EyeCheckupPage } from '@/pages/public/EyeCheckupPage';
import { OffersPage } from '@/pages/public/OffersPage';
import { PrescriptionLensesPage } from '@/pages/public/PrescriptionLensesPage';
import { AdminDashboardPage } from '@/pages/admin/AdminDashboardPage';
import { useAuth } from '@/context/AuthContext';

const VirtualTryOnPage = lazy(() =>
  import('@/pages/public/VirtualTryOnPage').then((module) => ({
    default: module.VirtualTryOnPage,
  })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: 1,
    },
  },
});

function ProtectedAdminRoute() {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    user,
    profile,
    adminVerified,
    loading,
    error: authError,
    logout,
    clearError,
    verifyAdminAccess,
  } = useAuth();
  const [accessError, setAccessError] = useState('');
  const [verificationTimedOut, setVerificationTimedOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [adminVerificationState, setAdminVerificationState] = useState<'pending' | 'verified' | 'failed'>('pending');

  useEffect(() => {
    if (loading) return undefined;
    if (!user || profile?.role !== 'ADMIN') {
      setAccessError('');
      setAdminVerificationState('failed');
      setVerificationTimedOut(false);
      return undefined;
    }
    let active = true;
    setAdminVerificationState('pending');
    void verifyAdminAccess().then((verified) => {
      if (!active) return;
      setAdminVerificationState(verified ? 'verified' : 'failed');
      setAccessError('');
    });
    return () => {
      active = false;
    };
  }, [loading, user?.uid, profile?.role, verifyAdminAccess]);

  useEffect(() => {
    if (!loading && adminVerificationState !== 'pending') {
      setVerificationTimedOut(false);
      return undefined;
    }
    const timeout = window.setTimeout(() => setVerificationTimedOut(true), 15_000);
    return () => window.clearTimeout(timeout);
  }, [loading, adminVerificationState]);

  const retryVerification = () => {
    clearError();
    window.location.reload();
  };

  const switchAccount = async () => {
    setSigningOut(true);
    setAccessError('');
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch (logoutError) {
      console.error('Could not sign out from the admin access screen', logoutError);
      setAccessError('Sign out could not be completed. Please retry or refresh the page.');
    } finally {
      setSigningOut(false);
    }
  };

  const verificationError = accessError || (
    authError && (!profile || loading || adminVerificationState === 'failed')
      ? authError
      : ''
  );
  if ((loading || adminVerificationState === 'pending')
    && !verificationTimedOut
    && !verificationError) {
    return (
      <main className="min-h-screen bg-[#FAF8F5] p-5 sm:p-8">
        <div className="mx-auto max-w-7xl animate-pulse space-y-6">
          <div className="h-12 w-64 rounded-xl bg-white" />
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => <div key={index} className="h-36 rounded-2xl bg-white" />)}
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="h-72 rounded-2xl bg-white" />
            <div className="h-72 rounded-2xl bg-white" />
          </div>
        </div>
      </main>
    );
  }
  if (loading || adminVerificationState === 'pending' || verificationTimedOut || verificationError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#FAF8F5] px-5 py-12">
        <section className="w-full max-w-lg rounded-3xl border border-[#E8E2D8] bg-white p-8 text-center shadow-[0_16px_50px_-24px_rgba(20,20,19,0.22)]">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-xl text-amber-900">!</div>
          <p className="mt-5 text-xs font-semibold uppercase tracking-[0.2em] text-[#92744B]">Eye Metro Optics</p>
          <h1 className="mt-2 font-serif text-3xl font-semibold text-[#141413]">Admin access could not load</h1>
          <p className="mt-3 text-sm leading-6 text-[#6D6B66]">
            {verificationError || 'Authentication or your administrator profile is taking longer than expected. Check your connection and try again.'}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              className="inline-flex h-11 items-center rounded-full bg-[#141413] px-5 text-sm font-medium text-white hover:bg-[#292824]"
              onClick={retryVerification}
              type="button"
            >
              Retry
            </button>
            <button
              className="inline-flex h-11 items-center rounded-full border border-[#D9D3CA] px-5 text-sm font-medium text-[#302F2B] hover:bg-[#FAF8F5] disabled:opacity-60"
              disabled={signingOut}
              onClick={() => void switchAccount()}
              type="button"
            >
              {signingOut ? 'Signing out…' : 'Sign Out / Switch Account'}
            </button>
          </div>
        </section>
      </main>
    );
  }
  if (
    adminVerificationState !== 'verified'
    || !adminVerified
    || profile?.role !== 'ADMIN'
    || !user
    || user.uid !== profile.uid
  ) {
    if (!user) return <Navigate to="/admin/login" replace />;
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#FAF8F5] px-5 py-12">
        <section className="w-full max-w-lg rounded-3xl border border-[#E8E2D8] bg-white p-8 text-center shadow-[0_16px_50px_-24px_rgba(20,20,19,0.22)]">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#F8E9E8] text-xl text-[#A14742]">!</div>
          <p className="mt-5 text-xs font-semibold uppercase tracking-[0.2em] text-[#92744B]">Eye Metro Optics</p>
          <h1 className="mt-2 font-serif text-3xl font-semibold text-[#141413]">Restricted access</h1>
          <p className="mt-3 text-sm leading-6 text-[#6D6B66]">
            This workspace is available to active showroom administrators only.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link to="/" className="inline-flex h-11 items-center rounded-full bg-[#141413] px-5 text-sm font-medium text-white hover:bg-[#292824]">
              Return to storefront
            </Link>
            <Link to="/login" className="inline-flex h-11 items-center rounded-full border border-[#D9D3CA] px-5 text-sm font-medium text-[#302F2B] hover:bg-[#FAF8F5]">
              Go to login
            </Link>
          </div>
        </section>
      </main>
    );
  }
  return location.pathname.endsWith('/tools') ? <Navigate to="/admin" replace /> : <AdminDashboardPage />;
}

function ProtectedAccountRoute() {
  const { user, profile, adminVerified, loading } = useAuth();
  if (loading) {
    return <div className="container-editorial py-16 text-center text-sm text-charcoal-600">Loading...</div>;
  }
  if (profile?.role === 'ADMIN' && adminVerified && user?.uid === profile.uid) {
    return <Navigate to="/admin" replace />;
  }
  if (profile?.role !== 'CUSTOMER' || !user || user.uid !== profile.uid) {
    return <Navigate to="/login" replace />;
  }
  return <CustomerAccountPage />;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <StorefrontProvider>
        <AuthProvider>
          <BrowserRouter
            future={{
              v7_startTransition: true,
              v7_relativeSplatPath: true,
            }}
          >
            <Routes>
              <Route element={<MainLayout />}>
                <Route path="/" element={<HomePage />} />
                <Route path="/eyewear" element={<CataloguePage />} />
                <Route path="/products/:slug" element={<ProductDetailPage />} />
                <Route path="/wishlist" element={<WishlistPreviewPage />} />
                <Route
                  path="/try-on"
                  element={
                    <Suspense
                      fallback={
                        <div className="container-editorial py-16 text-center text-sm text-charcoal-600">
                          Loading page...
                        </div>
                      }
                    >
                      <VirtualTryOnPage />
                    </Suspense>
                  }
                />
                <Route path="/book-visit" element={<ShowroomBookingPage />} />
                <Route path="/book-checkup" element={<EyeCheckupPage />} />
                <Route path="/eye-care" element={<EyeCarePage />} />
                <Route path="/offers" element={<OffersPage />} />
                <Route path="/prescription-lenses" element={<PrescriptionLensesPage />} />
                <Route path="/showroom" element={<ShowroomPage />} />
                <Route path="/contact" element={<Navigate to="/#contact" replace />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/account" element={<ProtectedAccountRoute />} />
              </Route>
              <Route path="/admin/login" element={<LoginPage adminOnly />} />
              <Route path="/admin/*" element={<ProtectedAdminRoute />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </StorefrontProvider>
    </QueryClientProvider>
  );
}

export default App;
