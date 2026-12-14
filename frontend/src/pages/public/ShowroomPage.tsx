import { useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { Clock3, MapPin, MessageCircle, Navigation } from 'lucide-react';
import { PREVIEW_SHOWROOM_CONFIG } from '@/data/devPreviewFixtures';
import { Button } from '@/components/ui/Button';
import { db, isFirebaseConfigured } from '@/lib/firebase';
import {
  SHOWROOM_ADDRESS,
  SHOWROOM_HOURS,
  SHOWROOM_PHONE,
  WHATSAPP_MESSAGE_URL,
} from '@/lib/showroom-contact';

interface ShowroomSettings {
  showroomName: string;
  address: string;
  landmark: string;
  openingHours: string;
  contactNumber: string;
  whatsappBusinessLink: string;
  googleMapsQuery: string;
}

const defaultSettings: ShowroomSettings = {
  showroomName: PREVIEW_SHOWROOM_CONFIG.showroomName,
  address: SHOWROOM_ADDRESS,
  landmark: PREVIEW_SHOWROOM_CONFIG.landmarkDisplay,
  openingHours: SHOWROOM_HOURS,
  contactNumber: SHOWROOM_PHONE,
  whatsappBusinessLink: WHATSAPP_MESSAGE_URL,
  googleMapsQuery: SHOWROOM_ADDRESS,
};

export function ShowroomPage() {
  const [settings, setSettings] = useState(defaultSettings);
  const [copyStatus, setCopyStatus] = useState('');

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    let active = true;
    const unsubscribe = onSnapshot(doc(db, 'showroomSettings', 'current'), (snapshot) => {
        if (!active || !snapshot.exists()) return;
        const data = snapshot.data();
        setSettings({
          showroomName: typeof data.showroomName === 'string' ? data.showroomName : defaultSettings.showroomName,
          address: typeof data.address === 'string' ? data.address : defaultSettings.address,
          landmark: typeof data.landmark === 'string' ? data.landmark : defaultSettings.landmark,
          openingHours: typeof data.openingHours === 'string' ? data.openingHours : defaultSettings.openingHours,
          contactNumber: typeof data.contactNumber === 'string' ? data.contactNumber : defaultSettings.contactNumber,
          whatsappBusinessLink: typeof data.whatsappBusinessLink === 'string' && data.whatsappBusinessLink.trim()
            ? data.whatsappBusinessLink
            : defaultSettings.whatsappBusinessLink,
          googleMapsQuery: typeof data.googleMapsQuery === 'string' && data.googleMapsQuery.trim()
            ? data.googleMapsQuery
            : `${defaultSettings.showroomName}, ${defaultSettings.address}`,
        });
      }, (error: unknown) => {
        if (active) {
          console.warn('Using default showroom details because public settings could not be loaded.', error);
          setSettings(defaultSettings);
        }
      });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const mapLinks = useMemo(() => {
    const query = settings.address || SHOWROOM_ADDRESS;
    const google = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
    const embed = `https://maps.google.com/maps?q=${encodeURIComponent(query)}&output=embed`;
    const geo = `geo:0,0?q=${encodeURIComponent(query)}`;
    return { google, embed, geo };
  }, [settings]);

  return (
    <main className="container-editorial py-12 sm:py-16">
      <div className="mx-auto max-w-3xl text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-bronze-700">
          In-Person Optical Consultation
        </p>
        <h1 className="font-display mt-2 text-4xl font-semibold text-charcoal-950 sm:text-5xl">
          Visit Our Showroom
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-charcoal-600 sm:text-base">
          Try selected frames with our optical team, discuss your prescription, and choose your
          lenses in person.
        </p>
      </div>

      <div className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <section className="rounded-3xl border border-ivory-300 bg-white p-6 sm:p-8">
          <h2 className="font-display text-2xl font-semibold text-charcoal-950">
            {settings.showroomName}
          </h2>
          <p className="mt-1 text-xs uppercase tracking-[0.16em] text-bronze-700">
            {PREVIEW_SHOWROOM_CONFIG.tagline}
          </p>

          <dl className="mt-7 space-y-5">
            <div className="flex gap-3">
              <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-bronze-700" />
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-charcoal-500">
                  Address
                </dt>
                <dd className="mt-1 text-sm font-medium leading-relaxed text-charcoal-900">
                  {settings.address}
                </dd>
              </div>
            </div>
            <div className="flex gap-3">
              <Navigation className="mt-0.5 h-5 w-5 shrink-0 text-bronze-700" />
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-charcoal-500">
                  Area
                </dt>
                <dd className="mt-1 text-sm text-charcoal-800">
                  {settings.landmark}
                </dd>
              </div>
            </div>
            <div className="flex gap-3">
              <Clock3 className="mt-0.5 h-5 w-5 shrink-0 text-bronze-700" />
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-charcoal-500">
                  Opening hours
                </dt>
                <dd className="mt-1 text-sm text-charcoal-800">
                  {settings.openingHours}
                </dd>
              </div>
            </div>
            <div className="flex gap-3">
              <MessageCircle className="mt-0.5 h-5 w-5 shrink-0 text-bronze-700" />
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-charcoal-500">
                  Contact &amp; WhatsApp
                </dt>
                <dd className="mt-1 text-sm text-charcoal-800">
                  {settings.contactNumber}
                </dd>
                <p className="mt-1 text-xs text-charcoal-500">
                  {settings.whatsappBusinessLink
                    ? <a className="font-medium text-bronze-700 hover:underline" href={settings.whatsappBusinessLink} target="_blank" rel="noreferrer">Message us on WhatsApp</a>
                    : 'WhatsApp contact has not been configured yet.'}
                </p>
              </div>
            </div>
          </dl>

          <div className="mt-7 flex flex-wrap gap-2">
            <a href={mapLinks.google} target="_blank" rel="noreferrer">
              <Button>
                Get Directions
                <Navigation className="h-4 w-4" />
              </Button>
            </a>
            <button
              type="button"
              className="inline-flex h-11 items-center rounded-full border border-charcoal-900/20 px-5 text-sm font-medium text-charcoal-900 transition hover:bg-ivory-100"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(settings.address || SHOWROOM_ADDRESS);
                  setCopyStatus('Address copied');
                } catch {
                  setCopyStatus('Copy failed — select the address text to copy');
                }
              }}
            >
              Copy Address
            </button>
            {copyStatus ? (
              <p className="basis-full text-xs font-semibold text-[#80643A]" role="status">{copyStatus}</p>
            ) : null}
          </div>
        </section>

        <section className="min-h-80 overflow-hidden rounded-3xl border border-ivory-300 bg-ivory-100">
          <iframe
            title="Map showing Eye Metro Optics in Baiganwadi, Govandi, Mumbai"
            src={mapLinks.embed}
            className="h-full min-h-80 w-full border-0"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            allowFullScreen
          />
        </section>
      </div>
    </main>
  );
}
