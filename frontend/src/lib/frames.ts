import {
  collection,
  getDocs,
  onSnapshot,
  query,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { PREVIEW_PRODUCTS } from '@/data/devPreviewFixtures';
import { db } from '@/lib/firebase';
import { mapVirtualTryOnAssets, mapVirtualTryOnConfiguration } from '@/lib/virtualTryOn';
import type { FrameSize, Product } from '@/types/eyewear';

const DEFAULT_DIMENSIONS: Product['dimensions'] = {
  lensWidthMm: 52,
  bridgeMm: 18,
  templeLengthMm: 145,
  frameWidthMm: 138,
};

function text(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value);
}

function normalizeAudience(value: unknown): Product['audience'] | null {
  const normalized = text(value).trim().toUpperCase().replace(/[^A-Z]/g, '');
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

function collectionValues(data: DocumentData): string[] {
  return ['collections', 'collectionTags', 'badges', 'tags'].flatMap((key) => {
    const values = data[key];
    if (typeof values === 'string') return [values];
    if (!Array.isArray(values)) return [];
    return values.map((value: unknown) => {
      if (typeof value === 'string') return value;
      if (!value || typeof value !== 'object') return '';
      const item = value as Record<string, unknown>;
      return text(item.tag ?? item.label ?? item.name);
    }).filter(Boolean);
  });
}

function normalizedCollectionName(value: unknown): string {
  return text(value).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function primaryCategoryName(data: DocumentData, frameCategories: string[] = []): string {
  const raw = text(data.primaryCategory).trim()
    || text(data.categoryName).trim()
    || text(data.category).trim();
  const normalized = normalizedCollectionName(raw);
  const categories: Record<string, string> = {
    men: 'Men',
    mens: 'Men',
    women: 'Women',
    womens: 'Women',
    kids: 'Kids',
    eyeglasses: 'Eyeglasses',
    sunglasses: 'Sunglasses',
    prescription: 'Prescription Frames',
    prescriptionframes: 'Prescription Frames',
    fashion: 'Fashion Frames',
    fashionframes: 'Fashion Frames',
    premium: 'Premium Frames',
    premiumframes: 'Premium Frames',
  };
  return (categories[normalized] ?? raw) || frameCategories[0] || 'Eyeglasses';
}

function canonicalFrameCategory(value: unknown): string | null {
  const normalized = normalizedCollectionName(value);
  const categories: Record<string, string> = {
    men: 'Men',
    mens: 'Men',
    women: 'Women',
    womens: 'Women',
    kids: 'Kids',
    eyeglasses: 'Eyeglasses',
    optical: 'Eyeglasses',
    sunglasses: 'Sunglasses',
    prescription: 'Prescription Frames',
    prescriptionframes: 'Prescription Frames',
    fashion: 'Fashion Frames',
    fashionframes: 'Fashion Frames',
    premium: 'Premium Frames',
    premiumframes: 'Premium Frames',
  };
  return categories[normalized] ?? null;
}

function frameCategoriesValue(data: DocumentData): string[] {
  const rawCategories = Array.isArray(data.categories)
    ? data.categories
    : typeof data.categories === 'string' ? [data.categories] : [];
  const candidates = [
    ...rawCategories,
    data.primaryCategory,
    data.categoryName,
    data.category,
    data.audience,
    data.gender,
    data.targetAudience,
    data.eyewearType,
    data.productType,
    data.type,
  ];
  const selected = new Set(
    candidates.map(canonicalFrameCategory).filter((value): value is string => value !== null),
  );
  const selectedCategories = ['Men', 'Women', 'Kids', 'Eyeglasses', 'Sunglasses', 'Prescription Frames', 'Fashion Frames', 'Premium Frames']
    .filter((category) => selected.has(category));
  const categories = selectedCategories.length ? selectedCategories : ['Eyeglasses'];
  const supportsPrescription = data.supportsPrescription === true
    || categories.includes('Prescription Frames')
    || (typeof data.supportsPrescription !== 'boolean' && categories.includes('Eyeglasses'));
  if (supportsPrescription && !categories.includes('Prescription Frames')) {
    categories.push('Prescription Frames');
  }
  return categories;
}

function hasCollection(data: DocumentData, tag: string): boolean {
  const aliases: Record<string, string[]> = {
    newarrivals: ['newarrivals', 'newarrival'],
    trendingframes: ['trendingframes', 'trending'],
    bestsellers: ['bestsellers', 'bestseller'],
    premiumcollection: ['premiumcollection', 'premium', 'premiumframes'],
    recommendedframes: ['recommendedframes', 'recommended'],
    seasonalcollections: ['seasonalcollections', 'seasonalcollection', 'seasonal'],
    specialoffers: ['specialoffers', 'specialoffer', 'offers', 'offer'],
  };
  const expected = normalizedCollectionName(tag);
  const names = aliases[expected] ?? [expected];
  return collectionValues(data).some((value) => names.includes(normalizedCollectionName(value)));
}

const COLLECTION_FLAG_NAMES = [
  'isNewArrival',
  'isTrending',
  'isBestSeller',
  'isPremium',
  'isRecommended',
  'isSeasonal',
  'hasOffer',
] as const;

function collectionFlag(
  data: DocumentData,
  flag: (typeof COLLECTION_FLAG_NAMES)[number],
  tag: string,
  defaultWhenUnspecified = false,
): boolean {
  const hasMetadata = collectionValues(data).length > 0
    || COLLECTION_FLAG_NAMES.some((name) => typeof data[name] === 'boolean');
  return data[flag] === true || hasCollection(data, tag) || (!hasMetadata && defaultWhenUnspecified);
}

function audienceValue(data: DocumentData): Product['audience'] {
  const savedAudience = normalizeAudience(data.audience)
    ?? normalizeAudience(data.gender)
    ?? normalizeAudience(data.targetAudience)
    ?? normalizeAudience(data.demographic);
  if (savedAudience) return savedAudience;

  const categoryAudience = normalizeAudience(data.primaryCategory)
    ?? normalizeAudience(data.categoryName)
    ?? normalizeAudience(data.category);
  if (categoryAudience) return categoryAudience;

  const candidates = [
    ...(Array.isArray(data.categories) ? data.categories : []),
  ];
  for (const candidate of candidates) {
    const audience = normalizeAudience(candidate);
    if (audience) return audience;
  }
  return 'UNISEX';
}

function normalizeEyewearType(value: unknown): Product['eyewearType'] | null {
  const normalized = text(value).trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (normalized.includes('SUNGLASS') || normalized === 'SUN') return 'SUNGLASSES';
  if (normalized.includes('PRESCRIPTION')) return 'PRESCRIPTION_FRAMES';
  if (normalized.includes('FASHION')) return 'FASHION_FRAMES';
  if (normalized.includes('EYEGLASS') || normalized.includes('OPTICAL') || normalized === 'PREMIUM') {
    return 'EYEGLASSES';
  }
  return null;
}

function eyewearTypesValue(
  data: DocumentData,
  categories: string[],
  supportsPrescription: boolean,
): Product['eyewearType'][] {
  const savedTypes = Array.isArray(data.eyewearTypes) ? data.eyewearTypes : [];
  const candidates = [
    ...savedTypes,
    data.eyewearType,
    data.productType,
    data.type,
  ];
  const types = new Set<Product['eyewearType']>();
  for (const candidate of candidates) {
    const type = normalizeEyewearType(candidate);
    if (type) types.add(type);
  }
  if (categories.includes('Eyeglasses') || categories.includes('Premium Frames')) types.add('EYEGLASSES');
  if (categories.includes('Sunglasses')) types.add('SUNGLASSES');
  if (categories.includes('Prescription Frames') || supportsPrescription) types.add('PRESCRIPTION_FRAMES');
  if (categories.includes('Fashion Frames')) types.add('FASHION_FRAMES');
  if (types.size === 0) types.add('EYEGLASSES');
  return [...types];
}

function eyewearTypeValue(
  data: DocumentData,
  types: Product['eyewearType'][],
): Product['eyewearType'] {
  return normalizeEyewearType(data.eyewearType)
    ?? normalizeEyewearType(data.productType)
    ?? types[0]
    ?? 'EYEGLASSES';
}

function mapTimestamp(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && 'toDate' in value && typeof value.toDate === 'function') {
    return value.toDate().toISOString();
  }
  return '1970-01-01T00:00:00.000Z';
}

export function mapFrameDocument(
  document: QueryDocumentSnapshot<DocumentData>,
): Product | null {
  const data = document.data();
  const frameCode = text(data.frameCode).trim() || document.id;
  const name = text(data.name).trim() || text(data.title).trim();
  if (!name) return null;

  const categories = frameCategoriesValue(data);
  const categoryName = primaryCategoryName(data, categories);
  const supportsPrescription = data.supportsPrescription === true
    || categories.includes('Prescription Frames');
  const eyewearTypes = eyewearTypesValue(data, categories, supportsPrescription);
  const rawDimensions = data.dimensions as Partial<Product['dimensions']> | undefined;
  const dimensions = rawDimensions
    && typeof rawDimensions.lensWidthMm === 'number'
    && typeof rawDimensions.bridgeMm === 'number'
    && typeof rawDimensions.templeLengthMm === 'number'
    && typeof rawDimensions.frameWidthMm === 'number'
    ? {
        lensWidthMm: rawDimensions.lensWidthMm,
        bridgeMm: rawDimensions.bridgeMm,
        templeLengthMm: rawDimensions.templeLengthMm,
        frameWidthMm: rawDimensions.frameWidthMm,
      }
    : DEFAULT_DIMENSIONS;

  const imageRecords = Array.isArray(data.images) && data.images.length
    ? data.images
    : Array.isArray(data.frameImages)
      ? data.frameImages
      : data.frameImages ? [data.frameImages] : [];
  const images = imageRecords
    .map((image: unknown, index: number) => {
      if (typeof image === 'string') {
        if (!image.trim()) return null;
        return {
          id: `${document.id}-${index}`,
          imageUrl: image,
          angleLabel: 'Front',
          isPrimary: index === 0,
        };
      }
      if (!image || typeof image !== 'object') return null;
      const item = image as Record<string, unknown>;
      const imageUrl = text(item.imageUrl).trim() || text(item.url).trim();
      if (!imageUrl) return null;
      return {
        id: text(item.id) || `${document.id}-${index}`,
        imageUrl,
        angleLabel: text(item.angleLabel) || 'Front',
        isPrimary: item.isPrimary === true || index === 0,
      };
    })
    .filter((image): image is NonNullable<typeof image> => image !== null);
  if (!images.length && typeof data.imageUrl === 'string' && data.imageUrl.trim()) {
    images.push({
      id: `${document.id}-front`,
      imageUrl: data.imageUrl,
      angleLabel: 'Front',
      isPrimary: true,
    });
  }
  images.sort((left, right) => Number(right.isPrimary) - Number(left.isPrimary));

  const rawPrice = Number(data.frameOnlyPriceInr ?? data.priceInr ?? data.price ?? 0);
  const savedFrameSize = text(data.frameSize).trim().toUpperCase();
  const frameSize: FrameSize = savedFrameSize === 'SMALL'
    || savedFrameSize === 'MEDIUM'
    || savedFrameSize === 'LARGE'
    ? savedFrameSize
    : audienceValue(data) === 'KIDS'
      ? 'SMALL'
      : dimensions.frameWidthMm <= 132 ? 'SMALL' : dimensions.frameWidthMm >= 145 ? 'LARGE' : 'MEDIUM';
  const virtualTryOn = mapVirtualTryOnConfiguration(data.virtualTryOn);
  const mappedAssets = [
    ...mapVirtualTryOnAssets(data.virtualTryOnAssets),
    ...(virtualTryOn?.assets ?? []),
  ];
  const virtualTryOnAssets = [...new Map(
    mappedAssets
      .filter((asset) => asset.status === 'APPROVED')
      .map((asset) => [asset.id ?? `${asset.kind}:${asset.url}`, asset]),
  ).values()];
  const approvedVirtualTryOn = virtualTryOn
    ? { ...virtualTryOn, assets: virtualTryOnAssets }
    : null;
  return {
    id: document.id,
    frameCode,
    slug: text(data.slug) || document.id,
    name,
    brand: typeof data.brand === 'string' && data.brand ? data.brand : null,
    categorySlug: text(data.categorySlug)
      || categoryName.toLowerCase().trim().replace(/\s+/g, '-'),
    categoryName,
    categories,
    audience: audienceValue(data),
    eyewearType: eyewearTypeValue(data, eyewearTypes),
    eyewearTypes,
    supportsPrescription,
    frameShape: text(data.frameShape).trim() || text(data.shape).trim(),
    frameMaterial: text(data.frameMaterial).trim() || text(data.material).trim(),
    frameColour: text(data.frameColour).trim() || text(data.color).trim() || text(data.colour).trim(),
    colourVariants: Array.isArray(data.colourVariants) ? data.colourVariants.map(String) : [],
    glbUrl: text(data.glbUrl).trim() || text(data.vtoGlbUrl).trim() || text(data.glb_url).trim() || null,
    virtualTryOn: approvedVirtualTryOn,
    virtualTryOnAssets,
    dimensions,
    frameSize,
    frameOnlyPriceInr: Number.isFinite(rawPrice) ? rawPrice : 0,
    lensesIncluded: data.lensesIncluded === true,
    lensStartingPriceNote: typeof data.lensStartingPriceNote === 'string'
      ? data.lensStartingPriceNote
      : null,
    description: text(data.description),
    stockStatus: data.stockStatus === 'UNAVAILABLE' ? 'UNAVAILABLE' : 'AVAILABLE',
    isNewArrival: collectionFlag(data, 'isNewArrival', 'New Arrivals', true),
    isBestSeller: collectionFlag(data, 'isBestSeller', 'Best Sellers'),
    isTrending: collectionFlag(data, 'isTrending', 'Trending Frames'),
    isFeatured: data.isFeatured === true,
    isVirtualTryOnEnabled: data.isVirtualTryOnEnabled !== false && virtualTryOn?.enabled !== false,
    isPremium: data.isPremium === true
      || hasCollection(data, 'Premium Collection')
      || categories.includes('Premium Frames'),
    isRecommended: collectionFlag(data, 'isRecommended', 'Recommended Frames', true),
    isSeasonal: collectionFlag(data, 'isSeasonal', 'Seasonal Collections'),
    hasOffer: collectionFlag(data, 'hasOffer', 'Special Offers'),
    popularityScore: Number(data.popularityScore ?? 0),
    createdAt: mapTimestamp(data.createdAt),
    images,
  };
}

export async function getPublishedFrameDocuments(): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  let timeoutId = 0;
  const reads = Promise.all([
    getDocs(query(collection(db, 'products'), where('published', '==', true))),
    getDocs(query(collection(db, 'frames'), where('published', '==', true))),
  ]).then(([products, frames]) => mergePublishedFrameDocuments(frames.docs, products.docs));
  const timeout = new Promise<QueryDocumentSnapshot<DocumentData>[]>((_, reject) => {
    timeoutId = window.setTimeout(
      () => reject(new Error('Frame catalogue request timed out. Check your connection and retry.')),
      15_000,
    );
  });
  try {
    return await Promise.race([reads, timeout]);
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function mergePublishedFrameDocuments(
  frames: QueryDocumentSnapshot<DocumentData>[],
  products: QueryDocumentSnapshot<DocumentData>[],
): QueryDocumentSnapshot<DocumentData>[] {
  const byFrameCode = new Map<string, QueryDocumentSnapshot<DocumentData>>();
  for (const frame of frames) {
    const frameCode = text(frame.get('frameCode')).trim() || frame.id;
    byFrameCode.set(frameCode, frame);
  }
  for (const product of products) {
    const frameCode = text(product.get('frameCode')).trim() || product.id;
    byFrameCode.set(frameCode, product);
  }
  return [...byFrameCode.values()];
}

function attachApprovedVirtualTryOnAssets(
  products: Product[],
  documents: QueryDocumentSnapshot<DocumentData>[],
): Product[] {
  const assetsByProduct = new Map<string, ReturnType<typeof mapVirtualTryOnAssets>>();
  for (const document of documents) {
    const data = document.data();
    const productId = text(data.productId).trim();
    if (!productId || data.status !== 'APPROVED') continue;
    const mapped = mapVirtualTryOnAssets([{ ...data, id: document.id }]);
    if (mapped.length) {
      assetsByProduct.set(productId, [...(assetsByProduct.get(productId) ?? []), ...mapped]);
    }
  }
  return products.map((product) => {
    const approvedAssets = assetsByProduct.get(product.id);
    if (!approvedAssets?.length) return product;
    return {
      ...product,
      virtualTryOnAssets: approvedAssets,
      virtualTryOn: {
        ...(product.virtualTryOn ?? {}),
        assets: approvedAssets,
      },
    };
  });
}

export function subscribePublishedFrameProducts(
  onProducts: (products: Product[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  let frameDocs: QueryDocumentSnapshot<DocumentData>[] = [];
  let productDocs: QueryDocumentSnapshot<DocumentData>[] = [];
  let virtualTryOnAssetDocs: QueryDocumentSnapshot<DocumentData>[] = [];
  let framesReady = false;
  let productsReady = false;
  let assetsReady = false;
  let stopped = false;
  let unsubscribeFrames: Unsubscribe = () => undefined;
  let unsubscribeProducts: Unsubscribe = () => undefined;
  let unsubscribeAssets: Unsubscribe = () => undefined;

  const publish = () => {
    if (!stopped && framesReady && productsReady && assetsReady) {
      const products = mergePublishedFrameDocuments(frameDocs, productDocs)
        .map(mapFrameDocument)
        .filter((product): product is Product => product !== null && product.frameCode.length > 0);
      onProducts(attachApprovedVirtualTryOnAssets(products, virtualTryOnAssetDocs));
    }
  };
  const handleError = (error: Error) => {
    if (stopped) return;
    stopped = true;
    unsubscribeFrames();
    unsubscribeProducts();
    unsubscribeAssets();
    onError(error);
  };

  unsubscribeFrames = onSnapshot(
    query(collection(db, 'frames'), where('published', '==', true)),
    (snapshot) => {
      frameDocs = snapshot.docs;
      framesReady = true;
      publish();
    },
    handleError,
  );
  unsubscribeProducts = onSnapshot(
    query(collection(db, 'products'), where('published', '==', true)),
    (snapshot) => {
      productDocs = snapshot.docs;
      productsReady = true;
      publish();
    },
    handleError,
  );
  unsubscribeAssets = onSnapshot(
    query(collection(db, 'virtualTryOnAssets'), where('status', '==', 'APPROVED')),
    (snapshot) => {
      virtualTryOnAssetDocs = snapshot.docs;
      assetsReady = true;
      publish();
    },
    (error) => {
      console.error('Could not load approved Virtual Try-On assets:', error);
      virtualTryOnAssetDocs = [];
      assetsReady = true;
      publish();
    },
  );

  return () => {
    stopped = true;
    unsubscribeFrames();
    unsubscribeProducts();
    unsubscribeAssets();
  };
}

export async function getPublishedFrameProducts(): Promise<Product[]> {
  const documents = await getPublishedFrameDocuments();
  const products = documents
    .map(mapFrameDocument)
    .filter((product): product is Product => product !== null && product.frameCode.length > 0);
  const baseProducts = products.length ? products : PREVIEW_PRODUCTS;
  try {
    const snapshot = await getDocs(query(
      collection(db, 'virtualTryOnAssets'),
      where('status', '==', 'APPROVED'),
    ));
    return attachApprovedVirtualTryOnAssets(baseProducts, snapshot.docs);
  } catch (error) {
    console.error('Could not load approved Virtual Try-On assets:', error);
    return baseProducts;
  }
}
