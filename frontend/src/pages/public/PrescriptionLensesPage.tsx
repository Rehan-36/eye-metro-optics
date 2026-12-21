import { CheckCircle2, Eye, Search } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useEffect, useMemo, useState } from 'react';
import { subscribePublishedFrameProducts } from '@/lib/frames';
import { PREVIEW_PRODUCTS } from '@/data/devPreviewFixtures';
import { ProductCard } from '@/components/eyewear/ProductCard';
import { BackLink } from '@/components/ui/BackLink';
import type { AudienceGender, Product } from '@/types/eyewear';
import {
  matchesAudience,
  normalizeAudienceFilter,
  type AudienceFilterValue,
} from '@/lib/audience';
import { Button } from '@/components/ui/Button';
import { formatFirebaseError, logFirebaseError } from '@/lib/firebase-error';
import { isFirebaseConfigured } from '@/lib/firebase';
import { ContactLensesCatalogPage } from '@/pages/public/ContactLensesCatalogPage';

type SortOption = 'recommended' | 'bestsellers' | 'new-arrivals' | 'price_asc' | 'price_desc';

const PRESCRIPTION_AUDIENCE_OPTIONS: Array<{ value: AudienceGender; label: string }> = [
  { value: 'MEN', label: 'Men' },
  { value: 'WOMEN', label: 'Women' },
  { value: 'KIDS', label: 'Kids' },
  { value: 'UNISEX', label: 'Unisex' },
];

const PRESCRIPTION_AUDIENCE_IMAGES: Record<AudienceGender, string> = {
  MEN: '/images/audience/men.jpg',
  WOMEN: '/images/audience/women.jpg',
  KIDS: '/images/audience/kids.jpg',
  UNISEX: '/images/audience/unisex.jpg',
};

