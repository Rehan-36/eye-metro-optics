import { useEffect, useState, type FormEvent } from 'react';
import { addDoc, collection, doc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { Clock3, MapPin, MessageCircle, Phone } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { formatFirebaseError, logFirebaseError } from '@/lib/firebase-error';
import { db, isFirebaseConfigured } from '@/lib/firebase';
import {
  SHOWROOM_ADDRESS,
  SHOWROOM_HOURS,
  SHOWROOM_PHONE,
  SHOWROOM_MAP_URL,
  WHATSAPP_MESSAGE_URL,
} from '@/lib/showroom-contact';

type ContactField = 'fullName' | 'phone' | 'message';
type ContactValues = Record<ContactField, string>;
type ContactErrors = Partial<Record<ContactField, string>>;

const fieldClass =
  'h-11 w-full min-w-0 rounded-xl border border-[#E2D7C5] bg-[#FCFBF8] px-4 text-sm font-normal normal-case tracking-normal text-[#1A1714] placeholder:text-[#7A7167] focus:border-bronze-600 focus:outline-none focus:ring-2 focus:ring-bronze-600/15';

const emptyValues: ContactValues = { fullName: '', phone: '', message: '' };

export function ContactSection({ compact = false }: { compact?: boolean }) {
  const [values, setValues] = useState<ContactValues>(emptyValues);
  const [fieldErrors, setFieldErrors] = useState<ContactErrors>({});
  const [status, setStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [mapQuery, setMapQuery] = useState(SHOWROOM_ADDRESS);
  const [mapEmbedUrl, setMapEmbedUrl] = useState('');
  const [hoursDisplay, setHoursDisplay] = useState(SHOWROOM_HOURS);
  const [mapError, setMapError] = useState('');
  const [addressCopyStatus, setAddressCopyStatus] = useState('');

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    return onSnapshot(doc(db, 'showroomSettings', 'current'), (snapshot) => {
      if (!snapshot.exists()) return;
      const data = snapshot.data();
      const query = String(data.googleMapsQuery ?? data.addressDisplay ?? data.address ?? SHOWROOM_ADDRESS);
      setMapQuery(query);
      setMapEmbedUrl(String(data.googleMapsEmbedUrl ?? ''));
      const hours = String(data.hoursDisplay ?? data.openingHours ?? '').trim();
      setHoursDisplay(hours || SHOWROOM_HOURS);
    }, (error) => {
      setMapError(`Showroom map settings could not be loaded: ${error.message}`);
    });
  }, []);

  const update = (key: ContactField, value: string) => {
    setValues((current) => ({ ...current, [key]: value }));
    setFieldErrors((current) => ({ ...current, [key]: undefined }));
    setStatus(null);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setStatus(null);
    const errors: ContactErrors = {};
    if (!values.fullName.trim()) errors.fullName = 'Name is required';
    if (values.phone.replace(/\D/g, '').length < 10) {
      errors.phone = 'Phone number must be at least 10 digits';
    }
    if (!values.message.trim()) errors.message = 'Message is required';
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;

    setBusy(true);
    try {
      if (!isFirebaseConfigured) {
        throw new Error('Contact services are not configured yet. Please try again later.');
      }
      await addDoc(collection(db, 'enquiries'), {
        fullName: values.fullName.trim(),
        phone: values.phone.trim(),
        message: values.message.trim(),
        status: 'new',
        createdAt: serverTimestamp(),
      });
      setStatus({ type: 'success', message: 'Your message has been sent. We will be in touch soon.' });
      setValues(emptyValues);
      setFieldErrors({});
    } catch (error) {
      logFirebaseError('Could not save contact enquiry to Firestore', error);
      setStatus({
        type: 'error',
        message: formatFirebaseError(error, 'Your message could not be sent. Please try again.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const Heading = compact ? 'h2' : 'h1';
  const formInputClass = (field: ContactField) =>
    `${fieldClass} ${fieldErrors[field] ? 'border-red-500 focus:border-red-600 focus:ring-red-600/15' : ''}`;

  return (
    <section
      id={compact ? 'contact' : undefined}
      className="storefront-main border-y border-[#E2D7C5] bg-[#F9F6F0]"
    >
      <div className={compact ? 'container-editorial py-9 sm:py-12' : 'container-editorial py-12 sm:py-16'}>
        <p className="text-center text-xs font-semibold uppercase tracking-[0.18em] text-bronze-700">
          We are here to help
        </p>
        <Heading className={`mt-2 text-center font-serif font-medium tracking-tight text-charcoal-950 ${compact ? 'text-3xl sm:text-4xl' : 'text-4xl sm:text-5xl'}`}>
          Contact Us
        </Heading>
        <p className="mx-auto mt-3 max-w-xl text-center text-sm leading-relaxed text-charcoal-600">
          Thoughtful guidance on eyewear, eye care, and your next showroom visit.
        </p>

        <div className="mt-7 grid min-w-0 items-start gap-5 lg:grid-cols-2 lg:gap-6">
          <section className="min-w-0 rounded-3xl border border-[#C8B494] bg-[#EAE0CE] p-5 sm:p-7">
            <h2 className="font-serif text-2xl font-semibold text-charcoal-950">Contact Information</h2>
            <dl className="mt-5 space-y-4">
              <div className="flex items-start gap-3">
                <Phone aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-bronze-700" />
                <div className="min-w-0 flex-1">
                  <dt className="text-xs font-semibold uppercase tracking-wider text-charcoal-500">Phone / WhatsApp</dt>
                  <dd className="mt-1 break-words text-sm font-semibold text-[#1A1714]">
                    <a className="transition hover:text-bronze-700" href="tel:+918104986182">{SHOWROOM_PHONE}</a>
                  </dd>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <MapPin aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-bronze-700" />
                <div className="min-w-0 flex-1">
                  <dt className="text-xs font-semibold uppercase tracking-wider text-charcoal-500">Showroom Address</dt>
                  <dd className="mt-1 break-words text-sm font-semibold leading-relaxed text-[#1A1714] [overflow-wrap:anywhere]">
                    {SHOWROOM_ADDRESS.replace('400 043', '400\u00a0043')}
                  </dd>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <a
                      className="inline-flex h-10 items-center justify-center rounded-full border border-[#C8A96E]/70 bg-[#FFFFFF] px-4 text-xs font-semibold text-charcoal-900 transition hover:border-[#B88A3B]"
                      href={SHOWROOM_MAP_URL}
                      rel="noreferrer"
                      target="_blank"
                    >
                      Get Directions
                    </a>
                    <button
                      className="inline-flex h-10 items-center justify-center rounded-full border border-[#EAE4D9] bg-white px-4 text-xs font-semibold text-charcoal-900 transition hover:border-[#C8A96E]"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(SHOWROOM_ADDRESS);
                          setAddressCopyStatus('Address copied');
                        } catch {
                          setAddressCopyStatus('Copy failed — select the address text to copy');
                        }
                      }}
                      type="button"
                    >
                      Copy Address
                    </button>
                  </div>
                  {addressCopyStatus ? (
                    <p className="mt-2 text-xs font-semibold text-[#80643A]" role="status">{addressCopyStatus}</p>
                  ) : null}
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Clock3 aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-bronze-700" />
                <div className="min-w-0 flex-1">
                  <dt className="text-xs font-semibold uppercase tracking-wider text-charcoal-500">Showroom Hours</dt>
                  <dd className="mt-1 break-words text-sm font-semibold text-[#1A1714]">{hoursDisplay}</dd>
                </div>
              </div>
            </dl>

            <div className="mt-6 rounded-2xl border border-[#C8B494] bg-[#EAE0CE] p-5">
              <div className="flex items-start gap-3">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#25D366]/15 text-[#128C45]">
                  <MessageCircle aria-hidden="true" className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-serif text-lg font-semibold text-charcoal-950">Need a quick response?</h3>
                  <p className="mt-1 text-sm leading-relaxed text-charcoal-600">
                    Chat with us on WhatsApp for immediate assistance.
                  </p>
                </div>
              </div>
              <a
                className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#25D366] px-5 text-sm font-semibold text-white transition hover:bg-[#1ebe57] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366] focus-visible:ring-offset-2 sm:w-auto"
                href={WHATSAPP_MESSAGE_URL}
                rel="noreferrer"
                target="_blank"
              >
                <MessageCircle aria-hidden="true" className="h-4 w-4" />
                Chat on WhatsApp
              </a>
            </div>
          </section>

          <div className="min-w-0 space-y-5">
            <form
              noValidate
              onSubmit={submit}
              className="min-w-0 space-y-4 rounded-3xl border border-[#C8B494] bg-[#EAE0CE] p-5 sm:p-7"
            >
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-bronze-700">We would love to hear from you</p>
                <h2 className="font-serif mt-1 text-2xl font-semibold text-charcoal-950">Send Us a Message</h2>
              </div>
              <label className="contact-field-label block min-w-0 space-y-1.5 text-xs font-semibold uppercase tracking-wide" htmlFor="contact-name">
                Full Name <span aria-hidden="true" className="text-bronze-700">*</span>
                <input
                  aria-describedby={fieldErrors.fullName ? 'contact-name-error' : undefined}
                  aria-invalid={Boolean(fieldErrors.fullName)}
                  autoComplete="name"
                  className={formInputClass('fullName')}
                  id="contact-name"
                  maxLength={80}
                  onChange={(event) => update('fullName', event.target.value)}
                  placeholder="Enter Your Name"
                  value={values.fullName}
                />
                {fieldErrors.fullName ? <span className="block normal-case tracking-normal text-xs font-normal text-red-700" id="contact-name-error">{fieldErrors.fullName}</span> : null}
              </label>
              <label className="contact-field-label block min-w-0 space-y-1.5 text-xs font-semibold uppercase tracking-wide" htmlFor="contact-phone">
                Phone Number <span aria-hidden="true" className="text-bronze-700">*</span>
                <input
                  aria-describedby={fieldErrors.phone ? 'contact-phone-error' : undefined}
                  aria-invalid={Boolean(fieldErrors.phone)}
                  autoComplete="tel"
                  className={formInputClass('phone')}
                  id="contact-phone"
                  inputMode="tel"
                  maxLength={16}
                  onChange={(event) => update('phone', event.target.value)}
                  placeholder="+91 81049 86182"
                  value={values.phone}
                />
                {fieldErrors.phone ? <span className="block normal-case tracking-normal text-xs font-normal text-red-700" id="contact-phone-error">{fieldErrors.phone}</span> : null}
              </label>
              <label className="contact-field-label block min-w-0 space-y-1.5 text-xs font-semibold uppercase tracking-wide" htmlFor="contact-message">
                Message <span aria-hidden="true" className="text-bronze-700">*</span>
                <textarea
                  aria-describedby={fieldErrors.message ? 'contact-message-error' : undefined}
                  aria-invalid={Boolean(fieldErrors.message)}
                  className={`min-h-28 w-full min-w-0 rounded-xl border border-[#E2D7C5] bg-[#FCFBF8] px-4 py-3 text-sm font-normal normal-case tracking-normal text-[#1A1714] placeholder:text-[#7A7167] focus:border-bronze-600 focus:outline-none focus:ring-2 focus:ring-bronze-600/15 ${fieldErrors.message ? 'border-red-500 focus:border-red-600 focus:ring-red-600/15' : ''}`}
                  id="contact-message"
                  maxLength={3000}
                  onChange={(event) => update('message', event.target.value)}
                  placeholder="How can we help?"
                  value={values.message}
                />
                {fieldErrors.message ? <span className="block normal-case tracking-normal text-xs font-normal text-red-700" id="contact-message-error">{fieldErrors.message}</span> : null}
              </label>
              {status ? (
                <p
                  role={status.type === 'error' ? 'alert' : 'status'}
                  className={`rounded-xl px-4 py-3 text-sm ${status.type === 'error' ? 'bg-red-50 text-red-800' : 'bg-sage-100 text-sage-800'}`}
                >
                  {status.message}
                </p>
              ) : null}
              <Button className="w-full bg-[#181512] font-bold text-[#F9F6F0] hover:bg-[#2C1A10] focus-visible:ring-[#181512] sm:w-auto" disabled={busy} size="lg" type="submit">
                {busy ? 'Sending...' : 'Send Message'}
              </Button>
            </form>

            <section className="min-w-0 overflow-hidden rounded-3xl border border-[#C8B494] bg-[#EAE0CE]">
              <div className="p-5 sm:p-6">
                <h2 className="font-serif text-xl font-semibold text-charcoal-950">Visit Our Physical Showroom</h2>
                <p className="mt-2 break-words text-sm leading-relaxed text-charcoal-700 [overflow-wrap:anywhere]">{mapQuery}</p>
                <p className="mt-1 text-xs leading-relaxed text-charcoal-500">{hoursDisplay}</p>
              </div>
              {mapError ? <p role="alert" className="mx-5 mb-3 rounded-xl bg-red-50 p-3 text-xs text-red-800">{mapError}</p> : null}
              <iframe
                className={`${compact ? 'h-56' : 'h-72'} w-full border-0`}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                src={mapEmbedUrl || `https://maps.google.com/maps?q=${encodeURIComponent(mapQuery)}&output=embed`}
                title={`Map to Eye Metro Optics at ${mapQuery}`}
              />
              <div className="flex justify-end p-4">
                <a
                  className="rounded-full bg-charcoal-900 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-charcoal-800"
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`}
                  rel="noreferrer"
                  target="_blank"
                >
                  Get Directions
                </a>
              </div>
            </section>
          </div>
        </div>
      </div>
    </section>
  );
}

export function ContactPage() {
  return <ContactSection />;
}
