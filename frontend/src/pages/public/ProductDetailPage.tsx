import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  CheckCircle2,
  Columns2,
  Heart,
  Info,
  MessageCircle,
  Sparkles,
} from 'lucide-react';
import { PREVIEW_PRODUCTS, PREVIEW_SHOWROOM_CONFIG } from '@/data/devPreviewFixtures';
import { useStorefront } from '@/context/StorefrontContext';
import { buildVirtualTryOnUrl, buildWhatsAppLink, cn, formatInr } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ProductCard } from '@/components/eyewear/ProductCard';
import { EmptyState } from '@/components/ui/EmptyState';
import { BackLink } from '@/components/ui/BackLink';
import { getPublishedFrameProducts } from '@/lib/frames';
import { formatFirebaseError, logFirebaseError } from '@/lib/firebase-error';
import { isFirebaseConfigured } from '@/lib/firebase';
import type { Product } from '@/types/eyewear';

export function ProductDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const requestedBackTo = (location.state as { backTo?: unknown } | null)?.backTo;
  const backTo = typeof requestedBackTo === 'string'
    && requestedBackTo.startsWith('/')
    && !requestedBackTo.startsWith('//')
    ? requestedBackTo
    : '/eyewear';
  const backLabel = backTo === '/eyewear' ? 'Back to Eyewear Collection' : 'Back';
  const [products, setProducts] = useState<Product[]>(
    isFirebaseConfigured ? [] : PREVIEW_PRODUCTS,
  );
  const [loading, setLoading] = useState(isFirebaseConfigured);
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    if (!isFirebaseConfigured) return;
    let active = true;
    void getPublishedFrameProducts()
      .then((products) => {
        if (!active) return;
        setProducts(products);
      })
      .catch((error: unknown) => {
        logFirebaseError('Could not load frames for the product detail page', error);
        if (active) setLoadError(formatFirebaseError(error, 'Frame details could not be loaded.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const product = products.find((item) => item.slug === slug || item.frameCode === slug);

  const {
    wishlistIds,
    toggleWishlist,
    compareIds,
    toggleCompare,
    addVisitFrame,
    isFrameSelectedForVisit,
    setOrderIntentProduct,
  } = useStorefront();

  const [selectedImageIndex, setSelectedImageIndex] = useState(0);

  if (loading) {
    return (
      <div className="container-editorial py-16">
        <p className="text-sm text-charcoal-600" role="status">Loading frame details…</p>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="container-editorial py-16">
        {loadError ? <p className="mb-4 text-sm text-red-700" role="alert">{loadError}</p> : null}
        <EmptyState
          icon={<Info className="h-6 w-6" />}
          title="Frame not found"
          description="This frame could not be found in the current catalogue."
          actionLabel={backLabel}
          onAction={() => navigate(backTo)}
        />
      </div>
    );
  }

  const activeImage = product.images[selectedImageIndex] ?? product.images[0];
  const isAvailable = product.stockStatus === 'AVAILABLE';
  const supportsPowerLenses = product.supportsPrescription === true
    || (product.supportsPrescription === undefined && product.eyewearType !== 'SUNGLASSES');
  const isWishlisted = wishlistIds.includes(product.id);
  const isCompared = compareIds.includes(product.id);
  const isInVisitTray = isFrameSelectedForVisit(product.id);

  const whatsappUrl = buildWhatsAppLink(
    PREVIEW_SHOWROOM_CONFIG.whatsappNumber,
    `Hello Eye Metro Optics, I am interested in frame ${product.frameCode}. Please share more details.`,
  );

  const productTypes = new Set(product.eyewearTypes ?? [product.eyewearType]);
  const productCategories = new Set(product.categories ?? []);
  const directMatches = products.filter((p) => p.id !== product.id && (
    p.eyewearTypes?.some((type) => productTypes.has(type))
    || productTypes.has(p.eyewearType)
    || p.categories?.some((category) => productCategories.has(category))
    || p.audience === product.audience
  ));
  const fallbackMatches = products.filter(
    (p) => p.id !== product.id && !directMatches.some((d) => d.id === p.id),
  );
  const relatedProducts = [...directMatches, ...fallbackMatches].slice(0, 4);

  return (
    <div className="container-editorial py-10 lg:py-14">
      <BackLink to={backTo} label={backLabel} />

      <div className="mt-6 grid gap-10 lg:grid-cols-12">
        {/* Left: Multi-angle Gallery */}
        <div className="space-y-4 lg:col-span-7">
          <div className="overflow-hidden rounded-3xl border border-ivory-300 bg-white">
            <img
              src={activeImage?.imageUrl}
              alt={`${product.name} - ${activeImage?.angleLabel ?? 'Front'}`}
              className="aspect-[4/3] w-full object-cover"
            />
          </div>

          {product.images.length > 1 ? (
            <div className="flex gap-3 overflow-x-auto">
              {product.images.map((img, idx) => (
                <button
                  key={img.id}
                  type="button"
                  onClick={() => setSelectedImageIndex(idx)}
                  className={cn(
                    'overflow-hidden rounded-xl border bg-white p-1 transition',
                    selectedImageIndex === idx
                      ? 'border-charcoal-950 ring-1 ring-charcoal-950'
                      : 'border-ivory-300 opacity-80 hover:opacity-100',
                  )}
                >
                  <img
                    src={img.imageUrl}
                    alt={img.angleLabel}
                    className="h-16 w-24 rounded-lg object-cover"
                  />
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {/* Right: Specs, Frame-Only Price Clarity & Actions */}
        <div className="space-y-6 lg:col-span-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="bronze">{product.frameCode}</Badge>
              <Badge tone={isAvailable ? 'sage' : 'danger'}>
                {isAvailable ? 'Available' : 'Currently Unavailable'}
              </Badge>
              {product.isNewArrival ? <Badge tone="neutral">New Arrival</Badge> : null}
              {product.isBestSeller ? <Badge tone="neutral">Best Seller</Badge> : null}
            </div>

            <h1 className="font-display mt-3 text-4xl font-semibold text-charcoal-950">
              {product.name}
            </h1>
            <p className="mt-1 text-sm text-charcoal-500">
              {product.brand ? `${product.brand} • ` : ''}
              {product.categoryName} • {product.audience}
            </p>
          </div>

          {/* Unmistakable Frame-Only Pricing Box */}
          <div className="rounded-2xl border border-ivory-300 bg-white p-5 shadow-subtle">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-3xl font-semibold text-charcoal-950">
                {formatInr(product.frameOnlyPriceInr)}
              </span>
              <span className="rounded-full bg-ivory-200 px-3 py-1 text-xs font-semibold text-charcoal-800">
                FRAME-ONLY PRICE
              </span>
            </div>

            <p className="mt-2 text-xs leading-relaxed text-charcoal-600">
              <strong>Lenses Included:</strong> {product.lensesIncluded ? 'Yes' : 'No — this listing is for the frame only.'}{' '}
              <strong>Prescription eligibility:</strong> {supportsPowerLenses ? 'Available; lens options are confirmed with our optical team.' : 'Not available for this frame.'}{' '}
              For frame-only orders, choose Home Delivery or Showroom Collection and pay offline at
              handover (no online payment gateway).
            </p>

            {supportsPowerLenses ? (
              <div className="mt-3 rounded-xl border border-bronze-500/20 bg-bronze-100/60 p-3 text-xs leading-relaxed text-bronze-700">
                <strong>Need Prescription Spectacles?</strong> Prescription lenses are extra. Final
                lens selection, prescription verification, fitting, and total quotation are confirmed
                with our optical expert at the showroom.
              </div>
            ) : null}
          </div>

          {/* Primary Business Actions */}
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Button
                variant="outline"
                size="lg"
                disabled={!isAvailable}
                onClick={() => setOrderIntentProduct(product)}
              >
                Order Frame Only
              </Button>
              <Button
                variant="primary"
                size="lg"
                onClick={() => addVisitFrame(product, 'DIRECT_PRODUCT_PAGE')}
              >
                {isInVisitTray ? 'In Showroom Visit Tray' : 'Book Store Visit / Rx'}
              </Button>
            </div>

            <div className={`grid gap-2 ${product.isVirtualTryOnEnabled === false ? 'grid-cols-2' : 'grid-cols-3'}`}>
              {product.isVirtualTryOnEnabled !== false ? (
                <Link to={buildVirtualTryOnUrl(product)}>
                  <Button variant="secondary" fullWidth size="sm">
                    <Sparkles className="h-3.5 w-3.5" />
                    Virtual Try-On
                  </Button>
                </Link>
              ) : null}

              <Button
                variant="outline"
                fullWidth
                size="sm"
                onClick={() => toggleWishlist(product.id)}
              >
                <Heart className={cn('h-3.5 w-3.5', isWishlisted && 'fill-current')} />
                {isWishlisted ? 'Saved' : 'Wishlist'}
              </Button>

              <Button
                variant="outline"
                fullWidth
                size="sm"
                onClick={() => toggleCompare(product.id)}
              >
                <Columns2 className="h-3.5 w-3.5" />
                {isCompared ? 'Comparing' : 'Compare'}
              </Button>
            </div>

            {whatsappUrl ? (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-sage-600/30 bg-sage-100 px-4 py-2.5 text-xs font-semibold text-sage-700 transition hover:bg-sage-700 hover:text-white"
              >
                <MessageCircle className="h-4 w-4" />
                Enquire on WhatsApp about {product.frameCode}
              </a>
            ) : (
              <div className="flex items-center gap-2 rounded-xl border border-ivory-300 bg-ivory-100 px-4 py-2.5 text-xs text-charcoal-600">
                <MessageCircle className="h-4 w-4 shrink-0 text-bronze-700" />
                <span>
                  WhatsApp quick enquiry activates once the owner configures their WhatsApp Business
                  number in showroom settings.
                </span>
              </div>
            )}
          </div>

          <p className="text-sm leading-relaxed text-charcoal-600">{product.description}</p>

          {/* Specifications Table */}
          <div className="rounded-2xl border border-ivory-300 bg-white p-5">
            <h2 className="font-display text-2xl font-semibold text-charcoal-950">
              Frame Specifications
            </h2>
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
              <div>
                <dt className="text-charcoal-500">Frame Code</dt>
                <dd className="font-semibold text-charcoal-950">{product.frameCode}</dd>
              </div>
              <div>
                <dt className="text-charcoal-500">Shape</dt>
                <dd className="font-semibold text-charcoal-950">{product.frameShape}</dd>
              </div>
              <div>
                <dt className="text-charcoal-500">Material</dt>
                <dd className="font-semibold text-charcoal-950">{product.frameMaterial}</dd>
              </div>
              <div>
                <dt className="text-charcoal-500">Colour</dt>
                <dd className="font-semibold text-charcoal-950">{product.frameColour}</dd>
              </div>
              <div>
                <dt className="text-charcoal-500">Dimensions</dt>
                <dd className="font-semibold text-charcoal-950">
                  {product.dimensions.lensWidthMm} - {product.dimensions.bridgeMm} -{' '}
                  {product.dimensions.templeLengthMm} mm
                </dd>
              </div>
              <div>
                <dt className="text-charcoal-500">Total Width</dt>
                <dd className="font-semibold text-charcoal-950">
                  {product.dimensions.frameWidthMm} mm
                </dd>
              </div>
            </dl>

            <div className="mt-4 flex items-center gap-2 border-t border-ivory-200 pt-3 text-xs text-charcoal-600">
              <CheckCircle2 className="h-4 w-4 text-sage-700" />
              <span>Available to pair with multi-frame showroom visit bookings</span>
            </div>
          </div>
        </div>
      </div>

      {/* Related & Similar Frames */}
      {relatedProducts.length > 0 ? (
        <section className="mt-16 border-t border-ivory-300 pt-12">
          <h2 className="font-display text-3xl font-semibold text-charcoal-950">
            Similar &amp; Related Frames
          </h2>
          <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4 lg:gap-4">
            {relatedProducts.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
