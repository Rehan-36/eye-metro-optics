import { useEffect, useMemo, useState } from 'react';
import { sendPasswordResetEmail } from 'firebase/auth';
import { getFunctions, httpsCallable } from 'firebase/functions';
import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import {
  Activity,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  CircleDollarSign,
  Eye,
  ExternalLink,
  FileText,
  Film,
  Glasses,
  ImagePlus,
  LogOut,
  KeyRound,
  Menu,
  MessageCircle,
  PackageCheck,
  Pencil,
  Phone,
  Play,
  Plus,
  Printer,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Star,
  Store,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { auth, db, firebaseApp, isFirebaseConfigured } from '@/lib/firebase';
import { MediaUploadField } from '@/components/admin/MediaUploadField';
import { ContactLensAdminSection } from '@/components/admin/ContactLensAdminSection';
import { BulkFrameAddModal, type BulkFramePublishInput } from '@/components/admin/BulkFrameAddModal';
import { formatFirebaseError, logFirebaseError } from '@/lib/firebase-error';
import { formatInr } from '@/lib/utils';
import {
  buildCampLocationUrl,
  DEFAULT_EYE_CAMP,
  resolveCampBannerImageUrl,
} from '@/lib/community-camps';
import { resolvePublicImageUrl } from '@/data/doctors';
import { normalizePhone } from '@/lib/auth';
import { isContactLensCatalogItem } from '@/lib/contact-lenses';
import { isRecentFrameArrival } from '@/lib/frames';
import {
  DEFAULT_FRAME_COLLECTIONS,
  FRAME_AUDIENCE_OPTIONS,
  FRAME_CATEGORY_OPTIONS,
  FRAME_COLLECTION_OPTIONS,
  FRAME_TYPE_CATEGORY_OPTIONS,
  hasFrameCollectionMetadata,
  readFrameCollectionFlag,
  type FrameCollectionFlags,
  type FrameCollectionKey,
} from '@/lib/frame-catalog';
import { AdminDataManagerPage } from '@/pages/admin/AdminDataManagerPage';
import type { AudienceGender, EyewearType, FrameSize, StockStatus } from '@/types/eyewear';

type AdminSection = 'overview' | 'visits' | 'appointments' | 'orders' | 'frames' | 'videos' | 'doctors' | 'offers' | 'enquiries' | 'settings' | 'customers' | 'camps' | 'reviews';
type DateFilter = 'all' | 'today' | '7days' | '30days';
type OrderFilter = 'ALL' | 'PENDING' | 'CONFIRMED' | 'READY_OR_OUT' | 'DELIVERED' | 'CANCELLED';

interface AdminRecord extends DocumentData {
  id: string;
  _collection: string;
}

interface LiveRecords {
  records: AdminRecord[];
  loading: boolean;
  error: string;
}

interface FrameDraft {
  frameCode: string;
  name: string;
  brand: string;
  categories: string[];
  supportsPrescription: boolean;
  categoryName: string;
  audience: AudienceGender;
  eyewearType: EyewearType;
  frameShape: string;
  frameMaterial: string;
  frameColour: string;
  frameOnlyPriceInr: string;
  frameSize: FrameSize;
  imageUrl: string;
  imageStoragePath: string;
  sideImageUrl: string;
  sideImageStoragePath: string;
  lifestyleImageUrl: string;
  lifestyleImageStoragePath: string;
  description: string;
  stockStatus: StockStatus;
  published: boolean;
  isFeatured: boolean;
  isVirtualTryOnEnabled: boolean;
  isNewArrival: boolean;
  isTrending: boolean;
  isBestSeller: boolean;
  isPremium: boolean;
  isRecommended: boolean;
  isSeasonal: boolean;
  hasOffer: boolean;
  lensWidthMm: string;
  bridgeMm: string;
  templeLengthMm: string;
  frameWidthMm: string;
}

type FrameDraftField = Exclude<keyof FrameDraft, 'categories' | 'supportsPrescription'>;

interface FrameCatalogDocumentInput {
  frameCode: string;
  name: string;
  brand: string | null;
  categories: string[];
  audience: AudienceGender;
  supportsPrescription: boolean;
  frameShape: string;
  frameMaterial: string;
  frameColour: string;
  frameOnlyPriceInr: number;
  frameSize: FrameSize;
  stockStatus: StockStatus;
  published: boolean;
  isFeatured: boolean;
  isVirtualTryOnEnabled: boolean;
  collectionFlags: FrameCollectionFlags;
  popularityScore: number;
  colourVariants: string[];
  imageUrl: string;
  imageStoragePath: string;
  sideImageUrl: string;
  sideImageStoragePath: string;
  lifestyleImageUrl: string;
  lifestyleImageStoragePath: string;
  description: string;
  dimensions: {
    lensWidthMm: number;
    bridgeMm: number;
    templeLengthMm: number;
    frameWidthMm: number;
  };
  createdAt?: unknown;
}

interface VideoDraft {
  title: string;
  description: string;
  category: 'SHOWROOM' | 'FRAME' | 'PROMO';
  videoUrl: string;
  storagePath: string;
  thumbnailUrl: string;
  thumbnailStoragePath: string;
  platform: 'YOUTUBE' | 'INSTAGRAM' | 'UPLOAD';
  published: boolean;
}

interface CampDraft {
  title: string;
  organizer: string;
  partner: string;
  campAddress: string;
  mapsUrl: string;
  timing: string;
  dateOrDay: string;
  note: string;
  bannerImage: string;
  status: string;
  isActive: boolean;
}

interface SiteSettingsDraft {
  announcementText: string;
  heroHeadline: string;
  heroDescription: string;
  heroImageUrl: string;
  heroImageStoragePath: string;
  showroomName: string;
  address: string;
  landmark: string;
  openingHours: string;
  contactNumber: string;
  whatsappBusinessLink: string;
  googleMapsQuery: string;
}

const ORDER_COLLECTIONS = ['orders', 'frameOnlyOrders'] as const;
const VISIT_COLLECTIONS = ['showroom_visits', 'showroomBookings', 'bookings', 'appointments'] as const;
const FRAME_COLLECTIONS = ['frames', 'products'] as const;
const CUSTOMER_COLLECTIONS = ['users'] as const;
const CAMP_COLLECTIONS = ['eyeCamps', 'eye_camps'] as const;
const VIDEO_COLLECTIONS = ['videos'] as const;
const RESET_REQUEST_COLLECTIONS = ['passwordResetRequests'] as const;
const SITE_SETTINGS_COLLECTIONS = ['siteSettings'] as const;
const SHOWROOM_SETTINGS_COLLECTIONS = ['showroomSettings'] as const;
const REVIEW_COLLECTIONS = ['reviews'] as const;

const SECTIONS: Array<{ key: AdminSection; label: string; icon: typeof Activity }> = [
  { key: 'overview', label: 'Overview', icon: Activity },
  { key: 'visits', label: 'Showroom visits', icon: CalendarDays },
  { key: 'appointments', label: 'Eye checkups', icon: Eye },
  { key: 'orders', label: 'Orders', icon: ShoppingBag },
  { key: 'frames', label: 'Eyewear catalog', icon: Glasses },
  { key: 'videos', label: 'Videos & shorts', icon: Film },
  { key: 'doctors', label: 'Doctors', icon: ShieldCheck },
  { key: 'offers', label: 'Offers & Benefits', icon: CircleDollarSign },
  { key: 'enquiries', label: 'Contact enquiries', icon: MessageCircle },
  { key: 'settings', label: 'Showroom settings', icon: Settings },
  { key: 'customers', label: 'Customers', icon: Users },
  { key: 'camps', label: 'Community eye camps', icon: Eye },
  { key: 'reviews', label: 'Customer reviews', icon: Star },
];

const ORDER_FILTERS: Array<{ value: OrderFilter; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'PENDING', label: 'Order Placed' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'READY_OR_OUT', label: 'Out / Ready' },
  { value: 'DELIVERED', label: 'Delivered' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

const VISIT_STATUSES = [
  { value: 'NEW_REQUEST', label: 'Pending' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

const EMPTY_FRAME: FrameDraft = {
  frameCode: '',
  name: '',
  brand: '',
  categories: ['Eyeglasses'],
  supportsPrescription: false,
  categoryName: 'Eyeglasses',
  audience: 'UNISEX',
  eyewearType: 'EYEGLASSES',
  frameShape: '',
  frameMaterial: '',
  frameColour: '',
  frameOnlyPriceInr: '',
  frameSize: 'MEDIUM',
  imageUrl: '',
  imageStoragePath: '',
  sideImageUrl: '',
  sideImageStoragePath: '',
  lifestyleImageUrl: '',
  lifestyleImageStoragePath: '',
  description: '',
  stockStatus: 'AVAILABLE',
  published: true,
  isFeatured: false,
  isVirtualTryOnEnabled: true,
  ...DEFAULT_FRAME_COLLECTIONS,
  lensWidthMm: '52',
  bridgeMm: '18',
  templeLengthMm: '145',
  frameWidthMm: '138',
};

const EMPTY_VIDEO: VideoDraft = {
  title: '',
  description: '',
  category: 'SHOWROOM',
  videoUrl: '',
  storagePath: '',
  thumbnailUrl: '',
  thumbnailStoragePath: '',
  platform: 'UPLOAD',
  published: true,
};

const EMPTY_CAMP: CampDraft = {
  ...DEFAULT_EYE_CAMP,
  status: 'UPCOMING',
};

const EMPTY_SITE_SETTINGS: SiteSettingsDraft = {
  announcementText: '',
  heroHeadline: 'Modern Eyewear, Thoughtful Optics & In-Store Precision.',
  heroDescription: 'Discover handcrafted eyeglasses and sunglasses online, and visit our Govandi showroom.',
  heroImageUrl: '/images/hero-eyewear.jpg',
  heroImageStoragePath: '',
  showroomName: 'Eye Metro Optics',
  address: 'Plot No. 15/A/1, Road No. 10, Near Dr. Sangram Clinic, Baiganwadi, Govandi, Mumbai - 400 043',
  landmark: 'Govandi, Mumbai',
  openingHours: 'Monday – Sunday · 11:00 AM – 10:00 PM',
  contactNumber: '+91 93210 60663',
  whatsappBusinessLink: 'https://wa.me/919321060663',
  googleMapsQuery: 'Plot No. 15/A/1, Road No. 10, Near Dr. Sangram Clinic, Baiganwadi, Govandi, Mumbai - 400 043',
};

function useLiveRecords(collectionNames: readonly string[], enabled: boolean, retryToken = 0): LiveRecords {
  const [records, setRecords] = useState<AdminRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!enabled) {
      setRecords([]);
      setLoading(false);
      return;
    }
    if (!isFirebaseConfigured) {
      setRecords([]);
      setErrors({ firebase: 'Firebase is not configured. Live admin records cannot be loaded.' });
      setLoading(false);
      return;
    }

    let active = true;
    const recordsByCollection = new Map<string, AdminRecord[]>();
    const loadedCollections = new Set<string>();
    setLoading(true);
    setErrors({});
    const timeout = window.setTimeout(() => {
      if (!active) return;
      const missing = collectionNames.filter((name) => !loadedCollections.has(name));
      if (!missing.length) return;
      setErrors((current) => ({
        ...current,
        ...Object.fromEntries(missing.map((name) => [name, `Timed out loading ${name}. Check your connection and retry.`])),
      }));
      missing.forEach((name) => loadedCollections.add(name));
      setLoading(false);
    }, 15_000);

    const unsubscribers: Array<() => void> = [];
    try {
      collectionNames.forEach((name) => {
        try {
          const unsubscribe = onSnapshot(
            collection(db, name),
            (snapshot) => {
              if (!active) return;
              try {
                recordsByCollection.set(name, snapshot.docs.map((item) => ({
                    ...(item.data() ?? {}),
                  id: item.id,
                  _collection: name,
                })));
                setErrors((current) => {
                  if (!(name in current)) return current;
                  const next = { ...current };
                  delete next[name];
                  return next;
                });
                setRecords(collectionNames.flatMap((collectionName) => recordsByCollection.get(collectionName) ?? []));
              } catch (snapshotError) {
                logFirebaseError(`Could not read Admin collection ${name}`, snapshotError);
                setErrors((current) => ({
                  ...current,
                  [name]: formatFirebaseError(snapshotError, `Could not load ${name}.`),
                }));
              } finally {
                loadedCollections.add(name);
                setLoading(loadedCollections.size < collectionNames.length);
                if (loadedCollections.size === collectionNames.length) window.clearTimeout(timeout);
              }
            },
            (snapshotError: unknown) => {
              if (!active) return;
              logFirebaseError(`Could not load Admin collection ${name}`, snapshotError);
              setErrors((current) => ({
                ...current,
                [name]: formatFirebaseError(snapshotError, `Could not load ${name}.`),
              }));
              loadedCollections.add(name);
              setLoading(loadedCollections.size < collectionNames.length);
              if (loadedCollections.size === collectionNames.length) window.clearTimeout(timeout);
            },
          );
          unsubscribers.push(unsubscribe);
        } catch (snapshotError) {
          logFirebaseError(`Could not start Admin collection ${name}`, snapshotError);
          setErrors((current) => ({
            ...current,
            [name]: formatFirebaseError(snapshotError, `Could not load ${name}.`),
          }));
          loadedCollections.add(name);
        }
      });
    } finally {
      if (loadedCollections.size === collectionNames.length) {
        window.clearTimeout(timeout);
        setLoading(false);
      }
    }

    return () => {
      active = false;
      window.clearTimeout(timeout);
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [collectionNames, enabled, retryToken]);

  return { records, loading, error: Object.values(errors).join(' ') };
}

function text(value: unknown): string {
  return value == null ? '' : String(value);
}

function normalizeStatus(value: unknown): string {
  return text(value).trim().toUpperCase().replace(/[\s-]+/g, '_');
}

function canonicalOrderStatus(value: unknown): OrderFilter {
  const status = normalizeStatus(value);
  if (['CANCELLED', 'CANCELED'].includes(status)) return 'CANCELLED';
  if (['DELIVERED', 'COMPLETED', 'COLLECTED', 'PICKED_UP'].includes(status)) return 'DELIVERED';
  if (['READY_OR_OUT', 'READY_FOR_HANDOVER', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY'].includes(status)) return 'READY_OR_OUT';
  if (['CONFIRMED', 'PROCESSING'].includes(status)) return 'CONFIRMED';
  return 'PENDING';
}

function orderCode(record: AdminRecord): string {
  return text(record.orderCode) || `EMO-${record.id.slice(0, 8).toUpperCase()}`;
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function dateValue(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (value && typeof value === 'object' && 'toDate' in value && typeof value.toDate === 'function') {
    return value.toDate();
  }
  return null;
}

function formattedDate(value: unknown, options?: Intl.DateTimeFormatOptions): string {
  const date = dateValue(value);
  return date ? new Intl.DateTimeFormat('en-IN', options ?? { dateStyle: 'medium' }).format(date) : '—';
}

function recordDate(record: AdminRecord): Date | null {
  return dateValue(record.createdAt);
}

function orderLines(record: AdminRecord): Array<Record<string, unknown>> {
  if (Array.isArray(record.items)) {
    return record.items.filter(
      (item): item is Record<string, unknown> => typeof item === 'object' && item !== null,
    );
  }
  if (record.productName || record.frameCode || record.name) {
    return [{
      name: record.productName ?? record.name,
      frameCode: record.frameCode,
      imageUrl: record.imageUrl,
      quantity: record.quantity ?? 1,
      unitPriceInr: record.frameOnlyPriceInr,
    }];
  }
  return [];
}

function orderTotal(record: AdminRecord): number {
  const directTotal = Number(record.totalAmount ?? record.totalInr ?? record.totalPrice);
  if (Number.isFinite(directTotal) && directTotal > 0) return directTotal;
  const lines = orderLines(record);
  if (lines.length) {
    return lines.reduce((total, line) => {
      const lineTotal = Number(line.totalInr);
      if (Number.isFinite(lineTotal) && lineTotal > 0) return total + lineTotal;
      const unit = Number(line.unitPriceInr ?? record.frameOnlyPriceInr ?? 0);
      const quantity = Number(line.quantity ?? 1);
      return total + (Number.isFinite(unit) ? unit : 0) * (Number.isFinite(quantity) ? quantity : 1);
    }, 0);
  }
  const unit = Number(record.frameOnlyPriceInr ?? 0);
  const quantity = Number(record.quantity ?? 1);
  return (Number.isFinite(unit) ? unit : 0) * (Number.isFinite(quantity) ? quantity : 1);
}

function visitFrames(record: AdminRecord): string {
  if (!Array.isArray(record.frames)) return 'No shortlisted frames';
  return record.frames
    .map((frame) => {
      if (!frame || typeof frame !== 'object') return '';
      const item = frame as Record<string, unknown>;
      return text(item.name ?? item.frameCode);
    })
    .filter(Boolean)
    .join(', ') || 'No shortlisted frames';
}

function visitDate(record: AdminRecord): string {
  return text(record.preferredDate ?? record.requestedVisitDate ?? record.requestedDate ?? record.date) || 'Date not set';
}

function visitTime(record: AdminRecord): string {
  return text(record.preferredTime ?? record.requestedTime ?? record.timeSlot ?? record.time) || 'Time not set';
}

function lensPlanLabel(record: AdminRecord): string {
  if (record.orderType === 'CONTACT_LENS') return 'Contact lenses';
  return record.lensesIncluded === true || record.lensPlan === 'FRAME_WITH_POWER_LENSES'
    ? 'Frame + power lenses requested · lens quote pending'
    : 'Frame only';
}

function statusTitle(value: unknown): string {
  const status = normalizeStatus(value);
  if (status === 'ORDER_PLACED') return 'Order Placed';
  if (['RECEIVED', 'NEW', 'NEW_REQUEST', 'PENDING'].includes(status)) return 'Pending';
  if (status === 'READY_OR_OUT') return 'Ready / Out';
  if (status === 'READY_FOR_HANDOVER' || status === 'READY_FOR_PICKUP') return 'Ready for Pickup';
  if (status === 'OUT_FOR_DELIVERY') return 'Out for Delivery';
  if (status === 'COLLECTED' || status === 'PICKED_UP') return 'Collected';
  if (status === 'COMPLETED' || status === 'DELIVERED') return 'Delivered';
  if (status === 'CANCELLED') return 'Cancelled';
  if (status === 'CONFIRMED') return 'Confirmed';
  if (status === 'PROCESSING') return 'Processing';
  return text(value) || 'Pending';
}

function statusTone(value: unknown): string {
  const status = normalizeStatus(value);
  if (['COMPLETED', 'DELIVERED', 'COLLECTED', 'PICKED_UP', 'CONFIRMED', 'READY_OR_OUT', 'READY_FOR_HANDOVER', 'READY_FOR_PICKUP'].includes(status)) {
    return 'bg-emerald-50 text-emerald-800 ring-emerald-700/10';
  }
  if (['CANCELLED', 'DISABLED', 'UNAVAILABLE'].includes(status)) return 'bg-rose-50 text-rose-700 ring-rose-700/10';
  if (['PROCESSING', 'OUT_FOR_DELIVERY'].includes(status)) return 'bg-sky-50 text-sky-800 ring-sky-700/10';
  return 'bg-amber-50 text-amber-800 ring-amber-700/10';
}

function visitStatusValue(value: unknown): string {
  const status = normalizeStatus(value);
  if (status === 'CONFIRMED') return 'CONFIRMED';
  if (status === 'COMPLETED' || status === 'DELIVERED') return 'COMPLETED';
  if (status === 'CANCELLED' || status === 'CANCELED') return 'CANCELLED';
  return 'NEW_REQUEST';
}

function visitStatusLabel(value: unknown): string {
  const status = visitStatusValue(value);
  return VISIT_STATUSES.find((option) => option.value === status)?.label ?? 'Pending';
}

function dateFilterMatches(record: AdminRecord, filter: DateFilter): boolean {
  if (filter === 'all') return true;
  const date = recordDate(record);
  if (!date) return false;
  const today = new Date();
  if (filter === 'today') return localDateKey(date) === localDateKey(today);
  const days = filter === '7days' ? 7 : 30;
  return date.getTime() >= today.getTime() - days * 24 * 60 * 60 * 1000;
}

function visitMatchesDateFilter(record: AdminRecord, filter: DateFilter): boolean {
  if (filter === 'all') return true;
  const scheduled = dateValue(record.preferredDate ?? record.requestedVisitDate ?? record.requestedDate);
  const date = scheduled ?? recordDate(record);
  if (!date) return false;
  const today = new Date();
  if (filter === 'today') return localDateKey(date) === localDateKey(today);
  const days = filter === '7days' ? 7 : 30;
  return date.getTime() >= today.getTime() - days * 24 * 60 * 60 * 1000;
}

function recordMatchesSearch(record: AdminRecord, search: string): boolean {
  if (!search.trim()) return true;
  const lines = orderLines(record);
  const haystack = [
    record.id,
    record.orderId,
    record.reference,
    record.frameCode,
    record.productName,
    record.name,
    record.customerName,
    record.fullName,
    record.name,
    record.email,
    record.customerPhone,
    record.phone,
    record.title,
    ...lines.flatMap((line) => [line.name, line.productName, line.frameCode]),
    visitFrames(record),
  ].map(text).join(' ').toLowerCase();
  return haystack.includes(search.trim().toLowerCase());
}

function phoneDigits(phone: unknown): string {
  return text(phone).replace(/\D/g, '');
}

function recordSortNewest(records: AdminRecord[]): AdminRecord[] {
  return [...records].sort((a, b) => (recordDate(b)?.getTime() ?? 0) - (recordDate(a)?.getTime() ?? 0));
}

function frameImage(record: AdminRecord): string {
  if (typeof record.imageUrl === 'string' && record.imageUrl.trim()) return record.imageUrl;
  const imageRecords = Array.isArray(record.images) && record.images.length
    ? record.images
    : Array.isArray(record.frameImages) ? record.frameImages : [];
  if (imageRecords.length) {
    const primary = imageRecords.find((image) =>
      typeof image === 'object' && image !== null && (image as Record<string, unknown>).isPrimary === true,
    );
    const image = primary ?? imageRecords[0];
    if (typeof image === 'string') return image;
    if (image && typeof image === 'object') {
      const item = image as Record<string, unknown>;
      return text(item.imageUrl ?? item.url);
    }
  }
  return '';
}

function normalizedCollectionName(value: unknown): string {
  return text(value).toLowerCase().replace(/[^a-z0-9]/g, '');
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
    fashionframes: 'Fashion Frames',
    fashion: 'Fashion Frames',
    premium: 'Premium Frames',
    premiumframes: 'Premium Frames',
    eyeglassesframes: 'Eyeglasses',
  };
  return categories[normalized] ?? null;
}

function frameCategorySelection(values: unknown[]): string[] {
  const selected = new Set(values.map(canonicalFrameCategory).filter((value): value is string => value !== null));
  return FRAME_CATEGORY_OPTIONS.filter((category) => selected.has(category));
}

function primaryFrameCategory(categories: string[]): string {
  return categories.find((category) => !['Men', 'Women', 'Kids'].includes(category))
    ?? categories[0]
    ?? 'Eyeglasses';
}

function audienceForCategories(categories: string[]): AudienceGender {
  const selected = categories.filter((category) => ['Men', 'Women', 'Kids'].includes(category));
  if (selected.length !== 1) return 'UNISEX';
  return normalizeFrameAudience(selected[0]) ?? 'UNISEX';
}

function normalizeFrameAudience(value: unknown): AudienceGender | null {
  const normalized = text(value).trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (normalized.startsWith('MEN') || normalized === 'MALE') return 'MEN';
  if (normalized.startsWith('WOMEN') || normalized.startsWith('WOMAN') || normalized === 'FEMALE') return 'WOMEN';
  if (normalized.startsWith('KID') || normalized.startsWith('CHILD') || normalized.startsWith('JUNIOR')) return 'KIDS';
  if (normalized.startsWith('UNISEX') || normalized === 'ALL') return 'UNISEX';
  return null;
}

function eyewearTypeForCategories(categories: string[]): EyewearType {
  if (categories.includes('Sunglasses')) return 'SUNGLASSES';
  if (categories.includes('Prescription Frames')) return 'PRESCRIPTION_FRAMES';
  if (categories.includes('Fashion Frames')) return 'FASHION_FRAMES';
  return 'EYEGLASSES';
}

function eyewearTypesForCategories(categories: string[], supportsPrescription: boolean): string[] {
  const types = new Set<string>();
  if (categories.includes('Eyeglasses') || categories.includes('Premium Frames')) types.add('EYEGLASSES');
  if (categories.includes('Sunglasses')) types.add('SUNGLASSES');
  if (categories.includes('Prescription Frames') || supportsPrescription) types.add('PRESCRIPTION_FRAMES');
  if (categories.includes('Fashion Frames')) types.add('FASHION_FRAMES');
  if (types.size === 0) types.add('EYEGLASSES');
  return [...types];
}

function uniqueFrameCode(preferredCode: string, name: string, usedCodes: Set<string>): string {
  const generatedCode = `EMO-${name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 18)}`;
  const baseCode = (preferredCode.trim() || generatedCode)
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32) || 'EMO-FRAME';
  let frameCode = baseCode;
  let suffix = 2;
  while (usedCodes.has(frameCode)) {
    const suffixText = `-${suffix}`;
    frameCode = `${baseCode.slice(0, 32 - suffixText.length)}${suffixText}`;
    suffix += 1;
  }
  usedCodes.add(frameCode);
  return frameCode;
}

function buildFrameCatalogDocument(input: FrameCatalogDocumentInput): DocumentData {
  const audience = normalizeFrameAudience(input.audience) ?? 'UNISEX';
  const audienceCategory = FRAME_AUDIENCE_OPTIONS.find((option) => option.value === audience)?.category;
  const audienceCategories = new Set(
    FRAME_AUDIENCE_OPTIONS.flatMap((option) => option.category ? [option.category] : []),
  );
  const typeCategories = frameCategorySelection(input.categories)
    .filter((category) => !audienceCategories.has(category));
  if (input.supportsPrescription && !typeCategories.includes('Prescription Frames')) {
    typeCategories.push('Prescription Frames');
  }
  if (typeCategories.length === 0) typeCategories.push('Eyeglasses');
  const categories = frameCategorySelection([
    ...typeCategories,
    ...(audienceCategory ? [audienceCategory] : []),
  ]);
  const supportsPrescription = input.supportsPrescription || categories.includes('Prescription Frames');
  const primaryCategory = primaryFrameCategory(categories);
  const eyewearType = eyewearTypeForCategories(categories);
  const eyewearTypes = eyewearTypesForCategories(categories, supportsPrescription);
  const name = input.name.trim();
  const slug = `${input.frameCode.toLowerCase()}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
  const imageUrl = input.imageUrl.trim();
  const sideImageUrl = input.sideImageUrl.trim();
  const lifestyleImageUrl = input.lifestyleImageUrl.trim();

  return {
    frameCode: input.frameCode,
    name,
    title: name,
    slug,
    brand: input.brand,
    primaryCategory,
    categoryName: primaryCategory,
    category: primaryCategory,
    categories,
    categorySlug: primaryCategory.toLowerCase().replace(/\s+/g, '-'),
    audience,
    eyewearType,
    eyewearTypes,
    supportsPrescription,
    frameShape: input.frameShape,
    shape: input.frameShape,
    frameMaterial: input.frameMaterial,
    material: input.frameMaterial,
    frameColour: input.frameColour,
    color: input.frameColour,
    frameOnlyPriceInr: input.frameOnlyPriceInr,
    priceInr: input.frameOnlyPriceInr,
    frameSize: input.frameSize,
    stockStatus: input.stockStatus,
    published: input.published,
    ...input.collectionFlags,
    isPremium: input.collectionFlags.isPremium || categories.includes('Premium Frames'),
    isFeatured: input.isFeatured,
    isVirtualTryOnEnabled: input.isVirtualTryOnEnabled,
    popularityScore: input.popularityScore,
    lensesIncluded: false,
    lensStartingPriceNote: null,
    colourVariants: input.colourVariants,
    imageUrl,
    imageStoragePath: input.imageStoragePath,
    sideImageUrl,
    sideImageStoragePath: input.sideImageStoragePath,
    lifestyleImageUrl,
    lifestyleImageStoragePath: input.lifestyleImageStoragePath,
    description: input.description,
    images: [
      {
        id: `${slug}-front`,
        imageUrl,
        storagePath: input.imageStoragePath,
        angleLabel: 'Front',
        isPrimary: true,
      },
      ...(sideImageUrl ? [{
        id: `${slug}-side`,
        imageUrl: sideImageUrl,
        storagePath: input.sideImageStoragePath,
        angleLabel: 'Side / Angle',
        isPrimary: false,
      }] : []),
      ...(lifestyleImageUrl ? [{
        id: `${slug}-lifestyle`,
        imageUrl: lifestyleImageUrl,
        storagePath: input.lifestyleImageStoragePath,
        angleLabel: 'Lifestyle / Model',
        isPrimary: false,
      }] : []),
    ],
    frameImages: [
      imageUrl,
      ...(sideImageUrl ? [sideImageUrl] : []),
      ...(lifestyleImageUrl ? [lifestyleImageUrl] : []),
    ],
    dimensions: input.dimensions,
    createdAt: input.createdAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function mapFrameDraft(record: AdminRecord): FrameDraft {
  const dimensions = record.dimensions && typeof record.dimensions === 'object'
    ? record.dimensions as Record<string, unknown>
    : {};
  const images = Array.isArray(record.images) ? record.images : [];
  const primaryImage = images.find((image) =>
    typeof image === 'object' && image !== null && (image as Record<string, unknown>).isPrimary === true,
  ) as Record<string, unknown> | undefined;
  const frameImages = Array.isArray(record.frameImages) ? record.frameImages : [];
  const savedCategories = Array.isArray(record.categories)
    ? record.categories
    : typeof record.categories === 'string' ? [record.categories] : [];
  const categories = frameCategorySelection([
    ...savedCategories,
    record.primaryCategory,
    record.categoryName,
    record.category,
    record.audience,
    record.gender,
    record.eyewearType,
    record.productType,
    record.type,
  ]);
  const normalizedCategories = categories.length ? categories : ['Eyeglasses'];
  const savedFrameSize = text(record.frameSize).trim().toUpperCase();
  const savedFrameWidth = Number(dimensions.frameWidthMm ?? 138);
  const frameSize: FrameSize = savedFrameSize === 'SMALL'
    || savedFrameSize === 'MEDIUM'
    || savedFrameSize === 'LARGE'
    ? savedFrameSize
    : normalizedCategories.includes('Kids')
      ? 'SMALL'
      : savedFrameWidth <= 132 ? 'SMALL' : savedFrameWidth >= 145 ? 'LARGE' : 'MEDIUM';
  const supportsPrescription = record.supportsPrescription === true
    || normalizedCategories.includes('Prescription Frames')
    || (typeof record.supportsPrescription !== 'boolean' && normalizedCategories.includes('Eyeglasses'));
  if (supportsPrescription && !normalizedCategories.includes('Prescription Frames')) {
    normalizedCategories.push('Prescription Frames');
  }
  const categoryName = primaryFrameCategory(normalizedCategories);
  const hasSavedCollectionMetadata = hasFrameCollectionMetadata(record);
  const savedFlag = (
    key: FrameCollectionKey,
    defaultValue = false,
    useDefaultWithMetadata = false,
  ) => {
    const savedValue = readFrameCollectionFlag(record, key);
    if (savedValue !== null) return savedValue;
    return (useDefaultWithMetadata || !hasSavedCollectionMetadata) && defaultValue;
  };
  const primaryFrameImage = frameImages.find((image) =>
    typeof image === 'object' && image !== null && (image as Record<string, unknown>).isPrimary === true,
  ) as Record<string, unknown> | undefined;
  return {
    ...EMPTY_FRAME,
    frameCode: text(record.frameCode),
    name: text(record.name ?? record.title),
    brand: text(record.brand),
    categories: normalizedCategories,
    supportsPrescription,
    categoryName,
    audience: normalizeFrameAudience(record.audience)
      ?? normalizeFrameAudience(record.gender)
      ?? audienceForCategories(normalizedCategories),
    eyewearType: eyewearTypeForCategories(normalizedCategories),
    frameShape: text(record.frameShape ?? record.shape),
    frameMaterial: text(record.frameMaterial ?? record.material),
    frameColour: text(record.frameColour ?? record.colour ?? record.color),
    frameOnlyPriceInr: text(record.frameOnlyPriceInr ?? record.priceInr),
    frameSize,
    imageUrl: frameImage(record),
    imageStoragePath: text(
      record.imageStoragePath
      ?? record.storagePath
      ?? primaryImage?.storagePath
      ?? primaryFrameImage?.storagePath,
    ),
    sideImageUrl: text(record.sideImageUrl) || text(frameImages.find((image) =>
      typeof image === 'object' && image !== null
      && /side|angle/i.test(text((image as Record<string, unknown>).angleLabel)),
    )?.imageUrl),
    sideImageStoragePath: text(record.sideImageStoragePath),
    lifestyleImageUrl: text(record.lifestyleImageUrl) || text(frameImages.find((image) =>
      typeof image === 'object' && image !== null
      && /lifestyle|model/i.test(text((image as Record<string, unknown>).angleLabel)),
    )?.imageUrl),
    lifestyleImageStoragePath: text(record.lifestyleImageStoragePath),
    description: text(record.description),
    stockStatus: record.stockStatus === 'UNAVAILABLE' ? 'UNAVAILABLE' : 'AVAILABLE',
    published: record.published !== false,
    isFeatured: record.isFeatured === true,
    isVirtualTryOnEnabled: record.isVirtualTryOnEnabled !== false,
    isNewArrival: savedFlag(
      'isNewArrival',
      isRecentFrameArrival(record.createdAt ?? record.created_at ?? record.createdOn),
      true,
    ),
    isTrending: savedFlag('isTrending'),
    isBestSeller: savedFlag('isBestSeller'),
    isPremium: savedFlag('isPremium') || normalizedCategories.includes('Premium Frames'),
    isRecommended: savedFlag('isRecommended', true),
    isSeasonal: savedFlag('isSeasonal'),
    hasOffer: savedFlag('hasOffer'),
    lensWidthMm: text(dimensions.lensWidthMm ?? 52),
    bridgeMm: text(dimensions.bridgeMm ?? 18),
    templeLengthMm: text(dimensions.templeLengthMm ?? 145),
    frameWidthMm: text(dimensions.frameWidthMm ?? 138),
  };
}

function resolveVideoPlatform(url: string, selected: VideoDraft['platform']): VideoDraft['platform'] {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com')) return 'YOUTUBE';
    if (host === 'instagram.com' || host.endsWith('.instagram.com')) return 'INSTAGRAM';
  } catch {
    return selected;
  }
  return selected;
}

function StatusPill({ value }: { value: unknown }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ${statusTone(value)}`}>
      {statusTitle(value)}
    </span>
  );
}

function VisitStatusPill({ value }: { value: unknown }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ${statusTone(value)}`}>
      {visitStatusLabel(value)}
    </span>
  );
}

function LoadingRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="animate-pulse space-y-3">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="h-[68px] rounded-xl bg-[#F3F0EA]" />
      ))}
    </div>
  );
}

function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-[#E8E2D8] bg-[#FCFBF8] px-4 py-4 sm:px-5">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F1EBDD] text-[#80643A]">
        <FileText aria-hidden="true" className="h-5 w-5" />
      </div>
      <div className="min-w-0 pt-0.5">
        <h3 className="text-sm font-semibold text-[#282722]">{title}</h3>
        <p className="mt-1 text-xs leading-5 text-[#77736B]">{description}</p>
      </div>
    </div>
  );
}

interface ExecutiveKpiItem {
  label: string;
  value: string | number;
  detail: string;
}

function ExecutiveKpiBar({ items, loading }: { items: ExecutiveKpiItem[]; loading: boolean }) {
  if (!items.length) return null;

  return (
    <div className="mb-4 grid gap-3 sm:grid-cols-3">
      {items.map((item) => (
        <article key={item.label} className="rounded-xl border border-[#E8E2D8] bg-white px-4 py-3.5 shadow-[0_2px_8px_rgba(35,30,22,0.03)]">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8B7B62]">{item.label}</p>
          <p className="mt-1.5 text-2xl font-semibold leading-none text-[#211F1B]">{loading ? '...' : item.value}</p>
          <p className="mt-1.5 text-[11px] leading-4 text-[#77736B]">{item.detail}</p>
        </article>
      ))}
    </div>
  );
}

function ActionIconButton({
  label,
  children,
  onClick,
  disabled = false,
}: {
  label: string;
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      aria-label={label}
      className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#E8E3DB] bg-white text-[#4A4944] transition hover:bg-[#F6F3EE] disabled:opacity-50"
      disabled={disabled}
      onClick={onClick}
      title={label}
      type="button"
    >
      {children}
    </button>
  );
}

export function AdminDashboardPage() {
  const navigate = useNavigate();
  const { user, profile, adminVerified, logout } = useAuth();
  const isAuthorizedAdmin = adminVerified && !!user && user.uid === profile?.uid && profile?.role === 'ADMIN';
  const [recordsRetryToken, setRecordsRetryToken] = useState(0);
  const [activeSection, setActiveSection] = useState<AdminSection>('overview');
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState<DateFilter>('all');
  const [orderFilter, setOrderFilter] = useState<OrderFilter>('ALL');
  const [toast, setToast] = useState('');
  const [actionError, setActionError] = useState('');
  const [supportLink, setSupportLink] = useState('');
  const [busyRecordId, setBusyRecordId] = useState('');
  const [orderToCancel, setOrderToCancel] = useState<AdminRecord | null>(null);
  const [orderToUpdate, setOrderToUpdate] = useState<AdminRecord | null>(null);
  const [adminCancelReason, setAdminCancelReason] = useState('Customer requested cancellation on call/WhatsApp');
  const [adminCancelNote, setAdminCancelNote] = useState('');
  const [cancellingAdminOrder, setCancellingAdminOrder] = useState(false);
  const [orderCancelError, setOrderCancelError] = useState('');
  const [frameEditorOpen, setFrameEditorOpen] = useState(false);
  const [bulkFrameEditorOpen, setBulkFrameEditorOpen] = useState(false);
  const [returnToFrameEditorAfterBulk, setReturnToFrameEditorAfterBulk] = useState(false);
  const [editingFrame, setEditingFrame] = useState<AdminRecord | null>(null);
  const [frameDraft, setFrameDraft] = useState<FrameDraft>(EMPTY_FRAME);
  const [savingFrame, setSavingFrame] = useState(false);
  const [frameImageUploads, setFrameImageUploads] = useState<Set<'main' | 'side' | 'lifestyle'>>(() => new Set());
  const [mainFrameImageValid, setMainFrameImageValid] = useState(false);
  const [keepFrameModalOpen, setKeepFrameModalOpen] = useState(false);
  const [printOrder, setPrintOrder] = useState<AdminRecord | null>(null);
  const [videoEditorOpen, setVideoEditorOpen] = useState(false);
  const [editingVideo, setEditingVideo] = useState<AdminRecord | null>(null);
  const [videoDraft, setVideoDraft] = useState<VideoDraft>(EMPTY_VIDEO);
  const [savingVideo, setSavingVideo] = useState(false);
  const [campEditorOpen, setCampEditorOpen] = useState(false);
  const [editingCamp, setEditingCamp] = useState<AdminRecord | null>(null);
  const [campDraft, setCampDraft] = useState<CampDraft>(EMPTY_CAMP);
  const [savingCamp, setSavingCamp] = useState(false);
  const [siteSettingsDraft, setSiteSettingsDraft] = useState<SiteSettingsDraft>(EMPTY_SITE_SETTINGS);
  const [savingSiteSettings, setSavingSiteSettings] = useState(false);
  const [siteSettingsDirty, setSiteSettingsDirty] = useState(false);
  const [siteSettingsSaveStatus, setSiteSettingsSaveStatus] = useState('');
  const profileName = profile?.fullName?.trim();
  const adminDisplayName = profileName && profileName.toLowerCase() !== 'administrator' ? profileName : 'Rehan Shaikh';
  const adminInitial = adminDisplayName.charAt(0).toUpperCase();
  const orders = useLiveRecords(ORDER_COLLECTIONS, isAuthorizedAdmin, recordsRetryToken);
  const visits = useLiveRecords(VISIT_COLLECTIONS, isAuthorizedAdmin, recordsRetryToken);
  const frames = useLiveRecords(FRAME_COLLECTIONS, isAuthorizedAdmin, recordsRetryToken);
  const videos = useLiveRecords(VIDEO_COLLECTIONS, isAuthorizedAdmin, recordsRetryToken);
  const customers = useLiveRecords(CUSTOMER_COLLECTIONS, isAuthorizedAdmin, recordsRetryToken);
  const passwordResetRequests = useLiveRecords(RESET_REQUEST_COLLECTIONS, isAuthorizedAdmin, recordsRetryToken);
  const camps = useLiveRecords(CAMP_COLLECTIONS, isAuthorizedAdmin, recordsRetryToken);
  const reviews = useLiveRecords(REVIEW_COLLECTIONS, isAuthorizedAdmin, recordsRetryToken);
  const updateFrameImageUploadStatus = (
    slot: 'main' | 'side' | 'lifestyle',
    status: 'processing' | 'complete' | 'failed',
  ) => {
    setFrameImageUploads((current) => {
      const next = new Set(current);
      if (status === 'processing') next.add(slot);
      else next.delete(slot);
      return next;
    });
  };
  const siteSettings = useLiveRecords(SITE_SETTINGS_COLLECTIONS, isAuthorizedAdmin, recordsRetryToken);
  const showroomSettings = useLiveRecords(SHOWROOM_SETTINGS_COLLECTIONS, isAuthorizedAdmin, recordsRetryToken);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const allErrors = [
    orders.error,
    visits.error,
    frames.error,
    videos.error,
    customers.error,
    passwordResetRequests.error,
    camps.error,
    reviews.error,
    siteSettings.error,
    showroomSettings.error,
  ]
    .filter(Boolean)
    .filter((message, index, list) => list.indexOf(message) === index);
  const actionPermissionError = /permission-denied|permission denied|unauthenticated/i.test(actionError);

  const allFrameRecords = useMemo(() => {
    const byCode = new Map<string, AdminRecord>();
    for (const record of frames.records.filter((item) => !isContactLensCatalogItem(item))) {
      const code = text(record.frameCode) || record.id;
      if (record._collection === 'products' || !byCode.has(code)) byCode.set(code, record);
    }
    return [...byCode.values()].sort((a, b) => text(a.name ?? a.title).localeCompare(text(b.name ?? b.title)));
  }, [frames.records]);

  const customerRecords = useMemo(
    () => customers.records.filter((record) => {
      const role = normalizeStatus(record.role);
      return role === 'CUSTOMER';
    }),
    [customers.records],
  );

  useEffect(() => {
    const publicSettings = siteSettings.records.find((record) => record.id === 'current');
    const showroom = showroomSettings.records.find((record) => record.id === 'current');
    if (siteSettingsDirty) return;
    setSiteSettingsDraft({
      ...EMPTY_SITE_SETTINGS,
      ...(publicSettings ?? {}),
      ...(showroom ?? {}),
      heroImageStoragePath: text(publicSettings?.heroImageStoragePath),
      heroImageUrl: text(publicSettings?.heroImageUrl) || EMPTY_SITE_SETTINGS.heroImageUrl,
      announcementText: text(publicSettings?.announcementText),
      heroHeadline: text(publicSettings?.heroHeadline) || EMPTY_SITE_SETTINGS.heroHeadline,
      heroDescription: text(publicSettings?.heroDescription) || EMPTY_SITE_SETTINGS.heroDescription,
      showroomName: text(showroom?.showroomName) || EMPTY_SITE_SETTINGS.showroomName,
      address: text(showroom?.address) || EMPTY_SITE_SETTINGS.address,
      landmark: text(showroom?.landmark) || EMPTY_SITE_SETTINGS.landmark,
      openingHours: text(showroom?.openingHours) || EMPTY_SITE_SETTINGS.openingHours,
      contactNumber: text(showroom?.contactNumber) || EMPTY_SITE_SETTINGS.contactNumber,
      whatsappBusinessLink: text(showroom?.whatsappBusinessLink) || EMPTY_SITE_SETTINGS.whatsappBusinessLink,
      googleMapsQuery: text(showroom?.googleMapsQuery) || EMPTY_SITE_SETTINGS.googleMapsQuery,
    });
  }, [siteSettings.records, showroomSettings.records, siteSettingsDirty]);

  const activeOrders = useMemo(
    () => orders.records.filter((record) => !['COMPLETED', 'DELIVERED', 'CANCELLED'].includes(normalizeStatus(record.status))),
    [orders.records],
  );

  const filteredActiveOrders = useMemo(
    () => activeOrders.filter((record) => recordMatchesSearch(record, search) && dateFilterMatches(record, dateFilter)),
    [activeOrders, search, dateFilter],
  );

  const filteredVisitsByDate = useMemo(
    () => visits.records.filter((record) =>
      recordMatchesSearch(record, search)
      && visitMatchesDateFilter(record, dateFilter),
    ),
    [visits.records, search, dateFilter],
  );

  const pendingVisitsToday = useMemo(() => {
    const today = localDateKey(new Date());
    return visits.records.filter((record) => {
      const status = normalizeStatus(record.status);
      const plannedDate = text(record.preferredDate ?? record.requestedVisitDate ?? record.requestedDate ?? '');
      const created = recordDate(record);
      const isToday = plannedDate === today || (created && localDateKey(created) === today);
      return isToday
        && ['REQUESTED', 'NEW_REQUEST', 'PENDING', 'CONFIRMED'].includes(status);
    });
  }, [visits.records]);

  const orderPipeline = useMemo(
    () => filteredActiveOrders.reduce((total, record) => {
      const amount = orderTotal(record);
      return Number.isFinite(amount) ? total + Math.max(0, amount) : total;
    }, 0),
    [filteredActiveOrders],
  );

  const latestPendingVisits = useMemo(
    () => recordSortNewest(visits.records.filter((record) =>
      ['NEW_REQUEST', 'PENDING', 'NEW'].includes(normalizeStatus(record.status))
      && recordMatchesSearch(record, search)
      && dateFilterMatches(record, dateFilter),
    )).slice(0, 4),
    [visits.records, search, dateFilter],
  );

  const latestNewOrders = useMemo(
    () => recordSortNewest(orders.records.filter((record) =>
      ['RECEIVED', 'NEW', 'PENDING'].includes(normalizeStatus(record.status))
      && recordMatchesSearch(record, search)
      && dateFilterMatches(record, dateFilter),
    )).slice(0, 4),
    [orders.records, search, dateFilter],
  );

  const filteredVisits = useMemo(
    () => recordSortNewest(visits.records.filter((record) => recordMatchesSearch(record, search) && dateFilterMatches(record, dateFilter))),
    [visits.records, search, dateFilter],
  );

  const filteredOrders = useMemo(
    () => recordSortNewest(orders.records.filter((record) =>
      recordMatchesSearch(record, search)
      && dateFilterMatches(record, dateFilter)
      && (orderFilter === 'ALL' || canonicalOrderStatus(record.status) === orderFilter),
    )),
    [orders.records, search, dateFilter, orderFilter],
  );

  const filteredFrames = useMemo(
    () => allFrameRecords.filter((record) => recordMatchesSearch(record, search)),
    [allFrameRecords, search],
  );

  const filteredCustomers = useMemo(
    () => customerRecords.filter((record) => recordMatchesSearch(record, search) && dateFilterMatches(record, dateFilter)),
    [customerRecords, search, dateFilter],
  );

  const sortedVideos = useMemo(
    () => [...videos.records].sort((left, right) =>
      Number(left.sortOrder ?? 0) - Number(right.sortOrder ?? 0),
    ),
    [videos.records],
  );

  const section = SECTIONS.find((item) => item.key === activeSection) ?? SECTIONS[0];
  const sectionKpiItems: ExecutiveKpiItem[] = (() => {
    if (activeSection === 'visits') {
      return [
        { label: 'Visit requests', value: filteredVisits.length, detail: 'Requests in the current view' },
        { label: 'Awaiting response', value: filteredVisits.filter((record) => ['NEW_REQUEST', 'NEW', 'PENDING', 'REQUESTED'].includes(normalizeStatus(record.status))).length, detail: 'Need a status update' },
        { label: 'Confirmed', value: filteredVisits.filter((record) => normalizeStatus(record.status) === 'CONFIRMED').length, detail: 'Ready for the showroom' },
      ];
    }
    if (activeSection === 'frames') {
      return [
        { label: 'Catalog frames', value: filteredFrames.length, detail: 'Frames matching the current search' },
        { label: 'Published', value: filteredFrames.filter((record) => record.published !== false).length, detail: 'Visible in the customer catalog' },
        { label: 'Available', value: filteredFrames.filter((record) => normalizeStatus(record.stockStatus) !== 'UNAVAILABLE').length, detail: 'Ready for customers to order' },
      ];
    }
    if (activeSection === 'videos') {
      return [
        { label: 'Video slots', value: sortedVideos.length, detail: 'Videos and shorts in the gallery' },
        { label: 'Published', value: sortedVideos.filter((record) => record.published !== false).length, detail: 'Visible on the storefront' },
        { label: 'Hidden', value: sortedVideos.filter((record) => record.published === false).length, detail: 'Saved but not currently displayed' },
      ];
    }
    if (activeSection === 'customers') {
      return [
        { label: 'Customer accounts', value: filteredCustomers.length, detail: 'Accounts matching the current view' },
        { label: 'Active', value: filteredCustomers.filter((record) => normalizeStatus(record.status) !== 'DISABLED').length, detail: 'Enabled customer accounts' },
        { label: 'Disabled', value: filteredCustomers.filter((record) => normalizeStatus(record.status) === 'DISABLED').length, detail: 'Accounts currently disabled' },
      ];
    }
    if (activeSection === 'camps') {
      const visibleCamps = camps.records.filter((record) => recordMatchesSearch(record, search));
      return [
        { label: 'Community camps', value: visibleCamps.length, detail: 'Campaign records' },
        { label: 'Visible', value: visibleCamps.filter((record) => record.visible !== false && record.isActive !== false).length, detail: 'Shown to storefront visitors' },
        { label: 'Upcoming', value: visibleCamps.filter((record) => normalizeStatus(record.status) === 'UPCOMING').length, detail: 'Scheduled campaign records' },
      ];
    }
    if (activeSection === 'reviews') {
      const matchingReviews = reviews.records.filter((record) => recordMatchesSearch(record, search));
      return [
        { label: 'Customer reviews', value: matchingReviews.length, detail: 'Submitted reviews' },
        { label: 'Pending moderation', value: matchingReviews.filter((record) => record.approved !== true).length, detail: 'Awaiting approval' },
        { label: 'Approved', value: matchingReviews.filter((record) => record.approved === true).length, detail: 'Visible to customers' },
      ];
    }
    if (activeSection === 'settings') {
      return [
        { label: 'Homepage settings', value: siteSettings.records.length ? 'Configured' : 'Not set', detail: 'Hero and homepage content' },
        { label: 'Showroom profiles', value: showroomSettings.records.length, detail: 'Public showroom details' },
      ];
    }
    return [];
  })();
  const sectionKpiLoading =
    (activeSection === 'visits' && visits.loading)
    || (activeSection === 'frames' && frames.loading)
    || (activeSection === 'videos' && videos.loading)
    || (activeSection === 'customers' && customers.loading)
    || (activeSection === 'camps' && camps.loading)
    || (activeSection === 'reviews' && reviews.loading)
    || (activeSection === 'settings' && (siteSettings.loading || showroomSettings.loading));

  const updateDocument = async (
    record: AdminRecord,
    values: Record<string, unknown>,
    successMessage: string,
  ): Promise<boolean> => {
    setBusyRecordId(record.id);
    setActionError('');
    try {
      await updateDoc(doc(db, record._collection, record.id), {
        ...values,
        updatedAt: serverTimestamp(),
      });
      setToast(successMessage);
      return true;
    } catch (error) {
      logFirebaseError(`Could not update ${record._collection}/${record.id}`, error);
      setActionError(formatFirebaseError(error, 'The update could not be saved.'));
      return false;
    } finally {
      setBusyRecordId('');
    }
  };

  const updateOrderStatus = (record: AdminRecord, status: string) => {
    void updateDocument(
      record,
      {
        status,
        statusUpdatedAt: serverTimestamp(),
        ...(['DELIVERED', 'COLLECTED'].includes(status)
          ? { paymentStatus: 'PAID', paymentCollectedAt: serverTimestamp() }
          : {}),
      },
      ['DELIVERED', 'COLLECTED'].includes(status) ? 'Order completed and payment marked paid.' : 'Order status updated.',
    );
  };

  const resendWhatsAppUpdate = async (record: AdminRecord) => {
    setBusyRecordId(record.id);
    setActionError('');
    try {
      const resend = httpsCallable<
        { collectionName: string; orderId: string },
        { status: string }
      >(getFunctions(firebaseApp, 'asia-south1'), 'adminResendWhatsAppUpdate');
      const result = await resend({ collectionName: record._collection, orderId: record.id });
      setToast(result.data.status === 'sent' ? 'WhatsApp update sent to the customer.' : 'WhatsApp update delivery was not confirmed.');
    } catch (error) {
      logFirebaseError(`Could not resend WhatsApp update for order ${record.id}`, error);
      setActionError(formatFirebaseError(error, 'WhatsApp update failed. Use the prefilled WhatsApp fallback.'));
    } finally {
      setBusyRecordId('');
    }
  };

  const saveOrderUpdate = (
    record: AdminRecord,
    values: { status: string; expectedFulfillment: string; statusNote: string },
  ) => {
    void updateDocument(
      record,
      {
        ...values,
        statusUpdatedAt: serverTimestamp(),
        ...(['DELIVERED', 'COLLECTED'].includes(values.status)
          ? { paymentStatus: 'PAID', paymentCollectedAt: serverTimestamp() }
          : {}),
      },
      'Order status and customer update saved.',
    ).then((saved) => {
      if (saved) setOrderToUpdate(null);
    });
  };

  const markOrderPaid = (record: AdminRecord) => {
    void updateDocument(
      record,
      { paymentStatus: 'PAID', paymentCollectedAt: serverTimestamp() },
      'Payment marked as collected.',
    );
  };

  const handleMediaChange = (
    update: (url: string, storagePath: string, source?: 'cloudinary' | 'external') => void,
  ) => (url: string, storagePath: string, source?: 'cloudinary' | 'external') => {
    if (storagePath || source === 'cloudinary') {
      setToast('Upload complete. Save changes to publish this media.');
    }
    update(url, storagePath, source);
  };

  const logoutAdmin = async () => {
    setActionError('');
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch (error) {
      logFirebaseError('Could not sign out Admin user', error);
      setActionError(formatFirebaseError(error, 'Logout could not be completed. Please try again.'));
    }
  };

  const switchAdminAccount = async () => {
    setActionError('');
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch (error) {
      logFirebaseError('Could not sign out Admin user to switch accounts', error);
      setActionError(formatFirebaseError(error, 'Sign out could not be completed. Please try again.'));
    }
  };

  const openNewFrame = () => {
    setEditingFrame(null);
    setFrameDraft(EMPTY_FRAME);
    setFrameImageUploads(new Set());
    setMainFrameImageValid(false);
    setKeepFrameModalOpen(false);
    setFrameEditorOpen(true);
  };

  const openFrameEditor = (record: AdminRecord) => {
    setEditingFrame(record);
    setFrameDraft(mapFrameDraft(record));
    setFrameImageUploads(new Set());
    setMainFrameImageValid(false);
    setFrameEditorOpen(true);
  };

  const duplicateFrame = (record: AdminRecord) => {
    const duplicateDraft = mapFrameDraft(record);
    setEditingFrame(null);
    setFrameDraft({
      ...duplicateDraft,
      frameCode: '',
      name: '',
      imageUrl: '',
      imageStoragePath: '',
      sideImageUrl: '',
      sideImageStoragePath: '',
      lifestyleImageUrl: '',
      lifestyleImageStoragePath: '',
      published: true,
    });
    setFrameImageUploads(new Set());
    setMainFrameImageValid(false);
    setKeepFrameModalOpen(true);
    setActionError('');
    setFrameEditorOpen(true);
  };

  const updateFrameDraft = (key: FrameDraftField, value: string | boolean) => {
    setFrameDraft((current) => ({
      ...current,
      [key]: value,
      ...(key === 'imageUrl' ? { imageStoragePath: '' }
        : key === 'sideImageUrl' ? { sideImageStoragePath: '' }
        : key === 'lifestyleImageUrl' ? { lifestyleImageStoragePath: '' } : {}),
    }));
  };

  const updateFrameCategory = (category: string, selected: boolean) => {
    setFrameDraft((current) => {
      const categories = new Set(current.categories);
      if (selected) categories.add(category);
      else categories.delete(category);
      const selection = frameCategorySelection([...categories]);
      const safeSelection = selection.length ? selection : ['Eyeglasses'];
      return {
        ...current,
        categories: safeSelection,
        categoryName: primaryFrameCategory(safeSelection),
        audience: current.audience,
        eyewearType: eyewearTypeForCategories(safeSelection),
        supportsPrescription: safeSelection.includes('Prescription Frames'),
      };
    });
  };

  const updateFrameAudience = (audience: AudienceGender) => {
    setFrameDraft((current) => {
      const audienceCategories = new Set(
        FRAME_AUDIENCE_OPTIONS.flatMap(({ category }) => category ? [category] : []),
      );
      const categories = new Set(current.categories.filter((category) => !audienceCategories.has(category)));
      const selectedCategory = FRAME_AUDIENCE_OPTIONS.find((option) => option.value === audience)?.category;
      if (selectedCategory) categories.add(selectedCategory);
      const selection = frameCategorySelection([...categories]);
      const safeSelection = selection.length ? selection : ['Eyeglasses'];
      return {
        ...current,
        categories: safeSelection,
        categoryName: primaryFrameCategory(safeSelection),
        audience,
        eyewearType: eyewearTypeForCategories(safeSelection),
      };
    });
  };

  const updatePrescriptionEligibility = (supportsPrescription: boolean) => {
    setFrameDraft((current) => {
      const categories = new Set(current.categories);
      if (supportsPrescription) categories.add('Prescription Frames');
      else categories.delete('Prescription Frames');
      const selection = frameCategorySelection([...categories]);
      const safeSelection = selection.length ? selection : ['Eyeglasses'];
      return {
        ...current,
        categories: safeSelection,
        categoryName: primaryFrameCategory(safeSelection),
        audience: current.audience,
        eyewearType: eyewearTypeForCategories(safeSelection),
        supportsPrescription: supportsPrescription && safeSelection.includes('Prescription Frames'),
      };
    });
  };

  const closeFrameEditor = () => {
    setFrameImageUploads(new Set());
    setMainFrameImageValid(false);
    setFrameEditorOpen(false);
  };

  const openBulkFrameEditor = (returnToFrameEditor = false) => {
    setReturnToFrameEditorAfterBulk(returnToFrameEditor);
    if (returnToFrameEditor) setFrameEditorOpen(false);
    setBulkFrameEditorOpen(true);
  };

  const closeBulkFrameEditor = () => {
    setBulkFrameEditorOpen(false);
    if (returnToFrameEditorAfterBulk) setFrameEditorOpen(true);
    setReturnToFrameEditorAfterBulk(false);
  };

  const publishBulkFrames = async (input: BulkFramePublishInput) => {
    const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME?.trim();
    const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET?.trim();
    const configuredCloudName = cloudName ?? '';
    const configuredUploadPreset = uploadPreset ?? '';
    const fileIndexes = input.items.flatMap((item, index) => item.file ? [index] : []);
    if (fileIndexes.length && (!cloudName || !uploadPreset)) {
      throw new Error('Cloudinary uploads are not configured. Contact the site administrator.');
    }

    const uploadedImages: Array<{ url: string; storagePath: string } | null> = input.items.map((item) => item.file
      ? null
      : { url: item.imageUrl.trim(), storagePath: '' });
    let nextImageIndex = 0;
    const uploadWorker = async () => {
      while (nextImageIndex < fileIndexes.length) {
        const index = fileIndexes[nextImageIndex];
        nextImageIndex += 1;
        const item = input.items[index];
        if (!item.file) continue;
        const safeName = item.file.name.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-|-$/g, '') || 'frame-image';
        const publicId = `bulk-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}-${safeName.replace(/\.[^.]+$/, '')}`;
        const formData = new FormData();
        formData.append('file', item.file);
        formData.append('upload_preset', configuredUploadPreset);
        formData.append('folder', 'frames');
        formData.append('public_id', publicId);
        let response: Response;
        try {
          response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(configuredCloudName)}/image/upload`, {
            method: 'POST',
            body: formData,
          });
        } catch (error) {
          logFirebaseError(`Could not upload bulk frame image ${item.file.name}`, error);
          throw new Error(`Could not upload ${item.file.name}. Check your connection and retry.`);
        }
        let payload: { secure_url?: unknown; error?: { message?: unknown } };
        try {
          payload = await response.json() as typeof payload;
        } catch {
          throw new Error(`Cloudinary returned an unreadable response for ${item.file.name}.`);
        }
        if (!response.ok || typeof payload.secure_url !== 'string') {
          throw new Error(typeof payload.error?.message === 'string'
            ? `${item.file.name}: ${payload.error.message}`
            : `Could not upload ${item.file.name}.`);
        }
        uploadedImages[index] = {
          url: payload.secure_url,
          storagePath: `frames/${publicId}`,
        };
      }
    };

    if (fileIndexes.length) {
      await Promise.all(Array.from(
        { length: Math.min(4, fileIndexes.length) },
        () => uploadWorker(),
      ));
    }

    const usedCodes = new Set(allFrameRecords.map((record) => text(record.frameCode).trim().toUpperCase()).filter(Boolean));
    const batch = writeBatch(db);
    input.items.forEach((item, index) => {
      const frameCode = uniqueFrameCode(item.frameCode, item.name, usedCodes);
      const image = uploadedImages[index];
      if (!image) throw new Error(`The image for ${item.name} was not uploaded.`);
      const frameSize: FrameSize = input.audience === 'KIDS' ? 'SMALL' : 'MEDIUM';
      const documentData = buildFrameCatalogDocument({
        frameCode,
        name: item.name,
        brand: null,
        categories: input.categories,
        audience: input.audience,
        supportsPrescription: input.categories.includes('Prescription Frames'),
        frameShape: '',
        frameMaterial: '',
        frameColour: '',
        frameOnlyPriceInr: item.frameOnlyPriceInr,
        frameSize,
        stockStatus: input.stockStatus,
        published: input.published,
        isFeatured: false,
        isVirtualTryOnEnabled: input.virtualTryOnEnabled,
        collectionFlags: input.collectionFlags,
        popularityScore: 0,
        colourVariants: [],
        imageUrl: image.url,
        imageStoragePath: image.storagePath,
        sideImageUrl: '',
        sideImageStoragePath: '',
        lifestyleImageUrl: '',
        lifestyleImageStoragePath: '',
        description: '',
        dimensions: {
          lensWidthMm: 52,
          bridgeMm: 18,
          templeLengthMm: 145,
          frameWidthMm: frameSize === 'SMALL' ? 128 : 138,
        },
      });
      const productRef = doc(collection(db, 'products'));
      batch.set(productRef, documentData);
    });
    await batch.commit();
    closeBulkFrameEditor();
    setToast(input.published
      ? `${input.items.length} frame${input.items.length === 1 ? '' : 's'} published to the catalog.`
      : `${input.items.length} frame${input.items.length === 1 ? '' : 's'} saved as hidden catalog items.`);
  };

  const saveFrame = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (frameImageUploads.size > 0) {
      setActionError('Wait for all frame image uploads to finish before saving.');
      return;
    }
    const price = Number(frameDraft.frameOnlyPriceInr);
    if (!Number.isFinite(price) || price < 450) {
      setActionError('Frame-only price must be at least ₹450.');
      return;
    }
    if (!frameDraft.name.trim()) {
      setActionError('Enter a frame name before saving.');
      return;
    }
    if (!frameDraft.imageUrl.trim()) {
      setActionError('Paste a valid main image URL or choose a photo before saving.');
      return;
    }
    if (!mainFrameImageValid) {
      setActionError('Wait for the main image preview to load, or correct the image URL, before saving.');
      return;
    }

    setSavingFrame(true);
    setActionError('');
    const usedCodes = new Set(
      allFrameRecords
        .filter((record) => !editingFrame || record._collection !== editingFrame._collection || record.id !== editingFrame.id)
        .map((record) => text(record.frameCode).trim().toUpperCase())
        .filter(Boolean),
    );
    const frameCode = uniqueFrameCode(frameDraft.frameCode, frameDraft.name.trim(), usedCodes);
    const collectionFlags: FrameCollectionFlags = {
      isNewArrival: frameDraft.isNewArrival,
      isTrending: frameDraft.isTrending,
      isBestSeller: frameDraft.isBestSeller,
      isPremium: frameDraft.isPremium,
      isRecommended: frameDraft.isRecommended,
      isSeasonal: frameDraft.isSeasonal,
      hasOffer: frameDraft.hasOffer,
    };
    const body = buildFrameCatalogDocument({
      frameCode,
      name: frameDraft.name,
      brand: frameDraft.brand.trim() || null,
      categories: frameDraft.categories,
      audience: frameDraft.audience,
      supportsPrescription: frameDraft.supportsPrescription,
      frameShape: frameDraft.frameShape.trim(),
      frameMaterial: frameDraft.frameMaterial.trim(),
      frameColour: frameDraft.frameColour.trim(),
      frameOnlyPriceInr: price,
      frameSize: frameDraft.frameSize,
      stockStatus: frameDraft.stockStatus,
      published: frameDraft.published,
      isFeatured: frameDraft.isFeatured,
      isVirtualTryOnEnabled: frameDraft.isVirtualTryOnEnabled,
      collectionFlags,
      popularityScore: typeof editingFrame?.popularityScore === 'number' ? editingFrame.popularityScore : 0,
      colourVariants: Array.isArray(editingFrame?.colourVariants) ? editingFrame.colourVariants : [],
      imageUrl: frameDraft.imageUrl,
      imageStoragePath: frameDraft.imageStoragePath,
      sideImageUrl: frameDraft.sideImageUrl,
      sideImageStoragePath: frameDraft.sideImageStoragePath,
      lifestyleImageUrl: frameDraft.lifestyleImageUrl,
      lifestyleImageStoragePath: frameDraft.lifestyleImageStoragePath,
      description: frameDraft.description.trim(),
      dimensions: {
        lensWidthMm: Number(frameDraft.lensWidthMm) || 52,
        bridgeMm: Number(frameDraft.bridgeMm) || 18,
        templeLengthMm: Number(frameDraft.templeLengthMm) || 145,
        frameWidthMm: Number(frameDraft.frameWidthMm) || 138,
      },
      createdAt: editingFrame?.createdAt,
    });
    const legacyCollectionFields: DocumentData = {
      collections: deleteField(),
      collectionTags: deleteField(),
      badges: deleteField(),
      tags: deleteField(),
      newArrival: deleteField(),
      new_arrival: deleteField(),
      bestSeller: deleteField(),
      best_seller: deleteField(),
    };

    try {
      if (editingFrame?._collection === 'products') {
        await updateDoc(doc(db, 'products', editingFrame.id), { ...body, ...legacyCollectionFields });
        setToast('Frame details updated.');
      } else if (editingFrame?._collection === 'frames') {
        const productRef = doc(collection(db, 'products'));
        const migration = writeBatch(db);
        migration.set(productRef, body);
        migration.delete(doc(db, 'frames', editingFrame.id));
        await migration.commit();
        setToast('Frame details updated.');
      } else {
        const productRef = doc(collection(db, 'products'));
        await setDoc(productRef, body);
        setToast(keepFrameModalOpen ? 'Frame published. Ready for the next frame.' : 'Frame added to the catalog.');
      }
      if (keepFrameModalOpen && !editingFrame) {
        const preservedCategories = [...frameDraft.categories];
        const preservedCollections = {
          isNewArrival: frameDraft.isNewArrival,
          isTrending: frameDraft.isTrending,
          isBestSeller: frameDraft.isBestSeller,
          isPremium: frameDraft.isPremium,
          isRecommended: frameDraft.isRecommended,
          isSeasonal: frameDraft.isSeasonal,
          hasOffer: frameDraft.hasOffer,
        };
        setFrameDraft({
          ...EMPTY_FRAME,
          categories: preservedCategories,
          frameShape: '',
          frameColour: '',
          frameOnlyPriceInr: '',
          stockStatus: 'AVAILABLE',
          published: true,
          ...preservedCollections,
        });
        setMainFrameImageValid(false);
        setEditingFrame(null);
      } else {
        setFrameEditorOpen(false);
      }
    } catch (error) {
      logFirebaseError('Could not save frame catalog details', error);
      setActionError(formatFirebaseError(error, 'Frame details could not be saved.'));
    } finally {
      setSavingFrame(false);
    }
  };

  const removeFrame = async (record: AdminRecord) => {
    const name = text(record.name ?? record.title ?? record.frameCode);
    if (!window.confirm(`Remove ${name} from the catalog?`)) return;
    setActionError('');
    try {
      await deleteDoc(doc(db, record._collection, record.id));
      setToast('Frame removed from the catalog.');
    } catch (error) {
      logFirebaseError(`Could not remove frame ${record.id}`, error);
      setActionError(formatFirebaseError(error, 'Frame could not be removed.'));
    }
  };

  const openNewVideo = () => {
    setEditingVideo(null);
    setVideoDraft(EMPTY_VIDEO);
    setActionError('');
    setVideoEditorOpen(true);
  };

  const openVideoEditor = (record: AdminRecord) => {
    setEditingVideo(record);
    const videoUrl = text(record.videoUrl ?? record.storageUrl);
    const platform = resolveVideoPlatform(
      videoUrl,
      record.platform === 'INSTAGRAM' || record.platform === 'YOUTUBE' ? record.platform : 'UPLOAD',
    );
    const savedTitle = text(record.title);
    const savedDescription = text(record.description ?? record.caption);
    const genericShowroomTitle = /^showroom video$/i.test(savedTitle);
    setVideoDraft({
      ...EMPTY_VIDEO,
      title: genericShowroomTitle && platform === 'INSTAGRAM'
        ? (savedDescription && !/^showroom video$/i.test(savedDescription) ? savedDescription : '')
        : savedTitle || text(record.caption) || savedDescription,
      description: savedDescription,
      category: record.category === 'FRAME' || record.category === 'PROMO'
        ? record.category
        : record.category === 'SHOWROOM'
          ? 'SHOWROOM'
          : platform === 'INSTAGRAM' ? 'PROMO' : 'SHOWROOM',
      videoUrl,
      storagePath: text(record.storagePath),
      thumbnailUrl: resolvePublicImageUrl(text(record.thumbnailUrl)),
      thumbnailStoragePath: text(record.thumbnailStoragePath),
      platform,
      published: record.published !== false,
    });
    setActionError('');
    setVideoEditorOpen(true);
  };

  const closeVideoEditor = () => {
    setVideoEditorOpen(false);
  };

  const saveVideo = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!videoDraft.videoUrl.trim()) {
      setActionError('Upload a video or provide an Instagram, YouTube, or direct video link.');
      return;
    }
    setSavingVideo(true);
    setActionError('');
    const caption = videoDraft.title.trim();
    const body: DocumentData = {
      title: caption,
      caption,
      description: videoDraft.description.trim() || caption,
      category: videoDraft.category,
      videoUrl: videoDraft.videoUrl.trim(),
      storageUrl: videoDraft.platform === 'UPLOAD' ? videoDraft.videoUrl.trim() : '',
      storagePath: videoDraft.storagePath,
      thumbnailUrl: resolvePublicImageUrl(videoDraft.thumbnailUrl.trim()),
      thumbnailStoragePath: videoDraft.thumbnailStoragePath,
      platform: videoDraft.storagePath ? 'UPLOAD' : resolveVideoPlatform(videoDraft.videoUrl, videoDraft.platform),
      published: videoDraft.published,
      sortOrder: editingVideo ? Number(editingVideo.sortOrder ?? 0) : videos.records.length,
      updatedAt: serverTimestamp(),
    };
    try {
      if (editingVideo) {
        await updateDoc(doc(db, 'videos', editingVideo.id), body);
        setToast('Video updated.');
      } else {
        await addDoc(collection(db, 'videos'), { ...body, createdAt: serverTimestamp() });
        setToast('Video added to the gallery.');
      }
      setVideoEditorOpen(false);
    } catch (error) {
      logFirebaseError('Could not save video gallery details', error);
      setActionError(formatFirebaseError(error, 'Video details could not be saved.'));
    } finally {
      setSavingVideo(false);
    }
  };

  const reorderVideo = async (record: AdminRecord, direction: -1 | 1) => {
    const ordered = [...videos.records].sort((left, right) =>
      Number(left.sortOrder ?? 0) - Number(right.sortOrder ?? 0),
    );
    const index = ordered.findIndex((item) => item.id === record.id);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= ordered.length) return;
    [ordered[index], ordered[nextIndex]] = [ordered[nextIndex], ordered[index]];
    try {
      await Promise.all(ordered.map((item, sortOrder) => updateDoc(doc(db, 'videos', item.id), {
        sortOrder,
        updatedAt: serverTimestamp(),
      })));
      setToast('Video order updated.');
    } catch (error) {
      logFirebaseError('Could not reorder video gallery', error);
      setActionError(formatFirebaseError(error, 'Video order could not be saved.'));
    }
  };

  const openNewCamp = () => {
    setEditingCamp(null);
    setCampDraft(EMPTY_CAMP);
    setActionError('');
    setCampEditorOpen(true);
  };

  const openCampEditor = (record: AdminRecord) => {
    setEditingCamp(record);
    setCampDraft({
      ...EMPTY_CAMP,
      title: text(record.title ?? record.campTitle) || EMPTY_CAMP.title,
      organizer: text(record.organizer ?? record.organizerName) || EMPTY_CAMP.organizer,
      partner: text(record.partner) || EMPTY_CAMP.partner,
      campAddress: text(record.campAddress ?? record.fullAddress ?? record.address) || EMPTY_CAMP.campAddress,
      mapsUrl: text(record.mapsUrl ?? record.mapLink ?? record.mapUrl),
      timing: text(record.timing ?? record.timings ?? record.campTimings) || EMPTY_CAMP.timing,
      dateOrDay: text(record.dateOrDay ?? record.date) || EMPTY_CAMP.dateOrDay,
      note: text(record.note ?? record.shortDetails ?? record.description) || EMPTY_CAMP.note,
      bannerImage: text(record.bannerImage ?? record.bannerImageUrl ?? record.bannerUrl ?? record.imageUrl) || EMPTY_CAMP.bannerImage,
      status: text(record.status) || 'UPCOMING',
      isActive: record.isActive !== false && record.visible !== false,
    });
    setActionError('');
    setCampEditorOpen(true);
  };

  const closeCampEditor = () => {
    setCampEditorOpen(false);
  };

  const saveCamp = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavingCamp(true);
    setActionError('');
    const campTitle = campDraft.title.trim();
    const organizer = campDraft.organizer.trim();
    const campAddress = campDraft.campAddress.trim();
    const mapsUrl = campDraft.mapsUrl.trim() || buildCampLocationUrl('', campAddress);
    const timing = campDraft.timing.trim();
    const dateOrDay = campDraft.dateOrDay.trim();
    const note = campDraft.note.trim();
    const bannerImage = campDraft.bannerImage.trim();
    const body: DocumentData = {
      title: campTitle,
      organizer,
      partner: campDraft.partner.trim(),
      campAddress,
      mapsUrl,
      timing,
      dateOrDay,
      note,
      bannerImage,
      status: campDraft.status,
      isActive: campDraft.isActive,
      campTitle,
      organizerName: organizer,
      date: dateOrDay,
      timings: timing,
      fullAddress: campAddress,
      mapLink: mapsUrl,
      shortDetails: note,
      bannerImageUrl: bannerImage,
      visible: campDraft.isActive,
      updatedAt: serverTimestamp(),
    };
    try {
      if (editingCamp) {
        await updateDoc(doc(db, editingCamp._collection, editingCamp.id), body);
        setToast('Eye camp updated.');
      } else {
        await addDoc(collection(db, 'eyeCamps'), { ...body, createdAt: serverTimestamp() });
        setToast('Eye camp published.');
      }
      setCampEditorOpen(false);
    } catch (error) {
      logFirebaseError('Could not save eye camp details', error);
      setActionError(formatFirebaseError(error, 'Eye camp details could not be saved.'));
    } finally {
      setSavingCamp(false);
    }
  };

  const saveSiteSettings = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavingSiteSettings(true);
    setActionError('');
    setSiteSettingsSaveStatus('');
    const publicContent = {
      announcementText: siteSettingsDraft.announcementText.trim(),
      heroHeadline: siteSettingsDraft.heroHeadline.trim(),
      heroDescription: siteSettingsDraft.heroDescription.trim(),
      heroImageUrl: siteSettingsDraft.heroImageUrl.trim(),
      heroImageStoragePath: siteSettingsDraft.heroImageStoragePath,
      updatedAt: serverTimestamp(),
    };
    const showroomContent = {
      showroomName: siteSettingsDraft.showroomName.trim(),
      address: siteSettingsDraft.address.trim(),
      landmark: siteSettingsDraft.landmark.trim(),
      openingHours: siteSettingsDraft.openingHours.trim(),
      contactNumber: siteSettingsDraft.contactNumber.trim(),
      whatsappBusinessLink: siteSettingsDraft.whatsappBusinessLink.trim(),
      googleMapsQuery: siteSettingsDraft.googleMapsQuery.trim(),
      updatedAt: serverTimestamp(),
    };
    try {
      await Promise.all([
        setDoc(doc(db, 'siteSettings', 'current'), publicContent, { merge: true }),
        setDoc(doc(db, 'showroomSettings', 'current'), showroomContent, { merge: true }),
      ]);
      setSiteSettingsSaveStatus('Showroom settings saved');
      setToast('Showroom settings saved.');
    } catch (error) {
      logFirebaseError('Could not save storefront settings', error);
      const message = formatFirebaseError(error, 'Showroom settings could not be saved.');
      setSiteSettingsSaveStatus('');
      setActionError(message);
    } finally {
      setSavingSiteSettings(false);
    }
  };

  const deleteAdminRecord = async (record: AdminRecord, label: string) => {
    if (!window.confirm(`Delete this ${label}? This cannot be undone.`)) return;
    try {
      await deleteDoc(doc(db, record._collection, record.id));
      setToast(`${label[0].toUpperCase()}${label.slice(1)} deleted.`);
    } catch (error) {
      logFirebaseError(`Could not delete ${label} ${record.id}`, error);
      setActionError(formatFirebaseError(error, `The ${label} could not be deleted.`));
    }
  };

  const deleteCamp = async (record: AdminRecord) => {
    if (!window.confirm('Delete this eye camp? This cannot be undone.')) return;
    try {
      await deleteDoc(doc(db, record._collection, record.id));
      setToast('Eye camp deleted.');
    } catch (error) {
      logFirebaseError(`Could not delete eye camp ${record.id}`, error);
      setActionError(formatFirebaseError(error, 'The eye camp could not be deleted.'));
    }
  };

  const deleteReview = async (record: AdminRecord) => {
    if (!window.confirm('Delete this customer review? This cannot be undone.')) return;
    setBusyRecordId(record.id);
    setActionError('');
    try {
      await deleteDoc(doc(db, 'reviews', record.id));
      setToast('Review deleted.');
    } catch (error) {
      logFirebaseError(`Could not delete customer review ${record.id}`, error);
      setActionError(formatFirebaseError(error, 'The review could not be deleted.'));
    } finally {
      setBusyRecordId('');
    }
  };

  const saveCustomerStatus = (record: AdminRecord, active: boolean) => {
    void updateDocument(
      record,
      { status: active ? 'active' : 'DISABLED' },
      active ? 'Customer account enabled.' : 'Customer account disabled.',
    );
  };

  const openOrderCancellation = (record: AdminRecord) => {
    if (!['PENDING', 'CONFIRMED', 'READY_OR_OUT'].includes(canonicalOrderStatus(record.status))) return;
    setAdminCancelReason('Customer requested cancellation on call/WhatsApp');
    setAdminCancelNote('');
    setOrderCancelError('');
    setActionError('');
    setOrderToCancel(record);
  };

  const submitAdminCancellation = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!orderToCancel) return;
    const note = adminCancelNote.trim();
    const reason = adminCancelReason === 'Other'
      ? note
      : note ? `${adminCancelReason} — ${note}` : adminCancelReason;
    if (!reason) {
      setOrderCancelError('Add a cancellation reason before confirming.');
      return;
    }
    setCancellingAdminOrder(true);
    setBusyRecordId(orderToCancel.id);
    setOrderCancelError('');
    setActionError('');
    try {
      await updateDoc(doc(db, orderToCancel._collection, orderToCancel.id), {
        status: 'CANCELLED',
        cancelledBy: 'ADMIN',
        cancelReason: reason,
        statusNote: reason,
        cancelledAt: serverTimestamp(),
        statusUpdatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setToast(`Order ${orderCode(orderToCancel)} cancelled. WhatsApp updates are sent for opted-in orders; use the fallback if delivery fails.`);
      setOrderToCancel(null);
    } catch (error) {
      logFirebaseError(`Could not cancel order ${orderToCancel.id}`, error);
      const message = formatFirebaseError(error, 'The order could not be cancelled.');
      setOrderCancelError(message);
      setActionError(message);
    } finally {
      setBusyRecordId('');
      setCancellingAdminOrder(false);
    }
  };

  const resetCustomerPassword = async (customer: AdminRecord, requestId?: string) => {
    if (normalizeStatus(customer.role) !== 'CUSTOMER' || normalizeStatus(customer.status) !== 'ACTIVE') {
      setActionError('Only active customer accounts can be reset from this panel.');
      return;
    }
    const phone = normalizePhone(text(customer.phone));
    if (!phone) {
      setActionError('A valid registered phone number is required before resetting this customer password.');
      return;
    }
    if (!window.confirm(`Confirm that you verified ${text(customer.fullName) || 'this customer'} before resetting and sharing a temporary password.`)) {
      return;
    }

    let popup: Window | null = null;
    try {
      popup = window.open('about:blank', '_blank');
      if (popup) popup.opener = null;
    } catch {
      popup = null;
    }
    setActionError('');
    setSupportLink('');
    setBusyRecordId(requestId ? `reset:${requestId}` : customer.id);
    try {
      const email = text(customer.email).trim();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error('No recovery email is linked to this customer account.');
      }
      await sendPasswordResetEmail(auth, email);
      popup?.close();
      setToast('Password reset email sent. Verify the customer identity before sharing account details.');
    } catch (error) {
      popup?.close();
      logFirebaseError(`Could not reset password for customer ${customer.id}`, error);
      setActionError(formatFirebaseError(error, 'The customer password could not be reset.'));
    } finally {
      setBusyRecordId('');
    }
  };

  const sendCustomerEmailReset = async (customer: AdminRecord) => {
    if (normalizeStatus(customer.role) !== 'CUSTOMER' || normalizeStatus(customer.status) !== 'ACTIVE') {
      setActionError('Email password reset is available only for active customer accounts.');
      return;
    }
    const email = text(customer.email).trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setActionError('A real email sign-in address is not linked to this customer account.');
      return;
    }
    setActionError('');
    setBusyRecordId(customer.id);
    try {
      await sendPasswordResetEmail(auth, email);
      setToast('Password reset email sent.');
    } catch (error) {
      logFirebaseError(`Could not send password reset email for customer ${customer.id}`, error);
      setActionError(formatFirebaseError(error, 'The password reset email could not be sent.'));
    } finally {
      setBusyRecordId('');
    }
  };

  const processPasswordResetRequest = (request: AdminRecord) => {
    const customerId = text(request.userId ?? request.customerId);
    const customer = customerRecords.find((record) => record.id === customerId) ?? {
      ...request,
      id: customerId || request.id,
      phone: request.phone,
      fullName: request.fullName,
    };
    void resetCustomerPassword(customer, request.id);
  };

  const updateCampVisibility = (record: AdminRecord) => {
    const nextActive = record.isActive === undefined
      ? record.visible === false
      : record.isActive === false;
    void updateDocument(
      record,
      { isActive: nextActive, visible: nextActive },
      nextActive ? 'Eye camp is now active on the storefront.' : 'Eye camp deactivated.',
    );
  };

  const openSection = (nextSection: AdminSection) => {
    setActiveSection(nextSection);
    setMobileNavigationOpen(false);
    setActionError('');
  };

  if (!isAuthorizedAdmin) {
    return <main className="container-editorial py-16 text-center text-sm text-charcoal-600">Administrator access is restricted.</main>;
  }

  return (
    <main className="min-h-screen bg-[#FAF7F2] text-[#282722]">
      <div className="min-h-screen lg:pl-[264px]">
        <aside className={`fixed inset-y-0 left-0 z-50 flex w-[264px] flex-col overflow-hidden bg-[#141413] px-4 py-5 text-white transition-transform duration-300 lg:translate-x-0 ${mobileNavigationOpen ? 'translate-x-0' : '-translate-x-full'}`}>
          <div className="flex items-center justify-between px-2">
            <Link to="/" className="flex items-center gap-3" aria-label="Metro Optics home">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-white/15 bg-white/10">
                <Glasses aria-hidden="true" className="h-5 w-5 text-[#D4B67F]" />
              </span>
              <span>
                <span className="block font-serif text-lg font-semibold leading-5">Metro Optics</span>
                <span className="mt-1 block text-[9px] uppercase tracking-[0.2em] text-white/45">Showroom console</span>
              </span>
            </Link>
            <button
              aria-label="Close admin navigation"
              className="rounded-lg p-2 text-white/60 hover:bg-white/10 lg:hidden"
              onClick={() => setMobileNavigationOpen(false)}
              type="button"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="mx-2 mt-8 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.06] p-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#C5A572] text-sm font-semibold text-[#211F1A]">
              {adminInitial}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{adminDisplayName}</span>
              <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-[0.14em] text-[#C5A572]">
                <ShieldCheck className="h-3 w-3" /> ADMIN
              </span>
            </span>
          </div>

          <p className="mb-2 mt-6 shrink-0 px-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/35">Workspace</p>
          <nav aria-label="Admin sections" className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain pb-4 pr-1">
            {SECTIONS.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                aria-current={activeSection === key ? 'page' : undefined}
                className={`group flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[13px] transition-all duration-200 ease-out ${
                  activeSection === key
                    ? 'bg-[#D1B27A] font-semibold text-[#201F1B] shadow-sm hover:bg-[#DFC18A] hover:shadow-[0_8px_20px_-12px_rgba(209,178,122,0.8)]'
                    : 'text-white/65 hover:bg-white/[0.08] hover:text-white'
                }`}
                onClick={() => openSection(key)}
                type="button"
              >
                <Icon className="h-4 w-4 transition-all duration-200 ease-out group-hover:translate-x-0.5 group-hover:text-[#DFC18A]" />
                <span>{label}</span>
                {key === 'visits' && pendingVisitsToday.length > 0 ? (
                  <span className={`ml-auto rounded-full px-2 py-0.5 text-[10px] ${activeSection === key ? 'bg-[#141413]/10' : 'bg-white/10 text-white/80'}`}>
                    {pendingVisitsToday.length}
                  </span>
                ) : null}
              </button>
            ))}
          </nav>

          <div className="mt-auto space-y-2 border-t border-white/10 pt-4">
            <Link
              className="flex items-center gap-3 rounded-xl border border-[#D1B27A]/30 bg-[#D1B27A] px-3 py-2.5 text-[13px] font-semibold text-[#201F1B] transition hover:bg-[#DFC18A]"
              to="/"
            >
              <Store className="h-4 w-4" />
              View Customer Storefront
              <ExternalLink className="ml-auto h-3.5 w-3.5" />
            </Link>
            <button
              aria-label="Logout of admin panel"
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[13px] text-white/65 transition hover:bg-rose-400/10 hover:text-rose-200"
              onClick={() => void logoutAdmin()}
              title="Logout"
              type="button"
            >
              <LogOut className="h-4 w-4" />
              Logout
            </button>
          </div>
        </aside>

        {mobileNavigationOpen ? (
          <button
            aria-label="Close admin navigation"
            className="fixed inset-0 z-40 bg-[#141413]/55 lg:hidden"
            onClick={() => setMobileNavigationOpen(false)}
            type="button"
          />
        ) : null}

        <div className="min-h-screen">
          <header className="sticky top-0 z-30 border-b border-[#E9E4DC] bg-[#FAF8F5]/95 backdrop-blur-md">
            <div className="flex min-h-[76px] items-center gap-3 px-4 sm:px-7 lg:px-9">
              <button
                aria-label="Open admin navigation"
                className="rounded-xl border border-[#E4DED5] bg-white p-2.5 text-[#302F2B] lg:hidden"
                onClick={() => setMobileNavigationOpen(true)}
                type="button"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#9A8059]">
                  <span>Workspace</span>
                  <span className="text-[#C7C0B5]">/</span>
                  <span className="truncate text-[#77736B]">{section.label}</span>
                </div>
                <h1 className="mt-1 truncate font-serif text-2xl font-semibold leading-none text-[#171714] sm:text-[28px]">
                  {activeSection === 'overview' ? `Welcome, ${adminDisplayName}` : section.label}
                </h1>
              </div>
              <div className="hidden min-w-0 w-full max-w-[320px] flex-1 items-center gap-2 rounded-xl border border-[#E6E0D7] bg-white px-3 sm:flex">
                <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-[#9A968D]" />
                <input
                  aria-label="Search customers, phones, frames, or order IDs"
                  className="h-10 min-w-0 flex-1 bg-transparent text-xs text-[#282722] outline-none placeholder:text-[#A09C94]"
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search name, phone, frame or order..."
                  value={search}
                />
                {search ? (
                  <button aria-label="Clear search" className="text-[#8D8981] hover:text-[#282722]" onClick={() => setSearch('')} type="button">
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
              <label className="relative hidden items-center sm:flex">
                <CalendarDays aria-hidden="true" className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#8F897E]" />
                <select
                  aria-label="Filter by date"
                  className="h-10 appearance-none rounded-xl border border-[#E6E0D7] bg-white pl-9 pr-8 text-xs font-medium text-[#514F49] outline-none"
                  onChange={(event) => setDateFilter(event.target.value as DateFilter)}
                  value={dateFilter}
                >
                  <option value="all">All dates</option>
                  <option value="today">Today</option>
                  <option value="7days">Last 7 days</option>
                  <option value="30days">Last 30 days</option>
                </select>
                <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 h-3.5 w-3.5 text-[#8F897E]" />
              </label>
              <Link
                aria-label="View Customer Storefront"
                className="inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-[#D1B27A]/50 bg-[#F4EBD8] px-3 text-xs font-semibold text-[#383023] transition hover:bg-[#EDE0C6]"
                title="View Customer Storefront"
                to="/"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">View Customer Store</span>
              </Link>
            </div>
            <div className="flex gap-2 px-4 pb-3 sm:hidden">
              <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-[#E6E0D7] bg-white px-3">
                <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-[#9A968D]" />
                <input
                  aria-label="Search records"
                  className="h-10 min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-[#A09C94]"
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search name, phone, frame..."
                  value={search}
                />
              </div>
              <select
                aria-label="Filter by date"
                className="h-10 w-[94px] rounded-xl border border-[#E6E0D7] bg-white px-2 text-[10px] font-medium text-[#514F49] outline-none"
                onChange={(event) => setDateFilter(event.target.value as DateFilter)}
                value={dateFilter}
              >
                <option value="all">All dates</option>
                <option value="today">Today</option>
                <option value="7days">7 days</option>
                <option value="30days">30 days</option>
              </select>
              <Link
                aria-label="View Customer Storefront"
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-[#D1B27A]/50 bg-[#F4EBD8] px-2.5 text-[10px] font-semibold text-[#383023] transition hover:bg-[#EDE0C6] sm:hidden"
                title="View Customer Storefront"
                to="/"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span className="max-[360px]:hidden">Customer Store</span>
              </Link>
            </div>
          </header>

          <div className="mx-auto max-w-[1600px] px-4 py-6 pb-24 sm:px-7 sm:py-8 lg:px-9 lg:pb-8">
            {!isFirebaseConfigured ? (
              <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                Configure Firebase to enable live showroom management.
              </div>
            ) : null}
            {allErrors.length > 0 ? (
              <div role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                <span className="min-w-0 flex-1">{allErrors.join(' ')}</span>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <button
                    className="rounded-full border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-900 hover:bg-rose-100"
                    onClick={() => setRecordsRetryToken((token) => token + 1)}
                    type="button"
                  >
                    Retry
                  </button>
                  <button
                    className="rounded-full border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-900 hover:bg-rose-100"
                    onClick={() => void switchAdminAccount()}
                    type="button"
                  >
                    Sign Out / Switch Account
                  </button>
                </div>
              </div>
            ) : null}
            {actionError ? (
              <div role="alert" className="mb-5 flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                <span className="min-w-0 flex-1">{actionError}</span>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {actionPermissionError ? (
                    <>
                      <button
                        className="rounded-full border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-900 hover:bg-rose-100"
                        onClick={() => {
                          setRecordsRetryToken((token) => token + 1);
                          setActionError('');
                        }}
                        type="button"
                      >
                        Retry
                      </button>
                      <button
                        className="rounded-full border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-900 hover:bg-rose-100"
                        onClick={() => void switchAdminAccount()}
                        type="button"
                      >
                        Sign Out / Switch Account
                      </button>
                    </>
                  ) : null}
                  <button aria-label="Dismiss error" onClick={() => setActionError('')} type="button"><X className="h-4 w-4" /></button>
                </div>
              </div>
            ) : null}
            {supportLink ? (
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                <span>WhatsApp did not open automatically. Continue to share the reset details with the verified customer.</span>
                <a className="font-semibold underline" href={supportLink} rel="noreferrer" target="_blank">Open WhatsApp</a>
              </div>
            ) : null}

            <ExecutiveKpiBar items={sectionKpiItems} loading={sectionKpiLoading} />

            {activeSection === 'overview' ? (
              <Overview
                activeOrderCount={filteredActiveOrders.length}
                catalogCount={allFrameRecords.length}
                customerCount={customerRecords.length}
                latestNewOrders={latestNewOrders}
                latestPendingVisits={latestPendingVisits}
                loading={orders.loading || visits.loading || frames.loading || videos.loading || customers.loading}
                onConfirmOrder={(record) => updateOrderStatus(record, 'CONFIRMED')}
                onConfirmVisit={(record) => void updateDocument(record, { status: 'CONFIRMED' }, 'Visit confirmed.')}
                onOpenOrders={() => openSection('orders')}
                onOpenVisits={() => openSection('visits')}
                onOpenFrames={() => openSection('frames')}
                onOpenCustomers={() => openSection('customers')}
                onUploadFrame={openNewFrame}
                onUploadVideo={openNewVideo}
                orderPipeline={orderPipeline}
                videoCount={videos.records.length}
                todayVisitCount={filteredVisitsByDate.length}
              />
            ) : null}

            {activeSection === 'visits' ? (
              <VisitsSection
                busyRecordId={busyRecordId}
                loading={visits.loading}
                onDelete={(record) => void deleteAdminRecord(record, 'visit request')}
                onSaveNote={(record, note) => void updateDocument(record, { internalNote: note }, 'Internal note saved.')}
                onUpdateStatus={(record, status) => void updateDocument(record, { status }, 'Visit status updated.')}
                records={filteredVisits}
              />
            ) : null}

            {activeSection === 'orders' ? (
              <OrdersSection
                allRecords={orders.records}
                busyRecordId={busyRecordId}
                filter={orderFilter}
                loading={orders.loading}
                onCancel={openOrderCancellation}
                onFilterChange={setOrderFilter}
                onEdit={setOrderToUpdate}
                onMarkPaid={markOrderPaid}
                onPrint={setPrintOrder}
                onResendWhatsApp={resendWhatsAppUpdate}
                onUpdateStatus={updateOrderStatus}
                records={filteredOrders}
              />
            ) : null}

            {activeSection === 'frames' ? (
              <>
                <FramesSection
                  loading={frames.loading}
                  onAdd={openNewFrame}
                  onBulkAdd={openBulkFrameEditor}
                  onDelete={(record) => void removeFrame(record)}
                  onDuplicate={duplicateFrame}
                  onEdit={openFrameEditor}
                  onToggle={(record, field, value) => void updateDocument(record, { [field]: value }, 'Catalog setting updated.')}
                  records={filteredFrames}
                />
                <ContactLensAdminSection loading={frames.loading} records={frames.records} search={search} />
              </>
            ) : null}

            {activeSection === 'videos' ? (
              <VideosSection
                loading={videos.loading}
                onAdd={openNewVideo}
                onDelete={(record) => void deleteAdminRecord(record, 'video')}
                onEdit={openVideoEditor}
                onMove={(record, direction) => void reorderVideo(record, direction)}
                onToggle={(record, published) => void updateDocument(record, { published }, published ? 'Video published.' : 'Video hidden.')}
                records={sortedVideos}
              />
            ) : null}

            {activeSection === 'settings' ? (
              <SiteSettingsSection
                draft={siteSettingsDraft}
                loading={siteSettings.loading || showroomSettings.loading}
                onChange={(key, value) => {
                  setActionError('');
                  setSiteSettingsSaveStatus('');
                  setSiteSettingsDirty(true);
                  setSiteSettingsDraft((current) => ({
                    ...current,
                    [key]: value,
                    ...(key === 'heroImageUrl' ? { heroImageStoragePath: '' } : {}),
                  }));
                }}
                onHeroImageChange={handleMediaChange((url, storagePath) => {
                  setActionError('');
                  setSiteSettingsSaveStatus('');
                  setSiteSettingsDirty(true);
                  setSiteSettingsDraft((current) => ({
                    ...current,
                    heroImageUrl: url,
                    heroImageStoragePath: storagePath,
                  }));
                })}
                onSubmit={(event) => void saveSiteSettings(event)}
                saving={savingSiteSettings}
                saveStatus={siteSettingsSaveStatus}
              />
            ) : null}

            {activeSection === 'appointments' ? (
              <AdminDataManagerPage compact initialKey="appointments" />
            ) : null}

            {activeSection === 'doctors' ? (
              <AdminDataManagerPage compact initialKey="doctors" />
            ) : null}

            {activeSection === 'offers' ? (
              <AdminDataManagerPage compact initialKey="offers" />
            ) : null}

            {activeSection === 'enquiries' ? (
              <AdminDataManagerPage compact initialKey="enquiries" />
            ) : null}

            {activeSection === 'customers' ? (
              <CustomersSection
                customers={filteredCustomers}
                currentAdminUid={profile?.uid ?? ''}
                loading={customers.loading}
                resetRequests={recordSortNewest(passwordResetRequests.records.filter((request) => text(request.status).toUpperCase() === 'NEW'))}
                resetRequestsLoading={passwordResetRequests.loading}
                onProcessResetRequest={processPasswordResetRequest}
                onResetPassword={(customer) => void resetCustomerPassword(customer)}
                onSendEmailReset={(customer) => void sendCustomerEmailReset(customer)}
                onToggleStatus={saveCustomerStatus}
                orders={orders.records}
                busyRecordId={busyRecordId}
                visits={visits.records}
              />
            ) : null}

            {activeSection === 'camps' ? (
              <CampsSection
                camps={recordSortNewest(camps.records)}
                loading={camps.loading}
                onAdd={openNewCamp}
                onDelete={(record) => void deleteCamp(record)}
                onEdit={openCampEditor}
                onToggle={updateCampVisibility}
              />
            ) : null}

            {activeSection === 'reviews' ? (
              <ReviewsSection
                busyRecordId={busyRecordId}
                loading={reviews.loading}
                onApprove={(record) => void updateDocument(record, { approved: true }, 'Review approved.')}
                onDelete={(record) => void deleteReview(record)}
                records={recordSortNewest(reviews.records)}
              />
            ) : null}
          </div>
        </div>
      </div>

      {toast ? (
        <div className="fixed bottom-20 right-4 z-[80] flex items-center gap-2 rounded-2xl bg-[#141413] px-4 py-3 text-sm font-medium text-white shadow-xl sm:right-5 lg:bottom-5" role="status">
          <CheckCircle2 className="h-4 w-4 text-emerald-300" />
          {toast}
        </div>
      ) : null}

      <nav aria-label="Mobile admin sections" className="fixed inset-x-0 bottom-0 z-[45] snap-x snap-mandatory touch-pan-x overscroll-x-contain overflow-x-auto border-t border-[#E6E0D7] bg-white/95 px-2 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
        <div className="flex w-max min-w-full gap-1.5">
          {SECTIONS.map(({ key, label, icon: Icon }) => (
            <button
              aria-current={activeSection === key ? 'page' : undefined}
              className={`flex min-h-16 w-[84px] shrink-0 snap-center flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-[10px] font-semibold leading-tight ${activeSection === key ? 'bg-[#F3EEE3] text-[#6F542D]' : 'text-[#77736B]'}`}
              key={key}
              onClick={() => openSection(key)}
              type="button"
            >
              <Icon className="h-4 w-4" />
              <span className="whitespace-normal text-center">{label}</span>
            </button>
          ))}
        </div>
      </nav>

      {frameEditorOpen ? (
        <FrameEditor
          draft={frameDraft}
          error={actionError}
          editing={Boolean(editingFrame)}
          imageUploadInProgress={frameImageUploads.size > 0}
          keepModalOpen={keepFrameModalOpen}
          onKeepModalOpenChange={setKeepFrameModalOpen}
          onImageChange={handleMediaChange((url, storagePath) => setFrameDraft((current) => ({
            ...current,
            imageUrl: url,
            imageStoragePath: storagePath,
          })))}
          onSideImageChange={handleMediaChange((url, storagePath) => setFrameDraft((current) => ({
            ...current,
            sideImageUrl: url,
            sideImageStoragePath: storagePath,
          })))}
          onLifestyleImageChange={handleMediaChange((url, storagePath) => setFrameDraft((current) => ({
            ...current,
            lifestyleImageUrl: url,
            lifestyleImageStoragePath: storagePath,
          })))}
          onImageUploadStatus={updateFrameImageUploadStatus}
          onMainImageValidationChange={setMainFrameImageValid}
          onCategoryChange={updateFrameCategory}
          onAudienceChange={updateFrameAudience}
          onSupportsPrescriptionChange={updatePrescriptionEligibility}
          onChange={updateFrameDraft}
          onBulkAdd={() => openBulkFrameEditor(true)}
          onClose={closeFrameEditor}
          onSubmit={(event) => void saveFrame(event)}
          saving={savingFrame}
        />
      ) : null}

      {bulkFrameEditorOpen ? (
        <BulkFrameAddModal
          existingFrameCodes={allFrameRecords.map((record) => text(record.frameCode))}
          onClose={closeBulkFrameEditor}
          onPublish={publishBulkFrames}
        />
      ) : null}

      {videoEditorOpen ? (
        <VideoEditor
          draft={videoDraft}
          error={actionError}
          onChange={(key, value) => setVideoDraft((current) => ({
            ...current,
            [key]: value,
            ...(key === 'thumbnailUrl' ? { thumbnailStoragePath: '' } : {}),
            ...(key === 'videoUrl'
              ? { platform: resolveVideoPlatform(String(value), current.platform) }
              : {}),
            ...(key === 'platform' && ['UPLOAD', 'YOUTUBE', 'INSTAGRAM'].includes(String(value))
              ? { platform: value as VideoDraft['platform'] }
              : {}),
          }))}
          onClose={closeVideoEditor}
          onSubmit={(event) => void saveVideo(event)}
          onThumbnailChange={handleMediaChange((url, storagePath) => setVideoDraft((current) => ({
            ...current,
            thumbnailUrl: url,
            thumbnailStoragePath: storagePath,
          })))}
          onVideoChange={handleMediaChange((url, storagePath, source) => setVideoDraft((current) => ({
            ...current,
            videoUrl: url,
            storagePath,
            ...(source === 'cloudinary' || storagePath
              ? { platform: 'UPLOAD' }
              : source === 'external'
                ? { platform: resolveVideoPlatform(url, current.platform) }
                : {}),
          })))}
          saving={savingVideo}
        />
      ) : null}

      {campEditorOpen ? (
        <CampEditor
          draft={campDraft}
          error={actionError}
          onChange={(key, value) => setCampDraft((current) => ({ ...current, [key]: value }))}
          onClose={closeCampEditor}
          onSubmit={(event) => void saveCamp(event)}
          saving={savingCamp}
        />
      ) : null}

      {printOrder ? <OrderSlipModal onClose={() => setPrintOrder(null)} order={printOrder} /> : null}
      {orderToUpdate ? (
        <OrderUpdateModal
          busy={busyRecordId === orderToUpdate.id}
          error={actionError}
          onClose={() => {
            if (busyRecordId !== orderToUpdate.id) setOrderToUpdate(null);
          }}
          onSave={(values) => saveOrderUpdate(orderToUpdate, values)}
          order={orderToUpdate}
        />
      ) : null}
      {orderToCancel ? (
        <Modal
          isOpen
          maxWidthClass="max-w-lg"
          onClose={() => {
            if (!cancellingAdminOrder) setOrderToCancel(null);
          }}
          subtitle={`Order ${orderCode(orderToCancel)} · ${text(orderToCancel.customerName) || 'Customer'}`}
          title="Cancel this order?"
        >
          <form
            className="space-y-4"
            onSubmit={(event) => {
            void submitAdminCancellation(event);
            }}
          >
            <p className="text-sm leading-6 text-[#625E56]">
              This will mark the order as cancelled. An automatic WhatsApp update is sent when the customer opted in; a fallback is available if delivery fails.
            </p>
            <label className="block space-y-1.5 text-xs font-medium text-[#504D46]">
              Cancellation reason
              <select
                className="w-full rounded-xl border border-[#E4DED5] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#A98550]"
                onChange={(event) => setAdminCancelReason(event.target.value)}
                value={adminCancelReason}
              >
                {[
                  'Customer requested cancellation on call/WhatsApp',
                  'Frame currently out of stock',
                  'Customer unreachable / invalid address',
                  'Duplicate order',
                  'Other',
                ].map((reason) => <option key={reason} value={reason}>{reason}</option>)}
              </select>
            </label>
            <label className="block space-y-1.5 text-xs font-medium text-[#504D46]">
              Optional note
              <textarea
                className="min-h-20 w-full rounded-xl border border-[#E4DED5] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#A98550]"
                onChange={(event) => setAdminCancelNote(event.target.value)}
                placeholder={adminCancelReason === 'Other' ? 'Enter the cancellation reason' : 'Add any useful context for the customer or showroom team'}
                required={adminCancelReason === 'Other'}
                value={adminCancelNote}
              />
            </label>
            {orderCancelError ? <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800" role="alert">{orderCancelError}</p> : null}
            <div className="flex justify-end gap-2 pt-1">
              <Button
                disabled={cancellingAdminOrder}
                onClick={() => setOrderToCancel(null)}
                type="button"
                variant="outline"
              >
                Keep order
              </Button>
              <Button disabled={cancellingAdminOrder} type="submit">
                {cancellingAdminOrder ? 'Cancelling…' : 'Confirm cancellation'}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </main>
  );
}

function Overview({
  activeOrderCount,
  catalogCount,
  customerCount,
  latestNewOrders,
  latestPendingVisits,
  loading,
  onConfirmOrder,
  onConfirmVisit,
  onOpenOrders,
  onOpenVisits,
  onOpenFrames,
  onOpenCustomers,
  onUploadFrame,
  onUploadVideo,
  orderPipeline,
  todayVisitCount,
  videoCount,
}: {
  activeOrderCount: number;
  catalogCount: number;
  customerCount: number;
  latestNewOrders: AdminRecord[];
  latestPendingVisits: AdminRecord[];
  loading: boolean;
  onConfirmOrder: (record: AdminRecord) => void;
  onConfirmVisit: (record: AdminRecord) => void;
  onOpenOrders: () => void;
  onOpenVisits: () => void;
  onOpenFrames: () => void;
  onOpenCustomers: () => void;
  onUploadFrame: () => void;
  onUploadVideo: () => void;
  orderPipeline: number;
  todayVisitCount: number;
  videoCount: number;
}) {
  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-[#76736B]">A live view of today’s showroom operations.</p>
          <p className="mt-1 text-xs text-[#9A968D]">Govandi, Mumbai <span className="mx-1.5">•</span> Updates stream from Firestore</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-800">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Live
          </span>
          <Button className="group bg-[#141413] transition-all duration-200 ease-out hover:-translate-y-0.5 hover:bg-[#292824] hover:shadow-[0_10px_24px_-16px_rgba(20,20,19,0.6)]" onClick={onUploadFrame} size="sm">
            <ImagePlus className="h-3.5 w-3.5 transition-transform duration-200 ease-out group-hover:translate-x-0.5" /> Upload Frame Photo
          </Button>
          <Button className="group border border-[#E6E0D7] bg-white text-[#302F2B] transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-[#CDB184] hover:bg-[#FBF7EF] hover:shadow-[0_10px_24px_-16px_rgba(128,100,58,0.35)]" onClick={onUploadVideo} size="sm" variant="outline">
            <Film className="h-3.5 w-3.5 transition-transform duration-200 ease-out group-hover:translate-x-0.5" /> Upload Video
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-5">
        <MetricCard
          accent="bg-amber-100 text-amber-800"
          icon={<CalendarDays className="h-5 w-5" />}
          label="Today’s showroom visits"
          loading={loading}
          note="Pending or confirmed"
          onClick={onOpenVisits}
          value={todayVisitCount}
        />
        <MetricCard
          accent="bg-sky-100 text-sky-800"
          icon={<PackageCheck className="h-5 w-5" />}
          label="Active frame orders"
          loading={loading}
          note="New, processing & handover"
          onClick={onOpenOrders}
          value={activeOrderCount}
        />
        <MetricCard
          accent="bg-emerald-100 text-emerald-800"
          icon={<CircleDollarSign className="h-5 w-5" />}
          label="Estimated order pipeline"
          loading={loading}
          note="Active frame-only orders"
          onClick={onOpenOrders}
          value={formatInr(orderPipeline)}
        />
        <MetricCard
          accent="bg-violet-100 text-violet-800"
          icon={<Store className="h-5 w-5" />}
          label="Catalog frames / videos"
          loading={loading}
          note="Live catalog and video gallery"
          onClick={onOpenFrames}
          value={`${catalogCount} / ${videoCount}`}
        />
        <MetricCard
          accent="bg-[#F1EBDD] text-[#80643A]"
          icon={<Users className="h-5 w-5" />}
          label="Registered customers"
          loading={loading}
          note="Active customer profiles"
          onClick={onOpenCustomers}
          value={customerCount}
        />
      </div>

      <div className="grid gap-5 2xl:grid-cols-2">
        <ActionQueue
          emptyDescription="New showroom requests will appear here as soon as customers submit them."
          emptyTitle="You’re all caught up"
          icon={<CalendarDays className="h-4 w-4 text-[#8B6B3B]" />}
          loading={loading}
          onViewAll={onOpenVisits}
          records={latestPendingVisits}
          title="Showroom visit requests"
          type="visit"
          onConfirm={onConfirmVisit}
        />
        <ActionQueue
          emptyDescription="New frame-only orders will appear here for confirmation and handover planning."
          emptyTitle="No new orders"
          icon={<ShoppingBag className="h-4 w-4 text-[#557A67]" />}
          loading={loading}
          onViewAll={onOpenOrders}
          records={latestNewOrders}
          title="New frame orders"
          type="order"
          onConfirm={onConfirmOrder}
        />
      </div>
    </div>
  );
}

function MetricCard({
  accent,
  icon,
  label,
  loading,
  note,
  onClick,
  value,
}: {
  accent: string;
  icon: React.ReactNode;
  label: string;
  loading: boolean;
  note: string;
  onClick?: () => void;
  value: string | number;
}) {
  return (
    <button
      className="group w-full rounded-2xl border border-[#E9E4DC] bg-white p-5 text-left shadow-[0_6px_24px_-18px_rgba(20,20,19,0.25)] transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-[#C8A96E] hover:shadow-[0_16px_30px_-20px_rgba(128,100,58,0.38)]"
      onClick={onClick}
      type="button"
    >
      <div className="flex items-start justify-between gap-3">
        <span className="text-[11px] font-semibold uppercase tracking-[0.13em] text-[#77736B]">{label}</span>
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${accent}`}>{icon}</span>
      </div>
      <p className="mt-5 font-serif text-[32px] font-semibold leading-none tracking-tight text-[#18181B]">
        {loading ? <span className="inline-block h-8 w-20 animate-pulse rounded-lg bg-[#F1EEE8]" /> : value}
      </p>
      <p className="mt-2 text-[11px] text-[#8A867E]">{note}</p>
    </button>
  );
}

function ActionQueue({
  emptyDescription,
  emptyTitle,
  icon,
  loading,
  onConfirm,
  onViewAll,
  records,
  title,
  type,
}: {
  emptyDescription: string;
  emptyTitle: string;
  icon: React.ReactNode;
  loading: boolean;
  onConfirm: (record: AdminRecord) => void;
  onViewAll: () => void;
  records: AdminRecord[];
  title: string;
  type: 'visit' | 'order';
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-[#E9E4DC] bg-white shadow-[0_6px_24px_-18px_rgba(20,20,19,0.25)]">
      <div className="flex items-center justify-between border-b border-[#F0ECE5] px-5 py-4">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F7F4EE]">{icon}</span>
          <div>
            <h2 className="text-sm font-semibold text-[#272621]">{title}</h2>
            <p className="mt-0.5 text-[10px] text-[#969188]">Requires your attention</p>
          </div>
        </div>
        <button className="text-xs font-semibold text-[#80643A] hover:underline" onClick={onViewAll} type="button">
          View all <ArrowRight className="ml-1 inline h-3.5 w-3.5" />
        </button>
      </div>
      {loading ? (
        <div className="p-5"><LoadingRows rows={2} /></div>
      ) : records.length ? (
        <div className="divide-y divide-[#F1EEE8]">
          {records.slice(0, 3).map((record) => (
            <div key={`${record._collection}-${record.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 transition-all duration-200 ease-out hover:bg-[#FAF7F2]">
              <div className="min-w-[180px] flex-1">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-semibold text-[#292822]">
                    {text(record.customerName ?? record.fullName) || 'Customer'}
                  </p>
                  {type === 'visit'
                    ? <VisitStatusPill value={record.status} />
                    : <StatusPill value={record.status} />}
                </div>
                <p className="mt-1 truncate text-xs text-[#817D75]">
                  {type === 'visit'
                    ? `${visitDate(record)} · ${visitTime(record)} · ${visitFrames(record)}`
                    : `${orderLines(record).map((line) => text(line.name ?? line.productName ?? line.frameCode)).filter(Boolean).join(', ') || text(record.frameCode) || 'Order'} · ${formatInr(orderTotal(record))}`}
                </p>
              </div>
              <button
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#141413] px-3.5 text-[11px] font-semibold text-white transition hover:bg-[#2C2B27]"
                onClick={() => onConfirm(record)}
                type="button"
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Confirm
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="px-5 py-8">
          <EmptyState description={emptyDescription} title={emptyTitle} />
        </div>
      )}
    </section>
  );
}

function VisitsSection({
  busyRecordId,
  loading,
  onDelete,
  onSaveNote,
  onUpdateStatus,
  records,
}: {
  busyRecordId: string;
  loading: boolean;
  onDelete: (record: AdminRecord) => void;
  onSaveNote: (record: AdminRecord, note: string) => void;
  onUpdateStatus: (record: AdminRecord, status: string) => void;
  records: AdminRecord[];
}) {
  return (
    <section className="rounded-2xl border border-[#E9E4DC] bg-white shadow-[0_6px_24px_-18px_rgba(20,20,19,0.25)]">
      <SectionHeading
        description="Manage showroom visit requests, preferred appointment details, internal notes, and visit status."
        icon={<CalendarDays className="h-4 w-4" />}
        title="Showroom visits"
        count={loading ? 'Loading' : records.length}
      />
      {loading ? <div className="p-5"><LoadingRows /></div> : records.length ? (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[980px] text-left text-xs">
              <thead className="bg-[#FBFAF8] text-[10px] uppercase tracking-[0.12em] text-[#8D887E]">
                <tr className="transition-all duration-200 ease-out hover:bg-[#FAF7F2]">
                  <th className="px-5 py-3 font-semibold">Customer</th>
                  <th className="px-5 py-3 font-semibold">Visit details</th>
                  <th className="px-5 py-3 font-semibold">Shortlisted frames</th>
                  <th className="px-5 py-3 font-semibold">Internal note</th>
                  <th className="px-5 py-3 font-semibold">Status</th>
                  <th className="px-5 py-3 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0ECE5]">
                {records.map((record) => (
                  <VisitRow
                    key={`${record._collection}-${record.id}`}
                    busy={busyRecordId === record.id}
                    onDelete={() => onDelete(record)}
                    onSaveNote={(note) => onSaveNote(record, note)}
                    onUpdateStatus={(status) => onUpdateStatus(record, status)}
                    record={record}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <div className="divide-y divide-[#F0ECE5] md:hidden">
            {records.map((record) => (
              <VisitCard
                key={`${record._collection}-${record.id}`}
                busy={busyRecordId === record.id}
                onDelete={() => onDelete(record)}
                onSaveNote={(note) => onSaveNote(record, note)}
                onUpdateStatus={(status) => onUpdateStatus(record, status)}
                record={record}
              />
            ))}
          </div>
        </>
      ) : (
        <div className="p-5"><EmptyState description="New customer requests will be listed here with their preferred appointment and frame shortlist." title="No showroom visits found" /></div>
      )}
    </section>
  );
}

function SectionHeading({
  count,
  description,
  icon,
  title,
  action,
}: {
  count?: string | number;
  description: string;
  icon: React.ReactNode;
  title: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F0ECE5] px-5 py-4">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F5F1E9] text-[#826A45]">{icon}</span>
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-[#26251F]">{title}</h2>
            {count !== undefined ? <span className="rounded-full bg-[#F3F0EA] px-2 py-0.5 text-[10px] font-semibold text-[#77736B]">{count}</span> : null}
          </div>
          <p className="mt-0.5 text-[11px] text-[#918D84]">{description}</p>
        </div>
      </div>
      {action}
    </div>
  );
}

function CustomerContact({ record }: { record: AdminRecord }) {
  const name = text(record.customerName ?? record.fullName) || 'Customer';
  const phone = text(record.customerPhone ?? record.phone);
  const digits = phoneDigits(phone);
  return (
    <div className="min-w-[160px]">
      <p className="font-semibold text-[#272621]">{name}</p>
      {phone ? (
        <div className="mt-1 flex items-center gap-3 text-[11px]">
          <a className="inline-flex items-center gap-1 text-[#6D6961] hover:text-[#171714]" href={`tel:${phone}`}>
            <Phone className="h-3 w-3" /> {phone}
          </a>
          {digits ? (
            <a
              aria-label={`WhatsApp ${name}`}
              className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
              href={`https://wa.me/${digits}`}
              rel="noopener noreferrer"
              target="_blank"
              title="Message on WhatsApp"
            >
              <MessageCircle className="h-3.5 w-3.5" />
            </a>
          ) : null}
        </div>
      ) : <p className="mt-1 text-[11px] text-[#A09C94]">Phone not provided</p>}
      {text(record.customerEmail ?? record.email) ? (
        <a className="mt-1 block break-all text-[10px] text-[#77736B] hover:text-[#171714]" href={`mailto:${text(record.customerEmail ?? record.email)}`}>
          {text(record.customerEmail ?? record.email)}
        </a>
      ) : null}
    </div>
  );
}

function VisitRow({
  busy,
  onDelete,
  onSaveNote,
  onUpdateStatus,
  record,
}: {
  busy: boolean;
  onDelete: () => void;
  onSaveNote: (note: string) => void;
  onUpdateStatus: (status: string) => void;
  record: AdminRecord;
}) {
  const [note, setNote] = useState(text(record.internalNote));
  useEffect(() => setNote(text(record.internalNote)), [record.internalNote]);
  return (
    <tr className="align-top transition-all duration-200 ease-out hover:bg-[#FAF7F2]">
      <td className="px-5 py-4"><CustomerContact record={record} /></td>
      <td className="px-5 py-4">
        {record.appointmentType ? <p className="mb-1 text-[10px] font-semibold text-[#826A45]">{text(record.appointmentType)}</p> : null}
        <p className="font-medium text-[#34332E]">{visitDate(record)}</p>
        <p className="mt-1 text-[11px] text-[#8A867E]">{visitTime(record)}</p>
        <p className="mt-1 text-[10px] text-[#AAA59B]">Requested {formattedDate(record.createdAt)}</p>
        {record.notes || record.reason ? <p className="mt-2 max-w-[220px] text-[10px] leading-relaxed text-[#716D65]">{text(record.notes ?? record.reason)}</p> : null}
      </td>
      <td className="max-w-[240px] px-5 py-4 text-[#666259]">{visitFrames(record)}</td>
      <td className="px-5 py-4">
        <input
          aria-label={`Internal note for ${text(record.customerName) || 'customer'}`}
          className="h-9 w-44 rounded-lg border border-[#E8E3DB] px-2.5 text-[11px] outline-none focus:border-[#AC8A5A]"
          disabled={busy}
          onBlur={() => {
            if (note.trim() !== text(record.internalNote).trim()) onSaveNote(note.trim());
          }}
          onChange={(event) => setNote(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
          placeholder="Add private note..."
          value={note}
        />
      </td>
      <td className="px-5 py-4">
        <VisitStatusSelect onChange={onUpdateStatus} status={record.status} />
        {record.cancelReason ? <p className="mt-2 max-w-[170px] text-[10px] text-rose-800">Customer cancellation: {text(record.cancelReason)}</p> : null}
      </td>
      <td className="px-5 py-4">
        <ActionIconButton label="Delete visit request" onClick={onDelete}>
          <Trash2 className="h-4 w-4 text-rose-700" />
        </ActionIconButton>
      </td>
    </tr>
  );
}

function VisitCard({
  busy,
  onDelete,
  onSaveNote,
  onUpdateStatus,
  record,
}: {
  busy: boolean;
  onDelete: () => void;
  onSaveNote: (note: string) => void;
  onUpdateStatus: (status: string) => void;
  record: AdminRecord;
}) {
  const [note, setNote] = useState(text(record.internalNote));
  useEffect(() => setNote(text(record.internalNote)), [record.internalNote]);
  return (
    <article className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <CustomerContact record={record} />
        <div className="flex items-center gap-2">
          <VisitStatusPill value={record.status} />
          <ActionIconButton label="Delete visit request" onClick={onDelete}>
            <Trash2 className="h-4 w-4 text-rose-700" />
          </ActionIconButton>
        </div>
      </div>
      <div className="rounded-xl bg-[#FBFAF8] p-3 text-xs">
        {record.appointmentType ? <p className="mb-1 font-semibold text-[#826A45]">{text(record.appointmentType)}</p> : null}
        <p className="font-semibold text-[#302F2A]">{visitDate(record)} · {visitTime(record)}</p>
        <p className="mt-1 leading-5 text-[#716D65]">{visitFrames(record)}</p>
        {record.note || record.notes || record.reason ? <p className="mt-2 text-[#89847B]">{text(record.note ?? record.notes ?? record.reason)}</p> : null}
      </div>
      <input
        aria-label={`Internal note for ${text(record.customerName) || 'customer'}`}
        className="h-9 w-full rounded-lg border border-[#E8E3DB] px-2.5 text-xs outline-none focus:border-[#AC8A5A]"
        disabled={busy}
        onBlur={() => {
          if (note.trim() !== text(record.internalNote).trim()) onSaveNote(note.trim());
        }}
        onChange={(event) => setNote(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
        placeholder="Add private note..."
        value={note}
      />
      <VisitStatusSelect onChange={onUpdateStatus} status={record.status} />
      {record.cancelReason ? <p className="text-xs text-rose-800">Customer cancellation: {text(record.cancelReason)}</p> : null}
    </article>
  );
}

function VisitStatusSelect({ onChange, status }: { onChange: (status: string) => void; status: unknown }) {
  return (
    <label className="relative inline-flex">
      <select
        aria-label="Update visit status"
        className={`h-9 min-w-[130px] appearance-none rounded-full border-0 py-0 pl-3 pr-8 text-[11px] font-semibold outline-none ring-1 ring-inset ring-black/5 ${statusTone(status)}`}
        onChange={(event) => onChange(event.target.value)}
        value={visitStatusValue(status)}
      >
        {VISIT_STATUSES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2" />
    </label>
  );
}

function handoverLabel(record: AdminRecord): string {
  const method = normalizeStatus(record.fulfillmentType ?? record.handoverMethod ?? record.deliveryMethod ?? record.fulfilmentMethod);
  return method.includes('HOME_DELIVERY') ? 'Local Home Delivery (COD)' : 'Collect from Showroom';
}

function paymentMethodLabel(record: AdminRecord): string {
  const method = normalizeStatus(record.paymentMethod);
  return method === 'COD' || method.includes('CASH_ON_DELIVERY') || method.includes('PAY_AT_DOORSTEP')
    ? 'Cash on Delivery'
    : 'Pay at Showroom';
}

function paymentIsUnpaid(record: AdminRecord): boolean {
  return normalizeStatus(record.paymentStatus) !== 'PAID';
}

function orderWhatsAppUrl(record: AdminRecord): string {
  if (record.whatsappUpdatesOptIn !== true) return '';
  const normalizedPhone = normalizePhone(text(record.customerPhone ?? record.phone));
  if (!normalizedPhone) return '';
  const items = orderLines(record).map((line) => {
    const name = text(line.name ?? line.productName ?? line.frameCode) || 'Eyewear frame';
    const code = text(line.frameCode);
    const quantity = Number(line.quantity ?? record.quantity ?? 1);
    return `${name}${code ? ` (${code})` : ''} × ${Number.isInteger(quantity) && quantity > 0 ? quantity : 1}`;
  });
  const itemDetails = items.join(', ') || text(record.productName ?? record.frameCode) || 'Catalog item';
  const name = text(record.customerName ?? record.fullName) || 'Customer';
  const code = orderCode(record);
  const rawStatus = normalizeStatus(record.status);
  const fulfillment = handoverLabel(record);
  const status = rawStatus === 'ORDER_PLACED' || rawStatus === 'PENDING'
    ? 'Order placed'
    : rawStatus === 'CONFIRMED'
      ? 'Confirmed'
      : rawStatus === 'PROCESSING' || rawStatus === 'PREPARING'
        ? 'Being prepared'
        : rawStatus === 'PACKED'
          ? 'Packed and ready for handover'
          : rawStatus === 'OUT_FOR_DELIVERY'
            ? 'Out for delivery'
            : rawStatus === 'READY_FOR_PICKUP' || rawStatus === 'READY_FOR_HANDOVER'
              ? 'Ready for showroom pickup'
              : rawStatus === 'READY_OR_OUT'
                ? fulfillment === 'Local Home Delivery (COD)' ? 'Out for delivery' : 'Ready for showroom pickup'
                : rawStatus === 'DELIVERED' || rawStatus === 'COMPLETED'
                  ? 'Delivered'
                  : rawStatus === 'COLLECTED' || rawStatus === 'PICKED_UP'
                    ? 'Collected from the showroom'
                    : rawStatus === 'CANCELLED' || rawStatus === 'CANCELED'
                      ? 'Cancelled'
                      : 'Updated';
  const message = [
    `Hello ${name}, this is Eye Metro Optics.`,
    `Update for order #${code}: ${status}.`,
    `${record.orderType === 'CONTACT_LENS' ? 'Contact lenses' : 'Frame'}: ${itemDetails}.`,
    `Amount: ${formatInr(orderTotal(record))}.`,
    `Handover: ${fulfillment}.`,
    record.orderType === 'CONTACT_LENS'
      ? 'Contact the showroom if you need help with your order.'
      : 'Power or prescription lenses require a showroom visit or contact with our optical team.',
    rawStatus === 'CANCELLED' || rawStatus === 'CANCELED'
      ? `Cancellation reason: ${text(record.cancelReason) || 'Please contact our showroom for details.'}`
      : '',
  ].filter(Boolean).join('\n');
  return `https://wa.me/${normalizedPhone.replace(/\D/g, '')}?text=${encodeURIComponent(message)}`;
}

function OrdersSection({
  allRecords,
  busyRecordId,
  filter,
  loading,
  onCancel,
  onEdit,
  onFilterChange,
  onMarkPaid,
  onPrint,
  onResendWhatsApp,
  onUpdateStatus,
  records,
}: {
  allRecords: AdminRecord[];
  busyRecordId: string;
  filter: OrderFilter;
  loading: boolean;
  onCancel: (record: AdminRecord) => void;
  onEdit: (record: AdminRecord) => void;
  onFilterChange: (filter: OrderFilter) => void;
  onMarkPaid: (record: AdminRecord) => void;
  onPrint: (record: AdminRecord) => void;
  onResendWhatsApp: (record: AdminRecord) => void;
  onUpdateStatus: (record: AdminRecord, status: string) => void;
  records: AdminRecord[];
}) {
  const summaryCards = [
    {
      accent: 'bg-[#F1EBDD] text-[#80643A]',
      icon: <ShoppingBag className="h-4 w-4" />,
      label: 'All orders',
      note: 'Across every status',
      value: allRecords.length,
    },
    {
      accent: 'bg-amber-100 text-amber-800',
      icon: <Activity className="h-4 w-4" />,
      label: 'Needs confirmation',
      note: 'New or pending',
      value: allRecords.filter((record) => canonicalOrderStatus(record.status) === 'PENDING').length,
    },
    {
      accent: 'bg-sky-100 text-sky-800',
      icon: <PackageCheck className="h-4 w-4" />,
      label: 'Ready for handover',
      note: 'Pickup or delivery next',
      value: allRecords.filter((record) => canonicalOrderStatus(record.status) === 'READY_OR_OUT').length,
    },
    {
      accent: 'bg-rose-50 text-rose-700',
      icon: <CircleDollarSign className="h-4 w-4" />,
      label: 'Payment outstanding',
      note: 'Active orders not marked paid',
      value: allRecords.filter((record) => (
        !['CANCELLED', 'DELIVERED'].includes(canonicalOrderStatus(record.status))
        && paymentIsUnpaid(record)
      )).length,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
        {summaryCards.map((card) => (
          <article className="rounded-2xl border border-[#E9E4DC] bg-white p-4 shadow-[0_6px_24px_-18px_rgba(20,20,19,0.25)]" key={card.label}>
            <div className="flex items-start justify-between gap-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#77736B]">{card.label}</p>
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${card.accent}`}>{card.icon}</span>
            </div>
            <p className="mt-4 font-serif text-3xl font-semibold leading-none text-[#18181B]">
              {loading ? '—' : card.value}
            </p>
            <p className="mt-2 text-[11px] text-[#8A867E]">{card.note}</p>
          </article>
        ))}
      </div>

      <section className="rounded-2xl border border-[#E9E4DC] bg-white shadow-[0_6px_24px_-18px_rgba(20,20,19,0.25)]">
      <SectionHeading
        count={loading ? 'Loading' : records.length}
        description="Update order status, offline payment, pickup or delivery handover details, customer updates, and cancellations."
        icon={<ShoppingBag className="h-4 w-4" />}
        title="Orders"
      />
      <div aria-label="Filter orders by status" className="flex flex-wrap gap-2 border-b border-[#F0ECE5] px-4 py-3" role="group">
        {ORDER_FILTERS.map((option) => (
          <button
            aria-pressed={filter === option.value}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${filter === option.value ? 'bg-[#141413] text-white' : 'bg-[#F4F1EB] text-[#5D5951] hover:bg-[#ECE7DD]'}`}
            key={option.value}
            onClick={() => onFilterChange(option.value)}
            type="button"
          >
            {option.label}
          </button>
        ))}
      </div>
      {loading ? <div className="p-5"><LoadingRows /></div> : records.length ? (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[1260px] text-left text-xs">
              <thead className="bg-[#FBFAF8] text-[10px] uppercase tracking-[0.12em] text-[#8D887E]">
                <tr>
                  <th className="px-5 py-3 font-semibold">Order</th>
                  <th className="px-5 py-3 font-semibold">Customer</th>
                  <th className="px-5 py-3 font-semibold">Frames</th>
                  <th className="px-5 py-3 font-semibold">Total</th>
                  <th className="px-5 py-3 font-semibold">Fulfillment / Address</th>
                  <th className="px-5 py-3 font-semibold">Status</th>
                  <th className="px-5 py-3 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0ECE5]">
                {records.map((record) => (
                  <OrderRow
                    busy={busyRecordId === record.id}
                    key={`${record._collection}-${record.id}`}
                    onCancel={() => onCancel(record)}
                    onEdit={() => onEdit(record)}
                    onMarkPaid={() => onMarkPaid(record)}
                    onPrint={() => onPrint(record)}
                    onResendWhatsApp={() => onResendWhatsApp(record)}
                    onUpdateStatus={(status) => onUpdateStatus(record, status)}
                    record={record}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <div className="divide-y divide-[#F0ECE5] md:hidden">
            {records.map((record) => (
              <OrderCard
                busy={busyRecordId === record.id}
                key={`${record._collection}-${record.id}`}
                onCancel={() => onCancel(record)}
                onEdit={() => onEdit(record)}
                onMarkPaid={() => onMarkPaid(record)}
                onPrint={() => onPrint(record)}
                onResendWhatsApp={() => onResendWhatsApp(record)}
                onUpdateStatus={(status) => onUpdateStatus(record, status)}
                record={record}
              />
            ))}
          </div>
        </>
      ) : (
        <div className="p-5"><EmptyState description="Submitted frame-only orders will appear here with pricing, delivery choice, and current status." title="No frame orders found" /></div>
      )}
      </section>
    </div>
  );
}

function getOrderEditStatus(record: AdminRecord): string {
  const status = normalizeStatus(record.status);
  const homeDelivery = normalizeStatus(
    record.fulfillmentType ?? record.handoverMethod ?? record.deliveryMethod ?? record.fulfilmentMethod,
  ).includes('HOME_DELIVERY');
  if (['PENDING', 'RECEIVED', 'NEW'].includes(status)) return 'ORDER_PLACED';
  if (['READY_OR_OUT', 'READY_FOR_HANDOVER'].includes(status)) return homeDelivery ? 'OUT_FOR_DELIVERY' : 'READY_FOR_PICKUP';
  if (['DELIVERED', 'COMPLETED'].includes(status)) return homeDelivery ? 'DELIVERED' : 'COLLECTED';
  return status || 'ORDER_PLACED';
}

function OrderUpdateModal({
  busy,
  error,
  onClose,
  onSave,
  order,
}: {
  busy: boolean;
  error: string;
  onClose: () => void;
  onSave: (values: { status: string; expectedFulfillment: string; statusNote: string }) => void;
  order: AdminRecord;
}) {
  const homeDelivery = normalizeStatus(
    order.fulfillmentType ?? order.handoverMethod ?? order.deliveryMethod ?? order.fulfilmentMethod,
  ).includes('HOME_DELIVERY');
  const [status, setStatus] = useState(() => getOrderEditStatus(order));
  const [expectedFulfillment, setExpectedFulfillment] = useState(text(order.expectedFulfillment));
  const [statusNote, setStatusNote] = useState(text(order.statusNote));
  const lines = orderLines(order);
  useEffect(() => {
    setStatus(getOrderEditStatus(order));
    setExpectedFulfillment(text(order.expectedFulfillment));
    setStatusNote(text(order.statusNote));
  }, [order.id, order.expectedFulfillment, order.statusNote, order.status]);
  const statuses = [
    { value: 'ORDER_PLACED', label: 'Order Placed' },
    { value: 'CONFIRMED', label: 'Confirmed' },
    ...(homeDelivery
      ? [
          { value: 'OUT_FOR_DELIVERY', label: 'Out for Delivery' },
          { value: 'DELIVERED', label: 'Delivered' },
        ]
      : [
          { value: 'READY_FOR_PICKUP', label: 'Ready for Pickup' },
          { value: 'COLLECTED', label: 'Collected' },
        ]),
  ];
  return (
    <Modal isOpen maxWidthClass="max-w-lg" onClose={() => { if (!busy) onClose(); }} title="Update customer order">
      <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        onSave({ status, expectedFulfillment: expectedFulfillment.trim(), statusNote: statusNote.trim() });
      }}>
        <p className="text-sm text-[#625E56]">
          {orderCode(order)} · {text(order.customerName) || 'Customer'} · {handoverLabel(order)}
        </p>
        <section className="space-y-3 rounded-xl border border-[#E8E3DB] bg-[#FBFAF8] p-3 text-xs">
          <h3 className="font-semibold text-[#302D27]">Complete order details</h3>
          <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
            <p><span className="text-[#77736B]">Customer: </span>{text(order.customerName ?? order.fullName) || 'Not provided'}</p>
            <p><span className="text-[#77736B]">Phone: </span>{text(order.customerPhone ?? order.phone) || 'Not provided'}</p>
            <p className="break-all sm:col-span-2"><span className="text-[#77736B]">Email: </span>{text(order.customerEmail ?? order.email) || 'Not provided'}</p>
            <p><span className="text-[#77736B]">Fulfillment: </span>{handoverLabel(order)}</p>
            <p><span className="text-[#77736B]">Payment: </span>{paymentMethodLabel(order)}</p>
          </div>
          {homeDelivery ? (
            <div className="rounded-lg bg-white p-2.5">
              <p className="font-medium text-[#77736B]">Delivery address</p>
              <p className="mt-1 break-words text-[#302D27]">{text(order.deliveryAddress) || 'Not provided'}</p>
              <p className="mt-1 text-[#5D5951]">Landmark: {text(order.landmark) || 'Not provided'}</p>
            </div>
          ) : null}
          <div className="space-y-2 border-t border-[#E8E3DB] pt-2">
            {lines.map((line, index) => {
              const quantity = Number(line.quantity ?? order.quantity ?? 1);
              const lineTotal = Number(line.totalInr);
              const unitPrice = Number(
                line.unitPriceInr
                  ?? order.frameOnlyPriceInr
                  ?? (Number.isFinite(lineTotal) && quantity > 0 ? lineTotal / quantity : 0),
              );
              return (
                <div className="flex flex-wrap items-start justify-between gap-2" key={`${text(line.frameCode ?? line.name)}-${index}`}>
                  <div>
                    <p className="font-medium text-[#302D27]">{text(line.name ?? line.productName ?? order.productName) || 'Frame'}</p>
                    <p className="mt-0.5 text-[#77736B]">Code: {text(line.frameCode ?? order.frameCode) || '—'} · Qty: {quantity}</p>
                    <p className="mt-0.5 text-[#77736B]">Unit price: {formatInr(Number.isFinite(unitPrice) ? unitPrice : 0)}</p>
                  </div>
                  <p className="font-medium text-[#302D27]">{formatInr(Number.isFinite(lineTotal) && lineTotal > 0 ? lineTotal : unitPrice * quantity)}</p>
                </div>
              );
            })}
            <div className="flex justify-between border-t border-[#E8E3DB] pt-2 font-semibold text-[#302D27]">
              <span>Total amount</span>
              <span>{formatInr(orderTotal(order))}</span>
            </div>
          </div>
        </section>
        <label className="block space-y-1.5 text-xs font-medium text-[#504D46]">
          Order status
          <select
            className="h-11 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm"
            onChange={(event) => setStatus(event.target.value)}
            value={statuses.some((item) => item.value === status) ? status : statuses[0].value}
          >
            {statuses.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        <label className="block space-y-1.5 text-xs font-medium text-[#504D46]">
          Expected {homeDelivery ? 'delivery' : 'pickup'} date or timeframe
          <input
            className="h-11 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm"
            maxLength={120}
            onChange={(event) => setExpectedFulfillment(event.target.value)}
            placeholder="e.g. 12 Dec or within 2–3 business days"
            value={expectedFulfillment}
          />
        </label>
        <label className="block space-y-1.5 text-xs font-medium text-[#504D46]">
          Customer-visible update note
          <textarea
            className="min-h-24 w-full rounded-xl border border-[#E4DED5] bg-white px-3 py-2.5 text-sm"
            maxLength={500}
            onChange={(event) => setStatusNote(event.target.value)}
            placeholder="Add an update for the customer"
            value={statusNote}
          />
        </label>
        {error ? <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800" role="alert">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <Button disabled={busy} onClick={onClose} type="button" variant="outline">Cancel</Button>
          <Button disabled={busy} type="submit">{busy ? 'Saving…' : 'Save update'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function OrderRow({
  busy,
  onCancel,
  onEdit,
  onMarkPaid,
  onPrint,
  onResendWhatsApp,
  onUpdateStatus,
  record,
}: {
  busy: boolean;
  onCancel: () => void;
  onEdit: () => void;
  onMarkPaid: () => void;
  onPrint: () => void;
  onResendWhatsApp: () => void;
  onUpdateStatus: (status: string) => void;
  record: AdminRecord;
}) {
  const lines = orderLines(record);
  const status = canonicalOrderStatus(record.status);
  return (
    <tr className="align-top transition-all duration-200 ease-out hover:bg-[#FAF7F2]">
      <td className="px-5 py-4">
        <p className="font-semibold text-[#2B2A25]">{orderCode(record)}</p>
        <p className="mt-1 text-[10px] text-[#969188]">{formattedDate(record.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}</p>
      </td>
      <td className="px-5 py-4"><CustomerContact record={record} /></td>
      <td className="max-w-[240px] px-5 py-4">
        {lines.map((line, index) => (
          <div key={`${text(line.frameCode ?? line.name)}-${index}`} className="mb-2 flex items-center gap-2 text-[#4E4B44]">
            {text(line.imageUrl ?? record.imageUrl) ? <img alt="" className="h-10 w-12 rounded-md object-cover" src={text(line.imageUrl ?? record.imageUrl)} /> : null}
            <p>
              {text(line.name ?? line.productName ?? line.frameCode) || 'Frame'}
              <span className="ml-1 text-[#8B867D]">× {text(line.quantity ?? record.quantity ?? 1)}</span>
            </p>
          </div>
        ))}
        <p className="mt-1 text-[10px] text-[#826A45]">{lensPlanLabel(record)}</p>
      </td>
      <td className="whitespace-nowrap px-5 py-4">
        <p className="font-semibold text-[#272621]">{formatInr(orderTotal(record))}</p>
        {record.lensesIncluded === true || record.lensPlan === 'FRAME_WITH_POWER_LENSES'
          ? <p className="mt-1 text-[10px] text-[#826A45]">Frame subtotal</p>
          : null}
        <p className="mt-1 text-[10px] text-[#68645C]">{paymentMethodLabel(record)}</p>
        <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${paymentIsUnpaid(record) ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'}`}>
          {paymentIsUnpaid(record) ? 'UNPAID' : 'PAID'}
        </span>
      </td>
      <td className="max-w-[230px] px-5 py-4 text-[#68645C]">
        <p>{handoverLabel(record)}</p>
        {normalizeStatus(record.fulfillmentType ?? record.handoverMethod ?? record.fulfilmentMethod).includes('HOME_DELIVERY') && text(record.deliveryAddress) ? (
          <p className="mt-1 text-[10px] leading-relaxed">{text(record.deliveryAddress)}{record.landmark ? ` · ${text(record.landmark)}` : ''}</p>
        ) : null}
      </td>
      <td className="px-5 py-4">
        <StatusPill value={record.status} />
        {record.expectedFulfillment ? <p className="mt-2 max-w-[190px] text-[10px] text-[#5D5951]">Expected: {text(record.expectedFulfillment)}</p> : null}
        {record.statusNote ? <p className="mt-1 max-w-[190px] text-[10px] leading-relaxed text-[#77736B]">{text(record.statusNote)}</p> : null}
        {status === 'CANCELLED' ? (
          <p className="mt-2 max-w-[190px] text-[10px] leading-relaxed text-rose-800">
            {text(record.cancelledBy).toUpperCase() === 'ADMIN' ? 'Cancelled by Admin' : text(record.cancelledBy).toUpperCase() === 'CUSTOMER' ? 'Cancelled by customer' : 'Cancelled'}
            {record.cancelReason ? `: ${text(record.cancelReason)}` : ''}
          </p>
        ) : null}
      </td>
      <td className="px-5 py-4"><OrderActions busy={busy} onCancel={onCancel} onEdit={onEdit} onMarkPaid={onMarkPaid} onPrint={onPrint} onResendWhatsApp={onResendWhatsApp} onUpdateStatus={onUpdateStatus} record={record} /></td>
    </tr>
  );
}

function OrderCard({
  busy,
  onCancel,
  onEdit,
  onMarkPaid,
  onPrint,
  onResendWhatsApp,
  onUpdateStatus,
  record,
}: {
  busy: boolean;
  onCancel: () => void;
  onEdit: () => void;
  onMarkPaid: () => void;
  onPrint: () => void;
  onResendWhatsApp: () => void;
  onUpdateStatus: (status: string) => void;
  record: AdminRecord;
}) {
  const lines = orderLines(record);
  const status = canonicalOrderStatus(record.status);
  return (
    <article className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-[#2B2A25]">{orderCode(record)}</p>
          <p className="mt-1 text-[10px] text-[#969188]">{formattedDate(record.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}</p>
        </div>
        <StatusPill value={record.status} />
      </div>
      <CustomerContact record={record} />
      <div className="rounded-xl bg-[#FBFAF8] p-3 text-xs">
        {lines.map((line, index) => (
          <div key={`${text(line.frameCode ?? line.name)}-${index}`} className="flex items-center gap-2 py-1 text-[#4E4B44]">
            {text(line.imageUrl ?? record.imageUrl) ? <img alt="" className="h-10 w-12 rounded-md object-cover" src={text(line.imageUrl ?? record.imageUrl)} /> : null}
            <p>{text(line.name ?? line.productName ?? line.frameCode) || 'Frame'} × {text(line.quantity ?? record.quantity ?? 1)}</p>
          </div>
        ))}
        <div className="mt-2 flex justify-between border-t border-[#EAE5DC] pt-2">
          <span>{handoverLabel(record)}</span>
          <strong>{formatInr(orderTotal(record))}</strong>
        </div>
        <p className="text-[10px] text-[#826A45]">{lensPlanLabel(record)}</p>
        {record.lensesIncluded === true || record.lensPlan === 'FRAME_WITH_POWER_LENSES'
          ? <p className="text-[10px] text-[#826A45]">Displayed amount is frame subtotal; lens quote pending.</p>
          : null}
        {record.expectedFulfillment ? <p className="rounded-lg bg-[#F5F1E9] p-2 text-xs">Expected: {text(record.expectedFulfillment)}</p> : null}
        {record.statusNote ? <p className="rounded-lg bg-[#FBFAF8] p-2 text-xs text-[#5D5951]">Customer note: {text(record.statusNote)}</p> : null}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-[#EFECE6] px-2.5 py-1 text-[10px] font-semibold text-[#504D46]">{paymentMethodLabel(record)}</span>
          <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${paymentIsUnpaid(record) ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'}`}>
            {paymentIsUnpaid(record) ? 'UNPAID' : 'PAID'}
          </span>
        </div>
        {text(record.deliveryAddress) ? <p className="mt-2 text-[#68645C]">Address: {text(record.deliveryAddress)}{record.landmark ? ` · ${text(record.landmark)}` : ''}</p> : null}
      </div>
      {status === 'CANCELLED' && record.cancelReason ? (
        <p className="rounded-lg bg-rose-50 p-2 text-xs text-rose-800">Reason: {text(record.cancelReason)}</p>
      ) : null}
      <OrderActions busy={busy} onCancel={onCancel} onEdit={onEdit} onMarkPaid={onMarkPaid} onPrint={onPrint} onResendWhatsApp={onResendWhatsApp} onUpdateStatus={onUpdateStatus} record={record} />
    </article>
  );
}

function OrderActions({
  busy,
  onCancel,
  onEdit,
  onMarkPaid,
  onPrint,
  onResendWhatsApp,
  onUpdateStatus,
  record,
}: {
  busy: boolean;
  onCancel: () => void;
  onEdit: () => void;
  onMarkPaid: () => void;
  onPrint: () => void;
  onResendWhatsApp: () => void;
  onUpdateStatus: (status: string) => void;
  record: AdminRecord;
}) {
  const status = canonicalOrderStatus(record.status);
  const fulfillment = normalizeStatus(record.fulfillmentType ?? record.handoverMethod ?? record.fulfilmentMethod);
  const nextStatus = status === 'PENDING'
    ? 'CONFIRMED'
    : status === 'CONFIRMED'
    ? fulfillment.includes('HOME_DELIVERY') ? 'OUT_FOR_DELIVERY' : 'READY_FOR_PICKUP'
      : status === 'READY_OR_OUT'
      ? fulfillment.includes('HOME_DELIVERY') ? 'DELIVERED' : 'COLLECTED'
        : '';
  const nextLabel = status === 'PENDING'
    ? 'Confirm Order'
    : status === 'CONFIRMED'
      ? fulfillment.includes('HOME_DELIVERY') ? 'Mark Out for Delivery' : 'Ready for Pickup'
      : status === 'READY_OR_OUT'
        ? fulfillment.includes('HOME_DELIVERY') ? 'Mark Delivered' : 'Mark Picked Up'
        : '';
  const whatsappUrl = orderWhatsAppUrl(record);
  const notification = status === 'PENDING' ? record.whatsappOrderNotification : record.whatsappStatusNotification;
  const notificationData: Record<string, unknown> = typeof notification === 'object' && notification !== null && !Array.isArray(notification)
    ? notification as Record<string, unknown>
    : {};
  const notificationStatus = text(notificationData.status).toUpperCase();
  const notificationAt = notificationData.timestamp ?? notificationData.sentAt ?? notificationData.failedAt ?? notificationData.updatedAt;
  const canCancel = ['PENDING', 'CONFIRMED', 'READY_OR_OUT'].includes(status);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {notificationStatus ? (
        <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
          notificationStatus === 'SENT'
            ? 'bg-emerald-50 text-emerald-800'
            : notificationStatus === 'FAILED'
              ? 'bg-rose-50 text-rose-700'
              : 'bg-amber-50 text-amber-800'
        }`}>
          WhatsApp {notificationStatus.toLowerCase()}
          {notificationAt ? ` · ${formattedDate(notificationAt, { dateStyle: 'medium', timeStyle: 'short' })}` : ''}
        </span>
      ) : null}
      {nextStatus ? (
        <button
          className="rounded-full bg-[#141413] px-3 py-2 text-[10px] font-semibold text-white hover:bg-[#34332F] disabled:opacity-50"
          disabled={busy}
          onClick={() => onUpdateStatus(nextStatus)}
          type="button"
        >
          {nextLabel}
        </button>
      ) : null}
      <button
        className="rounded-full border border-[#E8E3DB] px-3 py-2 text-[10px] font-semibold text-[#4A4944] hover:bg-[#F6F3EE] disabled:opacity-50"
        disabled={busy}
        onClick={onEdit}
        type="button"
      >
        Update Details
      </button>
      {canCancel ? (
        <button
          className="rounded-full border border-rose-200 px-3 py-2 text-[10px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
          disabled={busy}
          onClick={onCancel}
          type="button"
        >
          Cancel Order
        </button>
      ) : null}
      {paymentIsUnpaid(record) && status !== 'CANCELLED' ? (
        <button
          className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-2 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
          disabled={busy}
          onClick={onMarkPaid}
          type="button"
        >
          Mark Cash Collected (Paid)
        </button>
      ) : null}
      {whatsappUrl && notificationStatus !== 'SENT' && notificationStatus !== 'SENDING' ? (
        <button
          className="rounded-full border border-emerald-200 bg-white px-3 py-2 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
          disabled={busy}
          onClick={onResendWhatsApp}
          type="button"
        >
          Resend WhatsApp Update
        </button>
      ) : null}
      {whatsappUrl && notificationStatus !== 'SENT' && notificationStatus !== 'SENDING' ? (
        <a
          className="rounded-full bg-emerald-50 px-3 py-2 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-100"
          href={whatsappUrl}
          rel="noreferrer"
          target="_blank"
        >
          Open WhatsApp Fallback
        </a>
      ) : null}
      <ActionIconButton label="Print order slip" onClick={onPrint}><Printer className="h-4 w-4" /></ActionIconButton>
    </div>
  );
}

function FramesSection({
  loading,
  onAdd,
  onBulkAdd,
  onDelete,
  onDuplicate,
  onEdit,
  onToggle,
  records,
}: {
  loading: boolean;
  onAdd: () => void;
  onBulkAdd: () => void;
  onDelete: (record: AdminRecord) => void;
  onDuplicate: (record: AdminRecord) => void;
  onEdit: (record: AdminRecord) => void;
  onToggle: (record: AdminRecord, field: string, value: boolean | string) => void;
  records: AdminRecord[];
}) {
  return (
    <section className="rounded-2xl border border-[#E9E4DC] bg-white shadow-[0_6px_24px_-18px_rgba(20,20,19,0.25)]">
      <SectionHeading
        action={(
          <div className="flex flex-wrap gap-2">
            <Button onClick={onAdd} size="sm"><Plus className="h-3.5 w-3.5" /> Add Frame</Button>
            <Button onClick={onBulkAdd} size="sm" variant="outline">Add Multiple Frames</Button>
          </div>
        )}
        count={loading ? 'Loading' : records.length}
        description="Manage Men, Women, and Kids tags, frame categories, pricing, and availability."
        icon={<Glasses className="h-4 w-4" />}
        title="Eyewear catalog"
      />
      {loading ? <div className="p-5"><LoadingRows /></div> : records.length ? (
        <div className="grid gap-4 p-4 sm:grid-cols-2 xl:grid-cols-3">
          {records.map((record) => {
            const imageUrl = frameImage(record);
            const stock = normalizeStatus(record.stockStatus) !== 'UNAVAILABLE';
            return (
              <article key={`${record._collection}-${record.id}`} className="overflow-hidden rounded-2xl border border-[#EAE5DC] bg-white">
                <div className="relative h-44 bg-[#F5F2ED]">
                  {imageUrl ? <img alt={text(record.name ?? record.title)} className="h-full w-full object-cover" loading="lazy" src={imageUrl} /> : (
                    <div className="flex h-full items-center justify-center text-[#A49E92]"><ImagePlus className="h-8 w-8" /></div>
                  )}
                  <span className={`absolute left-3 top-3 rounded-full px-2.5 py-1 text-[10px] font-semibold ${stock ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>
                    {stock ? 'In Stock' : 'Out of Stock'}
                  </span>
                  <button
                    aria-label={`${record.published === false ? 'Publish' : 'Unpublish'} ${text(record.name ?? record.title)}`}
                    className={`absolute right-3 top-3 rounded-full px-2.5 py-1 text-[10px] font-semibold ${record.published === false ? 'bg-white/90 text-[#77736B]' : 'bg-[#141413]/85 text-white'}`}
                    onClick={() => onToggle(record, 'published', record.published === false)}
                    type="button"
                  >
                    {record.published === false ? 'Draft' : 'Live'}
                  </button>
                </div>
                <div className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#99794B]">{text(record.frameCode) || 'Frame'}</p>
                      <h3 className="mt-1 truncate font-serif text-xl font-semibold text-[#25241F]">{text(record.name ?? record.title)}</h3>
                      <p className="mt-1 text-[11px] text-[#88847C]">{text(record.categoryName ?? record.category) || 'Eyewear'} · {text(record.frameShape ?? record.shape) || 'Shape not set'}</p>
                    </div>
                    <p className="shrink-0 text-sm font-semibold text-[#25241F]">{formatInr(Number(record.frameOnlyPriceInr ?? record.priceInr ?? 0))}</p>
                  </div>
                  <div className="flex flex-wrap gap-2 border-t border-[#F0ECE5] pt-3">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-[10px] font-medium text-[#68645C]">
                        <input
                          checked={stock}
                          className="accent-[#8A6B3F]"
                          onChange={(event) => onToggle(record, 'stockStatus', event.target.checked ? 'AVAILABLE' : 'UNAVAILABLE')}
                          type="checkbox"
                        />
                        In stock
                      </label>
                    <label className="inline-flex cursor-pointer items-center gap-2 text-[10px] font-medium text-[#68645C]">
                      <input
                        checked={record.isFeatured === true}
                        className="accent-[#8A6B3F]"
                        onChange={(event) => onToggle(record, 'isFeatured', event.target.checked)}
                        type="checkbox"
                      />
                      Featured
                    </label>
                    <span className="ml-auto text-[10px] text-[#A09C94]">{text(record._collection)}</span>
                  </div>
                  <div className="flex gap-2">
                    <button className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full border border-[#E5DFD5] text-xs font-semibold text-[#4A4842] hover:bg-[#F8F6F2]" onClick={() => onEdit(record)} type="button">
                      <Pencil className="h-3.5 w-3.5" /> Edit frame
                    </button>
                     <button className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-[#E5DFD5] px-3 text-xs font-semibold text-[#80643A] transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-[#CDB184] hover:bg-[#FAF7F2]" onClick={() => onDuplicate(record)} type="button">
                       Duplicate
                     </button>
                    <ActionIconButton label={`Delete ${text(record.name ?? record.title)}`} onClick={() => onDelete(record)}>
                      <Trash2 className="h-4 w-4 text-rose-700" />
                    </ActionIconButton>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="p-5"><EmptyState description="Create your first frame listing to publish it across the Eye Metro Optics catalog." title="No frames in the catalog" /></div>
      )}
    </section>
  );
}

function CustomersSection({
  busyRecordId,
  customers,
  currentAdminUid,
  loading,
  onProcessResetRequest,
  onResetPassword,
  onSendEmailReset,
  onToggleStatus,
  orders,
  resetRequests,
  resetRequestsLoading,
  visits,
}: {
  busyRecordId: string;
  customers: AdminRecord[];
  currentAdminUid: string;
  loading: boolean;
  onProcessResetRequest: (request: AdminRecord) => void;
  onResetPassword: (customer: AdminRecord) => void;
  onSendEmailReset: (customer: AdminRecord) => void;
  onToggleStatus: (customer: AdminRecord, active: boolean) => void;
  orders: AdminRecord[];
  resetRequests: AdminRecord[];
  resetRequestsLoading: boolean;
  visits: AdminRecord[];
}) {
  const orderCounts = useMemo(() => countByCustomer(orders), [orders]);
  const visitCounts = useMemo(() => countByCustomer(visits), [visits]);
  return (
    <section className="rounded-2xl border border-[#E9E4DC] bg-white shadow-[0_6px_24px_-18px_rgba(20,20,19,0.25)]">
      <SectionHeading
        count={loading ? 'Loading' : customers.length}
        description="Registered customer accounts, contact details, orders, and showroom visits."
        icon={<Users className="h-4 w-4" />}
        title="Customers directory"
      />
      {resetRequestsLoading ? (
        <div className="border-b border-[#F0ECE5] p-5"><LoadingRows /></div>
      ) : resetRequests.length ? (
        <div className="border-b border-[#F0ECE5] bg-amber-50/60 p-4">
          <div className="mb-3">
            <p className="text-xs font-semibold text-[#403625]">Pending password assistance</p>
            <p className="mt-1 text-[11px] text-[#777064]">Verify the caller using your normal customer-verification process before generating or sharing a temporary password.</p>
          </div>
          <div className="space-y-2">
            {resetRequests.map((request) => (
              <div key={request.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white px-3 py-3">
                <div>
                  <p className="text-xs font-semibold text-[#2B2A25]">{text(request.fullName) || 'Customer request'}</p>
                  <p className="mt-1 text-[11px] text-[#777064]">{text(request.phone) || 'Phone not provided'} · {formattedDate(request.createdAt)}</p>
                </div>
                <Button
                  disabled={busyRecordId === `reset:${request.id}`}
                  onClick={() => onProcessResetRequest(request)}
                  size="sm"
                  variant="secondary"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {busyRecordId === `reset:${request.id}` ? 'Processing…' : 'Verify & reset'}
                </Button>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {loading ? <div className="p-5"><LoadingRows /></div> : customers.length ? (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[920px] text-left text-xs">
              <thead className="bg-[#FBFAF8] text-[10px] uppercase tracking-[0.12em] text-[#8D887E]">
                <tr>
                  <th className="px-5 py-3 font-semibold">Customer</th>
                  <th className="px-5 py-3 font-semibold">Phone</th>
                  <th className="px-5 py-3 font-semibold">Email</th>
                  <th className="px-5 py-3 font-semibold">Joined</th>
                  <th className="px-5 py-3 font-semibold">Orders / Visits</th>
                  <th className="px-5 py-3 font-semibold">Account status</th>
                  <th className="px-5 py-3 font-semibold">Password assistance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0ECE5]">
                {customers.map((customer) => (
                  <CustomerRow
                    key={customer.id}
                    busy={busyRecordId === customer.id}
                    customer={customer}
                    isProtected={customer.id === currentAdminUid || normalizeStatus(customer.role) === 'ADMIN'}
                    onResetPassword={() => onResetPassword(customer)}
                    onSendEmailReset={() => onSendEmailReset(customer)}
                    onToggleStatus={(active) => onToggleStatus(customer, active)}
                    resetBusy={busyRecordId === customer.id}
                    orderCount={orderCounts.get(customer.id) ?? 0}
                    visitCount={visitCounts.get(customer.id) ?? 0}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <div className="divide-y divide-[#F0ECE5] md:hidden">
            {customers.map((customer) => (
              <CustomerCard
                key={customer.id}
                busy={busyRecordId === customer.id}
                customer={customer}
                isProtected={customer.id === currentAdminUid || normalizeStatus(customer.role) === 'ADMIN'}
                onResetPassword={() => onResetPassword(customer)}
                onSendEmailReset={() => onSendEmailReset(customer)}
                onToggleStatus={(active) => onToggleStatus(customer, active)}
                resetBusy={busyRecordId === customer.id}
                orderCount={orderCounts.get(customer.id) ?? 0}
                visitCount={visitCounts.get(customer.id) ?? 0}
              />
            ))}
          </div>
        </>
      ) : (
        <div className="p-5"><EmptyState description="Registered customer profiles will appear here." title="No customers found" /></div>
      )}
    </section>
  );
}

function countByCustomer(records: AdminRecord[]): Map<string, number> {
  const counts = new Map<string, number>();
  records.forEach((record) => {
    const id = text(record.customerId ?? record.userId);
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  });
  return counts;
}

function CustomerRow({
  busy,
  customer,
  isProtected,
  onResetPassword,
  onSendEmailReset,
  onToggleStatus,
  orderCount,
  resetBusy,
  visitCount,
}: {
  busy: boolean;
  customer: AdminRecord;
  isProtected: boolean;
  onResetPassword: () => void;
  onSendEmailReset: () => void;
  onToggleStatus: (active: boolean) => void;
  orderCount: number;
  resetBusy: boolean;
  visitCount: number;
}) {
  const active = !text(customer.status).trim()
    || ['active', 'enabled'].includes(text(customer.status).trim().toLowerCase());
  const hasRealEmailIdentity = Boolean(
    text(customer.email)
    && text(customer.email).toLowerCase() === text(customer.authEmail).toLowerCase()
    && !text(customer.authEmail).toLowerCase().endsWith('@eyemetrooptics.in'),
  );
  return (
    <tr className="transition-all duration-200 ease-out hover:bg-[#FAF7F2]">
      <td className="px-5 py-4">
        <p className="font-semibold text-[#2B2A25]">{text(customer.fullName ?? customer.name) || 'Unnamed customer'}</p>
        <p className="mt-1 text-[10px] text-[#969188]">{customer.id}</p>
      </td>
      <td className="px-5 py-4 text-[#5D5951]">{text(customer.phone) || '—'}</td>
      <td className="max-w-[220px] break-all px-5 py-4 text-[#5D5951]">{text(customer.email) || '—'}</td>
      <td className="px-5 py-4 text-[#6D6961]">{formattedDate(customer.createdAt)}</td>
      <td className="px-5 py-4 text-[#5D5951]">{orderCount} orders <span className="mx-1 text-[#C3BDB2]">·</span> {visitCount} visits</td>
      <td className="px-5 py-4">
        <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${active ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>
          {active ? 'Active' : 'Disabled'}
        </span>
        <button
          className="ml-3 text-[10px] font-semibold text-[#80643A] hover:underline disabled:text-[#AAA59B] disabled:no-underline"
          disabled={busy || isProtected}
          onClick={() => onToggleStatus(!active)}
          type="button"
        >
          {isProtected ? 'Protected' : active ? 'Disable access' : 'Enable access'}
        </button>
      </td>
      <td className="px-5 py-4">
        <div className="flex items-center gap-2">
          <button
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E8E3DB] px-2.5 py-1.5 text-[10px] font-semibold text-[#4A4944] hover:bg-[#F6F3EE] disabled:opacity-50"
            disabled={resetBusy || isProtected}
            onClick={onResetPassword}
            type="button"
          >
            <KeyRound className="h-3 w-3" /> Reset / WhatsApp
          </button>
          {hasRealEmailIdentity ? (
            <button
              className="rounded-lg border border-[#E8E3DB] px-2.5 py-1.5 text-[10px] font-semibold text-[#4A4944] hover:bg-[#F6F3EE] disabled:opacity-50"
              disabled={resetBusy || isProtected}
              onClick={onSendEmailReset}
              type="button"
            >
              Send email link
            </button>
          ) : null}
        </div>
      </td>
    </tr>
  );
}

function CustomerCard({
  busy,
  customer,
  isProtected,
  onResetPassword,
  onSendEmailReset,
  onToggleStatus,
  orderCount,
  resetBusy,
  visitCount,
}: {
  busy: boolean;
  customer: AdminRecord;
  isProtected: boolean;
  onResetPassword: () => void;
  onSendEmailReset: () => void;
  onToggleStatus: (active: boolean) => void;
  orderCount: number;
  resetBusy: boolean;
  visitCount: number;
}) {
  const active = !text(customer.status).trim()
    || ['active', 'enabled'].includes(text(customer.status).trim().toLowerCase());
  const hasRealEmailIdentity = Boolean(
    text(customer.email)
    && text(customer.email).toLowerCase() === text(customer.authEmail).toLowerCase()
    && !text(customer.authEmail).toLowerCase().endsWith('@eyemetrooptics.in'),
  );
  return (
    <article className="space-y-2 p-4 transition-all duration-200 ease-out hover:bg-[#FAF7F2]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-[#2B2A25]">{text(customer.fullName ?? customer.name) || 'Unnamed customer'}</p>
          <p className="mt-1 text-xs text-[#706C64]">{text(customer.phone) || 'Phone not provided'}</p>
          <p className="mt-1 break-all text-[11px] text-[#706C64]">{text(customer.email) || 'Email not provided'}</p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${active ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'}`}>
            {active ? 'Active' : 'Disabled'}
          </span>
          <button
            className="text-[10px] font-semibold text-[#80643A] hover:underline disabled:text-[#AAA59B] disabled:no-underline"
            disabled={busy || isProtected}
            onClick={() => onToggleStatus(!active)}
            type="button"
          >
            {isProtected ? 'Protected' : active ? 'Disable' : 'Enable'}
          </button>
        </div>
      </div>
      <div className="flex justify-between text-[11px] text-[#8B867D]">
        <span>Joined {formattedDate(customer.createdAt)}</span>
        <span>{orderCount} orders · {visitCount} visits</span>
      </div>
      <div className="flex flex-wrap gap-2 pt-1">
        <Button disabled={resetBusy || isProtected} onClick={onResetPassword} size="sm" variant="secondary">
          <KeyRound className="h-3.5 w-3.5" /> Reset / WhatsApp
        </Button>
        {hasRealEmailIdentity ? (
          <Button disabled={resetBusy || isProtected} onClick={onSendEmailReset} size="sm" variant="secondary">
            Send email link
          </Button>
        ) : null}
      </div>
    </article>
  );
}

function CampsSection({
  camps,
  loading,
  onAdd,
  onDelete,
  onEdit,
  onToggle,
}: {
  camps: AdminRecord[];
  loading: boolean;
  onAdd: () => void;
  onDelete: (record: AdminRecord) => void;
  onEdit: (record: AdminRecord) => void;
  onToggle: (record: AdminRecord) => void;
}) {
  return (
    <section className="rounded-2xl border border-[#E9E4DC] bg-white shadow-[0_6px_24px_-18px_rgba(20,20,19,0.25)]">
      <SectionHeading
        action={<Button onClick={onAdd} size="sm"><Plus className="h-3.5 w-3.5" /> Add eye camp</Button>}
        count={loading ? 'Loading' : camps.length}
        description="Manage community eye-camp details, poster media, visibility, and publication status."
        icon={<Eye className="h-4 w-4" />}
        title="Community Eye Camps"
      />
      {loading ? <div className="p-5"><LoadingRows /></div> : camps.length ? (
        <div className="divide-y divide-[#F0ECE5]">
          {camps.map((camp) => {
            const active = camp.isActive !== false && camp.visible !== false;
            const banner = text(camp.bannerImage ?? camp.bannerImageUrl ?? camp.bannerUrl ?? camp.imageUrl) || DEFAULT_EYE_CAMP.bannerImage;
            return (
              <article key={`${camp._collection}-${camp.id}`} className="flex flex-wrap items-center justify-between gap-4 p-5">
                <img
                  alt={`${text(camp.title ?? camp.campTitle) || 'Eye camp'} banner`}
                  className="h-16 w-24 rounded-xl border border-[#E8E3DB] object-cover"
                  onError={(event) => {
                    const image = event.currentTarget;
                    if (image.src.endsWith(DEFAULT_EYE_CAMP.bannerImage)) {
                      image.hidden = true;
                      return;
                    }
                    image.src = DEFAULT_EYE_CAMP.bannerImage;
                  }}
                  src={resolveCampBannerImageUrl(banner)}
                />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-[#2C2B26]">{text(camp.title ?? camp.campTitle) || 'Community eye camp'}</p>
                  <p className="mt-1 text-xs text-[#77736B]">
                    {text(camp.organizer ?? camp.organizerName) || 'Eye Metro Optics'} · {text(camp.dateOrDay ?? camp.date) || formattedDate(camp.createdAt)} · {text(camp.timing ?? camp.timings) || 'Time to be confirmed'}
                  </p>
                  <p className="mt-1 text-[11px] text-[#969188]">{text(camp.campAddress ?? camp.fullAddress ?? camp.address)}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill value={camp.status} />
                  <button
                    aria-pressed={active}
                    className={`rounded-full px-3.5 py-2 text-xs font-semibold ${active ? 'bg-emerald-50 text-emerald-800' : 'bg-[#F1EEE8] text-[#716D65]'}`}
                    onClick={() => onToggle(camp)}
                    type="button"
                  >
                    {active ? 'Active' : 'Inactive'}
                  </button>
                  <ActionIconButton label="Edit eye camp" onClick={() => onEdit(camp)}>
                    <Pencil className="h-4 w-4" />
                  </ActionIconButton>
                  <ActionIconButton label="Delete eye camp" onClick={() => onDelete(camp)}>
                    <Trash2 className="h-4 w-4 text-rose-700" />
                  </ActionIconButton>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="p-5">
          <EmptyState description="Add a camp to publish photos, dates, timings, and showroom details." title="No camp announcements yet" />
        </div>
      )}
    </section>
  );
}

function ReviewsSection({
  busyRecordId,
  loading,
  onApprove,
  onDelete,
  records,
}: {
  busyRecordId: string;
  loading: boolean;
  onApprove: (record: AdminRecord) => void;
  onDelete: (record: AdminRecord) => void;
  records: AdminRecord[];
}) {
  return (
    <section className="rounded-2xl border border-[#E9E4DC] bg-white shadow-[0_6px_24px_-18px_rgba(20,20,19,0.25)]">
      <SectionHeading
        count={loading ? 'Loading' : records.length}
        description="Approve customer feedback to publish it on the storefront, or remove it."
        icon={<Star className="h-4 w-4" />}
        title="Customer Reviews"
      />
      {loading ? <div className="p-5"><LoadingRows /></div> : records.length ? (
        <div className="divide-y divide-[#F0ECE5]">
          {records.map((record) => {
            const rating = Math.min(5, Math.max(0, Math.trunc(Number(record.rating) || 0)));
            const approved = record.approved === true;
            const busy = busyRecordId === record.id;
            return (
              <article className="flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:justify-between" key={record.id}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-[#272621]">{text(record.customerName) || 'Customer'}</h3>
                    <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${approved ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>
                      {approved ? 'Approved' : 'Pending'}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-0.5 text-[#9A7544]" aria-label={`${rating} out of 5 stars`}>
                    {Array.from({ length: 5 }, (_, index) => (
                      <Star
                        aria-hidden="true"
                        className="h-3.5 w-3.5"
                        fill={index < rating ? 'currentColor' : 'none'}
                        key={index}
                      />
                    ))}
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[#5F5C55]">{text(record.comment)}</p>
                  <p className="mt-2 text-[11px] text-[#918D84]">{formattedDate(record.createdAt)}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {!approved ? (
                    <Button disabled={busy} onClick={() => onApprove(record)} size="sm">
                      Approve
                    </Button>
                  ) : null}
                  <Button disabled={busy} onClick={() => onDelete(record)} size="sm" variant="outline">
                    Delete
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="p-5">
          <EmptyState description="Customer reviews will appear here for moderation." title="No reviews yet" />
        </div>
      )}
    </section>
  );
}

function getAdminVideoThumbnail(videoUrl: string, thumbnailUrl: string): string {
  if (thumbnailUrl) return resolvePublicImageUrl(thumbnailUrl);
  try {
    const url = new URL(videoUrl);
    const isYouTube = url.hostname === 'youtu.be'
      || url.hostname === 'youtube.com'
      || url.hostname.endsWith('.youtube.com');
    if (!isYouTube) return '';
    const videoId = url.hostname === 'youtu.be'
      ? url.pathname.slice(1)
      : url.searchParams.get('v') ?? url.pathname.match(/\/(?:embed|shorts)\/([^/]+)/)?.[1];
    return videoId && /^[\w-]{11}$/.test(videoId)
      ? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`
      : '';
  } catch {
    return '';
  }
}

function VideosSection({
  loading,
  onAdd,
  onDelete,
  onEdit,
  onMove,
  onToggle,
  records,
}: {
  loading: boolean;
  onAdd: () => void;
  onDelete: (record: AdminRecord) => void;
  onEdit: (record: AdminRecord) => void;
  onMove: (record: AdminRecord, direction: -1 | 1) => void;
  onToggle: (record: AdminRecord, published: boolean) => void;
  records: AdminRecord[];
}) {
  return (
    <section className="rounded-2xl border border-[#E9E4DC] bg-white shadow-[0_6px_24px_-18px_rgba(20,20,19,0.25)]">
      <SectionHeading
        action={<Button onClick={onAdd} size="sm"><Plus className="h-3.5 w-3.5" /> Add Video</Button>}
        count={loading ? 'Loading' : records.length}
        description="Manage showroom tours, frame showcases, and promo shorts across uploads and YouTube or Instagram links."
        icon={<Film className="h-4 w-4" />}
        title="Showroom & frame videos"
      />
      {loading ? <div className="p-5"><LoadingRows /></div> : records.length ? (
        <div className="grid gap-4 p-4 sm:grid-cols-2 xl:grid-cols-3">
          {records.map((record, index) => {
            const uploaded = record.platform === 'UPLOAD' || text(record.storagePath) !== '';
            const videoUrl = text(record.videoUrl) || text(record.storageUrl);
            const title = text(record.title) || text(record.description ?? record.caption) || 'Title not set';
            const thumbnailUrl = getAdminVideoThumbnail(videoUrl, text(record.thumbnailUrl));
            return (
              <article className="overflow-hidden rounded-2xl border border-[#EAE5DC] bg-white" key={record.id}>
                <div className="relative aspect-video bg-[#171714]">
                  {uploaded && videoUrl ? (
                    <video
                      className="h-full w-full object-contain"
                      controls
                      playsInline
                      poster={thumbnailUrl || undefined}
                      preload="metadata"
                      src={videoUrl}
                    />
                  ) : thumbnailUrl ? (
                    <a className="relative flex h-full w-full items-center justify-center" href={videoUrl} rel="noreferrer" target="_blank">
                      <img alt="" className="h-full w-full object-cover" src={thumbnailUrl} />
                      <span className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/85 to-transparent px-3 pb-3 pt-8 text-sm font-semibold text-white">{title}</span>
                      <span className="absolute right-3 top-3 rounded-full bg-[#141413]/80 px-3 py-1.5 text-xs font-semibold text-white">Open video</span>
                    </a>
                  ) : (
                    videoUrl ? (
                      <a className="flex h-full flex-col items-center justify-center gap-2 bg-[#2B211B] px-4 text-center text-white transition hover:bg-[#3C2D24]" href={videoUrl} rel="noreferrer" target="_blank">
                        <Play aria-hidden="true" className="h-6 w-6 fill-current" />
                        <span className="line-clamp-2 text-sm font-semibold">{title}</span>
                        <span className="text-[10px] uppercase tracking-wider text-white/75">Open video</span>
                      </a>
                    ) : (
                      <div className="flex h-full items-center justify-center px-4 text-center text-xs text-white/75">Add a video URL to preview this entry</div>
                    )
                  )}
                  <span className={`absolute left-3 top-3 rounded-full px-2.5 py-1 text-[10px] font-semibold ${record.published === false ? 'bg-white/90 text-[#77736B]' : 'bg-emerald-100 text-emerald-900'}`}>
                    {record.published === false ? 'Hidden' : 'Published'}
                  </span>
                </div>
                <div className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate font-serif text-lg font-semibold text-[#25241F]">{title}</h3>
                      <p className="mt-1 line-clamp-2 text-xs leading-5 text-[#77736B]">{text(record.description) || 'No caption added.'}</p>
                    </div>
                    <span className="rounded-full bg-[#F4F1EB] px-2 py-1 text-[9px] font-semibold text-[#716D65]">                    {text(record.category) || 'SHOWROOM'} · {text(record.platform) || 'UPLOAD'}</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-[#F0ECE5] pt-3">
                    <div className="flex gap-1">
                      <ActionIconButton disabled={index === 0} label="Move video up" onClick={() => onMove(record, -1)}><ArrowUp className="h-4 w-4" /></ActionIconButton>
                      <ActionIconButton disabled={index === records.length - 1} label="Move video down" onClick={() => onMove(record, 1)}><ArrowDown className="h-4 w-4" /></ActionIconButton>
                    </div>
                    <div className="flex gap-2">
                      <button
                        className="rounded-full border border-[#E5DFD5] px-3 py-2 text-[10px] font-semibold text-[#4A4842]"
                        onClick={() => onToggle(record, record.published === false)}
                        type="button"
                      >
                        {record.published === false ? 'Publish' : 'Hide'}
                      </button>
                      <ActionIconButton label="Edit video" onClick={() => onEdit(record)}><Pencil className="h-4 w-4" /></ActionIconButton>
                      <ActionIconButton label="Delete video" onClick={() => onDelete(record)}><Trash2 className="h-4 w-4 text-rose-700" /></ActionIconButton>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="p-5"><EmptyState description="Upload an MP4/WebM video or add an external YouTube or Instagram link." title="No videos in the gallery" /></div>
      )}
    </section>
  );
}

function SiteSettingsSection({
  draft,
  loading,
  saveStatus,
  onChange,
  onHeroImageChange,
  onSubmit,
  saving,
}: {
  draft: SiteSettingsDraft;
  loading: boolean;
  saveStatus: string;
  onChange: (key: keyof SiteSettingsDraft, value: string) => void;
  onHeroImageChange: (url: string, storagePath: string) => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  saving: boolean;
}) {
  const field = (key: keyof SiteSettingsDraft, label: string, options: { multiline?: boolean; type?: string } = {}) => (
    <label className="block space-y-1.5 text-xs font-medium text-[#504D46]" key={key}>
      {label}
      {options.multiline ? (
        <textarea
          className="min-h-24 w-full rounded-xl border border-[#E4DED5] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#A98550]"
          onChange={(event) => onChange(key, event.target.value)}
          value={text(draft[key])}
        />
      ) : (
        <input
          className="h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm outline-none focus:border-[#A98550]"
          onChange={(event) => onChange(key, event.target.value)}
          type={options.type ?? 'text'}
          value={text(draft[key])}
        />
      )}
    </label>
  );

  return (
    <form className="rounded-2xl border border-[#E9E4DC] bg-white shadow-[0_6px_24px_-18px_rgba(20,20,19,0.25)]" onSubmit={onSubmit}>
      <SectionHeading
        description="Edit the public homepage hero, ticker, and Govandi showroom contact details."
        icon={<Settings className="h-4 w-4" />}
        title="Storefront content & showroom details"
      />
      {loading ? <div className="p-5"><LoadingRows rows={3} /></div> : (
        <>
          <div className="grid gap-7 p-5 sm:p-7 xl:grid-cols-[1fr_320px]">
            <div className="space-y-6">
              <section>
                <h3 className="text-xs font-semibold uppercase tracking-[0.13em] text-[#817B70]">Homepage content</h3>
                <div className="mt-3 grid gap-3">
                  {field('announcementText', 'Announcement bar ticker')}
                  {field('heroHeadline', 'Hero headline')}
                  {field('heroDescription', 'Hero description', { multiline: true })}
                </div>
              </section>
              <section>
                <h3 className="text-xs font-semibold uppercase tracking-[0.13em] text-[#817B70]">Govandi showroom</h3>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {field('showroomName', 'Showroom name')}
                  {field('contactNumber', 'Phone number', { type: 'tel' })}
                  {field('address', 'Street address', { multiline: true })}
                  {field('landmark', 'Area / landmark')}
                  {field('openingHours', 'Store timings')}
                  {field('whatsappBusinessLink', 'WhatsApp URL', { type: 'text' })}
                  <div className="sm:col-span-2">{field('googleMapsQuery', 'Google Maps location query')}</div>
                </div>
              </section>
            </div>
            <aside className="space-y-4 lg:sticky lg:top-0 lg:self-start">
              <label className="block space-y-1.5 text-xs font-medium text-[#504D46]">
                Hero image URL
                <input
                  className="h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm outline-none focus:border-[#A98550]"
                  onChange={(event) => onChange('heroImageUrl', event.target.value)}
                  placeholder="/images/hero-eyewear.jpg or https://..."
                  type="text"
                  value={draft.heroImageUrl}
                />
              </label>
              <MediaUploadField
                folder="banners"
                kind="image"
                label="Upload hero banner image"
                onChange={onHeroImageChange}
                storagePath={draft.heroImageStoragePath}
                url={draft.heroImageUrl}
              />
            </aside>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#F0ECE5] px-5 py-4 sm:px-7">
            {saveStatus ? (
              <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800" role="status">
                {saveStatus}
              </p>
            ) : <span />}
            <Button className="bg-[#141413]" disabled={saving} type="submit">
              {saving ? 'Saving…' : 'Save settings'}
            </Button>
          </div>
        </>
      )}
    </form>
  );
}

function VideoEditor({
  draft,
  error,
  onChange,
  onClose,
  onSubmit,
  onThumbnailChange,
  onVideoChange,
  saving,
}: {
  draft: VideoDraft;
  error: string;
  onChange: (key: keyof VideoDraft, value: string | boolean) => void;
  onClose: () => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  onThumbnailChange: (url: string, path: string) => void;
  onVideoChange: (url: string, path: string, source?: 'cloudinary' | 'external') => void;
  saving: boolean;
}) {
  const [sourceTab, setSourceTab] = useState<'upload' | 'link'>(
    draft.platform === 'UPLOAD' ? 'upload' : 'link',
  );

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-[#141413]/60 p-3 backdrop-blur-sm sm:p-6">
      <form className="flex h-[94vh] max-h-[760px] w-full min-w-0 max-w-2xl flex-col overflow-hidden rounded-3xl border border-[#E4DED5] bg-[#FAF8F5] shadow-2xl" onSubmit={onSubmit}>
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#E9E4DC] px-4 py-4 sm:px-7">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#96774A]">Media manager</p>
            <h2 className="mt-1 font-serif text-2xl font-semibold text-[#1D1C19]">Video or Short</h2>
          </div>
          <button aria-label="Close video editor" className="rounded-full p-2 text-[#77736B] hover:bg-[#EFEBE4]" disabled={saving} onClick={onClose} type="button"><X className="h-5 w-5" /></button>
        </div>
        <div className="min-h-0 min-w-0 flex-1 space-y-5 overflow-x-hidden overflow-y-auto p-4 sm:p-7">
          {error ? <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800">{error}</p> : null}
          <label className="block min-w-0 space-y-1.5 text-xs font-medium text-[#504D46]">
            Caption
            <textarea className="min-h-20 w-full min-w-0 rounded-xl border border-[#E4DED5] bg-white px-3 py-2.5 text-sm" onChange={(event) => onChange('title', event.target.value)} placeholder="Add an optional title or short caption" value={draft.title} />
          </label>
          <label className="block min-w-0 space-y-1.5 text-xs font-medium text-[#504D46]">
            Video type
            <select className="h-10 w-full min-w-0 rounded-xl border border-[#E4DED5] bg-white px-3 text-sm" onChange={(event) => onChange('category', event.target.value)} value={draft.category}>
              <option value="SHOWROOM">Showroom</option>
              <option value="FRAME">Frame showcase</option>
              <option value="PROMO">Promo / Shorts</option>
            </select>
          </label>
          <div className="grid min-w-0 grid-cols-1 gap-1 rounded-2xl border border-[#E7E1D7] bg-[#F7F4EE] p-1 sm:grid-cols-2 sm:gap-2">
            <button
              className={`min-w-0 whitespace-normal break-words rounded-xl px-3 py-2.5 text-center text-xs font-semibold leading-4 transition ${sourceTab === 'upload' ? 'bg-[#141413] text-white shadow-sm' : 'text-[#68645C] hover:bg-white'}`}
              onClick={() => setSourceTab('upload')}
              type="button"
            >
              Upload from Device
            </button>
            <button
              className={`min-w-0 whitespace-normal break-words rounded-xl px-3 py-2.5 text-center text-xs font-semibold leading-4 transition ${sourceTab === 'link' ? 'bg-[#141413] text-white shadow-sm' : 'text-[#68645C] hover:bg-white'}`}
              onClick={() => setSourceTab('link')}
              type="button"
            >
              Instagram / YouTube Link
            </button>
          </div>
          {sourceTab === 'upload' ? (
            <MediaUploadField
              folder="videos"
              kind="video"
              label="Choose video from device"
              onChange={onVideoChange}
              previewVideo
              storagePath={draft.storagePath}
              url={draft.videoUrl}
            />
          ) : (
            <label className="block min-w-0 space-y-1.5 text-xs font-medium text-[#504D46]">
              Instagram link / YouTube video / Direct video URL
              <input
                className="h-11 w-full min-w-0 rounded-xl border border-[#E4DED5] bg-white px-3 text-sm"
                onChange={(event) => onChange('videoUrl', event.target.value)}
                placeholder="https://..."
                required
                type="text"
                value={draft.videoUrl}
              />
              <span className="block text-[10px] font-normal text-[#8D887E]">Instagram links, YouTube videos/Shorts, and direct MP4/WebM URLs are supported.</span>
              {draft.videoUrl.trim() ? (
                <div className="mt-2 flex min-h-20 min-w-0 items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-emerald-800">Link ready</p>
                    <p className="mt-1 truncate text-[10px] text-emerald-700">{draft.videoUrl}</p>
                  </div>
                  <a className="shrink-0 text-[10px] font-semibold text-[#80643A] hover:underline" href={draft.videoUrl} rel="noreferrer" target="_blank">Preview</a>
                </div>
              ) : (
                <div className="mt-2 flex h-20 items-center justify-center rounded-xl border border-[#E8E3DB] bg-white text-[10px] text-[#A59F93]">Link preview appears here</div>
              )}
            </label>
          )}
          <label className="block min-w-0 space-y-1.5 text-xs font-medium text-[#504D46]">
            Thumbnail image URL (optional)
            <input className="h-10 w-full min-w-0 rounded-xl border border-[#E4DED5] bg-white px-3 text-sm" onChange={(event) => onChange('thumbnailUrl', resolvePublicImageUrl(event.target.value))} placeholder="/public/images/video-thumbnail.jpg or https://..." type="text" value={draft.thumbnailUrl} />
          </label>
          <MediaUploadField
            folder="banners"
            kind="image"
            label="Upload thumbnail (optional)"
            onChange={onThumbnailChange}
            storagePath={draft.thumbnailStoragePath}
            url={draft.thumbnailUrl}
          />
          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#504D46]">
            <input checked={draft.published} className="accent-[#80643A]" onChange={(event) => onChange('published', event.target.checked)} type="checkbox" />
            Publish on storefront gallery
          </label>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-[#E9E4DC] bg-[#FAF8F5] px-4 py-4 sm:px-7">
          <Button className="border border-[#E0DAD0] bg-white text-[#4A4842]" disabled={saving} onClick={onClose} type="button" variant="outline">Cancel</Button>
          <Button className="bg-[#141413]" disabled={saving} type="submit">{saving ? 'Publishing…' : 'Publish video / reel'}</Button>
        </div>
      </form>
    </div>
  );
}

function CampEditor({
  draft,
  error,
  onChange,
  onClose,
  onSubmit,
  saving,
}: {
  draft: CampDraft;
  error: string;
  onChange: (key: keyof CampDraft, value: string | boolean) => void;
  onClose: () => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  saving: boolean;
}) {
  const fields: Array<[keyof CampDraft, string, string?]> = [
    ['title', 'Camp title'],
    ['organizer', 'Organizer'],
    ['partner', 'Partner / association'],
    ['campAddress', 'Full camp address'],
    ['timing', 'Timing'],
    ['dateOrDay', 'Day / date'],
    ['mapsUrl', 'Google Maps URL (optional)', 'url'],
  ];
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#141413]/60 p-3 backdrop-blur-sm sm:p-6">
      <form className="max-h-[94vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-[#E4DED5] bg-[#FAF8F5] shadow-2xl" onSubmit={onSubmit}>
        <div className="flex items-start justify-between border-b border-[#E9E4DC] px-5 py-4 sm:px-7">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#96774A]">Storefront CMS</p>
            <h2 className="mt-1 font-serif text-2xl font-semibold text-[#1D1C19]">Eye camp announcement</h2>
          </div>
          <button aria-label="Close eye camp editor" className="rounded-full p-2 text-[#77736B] hover:bg-[#EFEBE4]" disabled={saving} onClick={onClose} type="button"><X className="h-5 w-5" /></button>
        </div>
        <div className="grid gap-5 p-5 sm:grid-cols-2 sm:p-7">
          {error ? <p role="alert" className="sm:col-span-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800">{error}</p> : null}
          {fields.map(([key, label, type]) => (
            <label className="block space-y-1.5 text-xs font-medium text-[#504D46]" key={key}>
              {label}
              <input
                className="h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm"
                onChange={(event) => onChange(key, event.target.value)}
                required={['title', 'organizer', 'partner', 'campAddress', 'timing', 'dateOrDay'].includes(key)}
                type={type ?? 'text'}
                value={text(draft[key])}
              />
            </label>
          ))}
          <label className="block space-y-1.5 text-xs font-medium text-[#504D46]">
            Status
            <select className="h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm" onChange={(event) => onChange('status', event.target.value)} value={draft.status}>
              <option>UPCOMING</option><option>LIVE NOW</option><option>ENDED</option>
            </select>
          </label>
          <label className="sm:col-span-2 block space-y-1.5 text-xs font-medium text-[#504D46]">
            Visitor instructions / note
            <textarea className="min-h-20 w-full rounded-xl border border-[#E4DED5] bg-white px-3 py-2.5 text-sm" onChange={(event) => onChange('note', event.target.value)} value={draft.note} />
          </label>
          <label className="sm:col-span-2 block space-y-1.5 text-xs font-medium text-[#504D46]">
            Banner image URL or public asset path
            <input
              className="h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm"
              onChange={(event) => onChange('bannerImage', event.target.value)}
              placeholder="/public/images/eye-camp-poster.jpg"
              type="text"
              value={draft.bannerImage}
            />
          </label>
          <label className="sm:col-span-2 inline-flex items-center gap-2 text-xs font-medium text-[#504D46]">
            <input checked={draft.isActive} className="accent-[#80643A]" onChange={(event) => onChange('isActive', event.target.checked)} type="checkbox" />
            Active on the storefront
          </label>
          <div className="sm:col-span-2">
            <p className="mb-2 text-xs font-medium text-[#504D46]">Live banner preview</p>
            <img
              alt={`${draft.title || 'Eye camp'} banner preview`}
              className="max-h-64 w-full rounded-xl border border-[#E4DED5] bg-white object-contain"
              onError={(event) => {
                const image = event.currentTarget;
                if (image.src.endsWith(DEFAULT_EYE_CAMP.bannerImage)) {
                  image.hidden = true;
                  return;
                }
                image.src = DEFAULT_EYE_CAMP.bannerImage;
              }}
              src={resolveCampBannerImageUrl(draft.bannerImage || DEFAULT_EYE_CAMP.bannerImage)}
            />
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-[#E9E4DC] px-5 py-4 sm:px-7">
          <Button className="border border-[#E0DAD0] bg-white text-[#4A4842]" disabled={saving} onClick={onClose} type="button" variant="outline">Cancel</Button>
          <Button className="bg-[#141413]" disabled={saving} type="submit">{saving ? 'Saving…' : 'Save eye camp'}</Button>
        </div>
      </form>
    </div>
  );
}

function FrameEditor({
  draft,
  error,
  editing,
  imageUploadInProgress,
  keepModalOpen,
  onKeepModalOpenChange,
  onImageChange,
  onSideImageChange,
  onLifestyleImageChange,
  onImageUploadStatus,
  onMainImageValidationChange,
  onBulkAdd,
  onCategoryChange,
  onAudienceChange,
  onSupportsPrescriptionChange,
  onChange,
  onClose,
  onSubmit,
  saving,
}: {
  draft: FrameDraft;
  error: string;
  editing: boolean;
  imageUploadInProgress: boolean;
  keepModalOpen: boolean;
  onKeepModalOpenChange: (checked: boolean) => void;
  onImageChange: (url: string, storagePath: string) => void;
  onSideImageChange: (url: string, storagePath: string) => void;
  onLifestyleImageChange: (url: string, storagePath: string) => void;
  onImageUploadStatus: (
    slot: 'main' | 'side' | 'lifestyle',
    status: 'processing' | 'complete' | 'failed',
  ) => void;
  onMainImageValidationChange: (valid: boolean, message?: string) => void;
  onBulkAdd: () => void;
  onCategoryChange: (category: string, selected: boolean) => void;
  onAudienceChange: (audience: AudienceGender) => void;
  onSupportsPrescriptionChange: (supportsPrescription: boolean) => void;
  onChange: (key: FrameDraftField, value: string | boolean) => void;
  onClose: () => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  saving: boolean;
}) {
  const [advancedOpen, setAdvancedOpen] = useState(false);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose, saving]);

  const textField = (
    key: FrameDraftField,
    label: string,
    options: { required?: boolean; type?: string; min?: string; max?: string; step?: string } = {},
  ) => (
    <label className="block space-y-1.5 text-xs font-medium text-[#504D46]" key={key}>
      {label}
      <input
        className="h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm outline-none focus:border-[#A98550] focus:ring-2 focus:ring-[#A98550]/10"
        min={options.min}
        max={options.max}
        onChange={(event) => onChange(key, event.target.value)}
        required={options.required}
        step={options.step}
        type={options.type ?? 'text'}
        value={text(draft[key])}
      />
    </label>
  );

  const selectField = (key: FrameDraftField, label: string, options: string[]) => (
    <label className="block space-y-1.5 text-xs font-medium text-[#504D46]" key={key}>
      {label}
      <select
        className="h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm outline-none focus:border-[#A98550]"
        onChange={(event) => onChange(key, event.target.value)}
        value={text(draft[key])}
      >
        {options.map((option) => <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>)}
      </select>
    </label>
  );

  const toggleField = (key: FrameDraftField, label: string) => (
    <label className="flex items-center justify-between gap-3 rounded-xl border border-[#EAE5DC] bg-white px-3 py-2.5 text-xs font-medium text-[#4C4942]" key={key}>
      {label}
      <input
        checked={draft[key] === true}
        className="h-4 w-4 accent-[#80643A]"
        onChange={(event) => onChange(key, event.target.checked)}
        type="checkbox"
      />
    </label>
  );

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#141413]/60 p-3 backdrop-blur-sm sm:p-6" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !saving) onClose();
    }}>
      <form className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-[#E4DED5] bg-[#FAF7F2] shadow-[0_24px_70px_-36px_rgba(20,20,19,0.45)]" onSubmit={onSubmit}>
        <div className="z-10 flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-[#E9E4DC] bg-[#FAF8F5] px-4 py-3 sm:flex-nowrap sm:gap-4 sm:px-5">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#96774A]">Catalog editor</p>
            <h2 className="mt-1 font-serif text-2xl font-semibold text-[#1D1C19]">{editing ? 'Edit frame' : 'Add a new frame'}</h2>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {!editing ? (
              <Button className="max-w-[200px] whitespace-normal text-[10px] leading-tight sm:max-w-none sm:whitespace-nowrap sm:text-xs" onClick={onBulkAdd} size="sm" type="button" variant="outline">
                Bulk / Multiple Frames (Same Price)
              </Button>
            ) : null}
            <button aria-label="Close frame editor" className="rounded-full p-2 text-[#77736B] hover:bg-[#EFEBE4]" disabled={saving} onClick={onClose} type="button">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="grid min-w-0 items-start gap-4 p-4 sm:p-5 md:grid-cols-[minmax(0,1fr)_190px]">
          <div className="min-w-0 space-y-3">
            {error ? <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800">{error}</p> : null}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-[0.13em] text-[#817B70]">Essential details</h3>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                {textField('name', 'Frame Name', { required: true })}
                {textField('frameCode', 'Frame Code (leave blank to auto-generate)')}
                <div className="sm:col-span-2">
                  {textField('frameOnlyPriceInr', 'Frame-Only Price (₹)', { type: 'number', min: '450', required: true })}
                </div>
                <fieldset className="sm:col-span-2">
                  <legend className="text-xs font-medium text-[#504D46]">Frame type / category</legend>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {FRAME_TYPE_CATEGORY_OPTIONS.map(({ category, label }) => (
                      <label className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-medium ${draft.categories.includes(category) ? 'border-[#80643A] bg-[#F3EAD8] text-[#5E4A2D]' : 'border-[#EAE5DC] bg-white text-[#4C4942]'}`} key={category}>
                        <input checked={draft.categories.includes(category)} className="h-3.5 w-3.5 accent-[#80643A]" onChange={(event) => onCategoryChange(category, event.target.checked)} type="checkbox" />
                        {label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <fieldset className="sm:col-span-2">
                  <legend className="text-xs font-medium text-[#504D46]">Audience</legend>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {FRAME_AUDIENCE_OPTIONS.map(({ value, label }) => (
                      <label className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-medium ${draft.audience === value ? 'border-[#80643A] bg-[#F3EAD8] text-[#5E4A2D]' : 'border-[#EAE5DC] bg-white text-[#4C4942]'}`} key={value}>
                        <input checked={draft.audience === value} className="h-3.5 w-3.5 accent-[#80643A]" name="frame-audience" onChange={() => onAudienceChange(value)} type="radio" />
                        {label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className="sm:col-span-2">
                  <MediaUploadField
                    allowExternalUrl
                    folder="frames"
                    kind="image"
                    label="Main frame image (Required)"
                    onChange={onImageChange}
                    onUploadStatus={(status) => onImageUploadStatus('main', status)}
                    onValidationChange={onMainImageValidationChange}
                    required
                    showEmptyPreview={false}
                    storagePath={draft.imageStoragePath}
                    url={draft.imageUrl}
                  />
                </div>
              </div>
            </div>
            <div className="overflow-hidden rounded-2xl border border-[#E6E0D7] bg-white">
              <button
                aria-expanded={advancedOpen}
                className="flex w-full items-center justify-between px-4 py-3 text-left"
                onClick={() => setAdvancedOpen((current) => !current)}
                type="button"
              >
                <span>
                  <span className="block text-xs font-semibold text-[#504D46]">More details &amp; media (optional)</span>
                  <span className="mt-1 block text-[10px] text-[#8D887E]">Availability, branding, measurements, extra photos, and collections</span>
                </span>
                <ChevronDown className={`h-4 w-4 transition ${advancedOpen ? 'rotate-180' : ''}`} />
              </button>
              {advancedOpen ? (
                <div className="space-y-4 border-t border-[#EEE9E1] p-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    {selectField('stockStatus', 'Availability status', ['AVAILABLE', 'UNAVAILABLE'])}
                    <label className="block space-y-1.5 text-xs font-medium text-[#504D46]">
                      Frame size
                      <select
                        className="h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm outline-none focus:border-[#A98550] focus:ring-2 focus:ring-[#A98550]/10"
                        onChange={(event) => onChange('frameSize', event.target.value)}
                        value={draft.frameSize}
                      >
                        <option value="SMALL">Small / Kids</option>
                        <option value="MEDIUM">Medium</option>
                        <option value="LARGE">Large</option>
                      </select>
                    </label>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {textField('frameShape', 'Shape')}
                    {textField('frameColour', 'Colour')}
                    {textField('brand', 'Brand')}
                    {textField('frameMaterial', 'Frame material')}
                  </div>
                  <label className="flex items-center justify-between gap-3 rounded-xl border border-[#EAE5DC] bg-white px-3 py-3 text-xs font-medium text-[#4C4942]">
                    <span>Supports prescription lenses</span>
                    <input checked={draft.supportsPrescription} className="h-4 w-4 accent-[#80643A]" onChange={(event) => onSupportsPrescriptionChange(event.target.checked)} type="checkbox" />
                  </label>
                  <MediaUploadField
                    allowExternalUrl
                    folder="frames"
                    kind="image"
                    label="Side / angle photo (optional)"
                    onChange={onSideImageChange}
                    onUploadStatus={(status) => onImageUploadStatus('side', status)}
                    showEmptyPreview={false}
                    storagePath={draft.sideImageStoragePath}
                    url={draft.sideImageUrl}
                  />
                  <MediaUploadField
                    allowExternalUrl
                    folder="frames"
                    kind="image"
                    label="Lifestyle / model photo (optional)"
                    onChange={onLifestyleImageChange}
                    onUploadStatus={(status) => onImageUploadStatus('lifestyle', status)}
                    showEmptyPreview={false}
                    storagePath={draft.lifestyleImageStoragePath}
                    url={draft.lifestyleImageUrl}
                  />
                  <div className="grid gap-3 sm:grid-cols-2">
                    {textField('lensWidthMm', 'Lens width (mm)', { type: 'number', min: '1' })}
                    {textField('bridgeMm', 'Bridge (mm)', { type: 'number', min: '1' })}
                    {textField('templeLengthMm', 'Temple length (mm)', { type: 'number', min: '1' })}
                    {textField('frameWidthMm', 'Frame width (mm)', { type: 'number', min: '1' })}
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {toggleField('published', 'Visible in catalog')}
                    {toggleField('isFeatured', 'Featured')}
                  </div>
                  <div>
                    <p className="text-xs font-medium text-[#504D46]">Storefront collections</p>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {FRAME_COLLECTION_OPTIONS.map(({ key, label }) => toggleField(key, label))}
                    </div>
                  </div>
                  <label className="block space-y-1.5 text-xs font-medium text-[#504D46]">
                    Description
                    <textarea className="min-h-20 w-full rounded-xl border border-[#E4DED5] bg-white px-3 py-2.5 text-sm" onChange={(event) => onChange('description', event.target.value)} value={draft.description} />
                  </label>
                </div>
              ) : null}
            </div>
          </div>
          <aside className="hidden w-full min-w-0 space-y-3 md:sticky md:top-0 md:block md:w-[190px] md:self-start">
            <div className="w-full overflow-hidden rounded-2xl border border-[#E6E0D7] bg-white">
              <div className="h-28 bg-[#F2EFE9]">
                {draft.imageUrl ? (
                  <img alt="Frame preview" className="h-full w-full object-contain p-2" src={draft.imageUrl} />
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-1 text-[#A59F93]">
                    <ImagePlus className="h-5 w-5" />
                    <span className="text-[9px]">Preview appears after upload</span>
                  </div>
                )}
              </div>
              <div className="p-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#98794C]">{draft.frameCode || 'FRAME CODE'}</p>
                <p className="mt-1 font-serif text-lg font-semibold text-[#282722]">{draft.name || 'Frame name'}</p>
                <p className="mt-1 text-xs text-[#77736B]">{draft.frameShape || 'Shape'} · {draft.frameColour || 'Colour'}</p>
                <p className="mt-2 border-t border-[#F0ECE5] pt-2 text-sm font-semibold">{formatInr(Number(draft.frameOnlyPriceInr) || 0)}</p>
              </div>
            </div>
            <p className="text-[10px] leading-5 text-[#89847B]">New frames are saved to the active Firestore catalog and appear on the storefront when published.</p>
          </aside>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[#E9E4DC] bg-[#FAF8F5] px-4 py-2.5 sm:px-5">
          {!editing ? (
            <label className="mr-auto flex cursor-pointer items-center gap-2 text-[11px] font-medium text-[#68645C]">
              <input
                checked={keepModalOpen}
                className="h-4 w-4 accent-[#80643A]"
                onChange={(event) => onKeepModalOpenChange(event.target.checked)}
                type="checkbox"
              />
              Save & Add Another
            </label>
          ) : null}
          <Button onClick={onClose} type="button" variant="outline">Cancel</Button>
          <Button disabled={saving || imageUploadInProgress} type="submit">
            {saving ? 'Publishing…' : imageUploadInProgress ? 'Uploading image…' : editing ? 'Save changes' : 'Publish Frame'}
          </Button>
        </div>
      </form>
    </div>
  );
}

function OrderSlipModal({ onClose, order }: { onClose: () => void; order: AdminRecord }) {
  const lines = orderLines(order);
  const [shareStatus, setShareStatus] = useState('');
  const shareReceipt = async () => {
    const receipt = [
      `Eye Metro Optics order #${orderCode(order)}`,
      `Customer: ${text(order.customerName) || 'Customer'} · ${text(order.customerPhone) || '—'}`,
      ...lines.map((line) => `${text(line.name ?? line.productName ?? line.frameCode) || 'Frame'} × ${text(line.quantity ?? order.quantity ?? 1)}`),
      `Handover: ${handoverLabel(order)}`,
      `Total due: ${formatInr(orderTotal(order))}`,
    ].join('\n');
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Eye Metro Optics order receipt', text: receipt });
        setShareStatus('Receipt shared.');
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(receipt);
        setShareStatus('Receipt summary copied to clipboard.');
      } else {
        throw new Error('Sharing is not available in this browser.');
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      logFirebaseError('Could not share order receipt', error);
      setShareStatus(formatFirebaseError(error, 'The receipt could not be shared.'));
    }
  };
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-[#141413]/60 p-4" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div className="w-full max-w-xl rounded-3xl bg-[#FAF8F5] p-5 shadow-2xl sm:p-7">
        <div className="no-print flex items-start justify-between gap-4 border-b border-[#E6E0D7] pb-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#96774A]">Showroom handover</p>
            <h2 className="mt-1 font-serif text-2xl font-semibold text-[#1D1C19]">Order slip</h2>
          </div>
          <button aria-label="Close order slip" className="rounded-full p-2 text-[#77736B] hover:bg-[#EFEBE4]" onClick={onClose} type="button">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="mt-5 rounded-2xl border border-[#E6E0D7] bg-white p-5" id="order-slip-print">
          <div className="flex items-start justify-between gap-4 border-b border-dashed border-[#DAD4C9] pb-4">
            <div>
              <p className="font-serif text-xl font-semibold text-[#141413]">Eye Metro Optics</p>
              <p className="mt-1 text-[10px] text-[#77736B]">Road No. 10, Baiganwadi, Govandi, Mumbai</p>
            </div>
            <div className="text-right">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8A6B3F]">Frame only</p>
              <p className="mt-1 text-xs font-semibold text-[#292822]">#{orderCode(order)}</p>
              <p className="mt-1 text-[10px] text-[#858077]">{formattedDate(order.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}</p>
            </div>
          </div>
          <div className="grid gap-3 border-b border-dashed border-[#DAD4C9] py-4 text-xs sm:grid-cols-2">
            <div><p className="text-[10px] uppercase tracking-wider text-[#969188]">Customer</p><p className="mt-1 font-semibold">{text(order.customerName) || 'Customer'}</p></div>
            <div><p className="text-[10px] uppercase tracking-wider text-[#969188]">Phone</p><p className="mt-1 font-semibold">{text(order.customerPhone) || '—'}</p></div>
            <div><p className="text-[10px] uppercase tracking-wider text-[#969188]">Handover</p><p className="mt-1 font-semibold">{handoverLabel(order)}</p></div>
            <div><p className="text-[10px] uppercase tracking-wider text-[#969188]">Payment</p><p className="mt-1 font-semibold">{text(order.paymentMethod) || 'Offline at handover'}</p></div>
          </div>
          <div className="py-4">
            <div className="flex justify-between text-[10px] font-semibold uppercase tracking-wider text-[#969188]"><span>Frame</span><span>Qty</span></div>
            {lines.map((line, index) => (
              <div key={`${text(line.frameCode ?? line.name)}-${index}`} className="mt-3 flex justify-between gap-4 text-xs">
                <span>{text(line.name ?? line.productName ?? line.frameCode) || 'Frame'} {line.frameCode ? `· ${text(line.frameCode)}` : ''}</span>
                <span>{text(line.quantity ?? order.quantity ?? 1)}</span>
              </div>
            ))}
          </div>
          <div className="flex justify-between border-t border-dashed border-[#DAD4C9] pt-4 text-sm font-semibold">
            <span>Total due at handover</span><span>{formatInr(orderTotal(order))}</span>
          </div>
          <p className="mt-4 text-[9px] leading-4 text-[#858077]">No online payment collected. Final fitting and any prescription lenses are handled in-store.</p>
        </div>
        {shareStatus ? <p className="no-print mt-3 text-right text-xs text-[#706C64]" role="status">{shareStatus}</p> : null}
        <div className="no-print mt-5 flex justify-end gap-2">
          <Button onClick={onClose} variant="outline">Close</Button>
          <Button className="border border-[#E0DAD0] bg-white text-[#4A4842]" onClick={() => void shareReceipt()} variant="outline">
            <Share2 className="h-4 w-4" /> Share
          </Button>
          <Button onClick={() => window.print()}><Printer className="h-4 w-4" /> Print slip</Button>
        </div>
        <style>{`
          @media print {
            body * { visibility: hidden !important; }
            #order-slip-print, #order-slip-print * { visibility: visible !important; }
            #order-slip-print { position: absolute !important; left: 0 !important; top: 0 !important; width: 100% !important; margin: 0 !important; border: 0 !important; box-shadow: none !important; }
            .no-print { display: none !important; }
          }
        `}</style>
      </div>
    </div>
  );
}
