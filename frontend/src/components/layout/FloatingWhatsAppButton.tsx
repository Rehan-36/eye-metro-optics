import { MessageCircle, Phone } from 'lucide-react';
import { WHATSAPP_URL } from '@/lib/showroom-contact';

export function FloatingWhatsAppButton() {
  return (
    <a
      aria-label="Chat with Eye Metro Optics on WhatsApp"
      className="fixed bottom-5 right-5 z-40 inline-flex h-14 w-14 items-center justify-center rounded-full bg-[#25D366] text-white shadow-elevated transition hover:scale-105 hover:bg-[#1ebe57] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366] focus-visible:ring-offset-2"
      href={WHATSAPP_URL}
      rel="noreferrer"
      target="_blank"
    >
      <MessageCircle aria-hidden="true" className="h-7 w-7" strokeWidth={2.2} />
      <Phone aria-hidden="true" className="absolute h-3.5 w-3.5" strokeWidth={2.8} />
    </a>
  );
}
