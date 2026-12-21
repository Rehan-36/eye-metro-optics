import { useEffect, useState } from 'react';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'firebase/auth';
import { collection, doc, onSnapshot, orderBy, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import { CalendarDays, Heart, MessageCircle, PackageCheck, UserRound } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { AccountAvatar } from '@/components/ui/AccountAvatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/context/AuthContext';
import { useStorefront } from '@/context/StorefrontContext';
import { PREVIEW_PRODUCTS } from '@/data/devPreviewFixtures';
import { auth, db, isFirebaseConfigured } from '@/lib/firebase';
import { formatFirebaseError, logFirebaseError } from '@/lib/firebase-error';
import { subscribePublishedFrameProducts } from '@/lib/frames';
import { formatInr } from '@/lib/utils';
import { validPassword } from '@/lib/auth';
import { SHOWROOM_PHONE } from '@/lib/showroom-contact';
import type { Product } from '@/types/eyewear';

type AccountTab = 'orders' | 'visits' | 'appointments' | 'saved';
type HistoryTab = Exclude<AccountTab, 'saved'>;

interface HistoryRecord {
  id: string;
  [key: string]: unknown;
}

interface OrderLine {
  name?: unknown;
  productName?: unknown;
  frameCode?: unknown;
  imageUrl?: unknown;
  quantity?: unknown;
  unitPriceInr?: unknown;
  totalInr?: unknown;
}

const tabDefinitions: Array<{ key: AccountTab; title: string; icon: typeof PackageCheck }> = [
  { key: 'orders', title: 'My Orders', icon: PackageCheck },
  { key: 'visits', title: 'My Showroom Visits', icon: CalendarDays },
  { key: 'appointments', title: 'Eye Checkups', icon: CalendarDays },
  { key: 'saved', title: 'Saved Frames', icon: Heart },
];

function recordDateValue(record: HistoryRecord): number {
  const value = record.createdAt;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string') return Date.parse(value) || 0;
  if (value && typeof value === 'object' && 'toDate' in value && typeof value.toDate === 'function') {
    return value.toDate().getTime();
  }
  return 0;
}

function newestFirst(records: HistoryRecord[]): HistoryRecord[] {
  return records.sort((left, right) => recordDateValue(right) - recordDateValue(left));
}

function formatDate(value: unknown): string {
  if (value instanceof Date) return value.toLocaleString();
  if (typeof value === 'string') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
  }
  if (value && typeof value === 'object' && 'toDate' in value && typeof value.toDate === 'function') {
    return value.toDate().toLocaleString();
  }
  return 'Date unavailable';
}

