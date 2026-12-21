import { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, Search, SlidersHorizontal, X } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { ContactLensProductCard } from '@/components/eyewear/ContactLensProductCard';
import { ContactLensOrderIntentModal } from '@/components/eyewear/ContactLensOrderIntentModal';
import {
  CONTACT_LENS_GROUP_OPTIONS,
  CONTACT_LENS_SUBTYPE_OPTIONS,
  CONTACT_LENS_STARTER_PRODUCTS,
  contactLensSubtypeKey,
  normalizeContactLensSubType,
  subscribePublishedContactLensProducts,
  type ContactLensGroup,
  type ContactLensProduct,
  type ContactLensSubType,
} from '@/lib/contact-lenses';
import { formatFirebaseError, logFirebaseError } from '@/lib/firebase-error';
import { isFirebaseConfigured } from '@/lib/firebase';
import { formatInr } from '@/lib/utils';

type CatalogView = 'contact' | 'solution';
type SortOption = 'recommended' | 'bestsellers' | 'new-arrivals' | 'price_asc' | 'price_desc';

const CONTACT_SUBTYPE_IMAGES: Record<ContactLensSubType, string> = {
  DISTANCE_POWER: '/images/contact-lenses/clear-distance-power.jpg',
  TORIC_CYLINDRICAL: '/images/contact-lenses/clear-toric-cylindrical.jpg',
  MULTI_FOCAL: '/images/contact-lenses/clear-multifocal.jpg',
  ALL_POWERS: '/images/contact-lenses/clear-all-powers.jpg',
  ZERO_POWER: '/images/contact-lenses/colour-zero-power.jpg',
  WITH_POWER: '/images/contact-lenses/colour-with-power.jpg',
  COLOUR_COMBOS: '/images/contact-lenses/colour-combos.jpg',
  SOLUTION_ACCESSORIES: '/images/contact-lenses/clear-all-powers.jpg',
};

const CONTACT_SUBTYPE_IMAGE_FALLBACK = '/images/contact-lenses/clear-distance-power.jpg';

function isContactLensGroup(value: string | null): value is ContactLensGroup {
  return CONTACT_LENS_GROUP_OPTIONS.some((option) => option.value === value);
}

function isContactLensSubtype(value: string | null): value is ContactLensSubType {
  return normalizeContactLensSubType(value) !== null;
}

