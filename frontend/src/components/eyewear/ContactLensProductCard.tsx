import { Eye, ShoppingBag } from 'lucide-react';
import { CONTACT_LENS_SUBTYPE_OPTIONS, type ContactLensProduct } from '@/lib/contact-lenses';
import { formatInr } from '@/lib/utils';

export function ContactLensProductCard({
  onOrder,
  product,
}: {
  onOrder: () => void;
  product: ContactLensProduct;
}) {
  const subtypeLabel = CONTACT_LENS_SUBTYPE_OPTIONS[product.contactLensGroup]
    .find((option) => option.value === product.contactLensSubType)?.label ?? product.contactLensSubType;

  return (
    <article className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#D5C5AA] bg-[#FCFBF8] text-[#1A1714] transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-[#C8A96E]">
      <div className="relative overflow-hidden bg-[#F6F1E7]">
        {product.imageUrl ? (
          <img
            alt={product.name}
            className="block aspect-[4/3] w-full object-contain p-4"
            loading="lazy"
            src={product.imageUrl}
          />
        ) : (
          <div className="flex aspect-[4/3] w-full items-center justify-center text-[#80643A]">
            <Eye aria-hidden="true" className="h-9 w-9" />
          </div>
        )}
        <span className="absolute left-2 top-2 rounded-full bg-white/90 px-2 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#80643A]">
          {subtypeLabel}
        </span>
      </div>
      <div className="flex flex-1 flex-col p-3 sm:p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-[#80643A]">
            {product.contactLensCode || product.brand || 'Contact lenses'}
          </span>
          <span className={`shrink-0 rounded-full px-2 py-1 text-[9px] font-semibold ${
            product.stockStatus === 'AVAILABLE' ? 'bg-[#E8F0E9] text-[#42634B]' : 'bg-[#F7E8E6] text-[#8D4B43]'
          }`}>
            {product.stockStatus === 'AVAILABLE' ? 'Available' : 'Unavailable'}
          </span>
        </div>
        <h3 className="mt-1.5 min-h-[2.4em] font-serif text-base font-semibold leading-tight text-[#1A1714] sm:text-lg">
          {product.name}
        </h3>
        {product.description ? (
          <p className="mt-1 line-clamp-2 min-h-10 text-xs leading-relaxed text-charcoal-600">
            {product.description}
          </p>
        ) : <span className="mt-1 min-h-10" />}
        <div className="mt-auto border-t border-[#EAE4D9] pt-3">
          <p className="text-base font-semibold text-[#18181B]">
            {product.priceInr > 0 ? formatInr(product.priceInr) : 'Price not set'}
          </p>
          <p className="mt-0.5 text-[10px] text-charcoal-500">
            {product.priceInr > 0 ? 'Price per item' : 'An Admin-set price is required to order'}
          </p>
          <button
            className="mt-3 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-full bg-[#1A1714] px-2 text-[10px] font-semibold text-white transition hover:bg-[#342E28] disabled:cursor-not-allowed disabled:opacity-50 sm:text-xs"
            disabled={product.priceInr <= 0 || product.stockStatus !== 'AVAILABLE' || !product.published}
            onClick={onOrder}
            type="button"
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            {product.stockStatus === 'AVAILABLE' ? 'Order' : 'Unavailable'}
          </button>
        </div>
      </div>
    </article>
  );
}