function numericValue(value: unknown): number | null {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function getOrderLines(record: HistoryRecord): OrderLine[] {
  if (Array.isArray(record.items)) {
    const lines = record.items.filter(
      (item): item is OrderLine => typeof item === 'object' && item !== null,
    );
    if (lines.length) return lines;
  }
  if (record.productName || record.frameName || record.name || record.frameCode) {
    return [{
      name: record.productName ?? record.frameName ?? record.name,
      frameCode: record.frameCode,
      imageUrl: record.imageUrl,
      quantity: record.quantity,
      unitPriceInr: record.frameOnlyPriceInr,
      totalInr: record.totalInr,
    }];
  }
  return [];
}

function getOrderTotal(record: HistoryRecord, lines: OrderLine[]): number | null {
  const total = numericValue(record.totalAmount ?? record.totalInr ?? record.totalPrice);
  if (total !== null) return total;
  if (lines.length) {
    const lineTotals = lines.map((line) => {
      const lineTotal = numericValue(line.totalInr);
      if (lineTotal !== null) return lineTotal;
      return (numericValue(line.unitPriceInr) ?? 0) * (numericValue(line.quantity) ?? 1);
    });
    return lineTotals.reduce((sum, lineTotal) => sum + lineTotal, 0);
  }
  const price = numericValue(record.frameOnlyPriceInr);
  return price === null ? null : price * (numericValue(record.quantity) ?? 1);
}

function getHandoverLabel(record: HistoryRecord): string {
  const fulfillment = String(
    record.fulfillmentType ?? record.handoverMethod ?? record.deliveryMethod ?? record.fulfilmentMethod ?? '',
  ).toUpperCase();
  return fulfillment.includes('HOME_DELIVERY') ? 'Local Home Delivery' : 'Collect from Showroom';
}

function getPaymentMethodLabel(record: HistoryRecord): string {
  const method = String(record.paymentMethod ?? '').trim().toUpperCase();
  if (method === 'COD' || method.includes('CASH ON DELIVERY') || method.includes('PAY AT DOORSTEP')) {
    return 'Cash on Delivery';
  }
  return 'Pay at Showroom';
}

function isPaymentUnpaid(record: HistoryRecord): boolean {
  const status = String(record.paymentStatus ?? '').trim().toUpperCase();
  return status !== 'PAID';
}

function normalizedOrderStatus(record: HistoryRecord): 'PENDING' | 'CONFIRMED' | 'READY_OR_OUT' | 'DELIVERED' | 'CANCELLED' {
  const status = String(record.status ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (['CANCELLED', 'CANCELED'].includes(status)) return 'CANCELLED';
  if (['DELIVERED', 'COMPLETED', 'COLLECTED', 'PICKED_UP'].includes(status)) return 'DELIVERED';
  if (['READY_OR_OUT', 'READY_FOR_HANDOVER', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY'].includes(status)) return 'READY_OR_OUT';
  if (['CONFIRMED', 'PROCESSING'].includes(status)) return 'CONFIRMED';
  return 'PENDING';
}

function customerCanCancelOrder(record: HistoryRecord): boolean {
  return !['CANCELLED', 'CANCELED', 'DELIVERED', 'COMPLETED', 'COLLECTED', 'PICKED_UP']
    .includes(String(record.status ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_'));
}

function bookingDate(record: HistoryRecord): string {
  return String(record.preferredDate ?? record.requestedVisitDate ?? record.requestedDate ?? record.date ?? '');
}

function bookingTime(record: HistoryRecord): string {
  return String(record.preferredTime ?? record.requestedTime ?? record.timeSlot ?? record.time ?? '');
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function customerCanManageBooking(record: HistoryRecord): boolean {
  const status = String(record.status ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (['CANCELLED', 'CANCELED', 'COMPLETED', 'COMPLETE', 'DONE', 'DELIVERED', 'COLLECTED'].includes(status)) {
    return false;
  }
  const requestedDate = bookingDate(record);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) return false;
  return requestedDate >= localDateKey(new Date());
}

function customerOrderStatusLabel(record: HistoryRecord): string {
  const status = String(record.status ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (['ORDER_PLACED', 'PENDING', 'RECEIVED', 'NEW'].includes(status)) return 'Order Placed';
  if (status === 'CONFIRMED' || status === 'PROCESSING') return 'Confirmed';
  if (status === 'OUT_FOR_DELIVERY') return 'Out for Delivery';
  if (status === 'READY_FOR_PICKUP' || status === 'READY_FOR_HANDOVER') return 'Ready for Pickup';
  if (['COLLECTED', 'PICKED_UP'].includes(status)) return 'Collected';
  if (status === 'DELIVERED' || status === 'COMPLETED') return 'Delivered';
  if (['CANCELLED', 'CANCELED'].includes(status)) return 'Cancelled';
  return status || 'Order Placed';
}

function orderCode(record: HistoryRecord): string {
  return String(record.orderCode ?? record.reference ?? `EMO-${record.id.slice(0, 8).toUpperCase()}`);
}

function orderReceiptWhatsAppUrl(record: HistoryRecord, lines: OrderLine[]): string {
  const frameDetails = lines.map((line) => {
    const name = String(line.name ?? line.productName ?? line.frameCode ?? 'Frame');
    const code = line.frameCode ? ` (${String(line.frameCode)})` : '';
    return `• ${name}${code} × ${String(line.quantity ?? record.quantity ?? 1)}`;
  });
  const customerName = String(record.customerName ?? 'Customer');
  const customerPhone = String(record.customerPhone ?? '');
  const total = getOrderTotal(record, lines);
  const message = [
    `Eye Metro Optics order receipt — #${orderCode(record)}`,
    `Customer: ${customerName}`,
    `Phone: ${customerPhone}`,
    'Frames:',
    ...(frameDetails.length ? frameDetails : ['• Frame details unavailable']),
    `Fulfillment: ${getHandoverLabel(record)}`,
    `Payment mode: ${getPaymentMethodLabel(record)}`,
    ...(getHandoverLabel(record) === 'Local Home Delivery' && record.deliveryAddress
      ? [`Delivery address: ${String(record.deliveryAddress)}${record.landmark ? `, ${String(record.landmark)}` : ''}`]
      : []),
    `Payment status: ${isPaymentUnpaid(record) ? 'UNPAID' : 'PAID'}`,
    `${getPaymentMethodLabel(record) === 'Cash on Delivery' && isPaymentUnpaid(record) ? 'Pay on delivery' : 'Order total'}: ${total === null ? 'Price unavailable' : formatInr(total)}`,
  ].join('\n');
  return `https://api.whatsapp.com/send?phone=${SHOWROOM_PHONE.replace(/\D/g, '')}&text=${encodeURIComponent(message)}`;
}

interface CustomerAccountPageProps {
  embedded?: boolean;
  onClose?: () => void;
}

export function CustomerAccountPage({ embedded = false, onClose }: CustomerAccountPageProps = {}) {
  const navigate = useNavigate();
  const { user, profile, logout, loading } = useAuth();
  const { wishlistIds, toggleWishlist } = useStorefront();
  const [activeTab, setActiveTab] = useState<AccountTab>('orders');
  const [records, setRecords] = useState<Record<HistoryTab, HistoryRecord[]>>({
    orders: [],
    visits: [],
    appointments: [],
  });
  const [savedProducts, setSavedProducts] = useState<Product[]>(
    isFirebaseConfigured ? [] : PREVIEW_PRODUCTS,
  );
  const [savedLoading, setSavedLoading] = useState(isFirebaseConfigured);
  const [savedLoadError, setSavedLoadError] = useState('');
  const [historyLoading, setHistoryLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [cancellingOrder, setCancellingOrder] = useState<HistoryRecord | null>(null);
  const [selectedCancelReason, setSelectedCancelReason] = useState('Ordered by mistake');
  const [customCancelReason, setCustomCancelReason] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [orderNotice, setOrderNotice] = useState('');
  const [bookingAction, setBookingAction] = useState<{ record: HistoryRecord; mode: 'cancel' | 'reschedule' } | null>(null);
  const [bookingReason, setBookingReason] = useState('');
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleTime, setRescheduleTime] = useState('');
  const [bookingActionBusy, setBookingActionBusy] = useState(false);
  const [bookingActionError, setBookingActionError] = useState('');
  const [bookingNotice, setBookingNotice] = useState('');

  useEffect(() => {
    if (!isFirebaseConfigured) return undefined;
    return subscribePublishedFrameProducts(
      (products) => {
        setSavedProducts(products);
        setSavedLoading(false);
        setSavedLoadError('');
      },
      (error) => {
        logFirebaseError('Could not load saved frames for the customer account', error);
        setSavedLoadError(formatFirebaseError(error, 'Saved frames could not be loaded.'));
        setSavedLoading(false);
      },
    );
  }, []);

  useEffect(() => {
    setRecords({ orders: [], visits: [], appointments: [] });
    setLoadError('');
    if (!user || !profile || user.uid !== profile.uid || !isFirebaseConfigured) {
      setHistoryLoading(false);
      return;
    }

    let active = true;
    let otherOrders: HistoryRecord[] = [];
    let liveOrders: HistoryRecord[] = [];
    const historyByCollection = new Map<string, HistoryRecord[]>();
    const pendingHistory = new Set(['showroom_visits', 'showroomBookings', 'bookings', 'appointments']);
    let otherHistoryLoaded = false;
    let liveOrdersLoaded = false;
    let historyTimeout: number | undefined;
    const publishHistory = () => {
      if (!active) return;
      const visits = [
        ...(historyByCollection.get('showroom_visits') ?? []),
        ...(historyByCollection.get('showroomBookings') ?? []),
        ...(historyByCollection.get('bookings') ?? []),
      ];
      setRecords({
        orders: newestFirst([...otherOrders, ...liveOrders]),
        visits: newestFirst(visits),
        appointments: newestFirst(historyByCollection.get('appointments') ?? []),
      });
      if (otherHistoryLoaded && liveOrdersLoaded) {
        if (pendingHistory.size === 0) {
          setHistoryLoading(false);
          if (historyTimeout !== undefined) window.clearTimeout(historyTimeout);
        }
      }
    };
    setHistoryLoading(true);
    historyTimeout = window.setTimeout(() => {
      if (!active) return;
      setLoadError('Account history is taking too long to load. Check your connection and retry.');
      otherHistoryLoaded = true;
      liveOrdersLoaded = true;
      pendingHistory.clear();
      publishHistory();
    }, 15_000);
    const unsubscribeFrameOrders = onSnapshot(
      query(collection(db, 'frameOnlyOrders'), where('customerId', '==', user.uid)),
      (snapshot) => {
        if (!active) return;
        liveOrders = snapshot.docs.map((document) => ({
          ...document.data(),
          id: document.id,
          _collection: 'frameOnlyOrders',
        }));
        liveOrdersLoaded = true;
        publishHistory();
      },
      (error: unknown) => {
        if (!active) return;
        logFirebaseError('Could not subscribe to customer frame orders', error);
        setLoadError(formatFirebaseError(error, 'Live order updates could not be loaded.'));
        liveOrdersLoaded = true;
        publishHistory();
      },
    );
    const unsubscribeLegacyOrders = onSnapshot(
      query(collection(db, 'orders'), where('customerId', '==', user.uid)),
      (snapshot) => {
        if (!active) return;
        otherOrders = snapshot.docs.map((document) => ({
          ...document.data(),
          id: document.id,
          _collection: 'orders',
        }));
        otherHistoryLoaded = true;
        publishHistory();
      },
      (error: unknown) => {
        if (!active) return;
        logFirebaseError('Could not subscribe to customer legacy orders', error);
        setLoadError(formatFirebaseError(error, 'Could not load your order history.'));
        otherHistoryLoaded = true;
        publishHistory();
      },
    );
    const historyUnsubscribers = ['showroom_visits', 'showroomBookings', 'bookings', 'appointments'].map((collectionName) => (
      onSnapshot(
        query(collection(db, collectionName), where('customerId', '==', user.uid)),
        (snapshot) => {
          if (!active) return;
          historyByCollection.set(collectionName, snapshot.docs.map((document) => ({
            ...document.data(),
            id: document.id,
            _collection: collectionName,
          })));
          pendingHistory.delete(collectionName);
          publishHistory();
        },
        (error: unknown) => {
          if (!active) return;
          logFirebaseError(`Could not subscribe to customer ${collectionName}`, error);
          setLoadError(formatFirebaseError(error, `Could not load your ${collectionName} history.`));
          pendingHistory.delete(collectionName);
          publishHistory();
        },
      )
    ));
    return () => {
      active = false;
      if (historyTimeout !== undefined) window.clearTimeout(historyTimeout);
      unsubscribeFrameOrders();
      unsubscribeLegacyOrders();
      historyUnsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [user?.uid, profile?.uid]);

  if (loading) {
    return <div className={embedded ? 'py-8 text-center text-sm text-charcoal-600' : 'container-editorial py-16 text-center text-sm text-charcoal-600'}>Loading account...</div>;
  }
  if (!profile || profile.role !== 'CUSTOMER') {
    return (
      <div className={embedded ? 'py-8 text-center' : 'container-editorial py-16 text-center'}>
        <h1 className="font-display text-3xl font-semibold text-charcoal-950">My Account</h1>
        <p className="mt-2 text-sm text-charcoal-600">Please log in to view your account.</p>
        <Button className="mt-5" onClick={() => navigate('/login')}>Go to Login</Button>
      </div>
    );
  }

  const handleLogout = async () => {
    setRecords({ orders: [], visits: [], appointments: [] });
    setBusy(true);
    try {
      await logout();
      onClose?.();
      navigate('/', { replace: true });
    } catch (logoutError) {
      setLoadError(formatFirebaseError(logoutError, 'Logout could not be completed. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const handleChangePassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPasswordError('');
    if (newPassword !== confirmNewPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }
    if (!validPassword(newPassword)) {
      setPasswordError('Password must be at least 6 characters.');
      return;
    }
    setPasswordBusy(true);
    try {
      if (!auth.currentUser?.email) throw new Error('Your signed-in account could not be verified.');
      const credential = EmailAuthProvider.credential(auth.currentUser.email, currentPassword);
      await reauthenticateWithCredential(auth.currentUser, credential);
      await updatePassword(auth.currentUser, newPassword);
      await logout();
      navigate('/login', { replace: true, state: { notice: 'Your password has been changed. Please sign in again.' } });
    } catch (error) {
      logFirebaseError('Could not update customer password', error);
      setPasswordError(formatFirebaseError(error, 'Password could not be changed. Please try again.'));
    } finally {
      setPasswordBusy(false);
    }
  };

  const submitCustomerCancellation = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!cancellingOrder || !['frameOnlyOrders', 'orders'].includes(String(cancellingOrder._collection))) return;
    if (!customerCanCancelOrder(cancellingOrder)) {
      setCancelError('This order can no longer be cancelled from your account.');
      return;
    }
    const reason = selectedCancelReason === 'Other' ? customCancelReason.trim() : selectedCancelReason;
    setCancelBusy(true);
    setCancelError('');
    try {
      await updateDoc(doc(db, String(cancellingOrder._collection), cancellingOrder.id), {
        status: 'CANCELLED',
        cancelledBy: 'customer',
        cancelReason: reason,
        cancelledAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setOrderNotice(`Order ${orderCode(cancellingOrder)} cancelled.`);
      setCancellingOrder(null);
      setCustomCancelReason('');
    } catch (error) {
      logFirebaseError(`Could not cancel customer order ${cancellingOrder.id}`, error);
      setCancelError(formatFirebaseError(error, 'Your order could not be cancelled. Please try again or contact the showroom.'));
    } finally {
      setCancelBusy(false);
    }
  };

  const submitBookingAction = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!bookingAction) return;
    const { record, mode } = bookingAction;
    const collectionName = String(record._collection ?? '');
    if (!['showroom_visits', 'showroomBookings', 'bookings', 'appointments'].includes(collectionName)) {
      setBookingActionError('This booking cannot be updated from your account.');
      return;
    }
    if (!customerCanManageBooking(record)) {
      setBookingActionError('Only upcoming, active appointments can be changed.');
      return;
    }
    setBookingActionBusy(true);
    setBookingActionError('');
    try {
      if (mode === 'cancel') {
        await updateDoc(doc(db, collectionName, record.id), {
          status: 'CANCELLED',
          cancelledBy: 'customer',
          cancelReason: bookingReason.trim().slice(0, 300),
          cancelledAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setBookingNotice('Appointment cancelled. The showroom schedule has been updated.');
      } else {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(rescheduleDate) || rescheduleDate < localDateKey(new Date()) || !rescheduleTime.trim()) {
          setBookingActionError('Choose a valid upcoming date and time.');
          return;
        }
        const time = rescheduleTime.trim().slice(0, 120);
        const scheduleUpdate: Record<string, string> = {};
        if (collectionName === 'appointments' || 'requestedDate' in record) {
          scheduleUpdate.requestedDate = rescheduleDate;
          scheduleUpdate.timeSlot = time;
        }
        if ('preferredDate' in record || collectionName === 'showroomBookings' || collectionName === 'showroom_visits') {
          scheduleUpdate.preferredDate = rescheduleDate;
          scheduleUpdate.preferredTime = time;
        }
        if ('requestedVisitDate' in record || (collectionName === 'bookings' && !('requestedDate' in record))) {
          scheduleUpdate.requestedVisitDate = rescheduleDate;
          scheduleUpdate.requestedTime = time;
        }
        if ('date' in record) {
          scheduleUpdate.date = rescheduleDate;
          scheduleUpdate.time = time;
        }
        await updateDoc(doc(db, collectionName, record.id), {
          ...scheduleUpdate,
          updatedAt: serverTimestamp(),
        });
        setBookingNotice('Appointment rescheduled. The showroom schedule has been updated.');
      }
      setBookingAction(null);
      setBookingReason('');
    } catch (error) {
      logFirebaseError(`Could not ${mode} customer booking ${record.id}`, error);
      setBookingActionError(formatFirebaseError(error, 'The appointment could not be updated. Please try again or contact the showroom.'));
    } finally {
      setBookingActionBusy(false);
    }
  };

  const openBookingAction = (record: HistoryRecord, mode: 'cancel' | 'reschedule') => {
    setBookingAction({ record, mode });
    setBookingReason('');
    setRescheduleDate(bookingDate(record));
    setRescheduleTime(bookingTime(record));
    setBookingActionError('');
  };

  const visibleRecords = activeTab === 'saved' ? [] : records[activeTab];
  const visibleSavedProducts = savedProducts.filter((product) => wishlistIds.includes(product.id));
  const accountEmail = profile.email || profile.authEmail;

  return (
    <div className={embedded ? 'space-y-5' : 'container-editorial py-12'}>
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-ivory-300 pb-6">
        <div className="flex items-center gap-4">
          <AccountAvatar
            className="h-14 w-14 text-xl"
            name={profile.fullName}
            photoUrl={profile.photoUrl}
          />
          <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-bronze-700">My Account</p>
          <h1 className={`font-display mt-2 font-semibold text-charcoal-950 ${embedded ? 'text-2xl sm:text-3xl' : 'text-4xl'}`}>
            Welcome, {profile.fullName}
          </h1>
          <p className="mt-2 text-sm text-charcoal-600">{profile.phone}</p>
          </div>
        </div>
        <Button
          className="border border-[#2D2D2D] bg-[#111111] text-white hover:bg-[#252525]"
          disabled={busy}
          onClick={() => void handleLogout()}
        >
          {busy ? 'Logging out...' : 'Logout'}
        </Button>
      </div>

      <section className={`${embedded ? 'mt-0' : 'mt-8'} rounded-2xl border border-ivory-300 bg-white p-5 sm:p-7`}>
        <h2 className="flex items-center gap-2 font-display text-2xl font-semibold text-charcoal-950">
          <UserRound className="h-5 w-5 text-bronze-700" /> Profile Summary
        </h2>
        <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-charcoal-500">Full Name</dt>
            <dd className="mt-1 font-medium text-charcoal-900">{profile.fullName}</dd>
          </div>
          <div>
            <dt className="text-charcoal-500">Phone Number</dt>
            <dd className="mt-1 font-medium text-charcoal-900">{profile.phone}</dd>
          </div>
          {accountEmail ? (
            <div>
              <dt className="text-charcoal-500">Email</dt>
              <dd className="mt-1 break-all font-medium text-charcoal-900">{accountEmail}</dd>
            </div>
          ) : null}
        </dl>
        {profile.mustChangePassword ? (
          <form onSubmit={handleChangePassword} className="mt-5 space-y-4 rounded-xl border border-bronze-300 bg-bronze-100 p-4">
            <div>
              <h3 className="text-sm font-semibold text-charcoal-900">Change your temporary password</h3>
              <p className="mt-1 text-xs leading-relaxed text-charcoal-700">
                Use the temporary password shared by the showroom, then choose a new password. You will need to log in again afterward.
              </p>
            </div>
            {passwordError ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{passwordError}</p> : null}
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-charcoal-800">Temporary password</span>
                <input
                  autoComplete="current-password"
                  className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm"
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  required
                  type="password"
                  value={currentPassword}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-charcoal-800">New password</span>
                <input
                  autoComplete="new-password"
                  className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm"
                  minLength={6}
                  onChange={(event) => setNewPassword(event.target.value)}
                  required
                  type="password"
                  value={newPassword}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-charcoal-800">Confirm new password</span>
                <input
                  autoComplete="new-password"
                  className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm"
                  minLength={6}
                  onChange={(event) => setConfirmNewPassword(event.target.value)}
                  required
                  type="password"
                  value={confirmNewPassword}
                />
              </label>
            </div>
            <Button disabled={passwordBusy} type="submit">
              {passwordBusy ? 'Updating password...' : 'Change password'}
            </Button>
          </form>
        ) : null}
      </section>

      <div className={`${embedded ? 'mt-2' : 'mt-8'} border-b border-ivory-300`}>
        <div aria-label="Account history and saved frames" className="flex flex-wrap gap-1 sm:gap-2" role="tablist">
          {tabDefinitions.map(({ key, title, icon: Icon }) => (
            <button
              key={key}
              aria-selected={activeTab === key}
              className={`inline-flex items-center gap-2 rounded-t-xl px-3 py-2.5 text-xs font-semibold sm:px-4 sm:py-3 sm:text-sm ${
                activeTab === key
                  ? 'border-b-2 border-bronze-700 text-charcoal-950'
                  : 'text-charcoal-500 hover:text-charcoal-900'
              }`}
              id={`account-tab-${key}`}
              onClick={() => setActiveTab(key)}
              role="tab"
              type="button"
            >
              <Icon aria-hidden="true" className="h-4 w-4" />
              {title}
            </button>
          ))}
        </div>
      </div>

      <section
        aria-labelledby={`account-tab-${activeTab}`}
        className={embedded ? 'mt-4' : 'mt-6'}
        id={`account-panel-${activeTab}`}
        role="tabpanel"
      >
        {orderNotice && activeTab === 'orders' ? (
          <p role="status" className="mb-4 rounded-xl bg-sage-100 px-4 py-3 text-sm text-sage-800">{orderNotice}</p>
        ) : null}
        {bookingNotice && (activeTab === 'visits' || activeTab === 'appointments') ? (
          <p role="status" className="mb-4 rounded-xl bg-sage-100 px-4 py-3 text-sm text-sage-800">{bookingNotice}</p>
        ) : null}
        {loadError && activeTab !== 'saved' ? <p role="alert" className="mb-5 rounded-xl bg-red-50 p-3 text-sm text-red-800">{loadError}</p> : null}
        {activeTab === 'saved' ? (
          savedLoadError ? (
            <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{savedLoadError}</p>
          ) : savedLoading ? (
            <p className="rounded-xl bg-white p-5 text-sm text-charcoal-600">Loading saved frames...</p>
          ) : visibleSavedProducts.length === 0 ? (
            <div className="rounded-xl border border-ivory-300 bg-white p-5 text-sm text-charcoal-600">
              <p>You have no saved frames yet.</p>
              <Link
                className="mt-3 inline-flex font-semibold text-bronze-700 hover:text-charcoal-950"
                onClick={onClose}
                to="/eyewear"
              >
                Browse eyewear
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {visibleSavedProducts.map((product) => (
                <article key={product.id} className="flex items-center gap-3 rounded-xl border border-ivory-300 bg-white p-3 sm:gap-4 sm:p-4">
                  <img
                    alt={product.name}
                    className="h-16 w-20 shrink-0 rounded-lg bg-[#F9F6F0] object-contain sm:h-20 sm:w-24"
                    src={product.images[0]?.imageUrl}
                  />
                  <div className="min-w-0 flex-1">
                    <Link
                      className="line-clamp-2 text-sm font-semibold text-charcoal-950 hover:text-bronze-700"
                      onClick={onClose}
                      state={{ backTo: '/eyewear' }}
                      to={`/products/${product.slug}`}
                    >
                      {product.name}
                    </Link>
                    <p className="mt-1 text-xs text-charcoal-500">{product.frameCode}</p>
                    <p className="mt-1 text-sm font-semibold text-charcoal-900">{formatInr(product.frameOnlyPriceInr)}</p>
                  </div>
                  <button
                    aria-label={`Remove ${product.name} from saved frames`}
                    className="shrink-0 rounded-full border border-ivory-300 px-3 py-2 text-xs font-semibold text-charcoal-700 hover:border-charcoal-900 hover:text-charcoal-950"
                    onClick={() => toggleWishlist(product.id)}
                    type="button"
                  >
                    Remove
                  </button>
                </article>
              ))}
            </div>
          )
        ) : historyLoading ? (
          <p className="rounded-xl bg-white p-5 text-sm text-charcoal-600">Loading your history...</p>
        ) : visibleRecords.length === 0 ? (
          <p className="rounded-xl bg-white p-5 text-sm text-charcoal-600">No {tabDefinitions.find((tab) => tab.key === activeTab)?.title.toLowerCase()} yet.</p>
        ) : (
          <div className="space-y-4">
            {visibleRecords.map((record) => (
              <article key={record.id} className="rounded-2xl border border-ivory-300 bg-white p-5 sm:p-6">
                {activeTab === 'orders' ? (
                  <OrderHistory
                    onCancel={() => {
                      setSelectedCancelReason('Ordered by mistake');
                      setCustomCancelReason('');
                      setCancelError('');
                      setCancellingOrder(record);
                    }}
                    record={record}
                  />
                ) : activeTab === 'visits' ? (
                  <VisitHistory
                    onCancel={() => openBookingAction(record, 'cancel')}
                    onReschedule={() => openBookingAction(record, 'reschedule')}
                    record={record}
                  />
                ) : (
                  <AppointmentHistory
                    onCancel={() => openBookingAction(record, 'cancel')}
                    onReschedule={() => openBookingAction(record, 'reschedule')}
                    record={record}
                  />
                )}
              </article>
            ))}
          </div>
        )}
      </section>
      <Modal
        isOpen={Boolean(cancellingOrder)}
        onClose={() => {
          if (!cancelBusy) setCancellingOrder(null);
        }}
        title="Cancel this order?"
        subtitle="You can cancel until the order is delivered or collected."
        portal={embedded}
      >
        <form className="space-y-4" onSubmit={(event) => void submitCustomerCancellation(event)}>
          <label className="block space-y-1.5 text-sm font-medium text-charcoal-800">
            Reason for cancellation (optional)
            <select
              className="h-11 w-full rounded-xl border border-ivory-300 bg-white px-3 text-sm"
              onChange={(event) => setSelectedCancelReason(event.target.value)}
              value={selectedCancelReason}
            >
              <option value="">Prefer not to say</option>
              <option>Ordered by mistake</option>
              <option>Want to choose a different frame</option>
              <option>Will visit showroom instead</option>
              <option>Other</option>
            </select>
          </label>
          {selectedCancelReason === 'Other' ? (
            <label className="block space-y-1.5 text-sm font-medium text-charcoal-800">
              Please tell us why
              <textarea
                className="min-h-24 w-full rounded-xl border border-ivory-300 bg-white px-3 py-2.5 text-sm"
                maxLength={300}
                onChange={(event) => setCustomCancelReason(event.target.value)}
                required
                value={customCancelReason}
              />
            </label>
          ) : null}
          {cancelError ? <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{cancelError}</p> : null}
          <div className="flex justify-end gap-2">
            <Button disabled={cancelBusy} onClick={() => setCancellingOrder(null)} type="button" variant="outline">Keep Order</Button>
            <Button disabled={cancelBusy} type="submit">{cancelBusy ? 'Cancelling...' : 'Confirm Cancellation'}</Button>
          </div>
        </form>
      </Modal>
      <Modal
        isOpen={Boolean(bookingAction)}
        onClose={() => {
          if (!bookingActionBusy) setBookingAction(null);
        }}
        title={bookingAction?.mode === 'cancel' ? 'Cancel this appointment?' : 'Reschedule appointment'}
        subtitle="Changes are saved to your account and shared with the showroom."
        portal={embedded}
      >
        <form className="space-y-4" onSubmit={(event) => void submitBookingAction(event)}>
          {bookingAction?.mode === 'cancel' ? (
            <label className="block space-y-1.5 text-sm font-medium text-charcoal-800">
              Optional cancellation reason
              <textarea
                className="min-h-24 w-full rounded-xl border border-ivory-300 bg-white px-3 py-2.5 text-sm"
                maxLength={300}
                onChange={(event) => setBookingReason(event.target.value)}
                value={bookingReason}
              />
            </label>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1.5 text-sm font-medium text-charcoal-800">
                New date
                <input
                  className="h-11 w-full rounded-xl border border-ivory-300 bg-white px-3 text-sm"
                  min={localDateKey(new Date())}
                  onChange={(event) => setRescheduleDate(event.target.value)}
                  required
                  type="date"
                  value={rescheduleDate}
                />
              </label>
              <label className="block space-y-1.5 text-sm font-medium text-charcoal-800">
                New time / slot
                <input
                  className="h-11 w-full rounded-xl border border-ivory-300 bg-white px-3 text-sm"
                  maxLength={120}
                  onChange={(event) => setRescheduleTime(event.target.value)}
                  placeholder="e.g. 10:00 AM – 12:00 PM"
                  required
                  value={rescheduleTime}
                />
              </label>
            </div>
          )}
          {bookingActionError ? <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{bookingActionError}</p> : null}
          <div className="flex justify-end gap-2">
            <Button disabled={bookingActionBusy} onClick={() => setBookingAction(null)} type="button" variant="outline">Keep appointment</Button>
            <Button disabled={bookingActionBusy} type="submit">
              {bookingActionBusy ? 'Saving…' : bookingAction?.mode === 'cancel' ? 'Confirm cancellation' : 'Save new time'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function OrderHistory({ onCancel, record }: { onCancel: () => void; record: HistoryRecord }) {
  const [statusEvents, setStatusEvents] = useState<HistoryRecord[]>([]);
  const [statusHistoryError, setStatusHistoryError] = useState('');
  const orderCollection = String(record._collection);
  useEffect(() => {
    if (!isFirebaseConfigured || !['frameOnlyOrders', 'orders'].includes(orderCollection)) return;
    setStatusEvents([]);
    setStatusHistoryError('');
    return onSnapshot(
      query(
        collection(db, orderCollection, record.id, 'statusHistory'),
        orderBy('createdAt', 'asc'),
      ),
      (snapshot) => {
        setStatusEvents(snapshot.docs.map((document) => ({
          ...document.data(),
          id: document.id,
        })));
      },
      (error: unknown) => {
        logFirebaseError(`Could not load the status timeline for order ${record.id}`, error);
        setStatusHistoryError(formatFirebaseError(error, 'Live order status updates could not be loaded.'));
      },
    );
  }, [orderCollection, record.id]);
  const lines = getOrderLines(record);
  const total = getOrderTotal(record, lines);
  const status = normalizedOrderStatus(record);
  const statusLabel = customerOrderStatusLabel(record);
  const homeDelivery = getHandoverLabel(record) === 'Local Home Delivery';
  const isContactLensOrder = record.orderType === 'CONTACT_LENS';
  const powerLensesRequested = record.lensesIncluded === true
    || record.lensPlan === 'FRAME_WITH_POWER_LENSES';
  const customerName = typeof record.customerName === 'string' ? record.customerName : '';
  const customerPhone = typeof record.customerPhone === 'string' ? record.customerPhone : '';
  const customerEmail = typeof record.customerEmail === 'string' ? record.customerEmail : '';
  const stages = ['Order Placed', 'Confirmed', homeDelivery ? 'Out for delivery' : 'Ready for pickup', homeDelivery ? 'Delivered' : 'Collected'];
  const currentStage = status === 'PENDING' ? 0 : status === 'CONFIRMED' ? 1 : status === 'READY_OR_OUT' ? 2 : status === 'DELIVERED' ? 3 : -1;
  const cancelledBy = String(record.cancelledBy ?? '').toUpperCase();
  const mayCancel = ['frameOnlyOrders', 'orders'].includes(String(record._collection)) && customerCanCancelOrder(record);
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold text-charcoal-950">
            Order #{orderCode(record)}
          </h2>
          <p className="mt-1 text-xs text-charcoal-500">Placed {formatDate(record.createdAt)}</p>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${status === 'CANCELLED' ? 'bg-rose-100 text-rose-800' : status === 'DELIVERED' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>
          {statusLabel}
        </span>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Badge tone="neutral">{getHandoverLabel(record)}</Badge>
        <Badge tone="neutral">{getPaymentMethodLabel(record)}</Badge>
        <Badge tone="neutral">{isContactLensOrder ? 'Contact lenses' : powerLensesRequested ? 'Power lenses requested' : 'Frame only'}</Badge>
        <span className="text-xs font-semibold text-charcoal-700">
          {status === 'PENDING' ? 'Waiting for showroom confirmation' : statusLabel}
        </span>
      </div>
      {customerName || customerPhone || customerEmail ? (
        <div className="mt-3 rounded-xl border border-ivory-200 bg-[#FCFBF8] p-3 text-xs text-charcoal-700">
          <p className="font-semibold text-charcoal-900">Order contact</p>
          <p className="mt-1 break-words">
            {[customerName, customerPhone, customerEmail].filter(Boolean).join(' · ')}
          </p>
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${isPaymentUnpaid(record) ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-800'}`}>
          {isPaymentUnpaid(record)
            ? powerLensesRequested && total !== null
              ? `Frame subtotal ${formatInr(total)} · lens quote pending`
              : getPaymentMethodLabel(record) === 'Cash on Delivery' && total !== null
                ? `Pay ${formatInr(total)} on Delivery`
                : 'Unpaid · Pay at Showroom'
            : 'Paid'}
        </span>
      </div>
      {status === 'CANCELLED' ? (
        <div className="mt-3 rounded-xl border border-rose-100 bg-rose-50 p-3 text-sm text-rose-900">
          <p className="font-semibold">
            {cancelledBy === 'ADMIN' ? 'Cancelled by Eye Metro Optics' : cancelledBy === 'CUSTOMER' ? 'Cancelled by You' : 'Cancelled'}
          </p>
          {record.cancelReason ? <p className="mt-1 text-xs leading-relaxed">{String(record.cancelReason)}</p> : null}
        </div>
      ) : (
        <ol aria-label="Order progress" className="mt-4 grid grid-cols-4 gap-2">
          {stages.map((stage, index) => (
            <li className="space-y-1.5" key={stage}>
              <span className={`block h-1.5 rounded-full ${index <= currentStage ? 'bg-bronze-600' : 'bg-ivory-300'}`} />
              <span className={`block text-[10px] leading-tight ${index <= currentStage ? 'font-semibold text-charcoal-800' : 'text-charcoal-400'}`}>{stage}</span>
            </li>
          ))}
        </ol>
      )}
      {statusHistoryError ? (
        <p role="status" className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
          Live status timeline is temporarily unavailable.
        </p>
      ) : statusEvents.length ? (
        <ol aria-label="Live order status timeline" className="mt-4 space-y-3 border-l border-ivory-300 pl-4">
          {statusEvents.map((event, index) => (
            <li className="relative min-w-0" key={event.id}>
              <span className={`absolute -left-[1.32rem] top-1 h-2.5 w-2.5 rounded-full ring-2 ring-white ${
                index === statusEvents.length - 1 ? 'bg-bronze-600' : 'bg-sage-600'
              }`} />
              <p className="text-sm font-semibold text-charcoal-900">{String(event.label ?? event.status ?? 'Order update')}</p>
              <p className="mt-0.5 text-[11px] text-charcoal-500">{formatDate(event.createdAt)}</p>
              {event.note ? <p className="mt-1 break-words text-xs leading-relaxed text-charcoal-600">{String(event.note)}</p> : null}
            </li>
          ))}
        </ol>
      ) : null}
      <ul className="mt-4 space-y-3">
        {lines.length ? lines.map((line, index) => (
          <li key={`${String(line.frameCode ?? line.name ?? line.productName ?? 'frame')}-${index}`} className="flex items-center gap-3 text-sm">
            {line.imageUrl ? (
              <img alt="" className="h-14 w-16 shrink-0 rounded-lg border border-ivory-200 object-cover" src={String(line.imageUrl)} />
            ) : null}
            <span className="min-w-0 flex-1 font-medium text-charcoal-900">
              {String(line.name ?? line.productName ?? line.frameCode ?? 'Frame')}
              {line.frameCode && line.name ? ` (${String(line.frameCode)})` : ''}
            </span>
            <span className="text-xs text-charcoal-600">Qty {String(line.quantity ?? record.quantity ?? 1)}</span>
          </li>
        )) : <li className="text-sm text-charcoal-600">Frame details unavailable.</li>}
      </ul>
      {getHandoverLabel(record) === 'Local Home Delivery' && record.deliveryAddress ? (
        <p className="mt-3 text-xs text-charcoal-600"><strong>Delivery address:</strong> {String(record.deliveryAddress)}{record.landmark ? ` · ${String(record.landmark)}` : ''}</p>
      ) : null}
      {record.expectedFulfillment ? (
        <p className="mt-3 rounded-xl bg-bronze-50 p-3 text-sm text-charcoal-800">
          <strong>Expected {homeDelivery ? 'delivery' : 'pickup'}:</strong> {String(record.expectedFulfillment)}
        </p>
      ) : null}
      {powerLensesRequested ? (
        <p className="mt-3 rounded-xl bg-bronze-50 p-3 text-sm text-charcoal-700">
          Prescription details and lens price will be confirmed by the optical team. The displayed order amount is the frame subtotal.
        </p>
      ) : null}
      {record.statusNote ? (
        <p className="mt-3 rounded-xl bg-ivory-100 p-3 text-sm text-charcoal-700">
          <strong>Showroom update:</strong> {String(record.statusNote)}
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-ivory-200 pt-4 text-sm">
        <span className="font-semibold text-charcoal-950">{powerLensesRequested ? 'Frame subtotal' : 'Total'}: {total === null ? 'Price unavailable' : formatInr(total)}</span>
        <div className="flex flex-wrap gap-2">
          <a
            className="inline-flex min-h-9 items-center justify-center gap-2 rounded-full bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-800"
            href={orderReceiptWhatsAppUrl(record, lines)}
            rel="noreferrer"
            target="_blank"
          >
            <MessageCircle aria-hidden="true" className="h-4 w-4" />
            Send Order Receipt on WhatsApp
          </a>
          {mayCancel ? (
            <Button onClick={onCancel} size="sm" variant="outline">Cancel Order</Button>
          ) : null}
        </div>
      </div>
    </>
  );
}

function BookingActions({
  onCancel,
  onReschedule,
  record,
}: {
  onCancel: () => void;
  onReschedule: () => void;
  record: HistoryRecord;
}) {
  if (!customerCanManageBooking(record)) return null;
  return (
    <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-ivory-200 pt-4">
      <Button onClick={onReschedule} size="sm" variant="outline">Reschedule</Button>
      <Button onClick={onCancel} size="sm" variant="outline">Cancel appointment</Button>
    </div>
  );
}

function VisitHistory({
  onCancel,
  onReschedule,
  record,
}: {
  onCancel: () => void;
  onReschedule: () => void;
  record: HistoryRecord;
}) {
  const frames = Array.isArray(record.frames)
    ? record.frames.filter((frame): frame is Record<string, unknown> => typeof frame === 'object' && frame !== null)
    : [];
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold text-charcoal-950">
            Showroom Visit {String(record.reference ?? record.bookingReference ?? record.id).slice(0, 12)}
          </h2>
          <p className="mt-1 text-xs text-charcoal-500">Requested {formatDate(record.createdAt)}</p>
        </div>
        <Badge tone="neutral">{String(record.status ?? 'Submitted')}</Badge>
      </div>
      <p className="mt-4 text-sm text-charcoal-700">
        Preferred date and time: <strong className="font-medium text-charcoal-950">
          {String(record.preferredDate ?? record.requestedVisitDate ?? record.requestedDate ?? 'Date not provided')}
          {' · '}
          {String(record.preferredTime ?? record.requestedTime ?? record.timeSlot ?? 'Time not provided')}
        </strong>
      </p>
      <div className="mt-3 text-sm">
        <p className="font-medium text-charcoal-800">Shortlisted frames</p>
        {frames.length ? (
          <ul className="mt-1 list-inside list-disc text-charcoal-600">
            {frames.map((frame, index) => (
              <li key={`${String(frame.frameCode ?? frame.name ?? 'frame')}-${index}`}>
                {String(frame.name ?? frame.frameCode ?? 'Frame')}
                {frame.frameCode && frame.name ? ` (${String(frame.frameCode)})` : ''}
              </li>
            ))}
          </ul>
        ) : <p className="mt-1 text-charcoal-500">No frame details recorded.</p>}
      </div>
      <BookingActions onCancel={onCancel} onReschedule={onReschedule} record={record} />
    </>
  );
}

function AppointmentHistory({
  onCancel,
  onReschedule,
  record,
}: {
  onCancel: () => void;
  onReschedule: () => void;
  record: HistoryRecord;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="font-display text-xl font-semibold text-charcoal-950">
          {String(record.appointmentType ?? 'Eye Checkup')}
        </h2>
        <p className="mt-1 text-sm text-charcoal-600">
          {String(record.requestedDate ?? 'Date not provided')} · {String(record.timeSlot ?? 'Time not provided')}
        </p>
        <p className="mt-1 text-xs text-charcoal-500">Requested {formatDate(record.createdAt)}</p>
      </div>
      <Badge tone="neutral">{String(record.status ?? 'Submitted')}</Badge>
      <div className="w-full">
        <BookingActions onCancel={onCancel} onReschedule={onReschedule} record={record} />
      </div>
    </div>
  );
}
