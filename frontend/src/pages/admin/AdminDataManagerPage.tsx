import { useEffect, useMemo, useState } from 'react';
import { sendPasswordResetEmail } from 'firebase/auth';
import type { ChangeEvent } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  type DocumentData,
} from 'firebase/firestore';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/context/AuthContext';
import { buildCampLocationUrl, isGoogleMapsLocationUrl } from '@/lib/community-camps';
import { resolvePublicImageUrl } from '@/data/doctors';
import { MediaUploadField } from '@/components/admin/MediaUploadField';
import { formatFirebaseError, logFirebaseError } from '@/lib/firebase-error';
import { auth, db, isFirebaseConfigured } from '@/lib/firebase';

type ModuleKey =
  | 'dashboard'
  | 'frames'
  | 'customers'
  | 'passwordResets'
  | 'orders'
  | 'visits'
  | 'appointments'
  | 'camps'
  | 'doctors'
  | 'videos'
  | 'lenses'
  | 'offers'
  | 'enquiries'
  | 'settings';

type FieldKind = 'text' | 'textarea' | 'number' | 'url' | 'date' | 'select' | 'checkbox';
interface FieldDefinition {
  key: string;
  label: string;
  kind?: FieldKind;
  required?: boolean;
  options?: string[];
  defaultValue?: string | boolean;
}

interface ModuleDefinition {
  key: ModuleKey;
  label: string;
  collection?: string;
  legacyCollections?: string[];
  columns?: string[];
  fields?: FieldDefinition[];
  statusField?: string;
  statusOptions?: string[];
  secondaryStatusField?: string;
  secondaryStatusOptions?: string[];
  readOnly?: boolean;
}

