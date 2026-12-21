import {
  collection,
  onSnapshot,
  query,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';

export const CONTACT_LENS_CATALOG_TYPE = 'CONTACT_LENS' as const;

export const CONTACT_LENS_GROUP_OPTIONS = [
  { value: 'CLEAR_CONTACTS', label: 'Clear Contacts' },
  { value: 'COLOUR_CONTACTS', label: 'Colour Contacts' },
  { value: 'SOLUTION_ACCESSORIES', label: 'Solution / Accessories' },
] as const;

export type ContactLensGroup = (typeof CONTACT_LENS_GROUP_OPTIONS)[number]['value'];
export type ContactLensSubType =
  | 'DISTANCE_POWER'
  | 'TORIC_CYLINDRICAL'
  | 'MULTI_FOCAL'
  | 'ALL_POWERS'
  | 'ZERO_POWER'
  | 'WITH_POWER'
  | 'COLOUR_COMBOS'
  | 'SOLUTION_ACCESSORIES';

export const CONTACT_LENS_SUBTYPE_OPTIONS: Record<
  ContactLensGroup,
  ReadonlyArray<{ value: ContactLensSubType; label: string }>
> = {
  CLEAR_CONTACTS: [
    { value: 'DISTANCE_POWER', label: 'Distance Power' },
    { value: 'TORIC_CYLINDRICAL', label: 'Toric Cylindrical' },
    { value: 'MULTI_FOCAL', label: 'Multifocal' },
    { value: 'ALL_POWERS', label: 'All Power' },
  ],
  COLOUR_CONTACTS: [
    { value: 'ZERO_POWER', label: 'Zero Power' },
    { value: 'WITH_POWER', label: 'With Power' },
    { value: 'COLOUR_COMBOS', label: 'Colour Combos' },
  ],
  SOLUTION_ACCESSORIES: [
    { value: 'SOLUTION_ACCESSORIES', label: 'Solution / Accessories' },
  ],
};

const STARTER_CREATED_AT = new Date().toISOString();
const STARTER_DESCRIPTION = 'Confirm prescription, pack size, and availability with our optical team.';

export const CONTACT_LENS_STARTER_PRODUCTS: ContactLensProduct[] = [
  {
    id: 'starter-distance-power',
    contactLensCode: 'CL-STARTER-DISTANCE',
    name: 'Clear Daily Contact Lenses',
    brand: '',
    description: STARTER_DESCRIPTION,
    contactLensGroup: 'CLEAR_CONTACTS',
    contactLensSubType: 'DISTANCE_POWER',
    priceInr: 499,
    imageUrl: '/images/contact-lenses/clear-distance-power.jpg',
    imageStoragePath: '',
    stockStatus: 'AVAILABLE',
    published: true,
    createdAt: STARTER_CREATED_AT,
    isNewArrival: false,
    isBestSeller: false,
    isStarter: true,
  },
  {
    id: 'starter-toric-cylindrical',
    contactLensCode: 'CL-STARTER-TORIC',
    name: 'Toric Contact Lenses',
    brand: '',
    description: STARTER_DESCRIPTION,
    contactLensGroup: 'CLEAR_CONTACTS',
    contactLensSubType: 'TORIC_CYLINDRICAL',
    priceInr: 999,
    imageUrl: '/images/contact-lenses/clear-toric-cylindrical.jpg',
    imageStoragePath: '',
    stockStatus: 'AVAILABLE',
    published: true,
    createdAt: STARTER_CREATED_AT,
    isNewArrival: false,
    isBestSeller: false,
    isStarter: true,
  },
  {
    id: 'starter-multi-focal',
    contactLensCode: 'CL-STARTER-MULTIFOCAL',
    name: 'Multi-Focal Contact Lenses',
    brand: '',
    description: STARTER_DESCRIPTION,
    contactLensGroup: 'CLEAR_CONTACTS',
    contactLensSubType: 'MULTI_FOCAL',
    priceInr: 1299,
    imageUrl: '/images/contact-lenses/clear-multifocal.jpg',
    imageStoragePath: '',
    stockStatus: 'AVAILABLE',
    published: true,
    createdAt: STARTER_CREATED_AT,
    isNewArrival: false,
    isBestSeller: false,
    isStarter: true,
  },
  {
    id: 'starter-colour-zero-power',
    contactLensCode: 'CL-STARTER-COLOUR-ZERO',
    name: 'Colour Contact Lenses — Zero Power',
    brand: '',
    description: STARTER_DESCRIPTION,
    contactLensGroup: 'COLOUR_CONTACTS',
    contactLensSubType: 'ZERO_POWER',
    priceInr: 399,
    imageUrl: '/images/contact-lenses/colour-zero-power.jpg',
    imageStoragePath: '',
    stockStatus: 'AVAILABLE',
    published: true,
    createdAt: STARTER_CREATED_AT,
    isNewArrival: false,
    isBestSeller: false,
    isStarter: true,
  },
  {
    id: 'starter-colour-with-power',
    contactLensCode: 'CL-STARTER-COLOUR-POWER',
    name: 'Colour Contact Lenses — With Power',
    brand: '',
    description: STARTER_DESCRIPTION,
    contactLensGroup: 'COLOUR_CONTACTS',
    contactLensSubType: 'WITH_POWER',
    priceInr: 599,
    imageUrl: '/images/contact-lenses/colour-with-power.jpg',
    imageStoragePath: '',
    stockStatus: 'AVAILABLE',
    published: true,
    createdAt: STARTER_CREATED_AT,
    isNewArrival: false,
    isBestSeller: false,
    isStarter: true,
  },
  {
    id: 'starter-colour-combos',
    contactLensCode: 'CL-STARTER-COLOUR-COMBOS',
    name: 'Colour Contact Lens Combos',
    brand: '',
    description: STARTER_DESCRIPTION,
    contactLensGroup: 'COLOUR_CONTACTS',
    contactLensSubType: 'COLOUR_COMBOS',
    priceInr: 799,
    imageUrl: '/images/contact-lenses/colour-combos.jpg',
    imageStoragePath: '',
    stockStatus: 'AVAILABLE',
    published: true,
    createdAt: STARTER_CREATED_AT,
    isNewArrival: false,
    isBestSeller: false,
    isStarter: true,
  },
  {
    id: 'starter-solution-accessories',
    contactLensCode: 'CL-STARTER-CARE',
    name: 'Lens Care & Accessories',
    brand: '',
    description: STARTER_DESCRIPTION,
    contactLensGroup: 'SOLUTION_ACCESSORIES',
    contactLensSubType: 'SOLUTION_ACCESSORIES',
    priceInr: 249,
    imageUrl: '/images/contact-lenses/lens-care-solution.svg',
    imageStoragePath: '',
    stockStatus: 'AVAILABLE',
    published: true,
    createdAt: STARTER_CREATED_AT,
    isNewArrival: false,
    isBestSeller: false,
    isStarter: true,
  },
];

export interface ContactLensProduct {
  id: string;
  contactLensCode: string;
  name: string;
  brand: string;
  description: string;
  contactLensGroup: ContactLensGroup;
  contactLensSubType: ContactLensSubType;
  priceInr: number;
  imageUrl: string;
  imageStoragePath: string;
  stockStatus: 'AVAILABLE' | 'UNAVAILABLE';
  published: boolean;
  createdAt: string;
  isNewArrival: boolean;
  isBestSeller: boolean;
  isStarter: boolean;
}

export interface PublishedContactLensCatalog {
  products: ContactLensProduct[];
  suppressedStarterSubtypes: string[];
}

export function contactLensSubtypeKey(group: ContactLensGroup, subtype: ContactLensSubType): string {
  return `${group}:${subtype}`;
}

export function contactLensFallbackSuppressionId(
  group: ContactLensGroup,
  subtype: ContactLensSubType,
): string {
  return `contact-lens-starter-hidden-${group.toLowerCase()}-${subtype.toLowerCase()}`;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
}

function contactLensCollectionTags(record: DocumentData): string[] {
  return ['collections', 'collectionTags', 'tags'].flatMap((key) => {
    const value = record[key];
    if (typeof value === 'string') return [value.toLowerCase()];
    if (!Array.isArray(value)) return [];
    return value.map((tag: unknown) => {
      if (typeof tag === 'string') return tag.toLowerCase();
      if (!tag || typeof tag !== 'object') return '';
      const item = tag as Record<string, unknown>;
      return text(item.tag ?? item.label ?? item.name).toLowerCase();
    });
  });
}

function isRecentContactLens(createdAt: string): boolean {
  const timestamp = Date.parse(createdAt);
  if (!Number.isFinite(timestamp)) return false;
  const age = Date.now() - timestamp;
  return age >= 0 && age <= 30 * 24 * 60 * 60 * 1000;
}

export function isContactLensGroup(value: unknown): value is ContactLensGroup {
  return CONTACT_LENS_GROUP_OPTIONS.some((option) => option.value === value);
}

export function normalizeContactLensSubType(value: unknown): ContactLensSubType | null {
  const key = text(value).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const aliases: Record<string, ContactLensSubType> = {
    DISTANCEPOWER: 'DISTANCE_POWER',
    TORIC: 'TORIC_CYLINDRICAL',
    TORICCYL: 'TORIC_CYLINDRICAL',
    TORICCYLINDRICAL: 'TORIC_CYLINDRICAL',
    CYLINDRICAL: 'TORIC_CYLINDRICAL',
    MULTIFOCAL: 'MULTI_FOCAL',
    ALLPOWER: 'ALL_POWERS',
    ALLPOWERS: 'ALL_POWERS',
    ZEROPOWER: 'ZERO_POWER',
    WITHPOWER: 'WITH_POWER',
    COLOURCOMBOS: 'COLOUR_COMBOS',
    COLORCOMBOS: 'COLOUR_COMBOS',
    SOLUTIONACCESSORIES: 'SOLUTION_ACCESSORIES',
  };
  return aliases[key] ?? null;
}

export function isContactLensCatalogItem(record: DocumentData): boolean {
  return text(record.catalogType).toUpperCase().replace(/[^A-Z]/g, '') === 'CONTACTLENS'
    || text(record.productType).toUpperCase().replace(/[^A-Z]/g, '') === 'CONTACTLENS';
}

export function mapContactLensRecord(
  record: DocumentData & { id: string },
): ContactLensProduct | null {
  if (!isContactLensCatalogItem(record)) return null;
  const groupValue = record.contactLensGroup;
  if (!isContactLensGroup(groupValue)) return null;
  const subTypeValue = normalizeContactLensSubType(record.contactLensSubType);
  const subtype = CONTACT_LENS_SUBTYPE_OPTIONS[groupValue]
    .find((option) => option.value === subTypeValue);
  if (!subtype) return null;

  const name = text(record.name ?? record.title);
  const priceInr = Number(record.priceInr ?? record.price);
  if (!name || !Number.isFinite(priceInr) || priceInr < 0) return null;

  const createdAtValue = record.createdAt;
  const createdAt = createdAtValue instanceof Date
    ? createdAtValue.toISOString()
    : typeof createdAtValue === 'string'
      ? createdAtValue
      : createdAtValue && typeof createdAtValue === 'object'
        && 'toDate' in createdAtValue
        && typeof createdAtValue.toDate === 'function'
        ? createdAtValue.toDate().toISOString()
        : '1970-01-01T00:00:00.000Z';
  const collectionTags = contactLensCollectionTags(record);

  return {
    id: record.id,
    contactLensCode: text(record.contactLensCode ?? record.sku),
    name,
    brand: text(record.brand),
    description: text(record.description),
    contactLensGroup: groupValue,
    contactLensSubType: subtype.value,
    priceInr,
    imageUrl: text(record.imageUrl),
    imageStoragePath: text(record.imageStoragePath),
    stockStatus: record.stockStatus === 'UNAVAILABLE' ? 'UNAVAILABLE' : 'AVAILABLE',
    published: record.published === true,
    createdAt,
    isNewArrival: typeof record.isNewArrival === 'boolean'
      ? record.isNewArrival
      : typeof record.newArrival === 'boolean'
        ? record.newArrival
        : collectionTags.includes('new arrivals') || isRecentContactLens(createdAt),
    isBestSeller: typeof record.isBestSeller === 'boolean'
      ? record.isBestSeller
      : typeof record.bestSeller === 'boolean'
        ? record.bestSeller
        : collectionTags.includes('best sellers'),
    isStarter: false,
  };
}

export function mapPublishedContactLensDocument(
  document: QueryDocumentSnapshot<DocumentData>,
): ContactLensProduct | null {
  return mapContactLensRecord({ ...document.data(), id: document.id });
}

export function subscribePublishedContactLensProducts(
  onProducts: (catalog: PublishedContactLensCatalog) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'products'), where('published', '==', true)),
    (snapshot) => {
      const documents = snapshot.docs.map((document) => ({
        document,
        record: document.data(),
      }));
      const suppressedStarterSubtypes = documents
        .filter(({ record }) => record.starterFallbackDisabled === true)
        .flatMap(({ record }) => {
          const group = record.contactLensGroup;
          if (!isContactLensGroup(group)) return [];
          const subtypeValue = normalizeContactLensSubType(record.contactLensSubType);
          const subtype = CONTACT_LENS_SUBTYPE_OPTIONS[group]
            .find((option) => option.value === subtypeValue);
          return subtype ? [contactLensSubtypeKey(group, subtype.value)] : [];
        });
      onProducts({
        products: documents
        .map(({ document }) => mapPublishedContactLensDocument(document))
        .filter((product): product is ContactLensProduct => product !== null),
        suppressedStarterSubtypes,
      });
    },
    onError,
  );
}