export function ContactLensesCatalogPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [products, setProducts] = useState<ContactLensProduct[]>([]);
  const [suppressedStarterSubtypes, setSuppressedStarterSubtypes] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(isFirebaseConfigured);
  const [loadError, setLoadError] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [orderProduct, setOrderProduct] = useState<ContactLensProduct | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    return subscribePublishedContactLensProducts(
      (catalog) => {
        setProducts(catalog.products);
        setSuppressedStarterSubtypes(new Set(catalog.suppressedStarterSubtypes));
        setLoadError('');
        setLoading(false);
      },
      (error) => {
        logFirebaseError('Could not load published contact lens products', error);
        setLoadError(formatFirebaseError(error, 'Contact lens products could not be loaded.'));
        setLoading(false);
      },
    );
  }, []);

  const requestedView = searchParams.get('view');
  const view: CatalogView = requestedView === 'solution' ? 'solution' : 'contact';
  const requestedGroup = searchParams.get('contactGroup');
  const group = isContactLensGroup(requestedGroup) ? requestedGroup : null;
  const requestedSubtype = searchParams.get('contactSubType');
  const subtype = isContactLensSubtype(requestedSubtype)
    ? normalizeContactLensSubType(requestedSubtype)
    : null;
  const search = searchParams.get('q') ?? '';
  const brand = searchParams.get('brand') ?? '';
  const stockStatus = searchParams.get('stockStatus') ?? '';
  const maxPrice = searchParams.get('maxPrice') ?? '';
  const requestedSort = searchParams.get('sort');
  const sort: SortOption = requestedSort === 'bestsellers'
    || requestedSort === 'new-arrivals'
    || requestedSort === 'price_asc'
    || requestedSort === 'price_desc'
    ? requestedSort
    : 'recommended';

  const scopedProducts = useMemo(() => {
    const matchesSelection = (product: ContactLensProduct) => {
      if (view === 'solution') return product.contactLensGroup === 'SOLUTION_ACCESSORIES';
      if (product.contactLensGroup === 'SOLUTION_ACCESSORIES') return false;
      if (!group && !subtype) return true;
      if (subtype === 'ALL_POWERS') return product.contactLensGroup === 'CLEAR_CONTACTS';
      if (group && subtype) {
        return product.contactLensGroup === group && product.contactLensSubType === subtype;
      }
      return group ? product.contactLensGroup === group : true;
    };
    const matchingFirestoreProducts = products.filter((product) => (
      product.priceInr > 0 && matchesSelection(product)
    ));
    const starterFallbacks = CONTACT_LENS_STARTER_PRODUCTS
      .filter(matchesSelection)
      .filter((starter) => !matchingFirestoreProducts.some((product) => (
        product.contactLensGroup === starter.contactLensGroup
        && product.contactLensSubType === starter.contactLensSubType
      )));
    return [
      ...matchingFirestoreProducts,
      ...starterFallbacks.filter((starter) => !suppressedStarterSubtypes.has(
        contactLensSubtypeKey(starter.contactLensGroup, starter.contactLensSubType),
      )),
    ];
  }, [products, suppressedStarterSubtypes, view, group, subtype]);

  const brands = useMemo(
    () => [...new Set(scopedProducts.map((product) => product.brand).filter(Boolean))]
      .sort((left, right) => left.localeCompare(right)),
    [scopedProducts],
  );

  const filteredProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    const priceLimit = Number(maxPrice);
    const list = scopedProducts.filter((product) => {
      const subtypeLabel = CONTACT_LENS_SUBTYPE_OPTIONS[product.contactLensGroup]
        .find((option) => option.value === product.contactLensSubType)?.label ?? '';
      if (term && ![
        product.name,
        product.brand,
        product.contactLensCode,
        product.description,
        subtypeLabel,
      ].join(' ').toLowerCase().includes(term)) return false;
      if (brand && product.brand !== brand) return false;
      if (stockStatus && product.stockStatus !== stockStatus) return false;
      if (maxPrice && Number.isFinite(priceLimit) && product.priceInr > priceLimit) return false;
      if (sort === 'bestsellers' && !product.isBestSeller) return false;
      if (sort === 'new-arrivals' && !product.isNewArrival) return false;
      return true;
    });

    return [...list].sort((left, right) => {
      const createdAt = (value: string) => {
        const timestamp = Date.parse(value);
        return Number.isFinite(timestamp) ? timestamp : 0;
      };
      if (sort === 'price_asc' || sort === 'price_desc') {
        if (left.isStarter !== right.isStarter) return left.isStarter ? 1 : -1;
        const priceOrder = left.priceInr - right.priceInr;
        return (sort === 'price_asc' ? priceOrder : -priceOrder)
          || left.name.localeCompare(right.name);
      }
      if (sort === 'recommended') {
        if (left.isStarter !== right.isStarter) return left.isStarter ? 1 : -1;
        return Number(right.isBestSeller) - Number(left.isBestSeller)
          || Number(right.isNewArrival) - Number(left.isNewArrival)
          || createdAt(right.createdAt) - createdAt(left.createdAt)
          || left.name.localeCompare(right.name);
      }
      return createdAt(right.createdAt) - createdAt(left.createdAt)
        || left.name.localeCompare(right.name);
    });
  }, [scopedProducts, search, brand, stockStatus, maxPrice, sort]);

  const activeFilterCount = [brand, stockStatus, maxPrice].filter(Boolean).length;
  const updateParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next);
  };

  const setView = (nextView: CatalogView) => {
    const next = new URLSearchParams(searchParams);
    next.set('view', nextView);
    next.delete('contactGroup');
    next.delete('contactSubType');
    setSearchParams(next);
  };

  const setContactSubtype = (nextGroup: ContactLensGroup, nextSubtype: ContactLensSubType) => {
    const next = new URLSearchParams(searchParams);
    next.set('view', 'contact');
    next.set('contactGroup', nextGroup);
    next.set('contactSubType', nextSubtype);
    setSearchParams(next);
  };

  const clearFilters = () => {
    const next = new URLSearchParams(searchParams);
    ['q', 'brand', 'stockStatus', 'maxPrice'].forEach((key) => next.delete(key));
    setSearchParams(next);
  };

  const selectedSubtypeLabel = group && subtype
    ? CONTACT_LENS_SUBTYPE_OPTIONS[group].find((option) => option.value === subtype)?.label
    : null;
  const listingHeading = view === 'solution'
    ? 'Solution / Accessories'
    : selectedSubtypeLabel ?? 'Contact Lenses';
  const selectedGroupLabel = group
    ? CONTACT_LENS_GROUP_OPTIONS.find((option) => option.value === group)?.label
    : null;
  const priceOptions = [
    { value: '1500', label: `Up to ${formatInr(1500)}` },
    { value: '3000', label: `Up to ${formatInr(3000)}` },
    { value: '5000', label: `Up to ${formatInr(5000)}` },
  ];

  return (
    <main className="min-h-screen bg-[#FAF7F2] text-[#18181B]">
      <section className="container-editorial py-10 sm:py-14">
        <div className="max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#9A8059]">Contact lens collection</p>
          <h1 className="mt-2 font-serif text-4xl font-semibold sm:text-5xl">
            {view === 'solution' ? 'Solution / Accessories' : 'Contact Lenses'}
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-charcoal-600 sm:text-base">
            Explore lens options and care essentials. Product fit and suitability are confirmed with our optical team.
          </p>
        </div>

        <div className="mt-7 inline-flex rounded-full border border-[#E5D9C5] bg-white p-1" role="tablist" aria-label="Contact lens categories">
          {([
            ['contact', 'Contact Lenses'],
            ['solution', 'Solution / Accessories'],
          ] as const).map(([value, label]) => (
            <button
              aria-selected={view === value}
              className={`rounded-full px-4 py-2.5 text-xs font-semibold transition sm:px-5 sm:text-sm ${
                view === value ? 'bg-[#2B211B] text-white' : 'text-charcoal-700 hover:bg-[#FAF7F2]'
              }`}
              key={value}
              onClick={() => setView(value)}
              role="tab"
              type="button"
            >
              {label}
            </button>
          ))}
        </div>

        {view === 'contact' ? (
          <div className="mt-8 space-y-6">
            {(['CLEAR_CONTACTS', 'COLOUR_CONTACTS'] as const).map((category) => (
              <section aria-label={category === 'CLEAR_CONTACTS' ? 'Clear contacts' : 'Colour contacts'} key={category}>
                <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-[#80643A]">
                  {category === 'CLEAR_CONTACTS' ? 'Clear Contacts' : 'Colour Contacts'}
                </h2>
                <div className={`mt-3 grid grid-cols-2 gap-3 sm:gap-4 ${
                  category === 'CLEAR_CONTACTS' ? 'sm:grid-cols-4' : 'sm:grid-cols-3'
                }`}>
                  {CONTACT_LENS_SUBTYPE_OPTIONS[category].map((option) => {
                    const active = group === category && subtype === option.value;
                    return (
                      <button
                        aria-pressed={active}
                        className={`group overflow-hidden rounded-2xl border bg-white text-left shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#80643A] focus-visible:ring-offset-2 ${
                          active
                            ? 'border-[#80643A] ring-2 ring-[#80643A]/30'
                            : 'border-[#E5D9C5] hover:border-[#C8A96E]'
                        }`}
                        key={option.value}
                        onClick={() => setContactSubtype(category, option.value)}
                        type="button"
                      >
                        <span className="relative block aspect-square overflow-hidden bg-[#EDE2D2]">
                          <img
                            alt={`${option.label} contact lens category`}
                            className="h-full w-full object-cover object-center transition duration-500 group-hover:scale-[1.04]"
                            loading="lazy"
                            onError={(event) => {
                              const image = event.currentTarget;
                              if (image.dataset.fallbackApplied !== 'true') {
                                image.dataset.fallbackApplied = 'true';
                                image.src = CONTACT_SUBTYPE_IMAGE_FALLBACK;
                                return;
                              }
                              image.hidden = true;
                            }}
                            src={CONTACT_SUBTYPE_IMAGES[option.value]}
                          />
                        </span>
                        <span className="block min-h-12 px-3 py-3 text-xs font-semibold leading-snug text-[#2B211B] sm:px-4 sm:text-sm">
                          {option.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        ) : null}

        <div className="mt-8 flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
          <label className="relative min-w-[160px] flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal-400" />
            <input
              aria-label="Search contact lens products"
              className="h-10 w-full rounded-full border border-[#E5D9C5] bg-white pl-10 pr-4 text-sm focus:border-[#80643A] focus:outline-none"
              onChange={(event) => updateParam('q', event.target.value)}
              placeholder="Search products..."
              type="search"
              value={search}
            />
          </label>
          <select
            aria-label="Sort by"
            className="h-10 rounded-full border border-[#E5D9C5] bg-white px-3 text-xs font-semibold text-charcoal-800 focus:border-[#80643A] focus:outline-none sm:text-sm"
            onChange={(event) => updateParam('sort', event.target.value)}
            value={sort}
          >
            <option value="recommended">Recommended (Default)</option>
            <option value="bestsellers">Bestsellers</option>
            <option value="new-arrivals">New Arrivals</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
          </select>
          <button
            aria-expanded={filtersOpen}
            aria-haspopup="dialog"
            className="inline-flex h-10 items-center gap-2 rounded-full border border-[#E5D9C5] bg-white px-4 text-xs font-semibold text-charcoal-900 transition hover:bg-[#F5EEE5] sm:text-sm"
            onClick={() => setFiltersOpen((open) => !open)}
            type="button"
          >
            <SlidersHorizontal className="h-4 w-4" />
            Filters
            {activeFilterCount ? <span className="rounded-full bg-[#2B211B] px-1.5 py-0.5 text-[10px] text-white">{activeFilterCount}</span> : null}
          </button>
        </div>

        {filtersOpen ? (
          <div className="mt-4 grid gap-3 rounded-2xl border border-[#E5D9C5] bg-white p-4 sm:grid-cols-3">
            <label className="space-y-1.5 text-xs font-medium text-charcoal-600">
              Brand
              <select
                className="h-10 w-full rounded-xl border border-[#E5D9C5] bg-white px-3 text-sm"
                onChange={(event) => updateParam('brand', event.target.value)}
                value={brand}
              >
                <option value="">All brands</option>
                {brands.map((brandName) => <option key={brandName} value={brandName}>{brandName}</option>)}
              </select>
            </label>
            <label className="space-y-1.5 text-xs font-medium text-charcoal-600">
              Availability
              <select
                className="h-10 w-full rounded-xl border border-[#E5D9C5] bg-white px-3 text-sm"
                onChange={(event) => updateParam('stockStatus', event.target.value)}
                value={stockStatus}
              >
                <option value="">All stock statuses</option>
                <option value="AVAILABLE">Available</option>
                <option value="UNAVAILABLE">Unavailable</option>
              </select>
            </label>
            <label className="space-y-1.5 text-xs font-medium text-charcoal-600">
              Maximum price
              <select
                className="h-10 w-full rounded-xl border border-[#E5D9C5] bg-white px-3 text-sm"
                onChange={(event) => updateParam('maxPrice', event.target.value)}
                value={maxPrice}
              >
                <option value="">Any price</option>
                {priceOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <div className="flex items-center justify-between gap-3 sm:col-span-3">
              <span className="text-xs text-charcoal-500">{activeFilterCount} active filter{activeFilterCount === 1 ? '' : 's'}</span>
              <button
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold text-charcoal-700 hover:bg-[#FAF7F2]"
                onClick={clearFilters}
                type="button"
              >
                <X className="h-3.5 w-3.5" />
                Clear filters
              </button>
            </div>
          </div>
        ) : null}

        <nav aria-label="Breadcrumb" className="mt-7">
          <ol className="flex flex-wrap items-center gap-2 text-xs text-charcoal-500">
            <li>
              <Link className="transition hover:text-[#80643A]" to="/prescription-lenses?view=contact">
                Contact Lenses
              </Link>
            </li>
            {view === 'solution' ? (
              <>
                <li aria-hidden="true">/</li>
                <li aria-current="page" className="font-medium text-[#5D4635]">Solution / Accessories</li>
              </>
            ) : selectedGroupLabel ? (
              <>
                <li aria-hidden="true">/</li>
                <li>
                  <Link
                    className="transition hover:text-[#80643A]"
                    to={`/prescription-lenses?view=contact&contactGroup=${group}`}
                  >
                    {selectedGroupLabel}
                  </Link>
                </li>
                {selectedSubtypeLabel ? (
                  <>
                    <li aria-hidden="true">/</li>
                    <li aria-current="page" className="font-medium text-[#5D4635]">{selectedSubtypeLabel}</li>
                  </>
                ) : null}
              </>
            ) : null}
          </ol>
        </nav>

        <div className="mt-8 flex flex-wrap items-end justify-between gap-2 border-b border-[#E5D9C5] pb-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#9A8059]">
              {view === 'solution' ? 'Care essentials' : 'Selected category'}
            </p>
            <h2 className="mt-1 font-serif text-2xl font-semibold text-[#18181B]">{listingHeading}</h2>
          </div>
          <p className="text-xs text-charcoal-500">
            Showing <strong className="text-charcoal-900">{filteredProducts.length}</strong> item{filteredProducts.length === 1 ? '' : 's'}
          </p>
        </div>

        {loadError ? (
          <p className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" role="alert">
            {loadError} Starter listings are shown while live data is unavailable.
          </p>
        ) : loading ? (
          <p className="mt-5 rounded-xl border border-[#E5D9C5] bg-white p-4 text-xs text-charcoal-600" role="status">
            Loading live catalog items. Starter options are available meanwhile.
          </p>
        ) : null}

        {filteredProducts.length ? (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {filteredProducts.map((product) => (
              <ContactLensProductCard
                key={product.id}
                onOrder={() => setOrderProduct(product)}
                product={product}
              />
            ))}
          </div>
        ) : (
          <div className="mt-5 rounded-2xl border border-[#E5D9C5] bg-white p-6 text-center">
            <p className="font-serif text-lg font-semibold text-[#18181B]">No matching products found</p>
            <p className="mt-1 text-sm text-charcoal-600">
              Try another option or filter, or book a fitting with our optical team.
            </p>
            <Link
              className="mt-4 inline-flex h-10 items-center justify-center gap-2 rounded-full bg-[#2B211B] px-5 text-sm font-semibold text-white hover:bg-[#46352A]"
              to="/book-checkup"
            >
              <CalendarCheck className="h-4 w-4" />
              Book a fitting
            </Link>
          </div>
        )}
      </section>
      <ContactLensOrderIntentModal product={orderProduct} onClose={() => setOrderProduct(null)} />
    </main>
  );
}