export function PrescriptionLensesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const contactView = searchParams.get('view') === 'contact' || searchParams.get('view') === 'solution';
  const audienceParam = searchParams.get('audience');
  const selectedAudience: AudienceFilterValue = audienceParam === null
    ? 'MEN'
    : normalizeAudienceFilter(audienceParam) ?? '';
  const hasSelectedAudienceFilter = Boolean(selectedAudience);
  const search = searchParams.get('q') ?? '';
  const requestedSort = searchParams.get('sort');
  const sort: SortOption = requestedSort === 'bestsellers'
    || requestedSort === 'new-arrivals'
    || requestedSort === 'price_asc'
    || requestedSort === 'price_desc'
    ? requestedSort
    : 'recommended';
  const [allFrames, setAllFrames] = useState<Product[]>(PREVIEW_PRODUCTS);
  const [frameLoadError, setFrameLoadError] = useState('');
  const [loadingFrames, setLoadingFrames] = useState(isFirebaseConfigured && !contactView);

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

  const prescriptionCatalogFrames = useMemo(
    () => allFrames.filter((frame) => (
      frame.supportsPrescription === true
      || (frame.supportsPrescription === undefined && frame.eyewearType !== 'SUNGLASSES')
    )),
    [allFrames],
  );
  const audienceFrames = useMemo(
    () => prescriptionCatalogFrames.filter((frame) => matchesAudience(frame, selectedAudience)),
    [prescriptionCatalogFrames, selectedAudience],
  );
  const prescriptionFrames = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = audienceFrames.filter((frame) => {
      if (term && ![
        frame.name,
        frame.frameCode,
        frame.brand ?? '',
        frame.frameShape,
        frame.frameColour,
        ...(frame.categories ?? []),
      ].join(' ').toLowerCase().includes(term)) return false;
      if (sort === 'bestsellers' && !frame.isBestSeller) return false;
      if (sort === 'new-arrivals' && !frame.isNewArrival) return false;
      return true;
    });

    const createdAt = (value: string) => {
      const timestamp = Date.parse(value);
      return Number.isFinite(timestamp) ? timestamp : 0;
    };
    return [...list].sort((left, right) => {
      if (sort === 'price_asc') return left.frameOnlyPriceInr - right.frameOnlyPriceInr;
      if (sort === 'price_desc') return right.frameOnlyPriceInr - left.frameOnlyPriceInr;
      if (sort === 'new-arrivals') {
        return createdAt(right.createdAt) - createdAt(left.createdAt)
          || left.name.localeCompare(right.name);
      }
      if (sort === 'bestsellers') {
        return (Number.isFinite(right.popularityScore) ? right.popularityScore : 0)
          - (Number.isFinite(left.popularityScore) ? left.popularityScore : 0)
          || createdAt(right.createdAt) - createdAt(left.createdAt)
          || left.name.localeCompare(right.name);
      }
      return (Number.isFinite(right.popularityScore) ? right.popularityScore : 0)
        - (Number.isFinite(left.popularityScore) ? left.popularityScore : 0)
        || Number(right.isRecommended) - Number(left.isRecommended)
        || createdAt(right.createdAt) - createdAt(left.createdAt)
        || left.name.localeCompare(right.name);
    });
  }, [audienceFrames, search, sort]);

  const noAudienceMatches = Boolean(selectedAudience)
    && audienceFrames.length === 0
    && !loadingFrames
    && !frameLoadError;
  const selectedAudienceLabel = PRESCRIPTION_AUDIENCE_OPTIONS.find(
    (option) => option.value === selectedAudience,
  )?.label ?? 'selected audience';

  const updateParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next);
  };

  const updateAudience = (value: AudienceFilterValue) => {
    const next = new URLSearchParams(searchParams);
    next.set('view', 'prescription');
    next.set('audience', value || 'ALL');
    setSearchParams(next);
  };

  if (contactView) return <ContactLensesCatalogPage />;

  return (
    <main className="bg-[#FAF7F2] text-[#18181B]">
      <section className="container-editorial py-12 sm:py-16">
        {hasSelectedAudienceFilter ? (
          <BackLink className="mb-5" to="/prescription-lenses?view=prescription" />
        ) : null}
        <div className="max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#9A8059]">
            Prescription Glasses
          </p>
          <h1 className="mt-2 font-serif text-4xl font-semibold text-[#18181B] sm:text-5xl">
            Prescription Glasses
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-charcoal-600 sm:text-base">
            Browse prescription-ready frames for Men, Women, Kids, and Unisex, then confirm the power and lens options at the showroom.
          </p>
        </div>

        <div className="mt-5" role="group" aria-label="Filter prescription frames by audience">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-charcoal-500">Audience</span>
            <button
              aria-pressed={!selectedAudience}
              className={`rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${
                !selectedAudience
                  ? 'border-charcoal-900 bg-charcoal-900 text-white'
                  : 'border-ivory-300 bg-white text-charcoal-800 hover:border-bronze-500 hover:text-bronze-800'
              }`}
              onClick={() => updateAudience('')}
              type="button"
            >
              All
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
            {PRESCRIPTION_AUDIENCE_OPTIONS.map((option) => (
                <button
                  aria-pressed={selectedAudience === option.value}
                  className={`group relative aspect-[3/4] min-w-0 overflow-hidden rounded-2xl border bg-[#F5EEE5] text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md sm:aspect-[4/3] ${
                    selectedAudience === option.value
                      ? 'border-[#80643A] ring-2 ring-[#80643A] ring-offset-2'
                      : 'border-[#E6E0D7]'
                  }`}
                  key={option.value}
                  onClick={() => updateAudience(option.value)}
                  type="button"
                >
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 z-0 flex items-center justify-center bg-[#E8D9C8] text-5xl font-semibold text-[#76543D]/40"
                  >
                    {option.label.charAt(0)}
                  </span>
                  <img
                    alt={`${option.label} prescription frames`}
                    className="absolute inset-0 z-10 h-full w-full object-cover object-[50%_20%]"
                    onError={(event) => {
                      event.currentTarget.hidden = true;
                    }}
                    src={PRESCRIPTION_AUDIENCE_IMAGES[option.value]}
                  />
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 z-20 h-2/5 bg-gradient-to-t from-black/50 via-black/10 to-transparent"
                  />
                  <span className="absolute inset-x-1 bottom-2 z-30 text-center text-sm font-bold text-white drop-shadow sm:bottom-3 sm:text-base">
                    {option.label}
                  </span>
                </button>
            ))}
          </div>
        </div>

        <div className="mt-6 flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
          <label className="relative min-w-[160px] flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal-400" />
            <input
              aria-label="Search prescription frames"
              className="h-10 w-full rounded-full border border-[#EAE4D9] bg-white pl-10 pr-4 text-sm focus:border-[#80643A] focus:outline-none"
              onChange={(event) => updateParam('q', event.target.value)}
              placeholder="Search frames..."
              type="search"
              value={search}
            />
          </label>
          <select
            aria-label="Sort by"
            className="h-10 rounded-full border border-[#EAE4D9] bg-white px-3 text-xs font-semibold text-charcoal-800 focus:border-[#80643A] focus:outline-none sm:text-sm"
            onChange={(event) => updateParam('sort', event.target.value === 'recommended' ? '' : event.target.value)}
            value={sort}
          >
            <option value="recommended">Recommended (Default)</option>
            <option value="bestsellers">Bestsellers</option>
            <option value="new-arrivals">New Arrivals</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
          </select>
        </div>

        <div className="mt-5 flex items-center justify-between text-xs text-charcoal-500">
          <span>
            Showing <strong className="text-charcoal-900">{prescriptionFrames.length}</strong> frame
            {prescriptionFrames.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {loadingFrames ? (
            <div className="col-span-2 rounded-2xl border border-[#EAE4D9] bg-white p-6 text-sm text-charcoal-600 lg:col-span-4" role="status">
              Loading prescription frames...
            </div>
          ) : frameLoadError ? (
            <div className="col-span-2 rounded-2xl border border-[#EAE4D9] bg-white p-6 text-sm text-charcoal-600 lg:col-span-4" role="alert">
              {frameLoadError}
            </div>
          ) : prescriptionFrames.length ? prescriptionFrames.map((frame) => (
            <ProductCard key={frame.id} product={frame} />
          )) : (
            <div className="col-span-2 rounded-2xl border border-[#EAE4D9] bg-white p-6 text-sm text-charcoal-600 lg:col-span-4">
              {noAudienceMatches
                ? `No prescription frames match ${selectedAudienceLabel}. Choose All or another audience.`
                : 'No prescription frames are published for this category yet.'}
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
