import { useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { PREVIEW_PRODUCTS } from '@/data/devPreviewFixtures';
import { ProductCard } from '@/components/eyewear/ProductCard';
import { AudienceFilter } from '@/components/eyewear/AudienceFilter';
import { EmptyState } from '@/components/ui/EmptyState';
import { Badge } from '@/components/ui/Badge';
import { BackLink } from '@/components/ui/BackLink';
import type { AudienceGender, Product } from '@/types/eyewear';
import {
  AUDIENCE_FILTER_OPTIONS,
  matchesAudience,
  normalizeAudienceFilter,
  type AudienceFilterValue,
} from '@/lib/audience';
import { normalizeFrameCollectionKey } from '@/lib/frame-catalog';
import { subscribePublishedFrameProducts } from '@/lib/frames';
import { formatFirebaseError, logFirebaseError } from '@/lib/firebase-error';
import { isFirebaseConfigured } from '@/lib/firebase';

type SortOption = 'recommended' | 'bestsellers' | 'new-arrivals' | 'price_asc' | 'price_desc';

const PRESCRIPTION_AUDIENCE_IMAGES: Record<AudienceGender, string> = {
  MEN: '/images/audience/men.jpg',
  WOMEN: '/images/audience/women.jpg',
  KIDS: '/images/audience/kids.jpg',
  UNISEX: '/images/audience/unisex.jpg',
};

const TYPE_CATEGORY_OPTIONS = [
  { type: 'EYEGLASSES', label: 'Frames' },
  { type: 'SUNGLASSES', label: 'Sunglasses' },
  { type: 'PRESCRIPTION_FRAMES', label: 'Prescription' },
  { type: 'FASHION_FRAMES', label: 'Fashion Frames' },
] as const;

const TYPE_HEADING_LABELS: Record<string, string> = {
  EYEGLASSES: 'Frames',
  SUNGLASSES: 'Sunglasses',
  PRESCRIPTION_FRAMES: 'Prescription Frames',
  FASHION_FRAMES: 'Fashion Frames',
};

const COLLECTION_HEADING_LABELS: Record<string, string> = {
  trending: 'Trending Frames',
  'new-arrivals': 'New Arrivals',
  'best-sellers': 'Best Sellers',
  premium: 'Premium Collection',
  recommended: 'Recommended Frames',
  seasonal: 'Seasonal Collections',
  offers: 'Special Offers',
  'special-offers': 'Special Offers',
};

const PRICE_RANGES = [
  { value: '2000', label: 'Up to ₹2,000', max: 2000 },
  { value: '3000', label: 'Up to ₹3,000', max: 3000 },
  { value: '4000', label: 'Up to ₹4,000', max: 4000 },
  { value: '5000', label: 'Up to ₹5,000', max: 5000 },
] as const;

function matchesEyewearType(product: Product, requestedType: string): boolean {
  const eyewearTypeCategories: Record<string, string> = {
    EYEGLASSES: 'Eyeglasses',
    SUNGLASSES: 'Sunglasses',
    PRESCRIPTION_FRAMES: 'Prescription Frames',
    FASHION_FRAMES: 'Fashion Frames',
  };
  if (requestedType === 'PRESCRIPTION_FRAMES' && product.supportsPrescription) return true;
  return product.eyewearType === requestedType
    || product.eyewearTypes?.includes(requestedType as Product['eyewearType']) === true
    || product.categories?.includes(eyewearTypeCategories[requestedType] ?? '') === true;
}

function matchesCategory(product: Product, requestedCategory: string): boolean {
  const audience = normalizeAudienceFilter(requestedCategory);
  if (audience) return matchesAudience(product, audience);

  const normalized = requestedCategory.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const category = product.categories?.find(
    (value) => value.toLowerCase().replace(/[^a-z0-9]/g, '') === normalized,
  );
  if (category) return true;
  if (['men', 'women', 'kids'].includes(normalized)) {
    return matchesAudience(product, normalized.toUpperCase());
  }
  return product.categoryName.toLowerCase().replace(/[^a-z0-9]/g, '') === normalized;
}

export function CataloguePage() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [products, setProducts] = useState<Product[]>(PREVIEW_PRODUCTS);
  const [firestoreProducts, setFirestoreProducts] = useState<Product[] | null>(null);
  const [loading, setLoading] = useState(isFirebaseConfigured);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    return subscribePublishedFrameProducts(
      (firestoreProducts) => {
        setFirestoreProducts(firestoreProducts);
        setProducts(firestoreProducts.length ? firestoreProducts : PREVIEW_PRODUCTS);
        setLoadError('');
        setLoading(false);
      },
      (error) => {
        logFirebaseError('Could not load published frames for catalogue', error);
        setLoadError(formatFirebaseError(error, 'Catalogue could not be loaded.'));
        setLoading(false);
      },
    );
  }, []);

  const q = searchParams.get('q') ?? '';
  const audience = searchParams.get('audience') ?? '';
  const category = searchParams.get('category') ?? '';
  const type = searchParams.get('type') ?? '';
  const collection = searchParams.get('collection') ?? '';
  const normalizedCollection = normalizeFrameCollectionKey(collection) ?? '';
  const isNewArrivalsCollection = normalizedCollection === 'new-arrivals';
  const isBestSellersCollection = normalizedCollection === 'best-sellers';
  const requestedSort = searchParams.get('sort');
  const sort: SortOption = requestedSort === 'bestsellers'
    || requestedSort === 'new-arrivals'
    || requestedSort === 'price_asc'
    || requestedSort === 'price_desc'
    ? requestedSort
    : 'recommended';
  const catalogueProducts = isBestSellersCollection
    || (isFirebaseConfigured && (
      isNewArrivalsCollection
      || sort === 'bestsellers'
      || sort === 'new-arrivals'
    ))
    ? firestoreProducts ?? []
    : products;
  const brand = searchParams.get('brand') ?? '';
  const shape = searchParams.get('shape') ?? '';
  const colour = searchParams.get('colour') ?? '';
  const material = searchParams.get('material') ?? '';
  const availability = searchParams.get('availability') ?? '';
  const priceRange = searchParams.get('priceRange') ?? '';
  const selectedType = type.trim().toUpperCase();
  const selectedCategory = category
    || TYPE_CATEGORY_OPTIONS.find((option) => option.type === selectedType)?.label
    || '';
  const normalizedCategory = category.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const categoryHeading = category
    ? ({
        prescription: 'Prescription Frames',
        prescriptionframes: 'Prescription Frames',
        premium: 'Premium Frames',
        premiumframes: 'Premium Frames',
        fashion: 'Fashion Frames',
        fashionframes: 'Fashion Frames',
      }[normalizedCategory] ?? category)
    : TYPE_HEADING_LABELS[selectedType] ?? '';
  const isEyeglassesCatalogue = selectedType === 'EYEGLASSES'
    || normalizedCategory === 'eyeglasses';
  const isSunglassesCatalogue = selectedType === 'SUNGLASSES'
    || normalizedCategory === 'sunglasses';
  const isPrescriptionFramesCatalogue = selectedType === 'PRESCRIPTION_FRAMES'
    || normalizedCategory === 'prescription'
    || normalizedCategory === 'prescriptionframes';
  const isAudiencePanelCatalogue = isEyeglassesCatalogue
    || isSunglassesCatalogue
    || isPrescriptionFramesCatalogue;
  const activeAudience = normalizeAudienceFilter(audience) ?? '';
  const activeAudienceLabel = AUDIENCE_FILTER_OPTIONS.find(
    (option) => option.value === activeAudience,
  )?.label ?? 'selected audience';
  const audienceHeading = activeAudience === 'MEN'
    ? "Men's"
    : activeAudience === 'WOMEN'
      ? "Women's"
      : activeAudience === 'KIDS'
        ? "Kids'"
        : activeAudience === 'UNISEX'
          ? 'Unisex'
          : '';
  const collectionHeading = COLLECTION_HEADING_LABELS[collection.trim().toLowerCase().replace(/_/g, '-')] ?? '';
  const headingBase = categoryHeading || collectionHeading;
  const catalogueHeading = audienceHeading && headingBase
    ? `${audienceHeading} ${headingBase}`
    : headingBase || (audienceHeading ? `${audienceHeading} Frames` : 'Eyewear Collection');
  const audienceScopeProducts = useMemo(
    () => catalogueProducts.filter((product) => (
      (!category || matchesCategory(product, category))
      && (!type || matchesEyewearType(product, type.trim().toUpperCase()))
    )),
    [catalogueProducts, category, type],
  );
  const audienceProducts = useMemo(() => {
    return activeAudience
      ? audienceScopeProducts.filter((product) => matchesAudience(product, activeAudience))
      : audienceScopeProducts;
  }, [audienceScopeProducts, activeAudience]);
  const brands = useMemo(
    () => Array.from(new Set(audienceProducts.map((p) => p.brand).filter(Boolean) as string[])),
    [audienceProducts],
  );
  const shapes = useMemo(
    () => Array.from(new Set(audienceProducts.map((p) => p.frameShape).filter(Boolean))),
    [audienceProducts],
  );
  const colours = useMemo(
    () => Array.from(new Set(audienceProducts.map((p) => p.frameColour).filter(Boolean))),
    [audienceProducts],
  );
  const materials = useMemo(
    () => Array.from(new Set(audienceProducts.map((p) => p.frameMaterial).filter(Boolean))),
    [audienceProducts],
  );
  const categories = useMemo(
    () => Array.from(new Set(audienceProducts.flatMap((p) => p.categories ?? [])))
      .filter((value) => !['men', 'women', 'kids', 'eyeglasses', 'sunglasses', 'prescriptionframes', 'fashionframes']
        .includes(value.toLowerCase().replace(/[^a-z0-9]/g, '')))
      .sort((a, b) => a.localeCompare(b)),
    [audienceProducts],
  );
  const priceRanges = useMemo(
    () => PRICE_RANGES.filter((range) => audienceProducts.some((product) => (
      product.frameOnlyPriceInr <= range.max
    ))),
    [audienceProducts],
  );

  const updateParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next);
  };

  const updateAudience = (value: AudienceFilterValue) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set('audience', value);
    else next.delete('audience');
    ['shape', 'colour', 'priceRange'].forEach((key) => next.delete(key));
    setSearchParams(next);
  };

  const updateCategory = (value: string) => {
    const next = new URLSearchParams(searchParams);
    const typeOption = TYPE_CATEGORY_OPTIONS.find((option) => option.label === value);
    next.delete('type');
    next.delete('category');
    if (typeOption) next.set('type', typeOption.type);
    else if (value) next.set('category', value);
    setSearchParams(next);
  };

  const updateCollection = (value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set('collection', value);
    else next.delete('collection');
    setSearchParams(next);
  };

  const updateSort = (value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value && value !== 'recommended') next.set('sort', value);
    else next.delete('sort');
    if (value === 'bestsellers' || value === 'new-arrivals') next.delete('collection');
    setSearchParams(next);
  };

  const clearAll = () => setSearchParams(new URLSearchParams());

  const filteredProducts = useMemo(() => {
    const term = q.trim().toLowerCase();
    const requestedCollection = normalizedCollection;
    const collectionFlags: Record<string, boolean> = {
      'new-arrivals': true,
      'best-sellers': true,
      trending: true,
      premium: true,
      recommended: true,
      seasonal: true,
      offers: true,
    };

    const list = catalogueProducts.filter((p) => {
      if (term) {
        const haystack = [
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
          p.isNewArrival ? 'new arrival' : '',
          p.isBestSeller ? 'best seller' : '',
          p.isTrending ? 'trending' : '',
          p.isPremium ? 'premium collection' : '',
          p.isRecommended ? 'recommended frames' : '',
          p.isSeasonal ? 'seasonal collection' : '',
          p.hasOffer ? 'special offers' : '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(term)) return false;
      }

      if (activeAudience && !matchesAudience(p, activeAudience)) return false;
      if (category && !matchesCategory(p, category)) return false;
      if (type && !matchesEyewearType(p, type.trim().toUpperCase())) return false;
      if (sort === 'new-arrivals' && !p.isNewArrival) return false;
      if (sort === 'bestsellers' && !p.isBestSeller) return false;
      if (brand && p.brand?.toLowerCase() !== brand.trim().toLowerCase()) return false;
      if (shape && p.frameShape.toLowerCase() !== shape.trim().toLowerCase()) return false;
      if (colour && p.frameColour.toLowerCase() !== colour.trim().toLowerCase()) return false;
      if (material && p.frameMaterial.toLowerCase() !== material.trim().toLowerCase()) return false;
      if (availability && p.stockStatus !== availability.trim().toUpperCase()) return false;
      if (priceRange) {
        const range = PRICE_RANGES.find((item) => item.value === priceRange);
        if (range && p.frameOnlyPriceInr > range.max) return false;
      }

      const matchesCollection: Record<string, boolean> = {
        'new-arrivals': p.isNewArrival,
        'best-sellers': p.isBestSeller,
        trending: p.isTrending,
        premium: p.isPremium,
        recommended: p.isRecommended,
        seasonal: p.isSeasonal,
        offers: p.hasOffer,
      };
      if (collectionFlags[requestedCollection] && !matchesCollection[requestedCollection]) return false;

      return true;
    });

    return [...list].sort((a, b) => {
      const createdAt = (value: string) => {
        const timestamp = Date.parse(value);
        return Number.isFinite(timestamp) ? timestamp : 0;
      };
      const popularity = (product: Product) => Number.isFinite(product.popularityScore)
        ? product.popularityScore
        : 0;
      switch (sort) {
        case 'price_asc':
          return Number(a.frameOnlyPriceInr || 0) - Number(b.frameOnlyPriceInr || 0);
        case 'price_desc':
          return Number(b.frameOnlyPriceInr || 0) - Number(a.frameOnlyPriceInr || 0);
        case 'new-arrivals':
          return createdAt(b.createdAt) - createdAt(a.createdAt)
            || a.name.localeCompare(b.name);
        case 'bestsellers':
          return popularity(b) - popularity(a)
            || createdAt(b.createdAt) - createdAt(a.createdAt)
            || a.name.localeCompare(b.name);
        case 'recommended':
        default:
          return popularity(b) - popularity(a)
            || Number(b.isRecommended) - Number(a.isRecommended)
            || createdAt(b.createdAt) - createdAt(a.createdAt)
            || a.name.localeCompare(b.name);
      }
    });
  }, [q, activeAudience, category, type, normalizedCollection, brand, shape, colour, material, availability, priceRange, sort, catalogueProducts]);

  const activeFilterCount = [
    activeAudience,
    selectedCategory,
    collection,
    brand,
    shape,
    colour,
    material,
    availability,
    priceRange,
  ].filter(Boolean).length;
  const hasActiveFilters = activeFilterCount > 0 || Boolean(q);
  const noAudienceMatches = Boolean(activeAudience)
    && audienceProducts.length === 0
    && !loading
    && !loadError;
  const requestedBackTo = (location.state as { backTo?: unknown } | null)?.backTo;
  const contextualBackTo = typeof requestedBackTo === 'string'
    && requestedBackTo.startsWith('/')
    && !requestedBackTo.startsWith('//')
    ? requestedBackTo
    : null;
  const showBackLink = Boolean(contextualBackTo || hasActiveFilters);
  const backTarget = contextualBackTo ?? '/#shop-by-category';

  const FilterControls = (
    <div className="space-y-5 text-sm">
      <div>
        <label className="text-xs font-semibold uppercase tracking-wider text-charcoal-500">
          Category
        </label>
        <select
          value={selectedCategory}
          onChange={(e) => updateCategory(e.target.value)}
          className="mt-1.5 h-10 w-full rounded-xl border border-ivory-300 bg-white px-3 text-sm focus:border-charcoal-900 focus:outline-none"
        >
          <option value="">All Categories</option>
          {TYPE_CATEGORY_OPTIONS.map((option) => (
            <option key={option.type} value={option.label}>{option.label}</option>
          ))}
          {categories.map((value) => (
            <option key={value} value={value}>{value}</option>
          ))}
          {selectedCategory
            && !TYPE_CATEGORY_OPTIONS.some((option) => option.label === selectedCategory)
            && !categories.includes(selectedCategory) ? (
            <option value={selectedCategory}>{selectedCategory}</option>
          ) : null}
        </select>
      </div>

      <div>
        <label className="text-xs font-semibold uppercase tracking-wider text-charcoal-500">
          Collection
        </label>
        <select
          value={collection}
          onChange={(e) => updateCollection(e.target.value)}
          className="mt-1.5 h-10 w-full rounded-xl border border-ivory-300 bg-white px-3 text-sm focus:border-charcoal-900 focus:outline-none"
        >
          <option value="">All Collections</option>
          <option value="new-arrivals">New Arrivals</option>
          <option value="trending">Trending</option>
          <option value="premium">Premium Collection</option>
          <option value="best-sellers">Best Sellers</option>
          <option value="recommended">Recommended Frames</option>
          <option value="seasonal">Seasonal Collections</option>
          <option value="special-offers">Special Offers</option>
        </select>
      </div>

      <div>
        <label className="text-xs font-semibold uppercase tracking-wider text-charcoal-500">
          Brand
        </label>
        <select
          value={brand}
          onChange={(e) => updateParam('brand', e.target.value)}
          className="mt-1.5 h-10 w-full rounded-xl border border-ivory-300 bg-white px-3 text-sm focus:border-charcoal-900 focus:outline-none"
        >
          <option value="">All Brands</option>
          {brands.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="text-xs font-semibold uppercase tracking-wider text-charcoal-500">
          Shape
        </label>
        <select
          value={shape}
          onChange={(e) => updateParam('shape', e.target.value)}
          className="mt-1.5 h-10 w-full rounded-xl border border-ivory-300 bg-white px-3 text-sm focus:border-charcoal-900 focus:outline-none"
        >
          <option value="">All Shapes</option>
          {shapes.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="text-xs font-semibold uppercase tracking-wider text-charcoal-500">
          Frame Color
        </label>
        <select
          value={colour}
          onChange={(e) => updateParam('colour', e.target.value)}
          className="mt-1.5 h-10 w-full rounded-xl border border-ivory-300 bg-white px-3 text-sm focus:border-charcoal-900 focus:outline-none"
        >
          <option value="">All Colors</option>
          {colours.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="text-xs font-semibold uppercase tracking-wider text-charcoal-500">
          Frame Material
        </label>
        <select
          value={material}
          onChange={(e) => updateParam('material', e.target.value)}
          className="mt-1.5 h-10 w-full rounded-xl border border-ivory-300 bg-white px-3 text-sm focus:border-charcoal-900 focus:outline-none"
        >
          <option value="">All Materials</option>
          {materials.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="text-xs font-semibold uppercase tracking-wider text-charcoal-500">
          Price Range
        </label>
        <select
          value={priceRange}
          onChange={(e) => updateParam('priceRange', e.target.value)}
          className="mt-1.5 h-10 w-full rounded-xl border border-ivory-300 bg-white px-3 text-sm focus:border-charcoal-900 focus:outline-none"
        >
          <option value="">Any Price</option>
          {priceRanges.map((range) => (
            <option key={range.value} value={range.value}>{range.label}</option>
          ))}
          {priceRange && !priceRanges.some((range) => range.value === priceRange) ? (
            <option value={priceRange}>
              {PRICE_RANGES.find((range) => range.value === priceRange)?.label ?? priceRange}
            </option>
          ) : null}
        </select>
      </div>

      <div>
        <label className="text-xs font-semibold uppercase tracking-wider text-charcoal-500">
          Availability
        </label>
        <select
          value={availability}
          onChange={(e) => updateParam('availability', e.target.value)}
          className="mt-1.5 h-10 w-full rounded-xl border border-ivory-300 bg-white px-3 text-sm focus:border-charcoal-900 focus:outline-none"
        >
          <option value="">All Stock Statuses</option>
          <option value="AVAILABLE">Available Only</option>
          <option value="UNAVAILABLE">Unavailable</option>
        </select>
      </div>

      {hasActiveFilters ? (
        <button
          type="button"
          onClick={clearAll}
          className="w-full rounded-full border border-charcoal-900/20 py-2 text-xs font-semibold text-charcoal-900 hover:bg-ivory-200"
        >
          Clear All Filters
        </button>
      ) : null}
    </div>
  );

  return (
    <div className="container-editorial py-10 lg:py-14">
      <div className="border-b border-ivory-300 pb-6">
        {showBackLink ? <BackLink className="mb-4" to={backTarget} /> : null}
        <div>
          <div className="flex items-center gap-2">
            <Badge tone="bronze">Curated Eyewear</Badge>
            <span className="text-xs text-charcoal-500">
              All prices shown are frame-only INR prices (lenses not included)
            </span>
          </div>
          <h1 className="font-display mt-2 text-4xl font-semibold text-charcoal-950">
            {catalogueHeading}
          </h1>
        </div>

        <div className="mt-5 flex min-w-0 items-center gap-2 sm:gap-3">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal-400" />
            <input
              type="search"
              value={q}
              onChange={(e) => updateParam('q', e.target.value)}
              placeholder="Search frames, codes, colors..."
              aria-label="Search eyewear"
              className="h-10 w-full rounded-full border border-ivory-300 bg-white pl-10 pr-8 text-sm focus:border-charcoal-900 focus:outline-none"
            />
            {q ? (
              <button
                type="button"
                onClick={() => updateParam('q', '')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-charcoal-400 hover:text-charcoal-900"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          <select
            aria-label="Sort by"
            value={sort}
            onChange={(e) => updateSort(e.target.value)}
            className="h-10 w-[130px] shrink-0 rounded-full border border-ivory-300 bg-white px-3 text-xs font-semibold text-charcoal-800 focus:border-charcoal-900 focus:outline-none sm:w-auto sm:px-4"
          >
            <option value="recommended">Sort by</option>
            <option value="bestsellers">Bestsellers</option>
            <option value="new-arrivals">New Arrivals</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
          </select>

          <button
            type="button"
            onClick={() => setFiltersOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={filtersOpen}
            className="relative inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-ivory-300 bg-white px-3 text-xs font-semibold text-charcoal-900 transition hover:border-charcoal-900/30 hover:bg-ivory-100 sm:px-4"
          >
            <SlidersHorizontal className="h-4 w-4" />
            Filters
            {activeFilterCount > 0 ? (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-charcoal-900 px-1 text-[10px] font-semibold text-white">
                {activeFilterCount}
              </span>
            ) : null}
          </button>
        </div>
      </div>

      <AudienceFilter
        imageSources={isPrescriptionFramesCatalogue ? PRESCRIPTION_AUDIENCE_IMAGES : undefined}
        layout={isAudiencePanelCatalogue ? 'cards' : 'pills'}
        onChange={updateAudience}
        value={activeAudience}
      />

      {filtersOpen ? (
        <div className="fixed inset-0 z-[60]">
          <button
            type="button"
            className="absolute inset-0 bg-charcoal-950/45"
            onClick={() => setFiltersOpen(false)}
            aria-label="Close filters"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="catalogue-filters-title"
            className="absolute inset-y-0 right-0 w-full max-w-md overflow-y-auto border-l border-ivory-300 bg-[#FAF7F2] shadow-lg"
          >
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-ivory-300 bg-[#FAF7F2] px-5 py-4">
              <div>
                <h2 id="catalogue-filters-title" className="font-display text-xl font-semibold text-charcoal-950">
                  Filters
                </h2>
                <p className="mt-0.5 text-xs text-charcoal-500">Refine the collection</p>
              </div>
              <button
                type="button"
                onClick={() => setFiltersOpen(false)}
                aria-label="Close filters"
                className="rounded-full border border-ivory-300 bg-white p-2 text-charcoal-700 transition hover:bg-ivory-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5">{FilterControls}</div>
          </aside>
        </div>
      ) : null}

      {loading ? <p className="mt-6 text-sm text-charcoal-500">Loading frames...</p> : null}
      {loadError ? <p role="alert" className="mt-6 rounded-xl bg-red-50 p-4 text-sm text-red-800">{loadError}</p> : null}

      <div className="mt-6">
        <div className="mb-4 flex items-center justify-between text-xs text-charcoal-500">
          <span>
            Showing <strong className="text-charcoal-900">{filteredProducts.length}</strong> frame
            {filteredProducts.length === 1 ? '' : 's'}
          </span>
        </div>

        {filteredProducts.length === 0 ? (
          <EmptyState
            icon={<Search className="h-6 w-6" />}
            title={noAudienceMatches
              ? `No ${activeAudienceLabel} frames in this catalog`
              : 'No matching frames found'}
            description={noAudienceMatches
              ? `No ${activeAudienceLabel.toLowerCase()} frames match the selected category. Choose All or another audience.`
              : 'Try clearing a filter or searching by another frame code, colour, or shape (for example EM-1625, Round, or Black).'}
            actionLabel="Clear Search & Filters"
            onAction={clearAll}
          />
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4 lg:gap-4">
            {filteredProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
