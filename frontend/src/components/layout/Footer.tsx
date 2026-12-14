import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, MapPin, MessageCircle, ShieldCheck } from 'lucide-react';
import { doc, onSnapshot } from 'firebase/firestore';
import { PREVIEW_SHOWROOM_CONFIG } from '@/data/devPreviewFixtures';
import { WHATSAPP_MESSAGE_URL, SHOWROOM_HOURS, SHOWROOM_PHONE } from '@/lib/showroom-contact';
import { db, isFirebaseConfigured } from '@/lib/firebase';

const defaultContact = {
  address: PREVIEW_SHOWROOM_CONFIG.addressDisplay,
  openingHours: SHOWROOM_HOURS,
  contactNumber: SHOWROOM_PHONE,
  whatsappBusinessLink: WHATSAPP_MESSAGE_URL,
};

export function Footer({ minimal = false }: { minimal?: boolean }) {
  const [contact, setContact] = useState(defaultContact);

  useEffect(() => {
    if (!isFirebaseConfigured || minimal) return;
    return onSnapshot(doc(db, 'showroomSettings', 'current'), (snapshot) => {
      if (!snapshot.exists()) return;
      const data = snapshot.data();
      setContact({
        address: typeof data.address === 'string' ? data.address : defaultContact.address,
        openingHours: typeof data.openingHours === 'string' ? data.openingHours : defaultContact.openingHours,
        contactNumber: typeof data.contactNumber === 'string' ? data.contactNumber : defaultContact.contactNumber,
        whatsappBusinessLink: typeof data.whatsappBusinessLink === 'string' && data.whatsappBusinessLink
          ? data.whatsappBusinessLink
          : defaultContact.whatsappBusinessLink,
      });
    }, (error: unknown) => {
      console.error('Showroom footer details could not be loaded', error);
    });
  }, [minimal]);

  if (minimal) {
    return (
      <footer className="border-t border-[#E3D8C6]/20 bg-[#1E1B18] text-ivory-200">
        <div className="container-editorial flex flex-col items-center justify-between gap-2 py-5 text-xs sm:flex-row">
          <Link to="/" className="font-display text-base font-semibold text-white">
            Eye Metro Optics
          </Link>
          <p>© {new Date().getFullYear()} Eye Metro Optics. All rights reserved.</p>
        </div>
      </footer>
    );
  }

  return (
    <footer className="border-t border-[#E3D8C6]/20 bg-[#1E1B18] text-ivory-200">
      <div className="container-editorial py-14">
        <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-4">
            <div>
              <h3 className="font-display text-2xl font-semibold text-white">Eye Metro Optics</h3>
              <p className="mt-1 text-xs uppercase tracking-[0.18em] text-bronze-500">
                Modern Eyewear &amp; Eye Care Experience
              </p>
            </div>
            <p className="text-sm leading-relaxed text-charcoal-400">
              A physical optical showroom and eye-care destination. Discover curated frames online,
              try them virtually, order frame-only pieces for local handover, or book your
              in-store prescription consultation.
            </p>
          </div>

          <div>
            <h4 className="text-xs font-semibold uppercase tracking-widest text-white">
              Eyewear &amp; Services
            </h4>
            <ul className="mt-4 space-y-2.5 text-sm text-charcoal-400">
              <li><Link to="/eyewear" className="transition hover:text-white">Shop All Eyewear</Link></li>
              <li><Link to="/eyewear?type=EYEGLASSES" className="transition hover:text-white">Eyeglasses &amp; Prescription Frames</Link></li>
              <li><Link to="/eyewear?type=SUNGLASSES" className="transition hover:text-white">Sunglasses</Link></li>
              <li><Link to="/try-on" className="transition hover:text-white">Virtual Try-On</Link></li>
              <li><Link to="/eye-care" className="transition hover:text-white">Eye Checkup Appointments</Link></li>
              <li><Link to="/offers" className="transition hover:text-white">Eye-Care &amp; Eyewear Offers</Link></li>
            </ul>
          </div>

          <div>
            <h4 className="text-xs font-semibold uppercase tracking-widest text-white">
              Showroom Information
            </h4>
            <ul className="mt-4 space-y-3 text-sm text-charcoal-400">
              <li className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-bronze-500" />
                <span>{contact.address}</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-bronze-500" />
                <span>{contact.openingHours}</span>
              </li>
              <li className="flex items-start gap-2.5">
                <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-bronze-500" />
                <span>
                  <a className="transition hover:text-white" href={`tel:${contact.contactNumber.replace(/[^\d+]/g, '')}`}>
                    {contact.contactNumber}
                  </a>
                  <br />
                  <a className="transition hover:text-white" href={contact.whatsappBusinessLink} rel="noreferrer" target="_blank">
                    Chat with us on WhatsApp for frame and appointment enquiries.
                  </a>
                </span>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-xs font-semibold uppercase tracking-widest text-white">
              How Ordering Works
            </h4>
            <div className="mt-4 space-y-3 rounded-2xl border border-charcoal-800 bg-charcoal-900/70 p-4 text-xs leading-relaxed text-charcoal-400">
              <div className="flex items-center gap-2 font-semibold text-ivory-100">
                <ShieldCheck className="h-4 w-4 text-bronze-500" />
                <span>Offline Handover &amp; In-Store Fitting</span>
              </div>
              <p>
                <strong className="text-ivory-100">Frame-Only Orders:</strong> Pay offline at
                doorstep delivery or showroom counter. No online payment required.
              </p>
              <p>
                <strong className="text-ivory-100">Prescription Spectacles:</strong> Submit a
                showroom booking request. Lens selection, power check, and final quotation happen
                in person at our showroom.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-charcoal-800 pt-6 text-xs text-charcoal-500 sm:flex-row">
          <p>© {new Date().getFullYear()} Eye Metro Optics. All rights reserved.</p>
          <div className="flex items-center gap-5">
            <Link to="/showroom" className="hover:text-ivory-200">Our Showroom</Link>
            <Link to="/contact" className="hover:text-ivory-200">Contact Us</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