const definitions: ModuleDefinition[] = [
  { key: 'dashboard', label: 'Overview' },
  {
    key: 'frames',
    label: 'Frames',
    collection: 'frames',
    legacyCollections: ['products'],
    columns: ['frameCode', 'name', 'categoryName', 'frameShape', 'frameColour', 'frameOnlyPriceInr', 'published', 'isFeatured'],
    fields: [
      { key: 'frameCode', label: 'Frame Code', required: true },
      { key: 'name', label: 'Title', required: true },
      { key: 'brand', label: 'Brand' },
      { key: 'categoryName', label: 'Audience Category', kind: 'select', required: true, options: ['Men', 'Women', 'Kids', 'Unisex'] },
      { key: 'category', label: 'Eyewear Category', kind: 'select', required: true, options: ['Eyeglasses', 'Sunglasses'] },
      { key: 'audience', label: 'Audience', kind: 'select', required: true, options: ['MEN', 'WOMEN', 'KIDS', 'UNISEX'], defaultValue: 'UNISEX' },
      { key: 'eyewearType', label: 'Type', kind: 'select', required: true, options: ['EYEGLASSES', 'SUNGLASSES', 'PRESCRIPTION_FRAMES', 'FASHION_FRAMES'], defaultValue: 'EYEGLASSES' },
      { key: 'frameShape', label: 'Shape', required: true },
      { key: 'frameColour', label: 'Color', required: true },
      { key: 'frameMaterial', label: 'Frame Material', defaultValue: 'Acetate' },
      { key: 'frameOnlyPriceInr', label: 'Frame-only price (INR)', kind: 'number', required: true },
      { key: 'imageUrl', label: 'Image URL', kind: 'url', required: true },
      { key: 'description', label: 'Description', kind: 'textarea' },
      { key: 'stockStatus', label: 'Availability', kind: 'select', options: ['AVAILABLE', 'UNAVAILABLE'], defaultValue: 'AVAILABLE' },
      { key: 'published', label: 'Active / Published', kind: 'checkbox', defaultValue: true },
      { key: 'isFeatured', label: 'Featured', kind: 'checkbox' },
    ],
  },
  {
    key: 'customers',
    label: 'Customers',
    collection: 'users',
    columns: ['fullName', 'phone', 'role', 'status', 'createdAt'],
    statusField: 'status',
    statusOptions: ['active', 'ACTIVE', 'DISABLED'],
  },
  {
    key: 'passwordResets',
    label: 'Password reset requests',
    collection: 'passwordResetRequests',
    columns: ['fullName', 'phone', 'status', 'createdAt'],
    readOnly: true,
  },
  {
    key: 'orders',
    label: 'Frame-only orders',
    collection: 'orders',
    legacyCollections: ['frameOnlyOrders'],
    columns: ['userId', 'customerName', 'customerPhone', 'items', 'productName', 'frameCode', 'quantity', 'totalAmount', 'totalInr', 'handoverMethod', 'deliveryMethod', 'fulfilmentMethod', 'deliveryAddress', 'landmark', 'paymentMethod', 'paymentStatus', 'status', 'createdAt'],
    statusField: 'status',
    statusOptions: ['RECEIVED', 'CONFIRMED', 'PROCESSING', 'READY_FOR_HANDOVER', 'COMPLETED', 'CANCELLED'],
    secondaryStatusField: 'paymentStatus',
    secondaryStatusOptions: ['PENDING', 'PAID'],
  },
  {
    key: 'visits',
    label: 'Showroom visits',
    collection: 'showroom_visits',
    legacyCollections: ['showroomBookings'],
    columns: ['userId', 'customerName', 'customerPhone', 'note', 'frames', 'preferredDate', 'preferredTime', 'requestedVisitDate', 'requestedTime', 'status', 'createdAt'],
    statusField: 'status',
    statusOptions: ['NEW_REQUEST', 'CONFIRMED', 'COMPLETED', 'CANCELLED'],
  },
  {
    key: 'appointments',
    label: 'Eye checkups',
    collection: 'appointments',
    columns: ['userId', 'patientName', 'customerName', 'phone', 'customerPhone', 'requestedDate', 'timeSlot', 'notes', 'reason', 'status', 'createdAt'],
    statusField: 'status',
    statusOptions: ['REQUESTED', 'CONFIRMED', 'COMPLETED', 'CANCELLED'],
  },
  {
    key: 'camps',
    label: 'Community camps',
    collection: 'eye_camps',
    columns: ['campTitle', 'campType', 'organizerName', 'date', 'timings', 'fullAddress', 'landmark', 'mapLink', 'bannerImageUrl', 'status', 'visible', 'createdAt'],
    statusField: 'status',
    statusOptions: ['LIVE NOW', 'UPCOMING', 'ENDED'],
    fields: [
      { key: 'campTitle', label: 'Camp Title', required: true },
      { key: 'campType', label: 'Camp Type / Host', kind: 'select', required: true, options: ['Eye Metro Optics Showroom', 'Community / Local Camp'], defaultValue: 'Community / Local Camp' },
      { key: 'organizerName', label: 'Organizer Name', required: true },
      { key: 'date', label: 'Date', kind: 'date', required: true },
      { key: 'timings', label: 'Camp Timings', required: true, defaultValue: '10:00 AM – 4:00 PM' },
      { key: 'fullAddress', label: 'Full Address', kind: 'textarea', required: true },
      { key: 'landmark', label: 'Landmark' },
      { key: 'mapLink', label: 'Google Maps Location Link (optional)', kind: 'url' },
      { key: 'bannerImageUrl', label: 'Camp Banner Image URL (optional)', kind: 'url' },
      { key: 'status', label: 'Status', kind: 'select', required: true, options: ['LIVE NOW', 'UPCOMING', 'ENDED'], defaultValue: 'UPCOMING' },
      { key: 'shortDetails', label: 'Short Details', kind: 'textarea', required: true },
      { key: 'visible', label: 'Visible on Homepage', kind: 'checkbox', defaultValue: true },
    ],
  },
  {
    key: 'doctors',
    label: 'Doctors',
    collection: 'doctors',
    columns: ['name', 'specialization', 'photoUrl', 'published'],
    fields: [
      { key: 'name', label: 'Name', required: true },
      { key: 'intro', label: 'Introduction', kind: 'textarea' },
      { key: 'specialization', label: 'Specialization', required: true },
      { key: 'photoUrl', label: 'Photo URL or /public/... path' },
      { key: 'published', label: 'Show on website', kind: 'checkbox', defaultValue: true },
    ],
  },
  {
    key: 'videos',
    label: 'Video gallery',
    collection: 'videos',
    columns: ['title', 'category', 'platform', 'videoUrl', 'published'],
    fields: [
      { key: 'title', label: 'Title', required: true },
      { key: 'description', label: 'Description', kind: 'textarea' },
      { key: 'category', label: 'Video type', kind: 'select', required: true, options: ['SHOWROOM', 'FRAME', 'PROMO'], defaultValue: 'SHOWROOM' },
      { key: 'platform', label: 'Platform', kind: 'select', required: true, options: ['YOUTUBE', 'INSTAGRAM', 'UPLOAD'], defaultValue: 'YOUTUBE' },
      { key: 'videoUrl', label: 'Video URL', kind: 'url', required: true },
      { key: 'thumbnailUrl', label: 'Thumbnail URL or /public/... path' },
      { key: 'published', label: 'Published', kind: 'checkbox', defaultValue: true },
    ],
  },
  {
    key: 'lenses',
    label: 'Prescription & lenses',
    collection: 'lenses',
    columns: ['title', 'description', 'priceInr', 'imageUrl', 'published'],
    fields: [
      { key: 'title', label: 'Lens title', required: true },
      { key: 'description', label: 'Prescription / coating highlights', kind: 'textarea', required: true },
      { key: 'priceInr', label: 'Starting price (₹)', kind: 'number', required: true },
      { key: 'imageUrl', label: 'Lens photo URL or /public/... path' },
      { key: 'published', label: 'Published on storefront', kind: 'checkbox', defaultValue: true },
    ],
  },
  {
    key: 'offers',
    label: 'Offers',
    collection: 'offers',
    columns: ['title', 'description', 'startsAt', 'endsAt', 'active'],
    fields: [
      { key: 'title', label: 'Offer title', required: true },
      { key: 'description', label: 'Description', kind: 'textarea', required: true },
      { key: 'startsAt', label: 'Starts', kind: 'date', required: true },
      { key: 'endsAt', label: 'Ends', kind: 'date', required: true },
      { key: 'active', label: 'Active', kind: 'checkbox' },
    ],
  },
  {
    key: 'enquiries',
    label: 'Contact enquiries',
    collection: 'enquiries',
    columns: ['fullName', 'phone', 'message', 'status', 'createdAt'],
    statusField: 'status',
    statusOptions: ['new', 'contacted', 'resolved'],
  },
  {
    key: 'settings',
    label: 'Showroom settings',
    collection: 'showroomSettings',
    columns: [],
    fields: [
      { key: 'showroomName', label: 'Showroom name', required: true, defaultValue: 'Eye Metro Optics' },
      { key: 'address', label: 'Address', kind: 'textarea', required: true, defaultValue: 'Plot No. 15/A/1, Road No. 10, Near Dr. Sangram Clinic, Baiganwadi, Govandi, Mumbai - 400 043' },
      { key: 'landmark', label: 'Landmark' },
      { key: 'contactNumber', label: 'Phone' },
      { key: 'openingHours', label: 'Opening hours', kind: 'textarea' },
      { key: 'whatsappBusinessLink', label: 'WhatsApp link', kind: 'url' },
      { key: 'googleMapsQuery', label: 'Google Maps query' },
      { key: 'googleMapsEmbedUrl', label: 'Google Maps embed URL', kind: 'url' },
    ],
  },
];

