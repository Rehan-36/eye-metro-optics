import type { AudienceGender } from '@/types/eyewear';

export const FRAME_CATEGORY_OPTIONS = [
  'Men',
  'Women',
  'Kids',
  'Eyeglasses',
  'Sunglasses',
  'Prescription Frames',
  'Fashion Frames',
  'Premium Frames',
] as const;

export const FRAME_AUDIENCE_OPTIONS: ReadonlyArray<{
  value: AudienceGender;
  label: string;
  category: string | null;
}> = [
  { value: 'MEN', label: 'Men', category: 'Men' },
  { value: 'WOMEN', label: 'Women', category: 'Women' },
  { value: 'KIDS', label: 'Kids', category: 'Kids' },
  { value: 'UNISEX', label: 'Unisex', category: null },
];

export const FRAME_TYPE_CATEGORY_OPTIONS = [
  { category: 'Eyeglasses', label: 'Frames' },
  { category: 'Sunglasses', label: 'Sunglasses' },
  { category: 'Prescription Frames', label: 'Prescription' },
  { category: 'Fashion Frames', label: 'Fashion Frames' },
  { category: 'Premium Frames', label: 'Premium Frames' },
] as const;

export const FRAME_COLLECTION_OPTIONS = [
  { key: 'isNewArrival', label: 'New Arrivals' },
  { key: 'isTrending', label: 'Trending Frames' },
  { key: 'isBestSeller', label: 'Best Sellers' },
  { key: 'isPremium', label: 'Premium Collection' },
  { key: 'isRecommended', label: 'Recommended Frames' },
  { key: 'isSeasonal', label: 'Seasonal Collections' },
  { key: 'hasOffer', label: 'Special Offers' },
] as const;

export type FrameCollectionKey = (typeof FRAME_COLLECTION_OPTIONS)[number]['key'];
export type FrameCollectionFlags = Record<FrameCollectionKey, boolean>;

export const DEFAULT_FRAME_COLLECTIONS: FrameCollectionFlags = {
  isNewArrival: true,
  isTrending: false,
  isBestSeller: false,
  isPremium: false,
  isRecommended: true,
  isSeasonal: false,
  hasOffer: false,
};

const COLLECTION_ALIASES: Record<FrameCollectionKey, readonly string[]> = {
  isNewArrival: ['newarrivals', 'newarrival'],
  isTrending: ['trendingframes', 'trending'],
  isBestSeller: ['bestsellers', 'bestseller'],
  isPremium: ['premiumcollection', 'premium', 'premiumframes'],
  isRecommended: ['recommendedframes', 'recommended'],
  isSeasonal: ['seasonalcollections', 'seasonalcollection', 'seasonal'],
  hasOffer: ['specialoffers', 'specialoffer', 'offers', 'offer'],
};

const COLLECTION_SLUGS: Record<FrameCollectionKey, string> = {
  isNewArrival: 'new-arrivals',
  isTrending: 'trending',
  isBestSeller: 'best-sellers',
  isPremium: 'premium',
  isRecommended: 'recommended',
  isSeasonal: 'seasonal',
  hasOffer: 'offers',
};

const LEGACY_FLAG_ALIASES: Partial<Record<FrameCollectionKey, readonly string[]>> = {
  isNewArrival: ['newArrival', 'new_arrival'],
  isBestSeller: ['bestSeller', 'best_seller'],
};

function normalizedCollectionName(value: unknown): string {
  return typeof value === 'string' ? value.toLowerCase().replace(/[^a-z0-9]/g, '') : '';
}

export function normalizeFrameCollectionKey(value: unknown): string | null {
  const normalized = normalizedCollectionName(value);
  for (const { key } of FRAME_COLLECTION_OPTIONS) {
    if (COLLECTION_ALIASES[key].includes(normalized)) return COLLECTION_SLUGS[key];
  }
  return null;
}

function collectionValues(data: Record<string, unknown>): string[] {
  return ['collections', 'collectionTags', 'badges', 'tags'].flatMap((key) => {
    const values = data[key];
    if (typeof values === 'string') return [values];
    if (!Array.isArray(values)) return [];
    return values.map((value: unknown) => {
      if (typeof value === 'string') return value;
      if (!value || typeof value !== 'object') return '';
      const item = value as Record<string, unknown>;
      const label = item.tag ?? item.label ?? item.name;
      return typeof label === 'string' ? label : '';
    }).filter(Boolean);
  });
}

export function hasFrameCollectionMetadata(data: Record<string, unknown>): boolean {
  return collectionValues(data).length > 0
    || FRAME_COLLECTION_OPTIONS.some(({ key }) => typeof data[key] === 'boolean')
    || ['newArrival', 'new_arrival', 'bestSeller', 'best_seller'].some((key) => typeof data[key] === 'boolean');
}

export function readFrameCollectionFlag(
  data: Record<string, unknown>,
  key: FrameCollectionKey,
): boolean | null {
  if (typeof data[key] === 'boolean') return data[key] === true;

  const legacyFlag = LEGACY_FLAG_ALIASES[key]?.find((alias) => typeof data[alias] === 'boolean');
  if (legacyFlag) return data[legacyFlag] === true;

  const aliases = COLLECTION_ALIASES[key];
  return collectionValues(data).some((value) => aliases.includes(normalizedCollectionName(value)))
    ? true
    : null;
}
