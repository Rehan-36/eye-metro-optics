import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Header } from './Header';
import { Footer } from './Footer';
import { SelectedFramesDrawer } from '@/components/eyewear/SelectedFramesDrawer';
import { FrameOrderIntentModal } from '@/components/eyewear/FrameOrderIntentModal';
import { FloatingWhatsAppButton } from './FloatingWhatsAppButton';
import { ContactSection } from '@/pages/public/ContactPage';

export function MainLayout() {
  const { pathname, hash } = useLocation();
  const isLoginPage = pathname === '/login';

  useEffect(() => {
    if (!hash) return undefined;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [hash, pathname]);

  return (
    <div className="flex min-h-screen flex-col bg-[#F4EDE0] text-[#3B352F]">
      <Header />
      <main className={pathname.startsWith('/admin') ? 'flex-1' : 'storefront-main flex-1'}>
        <Outlet />
      </main>
      {pathname === '/' ? <ContactSection compact /> : null}
      <Footer minimal={isLoginPage} />
      <SelectedFramesDrawer />
      <FrameOrderIntentModal />
      <FloatingWhatsAppButton />
    </div>
  );
}
