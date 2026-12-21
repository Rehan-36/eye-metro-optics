import type { VirtualTryOnAsset, VirtualTryOnConfiguration } from '@/types/virtualTryOn';

export type AudienceGender = 'MEN' | 'WOMEN' | 'KIDS' | 'UNISEX';

export type EyewearType =
  | 'EYEGLASSES'
  | 'SUNGLASSES'
  | 'PRESCRIPTION_FRAMES'
  | 'FASHION_FRAMES';

export type StockStatus = 'AVAILABLE' | 'UNAVAILABLE';
export type FrameSize = 'SMALL' | 'MEDIUM' | 'LARGE';

export interface FrameDimensions {
  lensWidthMm: number;
  bridgeMm: number;
  templeLengthMm: number;
  frameWidthMm: number;
}

export interface ProductImage {
  id: string;
  imageUrl: string;
  angleLabel: string;
  isPrimary: boolean;
}

export interface Product {
  id: string;
  frameCode: string;
  slug: string;
  name: string;
  brand: string | null;
  categorySlug: string;
  categoryName: string;
  categories?: string[];
  audience: AudienceGender;
  eyewearType: EyewearType;
  eyewearTypes?: EyewearType[];
  supportsPrescription?: boolean;
  frameShape: string;
  frameMaterial: string;
  frameColour: string;
  colourVariants: string[];
  glbUrl?: string | null;
  tryOnPngUrl?: string | null;
  pngUrl?: string | null;
  vtoAssetId?: string | null;
  vtoScale?: number;
  vtoOffsetX?: number;
  vtoOffsetY?: number;
  vtoOffsetZ?: number;
  status?: unknown;
  isApproved?: unknown;
  virtualTryOn?: VirtualTryOnConfiguration | null;
  virtualTryOnAssets?: VirtualTryOnAsset[];
  dimensions: FrameDimensions;
  frameSize?: FrameSize;
  frameOnlyPriceInr: number;
  lensesIncluded: boolean;
  lensStartingPriceNote: string | null;
  description: string;
  stockStatus: StockStatus;
  isNewArrival: boolean;
  isBestSeller: boolean;
  isTrending: boolean;
  isFeatured: boolean;
  isVirtualTryOnEnabled?: boolean;
  isPremium: boolean;
  isRecommended: boolean;
  isSeasonal: boolean;
  hasOffer: boolean;
  popularityScore: number;
  createdAt: string;
  images: ProductImage[];
}

interface CategoryTileBase {
  id: string;
  name: string;
  slug: string;
  tagline: string;
  imageUrl: string;
}

export type CategoryTile = CategoryTileBase & (
  | { filterQuery: string; route?: never }
  | { route: string; filterQuery?: never }
);

export interface ShowroomConfigPreview {
  showroomName: string;
  tagline: string;
  addressDisplay: string;
  landmarkDisplay: string;
  hoursDisplay: string;
  phoneDisplay: string;
  whatsappConfigured: boolean;
  whatsappNumber: string | null;
  isPreviewConfig: boolean;
}
