import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { Product } from '@/types/eyewear';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function buildWhatsAppLink(whatsappNumber: string | null, message: string): string | null {
  if (!whatsappNumber) return null;
  const cleaned = whatsappNumber.replace(/[^\d]/g, '');
  if (!cleaned) return null;
  return `https://wa.me/${cleaned}?text=${encodeURIComponent(message)}`;
}

export function buildVirtualTryOnParams(product: Product): URLSearchParams {
  const primaryImage = product.images.find((image) => image.isPrimary) ?? product.images[0];
  const frameSize = product.frameSize
    ?? (product.audience === 'KIDS' || product.dimensions.frameWidthMm <= 132
      ? 'SMALL'
      : product.dimensions.frameWidthMm >= 145 ? 'LARGE' : 'MEDIUM');
  return new URLSearchParams({
    productId: product.id,
    frameCode: product.frameCode,
    name: product.name,
    image: primaryImage?.imageUrl ?? '',
    category: product.categoryName,
    categories: (product.categories ?? []).join(','),
    audience: product.audience,
    stockStatus: product.stockStatus,
    dimensions: JSON.stringify(product.dimensions),
    frameSize,
    shape: product.frameShape,
    colour: product.frameColour,
    price: String(product.frameOnlyPriceInr),
  });
}

export function buildVirtualTryOnUrl(product: Product): string {
  return `/try-on?${buildVirtualTryOnParams(product).toString()}`;
}
