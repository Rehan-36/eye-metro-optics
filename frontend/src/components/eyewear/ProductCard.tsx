import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Columns2, Heart, Image as ImageIcon, Sparkles } from 'lucide-react';
import type { Product } from '@/types/eyewear';
import { useStorefront } from '@/context/StorefrontContext';
import { buildVirtualTryOnUrl, cn, formatInr } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';

export function ProductCard({ product }: { product: Product }) {
  const location = useLocation();
  const {
    wishlistIds,
    toggleWishlist,
    compareIds,
    toggleCompare,
    addVisitFrame,
    isFrameSelectedForVisit,
    setOrderIntentProduct,
  } = useStorefront();

  const isWishlisted = wishlistIds.includes(product.id);
  const isCompared = compareIds.includes(product.id);
  const isInVisitTray = isFrameSelectedForVisit(product.id);
  const isAvailable = product.stockStatus === 'AVAILABLE';
  const backTo = `${location.pathname}${location.search}${location.hash}`;
  const primaryImage = product.images.find((image) => image.isPrimary) ?? product.images[0];
  const fallbackImageUrl = product.audience === 'KIDS' || product.categorySlug === 'kids'
    ? '/images/frame-kids-navy.jpg'
    : product.eyewearType === 'SUNGLASSES'
      ? '/images/frame-sun-emerald.jpg'
      : '/images/frame-aviator-gold.jpg';
  const [imageUrl, setImageUrl] = useState(primaryImage?.imageUrl || fallbackImageUrl);
  const [imageLoadFailed, setImageLoadFailed] = useState(false);

  useEffect(() => {
    setImageUrl(primaryImage?.imageUrl || fallbackImageUrl);
    setImageLoadFailed(false);
  }, [fallbackImageUrl, primaryImage?.imageUrl]);

  return (
    <article className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#D5C5AA] bg-[#FCFBF8] text-[#1A1714] transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-[#C8A96E]">
      {/* Image + Quick Icon Actions */}
      <div className="relative overflow-hidden bg-[#F6F1E7]">
        <Link to={`/products/${product.slug}`} state={{ backTo }} className="block w-full">
          {imageLoadFailed ? (
            <div
              aria-label={`${product.name} image unavailable`}
              className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 bg-[#F6F1E7] text-[#80643A]"
              role="img"
            >
              <ImageIcon aria-hidden="true" className="h-6 w-6" />
              <span className="text-[10px] font-medium">Image unavailable</span>
            </div>
          ) : (
            <img
              src={imageUrl}
              alt={`${product.name} (${product.frameCode})`}
              className="block aspect-[4/3] w-full object-cover"
              loading="lazy"
              onError={() => {
                if (imageUrl !== fallbackImageUrl) {
                  setImageUrl(fallbackImageUrl);
                  return;
                }
                setImageLoadFailed(true);
              }}
            />
          )}
        </Link>

        {/* Top-left Status & Collection Tags */}
        <div className="pointer-events-none absolute left-2 right-10 top-2 flex flex-wrap gap-1 sm:left-3 sm:right-12 sm:top-3 sm:gap-1.5">
          {product.isNewArrival ? <Badge className="px-1.5 py-0.5 text-[8px] sm:px-2 sm:text-[10px]" tone="bronze">New Arrival</Badge> : null}
          {product.isBestSeller ? <Badge className="px-1.5 py-0.5 text-[8px] sm:px-2 sm:text-[10px]" tone="neutral">Best Seller</Badge> : null}
          {product.isTrending && !product.isNewArrival ? (
            <Badge className="px-1.5 py-0.5 text-[8px] sm:px-2 sm:text-[10px]" tone="muted">Trending</Badge>
          ) : null}
        </div>

        {/* Top-right Secondary Icon Actions */}
        <div className="absolute right-2 top-2 flex flex-col gap-1.5 sm:right-3 sm:top-3 sm:gap-2">
          <button
            type="button"
            onClick={() => toggleWishlist(product.id)}
            aria-label={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
            title="Add to Wishlist"
            className={cn(
              'flex h-7 w-7 items-center justify-center rounded-full border backdrop-blur-xs transition sm:h-8 sm:w-8',
              isWishlisted
                ? 'border-charcoal-900 bg-charcoal-900 text-white'
                : 'border-ivory-300 bg-white/90 text-charcoal-700 hover:bg-white hover:text-charcoal-950',
            )}
          >
            <Heart className={cn('h-3 w-3 sm:h-3.5 sm:w-3.5', isWishlisted && 'fill-current')} />
          </button>

          <button
            type="button"
            onClick={() => toggleCompare(product.id)}
            aria-label={isCompared ? 'Remove from compare' : 'Compare frame'}
            title="Compare Frame"
            className={cn(
              'flex h-7 w-7 items-center justify-center rounded-full border backdrop-blur-xs transition sm:h-8 sm:w-8',
              isCompared
                ? 'border-bronze-600 bg-bronze-600 text-white'
                : 'border-ivory-300 bg-white/90 text-charcoal-700 hover:bg-white hover:text-charcoal-950',
            )}
          >
            <Columns2 className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="flex min-w-0 flex-1 flex-col p-2.5 sm:p-3.5 lg:p-3">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <span className="min-w-0 flex-1 truncate text-[9px] font-semibold uppercase tracking-wide text-bronze-700 sm:text-[11px] sm:tracking-wider">
            {product.frameCode}
            {product.brand ? ` • ${product.brand}` : ''}
          </span>
          <Badge tone={isAvailable ? 'sage' : 'danger'} className="max-w-full shrink-0 px-1.5 text-[9px] sm:px-2 sm:text-[10px]">
            {isAvailable ? 'Available' : 'Unavailable'}
          </Badge>
        </div>

        <Link
          to={`/products/${product.slug}`}
          state={{ backTo }}
          className="font-display mt-1 min-h-[2.4em] line-clamp-2 text-[15px] font-semibold leading-tight text-charcoal-950 transition group-hover:text-bronze-700 sm:mt-1.5 sm:min-h-0 sm:line-clamp-1 sm:text-lg sm:leading-snug lg:text-base"
        >
          {product.name}
        </Link>

        <p className="mt-1 truncate text-[10px] text-charcoal-500 sm:text-xs">
          {product.frameShape} • {product.frameColour}
        </p>

        {/* Frame-Only Price Clarity */}
        <div className="mt-2 border-t border-ivory-200 pt-2 sm:mt-2.5 sm:pt-2.5">
          <div>
            <span className="block text-[15px] font-semibold text-charcoal-950 sm:text-lg lg:text-base">
              {formatInr(product.frameOnlyPriceInr)}
            </span>
            <span className="mt-0.5 block text-[10px] font-medium text-charcoal-500 sm:text-[11px]">
              Frame-Only Price
            </span>
          </div>
          <p className="mt-0.5 text-[10px] leading-snug text-charcoal-500 sm:text-[11px]">
            Lenses not included • Pay offline or visit for Rx
          </p>
        </div>

        {/* Clear frame actions */}
        <div className="mt-auto space-y-1.5 pt-2.5 sm:space-y-2 sm:pt-3">
          {product.isVirtualTryOnEnabled !== false ? (
            <Link
              to={buildVirtualTryOnUrl(product)}
              state={{ backTo }}
              aria-label={`Virtual Try-On for ${product.name}`}
              className="inline-flex h-8 w-full min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-full border border-[#C9A45C] bg-[#EFE3C8] px-1.5 text-[9px] font-semibold text-[#3A2611] transition-all duration-200 ease-out hover:bg-[#E9D7B5] sm:h-9 sm:gap-1.5 sm:px-2.5 sm:text-[10px]"
            >
              <Sparkles className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />
              Virtual Try-On
            </Link>
          ) : null}
          <div className="grid min-w-0 grid-cols-2 gap-1.5 sm:gap-2">
            <button
              type="button"
              disabled={!isAvailable}
              onClick={() => setOrderIntentProduct(product)}
              className="product-card-order-action inline-flex min-h-8 h-full w-full min-w-0 items-center justify-center rounded-full border border-[#B8996E] bg-[#F3ECE0] px-1 py-1 text-center text-[9px] font-bold leading-tight text-[#1A1714] transition-all duration-200 ease-out hover:border-[#8A5A1E] hover:bg-[#EFE4D0] disabled:pointer-events-none disabled:opacity-45 sm:min-h-9 sm:px-1.5 sm:text-[10px]"
            >
              Order Frame Only
            </button>

            <button
              type="button"
              onClick={() => addVisitFrame(product, 'DIRECT_PRODUCT_PAGE')}
              className={cn(
                'inline-flex min-h-8 h-full w-full min-w-0 items-center justify-center rounded-full px-1 py-1 text-center text-[9px] font-semibold leading-tight transition sm:min-h-9 sm:px-1.5 sm:text-[10px]',
                isInVisitTray
                  ? 'bg-sage-700 text-white'
                  : 'border border-[#181512] bg-[#181512] text-[#F9F6F0] transition-all duration-200 ease-out hover:border-[#2C1A10] hover:bg-[#2C1A10]',
              )}
            >
              {isInVisitTray ? 'Added to Visit' : 'Book Store Visit'}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