const metricCollections = [
  { key: 'frames', label: 'Frames', collections: ['frames', 'products'] },
  { key: 'orders', label: 'Orders', collections: ['orders', 'frameOnlyOrders'] },
  { key: 'visits', label: 'Showroom visits', collections: ['showroom_visits', 'showroomBookings'] },
  { key: 'appointments', label: 'Eye checkups', collections: ['appointments'] },
  { key: 'enquiries', label: 'Enquiries', collections: ['enquiries'] },
  { key: 'camps', label: 'Eye camps', collections: ['eye_camps'] },
] as const;

const defaultAddress = 'Plot No. 15/A/1, Road No. 10, Near Dr. Sangram Clinic, Baiganwadi, Govandi, Mumbai - 400 043';
const fieldClass = 'h-10 w-full rounded-xl border border-ivory-300 bg-white px-3 text-sm text-charcoal-950 focus:border-bronze-600 focus:outline-none focus:ring-2 focus:ring-bronze-600/15';

function displayValue(value: unknown): string {
  if (value == null || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object' && 'toDate' in value && typeof value.toDate === 'function') {
    return (value.toDate() as Date).toLocaleString();
  }
  if (Array.isArray(value)) return value.map((item) => {
    if (item && typeof item === 'object') {
      const record = item as Record<string, unknown>;
      return String(record.frameCode ?? record.name ?? record.productId ?? JSON.stringify(record));
    }
    return String(item);
  }).join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function formatCurrency(value: unknown): string {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amount)
    : displayValue(value);
}

function initialValues(fields: FieldDefinition[], data?: DocumentData): Record<string, string | boolean> {
  return Object.fromEntries(fields.map((field) => {
    let value = data?.[field.key];
    if (value == null && field.key === 'address') value = data?.addressDisplay;
    if (value == null && field.key === 'landmark') value = data?.landmarkDisplay;
    if (value == null && field.key === 'contactNumber') value = data?.phoneDisplay;
    if (value == null && field.key === 'openingHours') value = data?.hoursDisplay;
    if (value == null && field.key === 'whatsappBusinessLink') value = data?.whatsappLink;
    if (value == null && field.key === 'imageUrl' && Array.isArray(data?.images)) {
      value = (data.images[0] as Record<string, unknown> | undefined)?.imageUrl;
    }
    if (field.kind === 'checkbox') return [field.key, typeof value === 'boolean' ? value : field.defaultValue === true];
    if (field.kind === 'date' && value && typeof value === 'object' && 'toDate' in value) {
      return [field.key, (value.toDate() as Date).toISOString().slice(0, 10)];
    }
    if (field.kind === 'date' && typeof value === 'string') return [field.key, value.slice(0, 10)];
    return [field.key, value == null ? String(field.defaultValue ?? '') : displayValue(value)];
  }));
}

interface AdminDataManagerPageProps {
  compact?: boolean;
  initialKey?: ModuleKey;
}

