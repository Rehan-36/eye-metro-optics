import { CalendarCheck, CheckCircle2, Eye } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useEffect, useMemo, useState } from 'react';
import { subscribePublishedFrameProducts } from '@/lib/frames';
import { PREVIEW_PRODUCTS } from '@/data/devPreviewFixtures';
import { ProductCard } from '@/components/eyewear/ProductCard';
import { BackLink } from '@/components/ui/BackLink';
import type { Product } from '@/types/eyewear';
import { Button } from '@/components/ui/Button';
import { formatFirebaseError, logFirebaseError } from '@/lib/firebase-error';
import { isFirebaseConfigured } from '@/lib/firebase';

const CONTACT_LENSES = [
  { title: 'Daily Disposable', price: 'Minimum ₹1,200', description: 'Convenient single-day lenses selected after power and eye-health consultation.' },
  { title: 'Monthly Disposable', price: 'Minimum ₹1,800', description: 'Reusable monthly lenses with fitting and care guidance at the showroom.' },
  { title: 'Astigmatism Lenses', price: 'Minimum ₹2,400', description: 'Toric contact-lens options matched to your prescription and comfort.' },
] as const;

export function PrescriptionLensesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const contactView = searchParams.get('view') === 'contact';
  const audienceFilter = searchParams.get('audience');
  const [allFrames, setAllFrames] = useState<Product[]>(PREVIEW_PRODUCTS);
  const [selectedAudience, setSelectedAudience] = useState<'MEN' | 'WOMEN' | 'KIDS'>('MEN');
  const [frameLoadError, setFrameLoadError] = useState('');
  const [loadingFrames, setLoadingFrames] = useState(isFirebaseConfigured && !contactView);

  useEffect(() => {
    const audience = searchParams.get('audience')?.toUpperCase();
    if (audience === 'MEN' || audience === 'WOMEN' || audience === 'KIDS') {
      setSelectedAudience(audience);
    }
  }, [searchParams]);

  useEffect(() => {
    if (!isFirebaseConfigured || contactView) {
      setLoadingFrames(false);
      return;
    }
    setLoadingFrames(true);
    setFrameLoadError('');
    return subscribePublishedFrameProducts(
      (frames) => {
        setAllFrames(frames.length ? frames : PREVIEW_PRODUCTS);
        setLoadingFrames(false);
      },
      (error) => {
        logFirebaseError('Could not load published prescription frames', error);
        setAllFrames([]);
        setFrameLoadError(formatFirebaseError(error, 'Prescription frames could not be loaded.'));
        setLoadingFrames(false);
      },
    );
  }, [contactView]);

  const prescriptionFrames = useMemo(() => allFrames.filter((frame) =>
    (frame.supportsPrescription === true
      || (frame.supportsPrescription === undefined && frame.eyewearType !== 'SUNGLASSES'))
    && (frame.audience === selectedAudience
      || frame.audience === 'UNISEX'
      || frame.categories?.includes(selectedAudience === 'MEN' ? 'Men' : selectedAudience === 'WOMEN' ? 'Women' : 'Kids')),
  ), [allFrames, selectedAudience]);
  return (
    <main className="bg-[#FAF7F2] text-[#18181B]">
      <section className="container-editorial py-12 sm:py-16">
        {!contactView && audienceFilter ? (
          <BackLink className="mb-5" to="/prescription-lenses?view=prescription" />
        ) : null}
        <div className="max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#9A8059]">
            {contactView ? 'Contact lenses' : 'Prescription Glasses'}
          </p>
          <h1 className="mt-2 font-serif text-4xl font-semibold text-[#18181B] sm:text-5xl">
            {contactView ? 'Contact lenses for everyday clarity' : 'Prescription Glasses'}
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-charcoal-600 sm:text-base">
            {contactView
              ? 'Compare available contact lens types and starting prices. Power, fit, and eye-health suitability are confirmed in store.'
              : 'Browse prescription-ready frames for Men, Women, and Kids, then confirm the power and lens options at the showroom.'}
          </p>
        </div>

        {!contactView ? (
          <div className="mt-7 flex flex-wrap gap-2" role="group" aria-label="Prescription audience filters">
            {([
              ['MEN', 'Men'],
              ['WOMEN', 'Women'],
              ['KIDS', 'Kids'],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                className={`rounded-full border px-5 py-2.5 text-sm font-semibold transition-all duration-200 ease-out ${
                  selectedAudience === value
                    ? 'border-[#18181B] bg-[#18181B] text-white'
                    : 'border-[#EAE4D9] bg-white text-charcoal-700 hover:border-[#C8A96E]'
                }`}
                aria-pressed={selectedAudience === value}
                onClick={() => {
                  setSelectedAudience(value);
                  const next = new URLSearchParams(searchParams);
                  next.set('view', 'prescription');
                  next.set('audience', value);
                  setSearchParams(next);
                }}
                type="button"
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}

        <div className={`mt-8 grid grid-cols-2 gap-3 sm:gap-4 ${contactView ? 'lg:grid-cols-3' : 'lg:grid-cols-4'}`}>
          {contactView ? CONTACT_LENSES.map((lens) => (
            <article
              key={lens.title}
              className="overflow-hidden rounded-2xl border border-[#EAE4D9] bg-white transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-[#C8A96E]"
            >
              <div className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-serif text-xl font-semibold text-[#18181B]">{lens.title}</h2>
                  <span className="shrink-0 text-sm font-semibold text-[#80643A]">{lens.price}</span>
                </div>
                <p className="mt-2 min-h-12 text-sm leading-relaxed text-charcoal-600">{lens.description}</p>
                <Link
                  to="/book-checkup"
                  className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-full border border-[#D8CBAF] bg-white px-4 text-sm font-semibold text-[#18181B] transition-all duration-200 ease-out hover:border-[#C8A96E] hover:bg-[#FAF7F2]"
                >
                  <CalendarCheck className="h-4 w-4" />
                  Book Power Checkup
                </Link>
              </div>
            </article>
          )) : loadingFrames ? (
            <div className={`col-span-2 rounded-2xl border border-[#EAE4D9] bg-white p-6 text-sm text-charcoal-600 ${contactView ? 'lg:col-span-3' : 'lg:col-span-4'}`} role="status">
              Loading prescription frames...
            </div>
          ) : frameLoadError ? (
            <div className={`col-span-2 rounded-2xl border border-[#EAE4D9] bg-white p-6 text-sm text-charcoal-600 ${contactView ? 'lg:col-span-3' : 'lg:col-span-4'}`} role="alert">
              {frameLoadError}
            </div>
          ) : prescriptionFrames.length ? prescriptionFrames.map((frame) => (
            <ProductCard key={frame.id} product={frame} />
          )) : (
            <div className={`col-span-2 rounded-2xl border border-[#EAE4D9] bg-white p-6 text-sm text-charcoal-600 ${contactView ? 'lg:col-span-3' : 'lg:col-span-4'}`}>
              No prescription frames are published for this category yet.
            </div>
          )}
        </div>

        <div className="mt-8 rounded-2xl border border-[#EAE4D9] bg-white p-5 sm:p-6">
          <div className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#D8CBAF] bg-[#FAF7F2] text-[#80643A]">
                <Eye className="h-5 w-5" />
              </span>
              <div>
                <h2 className="font-serif text-xl font-semibold text-[#18181B]">Need prescription guidance?</h2>
                <p className="mt-1 text-sm text-charcoal-600">Get your power checked at the Govandi showroom.</p>
              </div>
            </div>
            <Link to="/book-checkup">
              <Button className="bg-[#18181B] text-white">Book Eye Checkup</Button>
            </Link>
          </div>
          <div className="mt-5 grid gap-3 border-t border-[#EAE4D9] pt-5 text-xs text-charcoal-600 sm:grid-cols-3">
            {['Single vision support', 'Blue-cut & anti-glare options', 'Progressive & contact lenses'].map((item) => (
              <span className="flex items-center gap-2" key={item}>
                <CheckCircle2 className="h-4 w-4 text-[#80643A]" />
                {item}
              </span>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
