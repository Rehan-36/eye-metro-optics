import type { AudienceGender, Product } from '@/types/eyewear';

export type AudienceFilterValue = AudienceGender | '';

export const AUDIENCE_FILTER_OPTIONS = [
  { value: '', label: 'All', thumbnailSrc: '' },
  { value: 'MEN', label: 'Men', thumbnailSrc: '/images/audience/sunglasses-men.jpg' },
  { value: 'WOMEN', label: 'Women', thumbnailSrc: '/images/audience/sunglasses-women.jpg' },
  { value: 'KIDS', label: 'Kids', thumbnailSrc: '/images/audience/sunglasses-kids.jpg' },
  { value: 'UNISEX', label: 'Unisex', thumbnailSrc: '/images/audience/sunglasses-unisex.jpg' },
] as const;

export function normalizeAudienceValue(value: unknown): AudienceGender | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (normalized.startsWith('MEN') || normalized === 'MALE') return 'MEN';
  if (
    normalized.startsWith('WOMEN')
    || normalized.startsWith('WOMAN')
    || normalized.startsWith('LADY')
    || normalized === 'FEMALE'
  ) return 'WOMEN';
  if (normalized.startsWith('KID') || normalized.startsWith('CHILD') || normalized.startsWith('JUNIOR')) {
    return 'KIDS';
  }
  if (normalized.startsWith('UNISEX') || normalized === 'ALL') return 'UNISEX';
  return null;
}

export function normalizeAudienceFilter(value: unknown): AudienceFilterValue | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toUpperCase();
  if (!normalized || normalized === 'ALL') return '';
  return normalizeAudienceValue(normalized);
}

export function matchesAudience(
  product: Pick<Product, 'audience' | 'categories'>,
  requestedAudience: unknown,
): boolean {
  const selectedAudience = normalizeAudienceFilter(requestedAudience);
  if (!selectedAudience) return true;

  const productAudience = normalizeAudienceValue(product.audience);
  if (productAudience) {
    return productAudience === selectedAudience || productAudience === 'UNISEX';
  }

  return (product.categories ?? [])
    .map(normalizeAudienceValue)
    .some((audience) => audience === selectedAudience || audience === 'UNISEX');
}