export function AdminDataManagerPage({ compact = false, initialKey }: AdminDataManagerPageProps = {}) {
  const navigate = useNavigate();
  const { user, profile, adminVerified, logout, loading: authLoading } = useAuth();
  const isAuthorizedAdmin = adminVerified && !!user && user.uid === profile?.uid && profile?.role === 'ADMIN';
  const [activeKey, setActiveKey] = useState<ModuleKey>(initialKey ?? 'dashboard');
  const [records, setRecords] = useState<Array<DocumentData & { id: string }>>([]);
  const [metrics, setMetrics] = useState<Record<string, number>>({});
  const [dataLoading, setDataLoading] = useState(false);
  const [error, setError] = useState('');
  const [retryToken, setRetryToken] = useState(0);
  const [notice, setNotice] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [resetBusyId, setResetBusyId] = useState<string | null>(null);
  const [temporaryPassword, setTemporaryPassword] = useState('');

  const activeModule = definitions.find((item) => item.key === activeKey) ?? definitions[0];
  const fields = activeModule.fields ?? [];
  const sortedRecords = useMemo(
    () => [...records].sort((a, b) => displayValue(b.createdAt).localeCompare(displayValue(a.createdAt))),
    [records],
  );
  const pendingCount = useMemo(
    () => records.filter((record) => {
      const status = String(activeModule.statusField ? record[activeModule.statusField] ?? '' : '').trim().toUpperCase().replace(/[\s-]+/g, '_');
      return ['NEW', 'NEW_REQUEST', 'PENDING', 'REQUESTED'].includes(status)
        || record.published === false
        || record.visible === false;
    }).length,
    [activeModule.statusField, records],
  );
  const activeCount = useMemo(
    () => records.filter((record) => {
      const status = String(activeModule.statusField ? record[activeModule.statusField] ?? '' : '').trim().toUpperCase().replace(/[\s-]+/g, '_');
      return ['ACTIVE', 'CONFIRMED', 'COMPLETED', 'PROCESSING', 'READY_FOR_HANDOVER', 'CONTACTED', 'RESOLVED', 'LIVE', 'LIVE_NOW', 'UPCOMING'].includes(status)
        || record.published === true
        || record.active === true
        || record.isActive === true
        || record.visible === true;
    }).length,
    [activeModule.statusField, records],
  );

  useEffect(() => {
    if (initialKey) setActiveKey(initialKey);
  }, [initialKey]);

  useEffect(() => {
    if (!isAuthorizedAdmin || !isFirebaseConfigured) return;
    const counts = new Map<string, number>();
    const collectionNames = metricCollections.flatMap((metric) => metric.collections);
    const loadedCollections = new Set<string>();
    const unsubscribers: Array<() => void> = [];
    let active = true;
    const timeout = window.setTimeout(() => {
      if (active && loadedCollections.size < collectionNames.length) {
        setError((current) => current || 'Admin summary counts are taking too long to load. Check your connection and retry.');
      }
    }, 15_000);
    const finishCollection = (name: string) => {
      loadedCollections.add(name);
      if (loadedCollections.size === collectionNames.length) window.clearTimeout(timeout);
    };
    const handleMetricError = (name: string, label: string, metricError: unknown) => {
      if (!active) return;
      logFirebaseError(`Could not load Admin metric for ${name}`, metricError);
      setError(formatFirebaseError(metricError, `Could not load ${label.toLowerCase()} count.`));
      finishCollection(name);
    };

    metricCollections.forEach((metric) => {
      metric.collections.forEach((name) => {
        try {
          const unsubscribe = onSnapshot(
            collection(db, name),
            (snapshot) => {
              if (!active) return;
              try {
                counts.set(name, snapshot.size);
                setMetrics((current) => ({
                  ...current,
                  [metric.key]: metric.collections.reduce(
                    (total, collectionName) => total + (counts.get(collectionName) ?? 0),
                    0,
                  ),
                }));
              } catch (snapshotError) {
                handleMetricError(name, metric.label, snapshotError);
              } finally {
                finishCollection(name);
              }
            },
            (snapshotError) => handleMetricError(name, metric.label, snapshotError),
          );
          unsubscribers.push(unsubscribe);
        } catch (metricError) {
          handleMetricError(name, metric.label, metricError);
        }
      });
    });

    if (loadedCollections.size === collectionNames.length) window.clearTimeout(timeout);
    return () => {
      active = false;
      window.clearTimeout(timeout);
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [isAuthorizedAdmin, profile, retryToken]);

  useEffect(() => {
    if (!isAuthorizedAdmin || !isFirebaseConfigured) return;
    if (activeKey === 'dashboard') return;
    let active = true;
    setDataLoading(true);
    setError('');
    if (activeKey === 'settings') {
      let unsubscribe: (() => void) | undefined;
      const timeout = window.setTimeout(() => {
        if (!active) return;
        setError('Showroom settings are taking too long to load. Check your connection and retry.');
        setDataLoading(false);
      }, 15_000);
      const handleSettingsError = (settingsError: unknown) => {
        if (!active) return;
        logFirebaseError('Could not load showroom settings', settingsError);
        setError(formatFirebaseError(settingsError, 'Showroom settings could not be loaded.'));
        setDataLoading(false);
        window.clearTimeout(timeout);
      };
      try {
        unsubscribe = onSnapshot(
          doc(db, 'showroomSettings', 'current'),
          (snapshot) => {
            if (!active) return;
            try {
              const data = snapshot.exists() ? snapshot.data() : {
                showroomName: 'Eye Metro Optics',
                addressDisplay: defaultAddress,
                googleMapsQuery: defaultAddress,
              };
              setValues(initialValues(activeModule.fields ?? [], data));
            } catch (snapshotError) {
              handleSettingsError(snapshotError);
            } finally {
              setDataLoading(false);
              window.clearTimeout(timeout);
            }
          },
          handleSettingsError,
        );
      } catch (settingsError) {
        handleSettingsError(settingsError);
      }
      return () => {
        active = false;
        window.clearTimeout(timeout);
        unsubscribe?.();
      };
    }
    if (!activeModule.collection) {
      setDataLoading(false);
      return;
    }
    const collectionNames = [activeModule.collection, ...(activeModule.legacyCollections ?? [])];
    const recordsByCollection = new Map<string, Array<DocumentData & { id: string; _collection: string }>>();
    const loadedCollections = new Set<string>();
    const unsubscribers: Array<() => void> = [];
    const timeout = window.setTimeout(() => {
      if (!active) return;
      const missing = collectionNames.filter((name) => !loadedCollections.has(name));
      if (missing.length) {
        setError(`Timed out loading ${activeModule.label.toLowerCase()}. Check your connection and retry.`);
        missing.forEach((name) => loadedCollections.add(name));
        setDataLoading(false);
      }
    }, 15_000);
    const finishCollection = (name: string) => {
      loadedCollections.add(name);
      if (loadedCollections.size === collectionNames.length) {
        setDataLoading(false);
        window.clearTimeout(timeout);
      }
    };
    const handleRecordsError = (name: string, snapshotError: unknown) => {
      if (!active) return;
      logFirebaseError(`Could not load Admin records from ${name}`, snapshotError);
      setError(formatFirebaseError(snapshotError, `${activeModule.label} could not be loaded.`));
      finishCollection(name);
    };

    collectionNames.forEach((name) => {
      try {
        const unsubscribe = onSnapshot(
          collection(db, name),
          (snapshot) => {
            if (!active) return;
            try {
              recordsByCollection.set(name, snapshot.docs.map((item) => ({
                ...item.data(),
                id: item.id,
                _collection: name,
              })));
              setRecords(collectionNames.flatMap((collectionName) => recordsByCollection.get(collectionName) ?? []));
            } catch (snapshotError) {
              handleRecordsError(name, snapshotError);
            } finally {
              finishCollection(name);
            }
          },
          (snapshotError) => handleRecordsError(name, snapshotError),
        );
        unsubscribers.push(unsubscribe);
      } catch (snapshotError) {
        handleRecordsError(name, snapshotError);
      }
    });

    if (loadedCollections.size === collectionNames.length) {
      setDataLoading(false);
      window.clearTimeout(timeout);
    }
    return () => {
      active = false;
      window.clearTimeout(timeout);
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [activeKey, activeModule, isAuthorizedAdmin, profile, retryToken]);

  if (authLoading) return <div className="container-editorial py-16 text-center text-sm text-charcoal-600">Verifying access...</div>;
  if (!isAuthorizedAdmin) {
    return <div className="container-editorial py-16 text-center text-sm text-charcoal-600">Access is restricted. <Button className="ml-3" onClick={() => navigate('/login')}>Login</Button></div>;
  }

  const retryLoading = () => {
    setError('');
    setDataLoading(activeKey !== 'dashboard');
    setRetryToken((token) => token + 1);
  };
  const switchAccount = async () => {
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch (logoutError) {
      logFirebaseError('Could not sign out Admin user to switch accounts', logoutError);
      setError(formatFirebaseError(logoutError, 'Sign out could not be completed. Please try again.'));
    }
  };

  const beginCreate = () => {
    setEditingId(null);
    setValues(initialValues(fields));
    setFormOpen(true);
    setError('');
    setNotice('');
  };

  const beginEdit = (record: DocumentData & { id: string }) => {
    setEditingId(`${record._collection ?? activeModule.collection}/${record.id}`);
    setValues(initialValues(fields, record));
    setFormOpen(true);
    setError('');
    setNotice('');
  };

  const save = async () => {
    setError('');
    setNotice('');
    try {
      if (!activeModule.collection) throw new Error('This section cannot be edited.');
      const currentRecord = editingId
        ? records.find((record) => `${record._collection ?? activeModule.collection}/${record.id}` === editingId)
        : undefined;
      if (editingId && !currentRecord) throw new Error('This record is no longer available. Reload the section and try again.');
      const body: DocumentData = currentRecord
        ? Object.fromEntries(Object.entries(currentRecord).filter(([key]) => key !== 'id' && key !== '_collection'))
        : {};
      const targetCollection = String(currentRecord?._collection ?? activeModule.collection);
      for (const field of fields) {
        const value = values[field.key];
        if (field.required && (value === '' || value == null)) throw new Error(`${field.label} is required.`);
        if (field.kind === 'checkbox') body[field.key] = value === true;
        else if (field.kind === 'number') {
          const number = Number(value);
          const minimum = activeKey === 'frames' && field.key === 'frameOnlyPriceInr' ? 450 : 0;
          if (!Number.isFinite(number) || number < minimum) {
            throw new Error(minimum ? `${field.label} must be at least ₹${minimum}.` : `Enter a valid ${field.label.toLowerCase()}.`);
          }
          body[field.key] = number;
        } else if (field.kind === 'date') {
          if (typeof value !== 'string' || !value) throw new Error(`${field.label} is required.`);
          body[field.key] = Timestamp.fromDate(new Date(`${value}T00:00:00`));
        } else body[field.key] = typeof value === 'string' ? value.trim() : '';
      }

      if (activeKey === 'frames') {
        const name = String(body.name);
        const frameCode = String(body.frameCode);
        const slug = `${frameCode.toLowerCase()}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
        body.title = name;
        body.slug = slug;
        body.categorySlug = String(body.categoryName).toLowerCase().replace(/\s+/g, '-');
        body.categories = [body.categoryName, body.category];
        body.shape = body.frameShape;
        body.color = body.frameColour;
        body.priceInr = body.frameOnlyPriceInr;
        body.lensesIncluded = false;
        body.colourVariants = [body.frameColour];
        body.images = body.imageUrl
          ? [{ id: `${slug}-front`, imageUrl: body.imageUrl, angleLabel: 'Front', isPrimary: true }]
          : [];
        body.dimensions = { lensWidthMm: 52, bridgeMm: 18, templeLengthMm: 145, frameWidthMm: 138 };
        body.stockStatus = String(body.stockStatus || 'AVAILABLE');
        if (!editingId) {
          body.isNewArrival = false;
          body.isBestSeller = false;
          body.isTrending = false;
          body.isPremium = false;
          body.isRecommended = true;
          body.isSeasonal = false;
          body.hasOffer = false;
          body.popularityScore = 0;
          body.createdAt = serverTimestamp();
        }
      }

      if (activeKey === 'camps') {
        const mapLink = String(body.mapLink ?? '').trim();
        const fullAddress = String(body.fullAddress ?? '').trim();
        const landmark = String(body.landmark ?? '').trim();
        if (mapLink && !isGoogleMapsLocationUrl(mapLink)) {
          throw new Error('Enter a secure Google Maps link or leave it blank to generate directions from the address.');
        }
        body.mapLink = buildCampLocationUrl(mapLink, fullAddress, landmark);
        body.title = body.campTitle;
        body.organizer = body.organizerName;
        body.address = fullAddress;
        body.mapUrl = body.mapLink;
        body.dateTime = body.date;
        if (!editingId && body.visible == null) body.visible = true;
      }

      body.updatedAt = serverTimestamp();
      if (activeKey === 'settings') {
        body.addressDisplay = body.address;
        body.landmarkDisplay = body.landmark;
        body.phoneDisplay = body.contactNumber;
        body.hoursDisplay = body.openingHours;
        body.whatsappLink = body.whatsappBusinessLink;
        await setDoc(doc(db, 'showroomSettings', 'current'), {
          ...body,
          googleMapsQuery: body.googleMapsQuery || defaultAddress,
        }, { merge: true });
      } else if (editingId && currentRecord) {
        await updateDoc(doc(db, targetCollection, currentRecord.id), body);
      } else if (editingId) {
        throw new Error('This record is no longer available. Reload the section and try again.');
      } else {
        body.createdAt = serverTimestamp();
        await addDoc(collection(db, activeModule.collection), body);
      }
      setFormOpen(false);
      setNotice(activeKey === 'settings' ? 'Showroom settings saved.' : editingId ? 'Changes saved.' : 'Item created.');
    } catch (saveError) {
      logFirebaseError(`Could not save Admin ${activeModule.label.toLowerCase()} record`, saveError);
      setError(formatFirebaseError(saveError, 'Changes could not be saved.'));
    }
  };

  const remove = async (record: DocumentData & { id: string }) => {
    const targetCollection = String(record._collection ?? activeModule.collection ?? '');
    if (!targetCollection || !window.confirm(`Delete "${displayValue(record.campTitle ?? record.name ?? record.title ?? record.frameCode ?? record.id)}"?`)) return;
    setError('');
    setNotice('');
    try {
      await deleteDoc(doc(db, targetCollection, record.id));
      setNotice('Item deleted.');
    } catch (deleteError) {
      logFirebaseError(`Could not delete Admin ${activeModule.label.toLowerCase()} record`, deleteError);
      setError(formatFirebaseError(deleteError, 'Item could not be deleted.'));
    }
  };

  const changeStatus = async (record: DocumentData & { id: string }, field: string, value: string) => {
    const targetCollection = String(record._collection ?? activeModule.collection ?? '');
    if (!targetCollection) return;
    setError('');
    setNotice('');
    try {
      await updateDoc(doc(db, targetCollection, record.id), {
        [field]: value === 'true' ? true : value === 'false' ? false : value,
        updatedAt: serverTimestamp(),
      });
      setNotice('Status updated.');
    } catch (updateError) {
      logFirebaseError(`Could not update ${field} on Admin ${activeModule.label.toLowerCase()} record`, updateError);
      setError(formatFirebaseError(updateError, 'Status could not be updated.'));
    }
  };

  const processPasswordReset = async (record: DocumentData & { id: string }) => {
    setError('');
    setNotice('');
    setTemporaryPassword('');
    setResetBusyId(record.id);
    try {
      const email = typeof record.email === 'string' ? record.email.trim() : '';
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error('No recovery email is linked to this customer account.');
      }
      await sendPasswordResetEmail(auth, email);
      setNotice('Password reset email sent. Verify the customer identity before sharing account details.');
    } catch (resetError) {
      logFirebaseError('Admin could not process password reset request', resetError);
      setError(formatFirebaseError(resetError, 'The password reset could not be completed.'));
    } finally {
      setResetBusyId(null);
    }
  };

  const renderField = (field: FieldDefinition) => {
    const value = values[field.key] ?? '';
    if (field.kind === 'checkbox') {
      return (
        <label key={field.key} className="flex items-center gap-3 rounded-xl border border-ivory-300 bg-white px-3 py-2.5 text-sm text-charcoal-800">
          <input checked={value === true} onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.checked }))} type="checkbox" />
          {field.label}
        </label>
      );
    }
    const common = {
      className: fieldClass,
      required: field.required,
      value: String(value),
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
        const nextValue = event.target.value;
        setValues((current) => {
          const next = { ...current, [field.key]: nextValue };
          if (activeKey === 'camps' && field.key === 'campType' && nextValue === 'Eye Metro Optics Showroom') {
            next.organizerName = 'Eye Metro Optics';
            next.fullAddress = defaultAddress;
            next.landmark = 'Baiganwadi, Govandi';
          }
          return next;
        });
      },
    };
    return (
      <label key={field.key} className="block space-y-1.5 text-sm font-medium text-charcoal-800">
        <span className="flex items-center justify-between gap-3">
          <span>{field.label}</span>
          {activeKey === 'doctors' && field.key === 'intro' && String(value).trim() ? (
            <button
              className="text-xs font-semibold text-red-700 hover:underline"
              onClick={() => setValues((current) => ({ ...current, intro: '' }))}
              type="button"
            >
              Clear description
            </button>
          ) : null}
        </span>
        {field.kind === 'textarea' ? (
          <textarea {...common} className={`${fieldClass} min-h-24 py-2.5`} />
        ) : field.kind === 'select' ? (
          <select {...common}>{(field.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}</select>
        ) : (
          <input
            {...common}
            min={activeKey === 'frames' && field.key === 'frameOnlyPriceInr' ? 450 : undefined}
            step={field.kind === 'number' ? 1 : undefined}
            type={field.kind === 'number' ? 'number' : field.kind === 'url' ? 'url' : field.kind === 'date' ? 'date' : 'text'}
          />
        )}
        {activeKey === 'doctors' && field.key === 'photoUrl' ? (
          <>
            <span className="block text-xs font-normal text-charcoal-500">
              Paste an image URL or a path such as /public/images/doctors/photo.jpg. Public-folder paths are resolved automatically.
            </span>
            <div className="mt-3">
              <MediaUploadField
                allowExternalUrl
                folder="doctors"
                kind="image"
                label="Choose photo from device"
                onChange={(url) => setValues((current) => ({ ...current, photoUrl: url }))}
                storagePath=""
                url={String(value)}
              />
            </div>
            {String(value).trim() ? (
              <button
                className="mt-2 inline-flex rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
                onClick={() => setValues((current) => ({ ...current, photoUrl: '' }))}
                type="button"
              >
                Remove photo
              </button>
            ) : null}
            {String(value).trim() ? (
              <img
                alt="Doctor photo preview"
                className="mt-2 h-28 w-28 rounded-2xl border border-ivory-300 bg-ivory-100 object-cover"
                onError={(event) => {
                  event.currentTarget.src = '/images/doctors/doctor-portrait.svg';
                }}
                src={resolvePublicImageUrl(String(value))}
              />
            ) : null}
          </>
        ) : null}
      </label>
    );
  };

  return (
    <main className={compact ? "min-w-0" : "min-h-screen bg-[#FAF7F2]"}>
      <div className={compact ? "rounded-2xl border border-[#E9E4DC] bg-white p-4 sm:p-5" : "container-editorial py-7 sm:py-10"}>
        {!compact ? <header className="flex flex-wrap items-end justify-between gap-4 border-b border-ivory-300 pb-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-bronze-700">Eye Metro Optics</p>
            <h1 className="font-display mt-2 text-3xl font-semibold text-charcoal-950 sm:text-4xl">Showroom Management</h1>
            <p className="mt-1 text-sm text-charcoal-600">Signed in as {profile.fullName}</p>
          </div>
          <Button variant="outline" onClick={async () => {
            setRecords([]);
            setMetrics({});
            try {
              await logout();
              navigate('/login', { replace: true });
            } catch (logoutError) {
              logFirebaseError('Could not sign out Admin user', logoutError);
              setError(formatFirebaseError(logoutError, 'Logout could not be completed. Please try again.'));
            }
          }}>Logout</Button>
        </header> : null}

        <div className={compact ? "grid gap-4" : "mt-6 grid gap-6 lg:grid-cols-[230px_minmax(0,1fr)]"}>
          {!compact ? <nav aria-label="Management sections" className="flex gap-2 overflow-x-auto pb-2 lg:block lg:space-y-1 lg:overflow-visible">
            {definitions.map((item) => (
              <button
                key={item.key}
                className={`shrink-0 rounded-xl px-4 py-2.5 text-left text-sm font-medium transition lg:block lg:w-full ${
                  activeKey === item.key ? 'bg-charcoal-900 text-ivory-50' : 'text-charcoal-700 hover:bg-ivory-200'
                }`}
                onClick={() => { setActiveKey(item.key); setFormOpen(false); setNotice(''); setError(''); setTemporaryPassword(''); }}
                type="button"
              >
                {item.label}
              </button>
            ))}
          </nav> : null}

          <section className="min-w-0">
            {error ? (
              <div role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                <span className="min-w-0 flex-1">{error}</span>
                <div className="flex shrink-0 gap-2">
                  <button
                    className="rounded-full border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-900 hover:bg-red-100"
                    onClick={retryLoading}
                    type="button"
                  >
                    Retry
                  </button>
                  <button
                    className="rounded-full border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-900 hover:bg-red-100"
                    onClick={() => void switchAccount()}
                    type="button"
                  >
                    Sign Out / Switch Account
                  </button>
                </div>
              </div>
            ) : null}
            {activeKey === 'dashboard' ? (
              <>
                <div>
                  <h2 className="font-display text-2xl font-semibold text-charcoal-950">Overview</h2>
                  <p className="mt-1 text-sm text-charcoal-600">Live Firestore totals across your storefront.</p>
                </div>
                <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {metricCollections.map(({ key, label }) => (
                    <button key={key} onClick={() => setActiveKey(key)} className="rounded-2xl border border-ivory-300 bg-white p-5 text-left shadow-subtle transition hover:border-bronze-500">
                      <p className="text-sm text-charcoal-600">{label}</p>
                      <p className="font-display mt-2 text-3xl font-semibold text-charcoal-950">{metrics[key] ?? '—'}</p>
                    </button>
                  ))}
                </div>
                <div className="mt-5 rounded-2xl border border-ivory-300 bg-white p-5">
                  <h3 className="font-display text-xl font-semibold text-charcoal-950">Quick actions</h3>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button onClick={() => {
                      setActiveKey('frames');
                      setEditingId(null);
                      setValues(initialValues(definitions.find((item) => item.key === 'frames')?.fields ?? []));
                      setFormOpen(true);
                    }}>Add a frame</Button>
                    <Button variant="outline" onClick={() => setActiveKey('appointments')}>Review appointments</Button>
                    <Button variant="outline" onClick={() => setActiveKey('enquiries')}>Review enquiries</Button>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 className="font-display text-2xl font-semibold text-charcoal-950">{activeModule.label}</h2>
                    <p className="mt-1 text-sm text-charcoal-600">
                      {activeKey === 'settings' ? 'Update your public showroom information.' : `${records.length} ${records.length === 1 ? 'record' : 'records'}`}
                    </p>
                  </div>
                  {fields.length && activeKey !== 'settings' ? <Button onClick={beginCreate}>Add {activeKey === 'frames' ? 'frame' : activeKey === 'camps' ? 'camp' : activeKey === 'doctors' ? 'doctor' : activeKey === 'videos' ? 'video' : 'offer'}</Button> : null}
                </div>

                {notice ? (
                  <div role="status" className="mt-4 rounded-xl bg-sage-100 px-4 py-3 text-sm text-sage-800">
                    <p>{notice}</p>
                    {temporaryPassword ? (
                      <p className="mt-2">Temporary password: <code className="rounded bg-white px-2 py-1 font-mono">{temporaryPassword}</code></p>
                    ) : null}
                  </div>
                ) : null}
                {dataLoading ? <p className="mt-5 text-sm text-charcoal-500">Loading {activeModule.label.toLowerCase()}...</p> : null}

                {activeKey !== 'settings' ? (
                  <div className="mt-5 grid gap-3 sm:grid-cols-3">
                    {[
                      { label: 'Total records', value: records.length, detail: `Managed ${activeModule.label.toLowerCase()}` },
                      { label: 'Needs attention', value: pendingCount, detail: 'New, pending, or hidden items' },
                      { label: 'Active / visible', value: activeCount, detail: 'Published or in-progress items' },
                    ].map((item) => (
                      <article key={item.label} className="rounded-xl border border-[#E8E2D8] bg-[#FCFBF8] px-4 py-3.5">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8B7B62]">{item.label}</p>
                        <p className="mt-1.5 text-2xl font-semibold leading-none text-[#211F1B]">{dataLoading ? '...' : item.value}</p>
                        <p className="mt-1.5 text-[11px] leading-4 text-[#77736B]">{item.detail}</p>
                      </article>
                    ))}
                  </div>
                ) : null}

                {activeKey === 'settings' ? (
                  <div className="mt-5 rounded-2xl border border-ivory-300 bg-white p-5 shadow-subtle sm:p-7">
                    <div className="grid gap-4 sm:grid-cols-2">{fields.map(renderField)}</div>
                    <Button className="mt-5" onClick={() => void save()}>Save showroom settings</Button>
                  </div>
                ) : formOpen ? (
                  <div className="mt-5 rounded-2xl border border-ivory-300 bg-white p-5 shadow-subtle sm:p-7">
                    <h3 className="font-display text-xl font-semibold text-charcoal-950">{editingId ? 'Edit item' : 'Add item'}</h3>
                    <div className="mt-4 grid gap-4 sm:grid-cols-2">{fields.map(renderField)}</div>
                    <div className="mt-5 flex gap-2">
                      <Button onClick={() => void save()}>Save</Button>
                      <Button variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-5 overflow-x-auto rounded-2xl border border-ivory-300 bg-white shadow-subtle">
                    {!dataLoading && !sortedRecords.length ? (
                      <p className="p-8 text-center text-sm text-charcoal-500">No {activeModule.label.toLowerCase()} yet.</p>
                    ) : sortedRecords.length ? (
                      <table className="w-full min-w-[740px] border-collapse text-left text-sm">
                        <thead className="bg-ivory-200/70 text-xs uppercase tracking-wide text-charcoal-600">
                          <tr>{(activeModule.columns ?? []).map((column) => <th key={column} className="px-4 py-3 font-semibold">{column.replace(/([A-Z])/g, ' $1')}</th>)}{!activeModule.readOnly || activeKey === 'passwordResets' ? <th className="px-4 py-3">Actions</th> : null}</tr>
                        </thead>
                        <tbody className="divide-y divide-ivory-200">
                          {sortedRecords.map((record) => (
                            <tr key={`${record._collection ?? activeModule.collection}/${record.id}`} className="align-top">
                              {(activeModule.columns ?? []).map((column) => (
                                <td key={column} className="max-w-64 px-4 py-3 text-charcoal-700">
                                  {column === activeModule.statusField || column === activeModule.secondaryStatusField ? (
                                    <select
                                      aria-label={`Update ${column}`}
                                      className="h-9 rounded-lg border border-ivory-300 bg-white px-2 text-xs"
                                      onChange={(event) => void changeStatus(record, column, event.target.value)}
                                      value={activeKey === 'enquiries' ? String(record[column] ?? '').toLowerCase() : String(record[column] ?? '')}
                                    >
                                      {(column === activeModule.statusField ? activeModule.statusOptions : activeModule.secondaryStatusOptions)?.map((status) => <option key={status} value={status}>{status}</option>)}
                                    </select>
                                  ) : (activeKey === 'frames' && (column === 'published' || column === 'isFeatured'))
                                    || (activeKey !== 'customers' && typeof record[column] === 'boolean') ? (
                                    <input
                                      aria-label={`Toggle ${column}`}
                                      checked={record[column] === true}
                                      className="h-4 w-4 accent-amber-700"
                                      onChange={(event) => void changeStatus(record, column, String(event.target.checked))}
                                      type="checkbox"
                                    />
                                  ) : (
                                    <span className="block whitespace-pre-wrap break-words">
                                      {column === 'frameOnlyPriceInr' || column === 'totalInr' || column === 'totalAmount'
                                        ? formatCurrency(record[column])
                                        : displayValue(record[column])}
                                    </span>
                                  )}
                                </td>
                              ))}
                              {!activeModule.readOnly || activeKey === 'passwordResets' ? (
                                <td className="px-4 py-3">
                                  <div className="flex gap-2">
                                    {activeKey === 'passwordResets' && record.status === 'NEW' ? (
                                      <button
                                        className="text-xs font-semibold text-bronze-700 hover:underline disabled:opacity-50"
                                        disabled={resetBusyId === record.id}
                                        onClick={() => void processPasswordReset(record)}
                                        type="button"
                                      >
                                        {resetBusyId === record.id ? 'Processing...' : 'Generate temporary password'}
                                      </button>
                                    ) : null}
                                    {fields.length ? <button className="text-xs font-semibold text-bronze-700 hover:underline" onClick={() => beginEdit(record)} type="button">Edit</button> : null}
                                    {['frames', 'orders', 'visits', 'appointments', 'enquiries', 'doctors', 'videos', 'offers', 'camps'].includes(activeKey) ? (
                                      <button
                                        aria-label={`Delete ${displayValue(record.campTitle ?? record.name ?? record.title ?? record.frameCode ?? record.customerName ?? record.id)}`}
                                        className="rounded px-2 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
                                        onClick={() => void remove(record)}
                                        type="button"
                                      >
                                        Delete
                                      </button>
                                    ) : null}
                                  </div>
                                </td>
                              ) : null}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
        {!isFirebaseConfigured ? <p className="mt-5 rounded-xl bg-bronze-100 p-4 text-sm text-charcoal-800">Set the VITE_FIREBASE_* values in frontend/.env and reload the app to enable Firebase management.</p> : null}
      </div>
    </main>
  );
}
