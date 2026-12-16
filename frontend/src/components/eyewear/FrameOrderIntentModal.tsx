import { useEffect, useState } from 'react';
import { collection, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Banknote, MapPin, Truck } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useStorefront } from '@/context/StorefrontContext';
import { useAuth } from '@/context/AuthContext';
import { formatInr } from '@/lib/utils';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { auth, db, isFirebaseConfigured } from '@/lib/firebase';
import { formatFirebaseError, logFirebaseError } from '@/lib/firebase-error';
import { normalizePhone } from '@/lib/auth';
import { SHOWROOM_ADDRESS, SHOWROOM_HOURS } from '@/lib/showroom-contact';

const ORDER_DRAFT_KEY = 'emo_draft_frame_order';

interface FrameOrderDraft {
  userId: string;
  productId: string;
  fulfilment: 'HOME_DELIVERY' | 'SHOWROOM_COLLECTION';
  quantity: number;
  whatsappUpdatesOptIn?: boolean;
}

type LensNoticeLanguage = 'en' | 'hi' | 'ur';

const lensNoticeCopy: Record<LensNoticeLanguage, string> = {
  en: 'This order is for the frame only; prescription lenses are not included. For power or prescription lenses, visit our showroom or contact us.',
  hi: 'यह ऑर्डर केवल फ्रेम के लिए है; इसमें पावर/नंबर वाले लेंस शामिल नहीं हैं। पावर लेंस के लिए कृपया हमारे शोरूम पर आएं या हमसे संपर्क करें।',
  ur: 'یہ آرڈر صرف فریم کے لیے ہے؛ اس میں پاور/نمبر والے لینس شامل نہیں ہیں۔ پاور لینس کے لیے براہِ کرم ہمارے شوروم تشریف لائیں یا ہم سے رابطہ کریں۔',
};

const lensNoticeLanguageLabels: Record<LensNoticeLanguage, string> = {
  en: 'EN',
  hi: 'हिंदी',
  ur: 'اردو',
};

function phoneInputValue(phone?: string): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.startsWith('91') && digits.length === 12 ? digits.slice(2) : digits.slice(-10);
}

function readOrderDraft(): FrameOrderDraft | null {
  try {
    const raw = sessionStorage.getItem(ORDER_DRAFT_KEY);
    if (!raw) return null;
    const draft = JSON.parse(raw) as Partial<FrameOrderDraft>;
    const quantity = Math.trunc(Number(draft.quantity));
    if (
      typeof draft.productId !== 'string'
      || (draft.fulfilment !== 'HOME_DELIVERY' && draft.fulfilment !== 'SHOWROOM_COLLECTION')
      || !Number.isFinite(quantity)
      || quantity < 1
    ) return null;
    return {
      userId: typeof draft.userId === 'string' ? draft.userId : '',
      productId: draft.productId,
      fulfilment: draft.fulfilment,
      quantity: Math.max(1, Math.min(5, quantity)),
      whatsappUpdatesOptIn: typeof draft.whatsappUpdatesOptIn === 'boolean' ? draft.whatsappUpdatesOptIn : undefined,
    };
  } catch {
    return null;
  }
}

async function readFrameOrderRuleDiagnostics(uid: string, productId: string) {
  const inspectDocument = async (collectionName: 'users' | 'products' | 'frames') => {
    try {
      const documentId = collectionName === 'users' ? uid : productId;
      const snapshot = await getDoc(doc(db, collectionName, documentId));
      if (!snapshot.exists()) return { collection: collectionName, exists: false };
      const data = snapshot.data();
      if (collectionName === 'users') {
        return {
          collection: collectionName,
          exists: true,
          uidMatches: data.uid === undefined || data.uid === null || data.uid === uid,
          role: data.role ?? null,
          status: data.status ?? null,
        };
      }
      const priceFields = ['frameOnlyPriceInr', 'priceInr', 'price'] as const;
      return {
        collection: collectionName,
        exists: true,
        published: data.published === true,
        stockStatus: data.stockStatus ?? null,
        prices: Object.fromEntries(priceFields.map((field) => [
          field,
          { value: data[field] ?? null, type: typeof data[field] },
        ])),
      };
    } catch (error) {
      const errorCode = typeof error === 'object' && error !== null && 'code' in error
        ? String(error.code)
        : 'unknown';
      return { collection: collectionName, readError: errorCode };
    }
  };

  return Promise.all([
    inspectDocument('users'),
    inspectDocument('products'),
    inspectDocument('frames'),
  ]);
}

export function FrameOrderIntentModal() {
  const navigate = useNavigate();
  const { orderIntentProduct, setOrderIntentProduct } = useStorefront();
  const { user, profile, loading: authLoading } = useAuth();
  const location = useLocation();
  const customerProfile = user && profile && user.uid === profile.uid && profile.role === 'CUSTOMER'
    ? profile
    : null;
  const [fulfilment, setFulfilment] = useState<'HOME_DELIVERY' | 'SHOWROOM_COLLECTION'>('SHOWROOM_COLLECTION');
  const [quantity, setQuantity] = useState(1);
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [landmark, setLandmark] = useState('');
  const [customerName, setCustomerName] = useState(customerProfile?.fullName ?? '');
  const [customerPhone, setCustomerPhone] = useState(phoneInputValue(customerProfile?.phone));
  const [customerEmail, setCustomerEmail] = useState(customerProfile?.email || customerProfile?.authEmail || '');
  const [whatsappUpdatesOptIn, setWhatsappUpdatesOptIn] = useState(false);
  const [lensNoticeLanguage, setLensNoticeLanguage] = useState<LensNoticeLanguage>('en');
  const [hydratedDraftKey, setHydratedDraftKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [successOrderCode, setSuccessOrderCode] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!orderIntentProduct) {
      setHydratedDraftKey(null);
      return;
    }
    if (authLoading) return;
    setSuccessOrderCode('');
    const savedDraft = readOrderDraft();
    if (!customerProfile || (savedDraft && savedDraft.userId !== customerProfile.uid)) {
      try {
        sessionStorage.removeItem(ORDER_DRAFT_KEY);
      } catch (storageError) {
        console.error('Could not clear an order draft from a different or signed-out session', storageError);
      }
    }
    const draft = customerProfile && savedDraft?.userId === customerProfile.uid
      ? savedDraft
      : null;
    if (draft?.productId === orderIntentProduct.id) {
      setFulfilment(draft.fulfilment);
      setQuantity(draft.quantity);
      setDeliveryAddress('');
      setLandmark('');
      setCustomerName(customerProfile?.fullName ?? '');
      setCustomerPhone(phoneInputValue(customerProfile?.phone));
      setCustomerEmail(customerProfile?.email || customerProfile?.authEmail || '');
      setWhatsappUpdatesOptIn(draft.whatsappUpdatesOptIn ?? false);
    } else {
      setFulfilment('SHOWROOM_COLLECTION');
      setQuantity(1);
      setDeliveryAddress('');
      setLandmark('');
      setCustomerName(customerProfile?.fullName ?? '');
      setCustomerPhone(phoneInputValue(customerProfile?.phone));
      setCustomerEmail(customerProfile?.email || customerProfile?.authEmail || '');
      setWhatsappUpdatesOptIn(false);
    }
    setHydratedDraftKey(customerProfile
      ? `${customerProfile.uid}:${orderIntentProduct.id}`
      : null);
  }, [orderIntentProduct?.id, customerProfile?.uid, authLoading]);

  useEffect(() => {
    if (!customerProfile) return;
    setCustomerName((current) => current || customerProfile.fullName);
    setCustomerPhone((current) => current || phoneInputValue(customerProfile.phone));
    setCustomerEmail((current) => current || customerProfile.email || customerProfile.authEmail || '');
  }, [customerProfile?.uid, customerProfile?.fullName, customerProfile?.phone, customerProfile?.email, customerProfile?.authEmail]);

  useEffect(() => {
    if (!customerProfile
      || !orderIntentProduct
      || hydratedDraftKey !== `${customerProfile.uid}:${orderIntentProduct.id}`) return;
    try {
      sessionStorage.setItem(ORDER_DRAFT_KEY, JSON.stringify({
        userId: customerProfile.uid,
        productId: orderIntentProduct.id,
        fulfilment,
        quantity,
        whatsappUpdatesOptIn,
      } satisfies FrameOrderDraft));
    } catch {
      setError('Order details could not be saved on this device. Please keep this page open.');
    }
  }, [customerProfile?.uid, orderIntentProduct, hydratedDraftKey, fulfilment, quantity, whatsappUpdatesOptIn]);

  const clearCustomerDetails = () => {
    setCustomerName(customerProfile?.fullName ?? '');
    setCustomerPhone(phoneInputValue(customerProfile?.phone));
    setCustomerEmail(customerProfile?.email || customerProfile?.authEmail || '');
    setDeliveryAddress('');
    setLandmark('');
    setWhatsappUpdatesOptIn(false);
    setError('');
  };

  if (!orderIntentProduct || location.pathname === '/login') return null;

  const normalizedQuantity = Math.trunc(Number(quantity));
  const estimatedTotal = orderIntentProduct.frameOnlyPriceInr * normalizedQuantity;

  if (successOrderCode) {
    return (
      <Modal
        isOpen
        onClose={() => setOrderIntentProduct(null)}
        title="Order received"
        subtitle="Your request has been sent to Eye Metro Optics."
        mobileSheet
      >
        <div className="space-y-5 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-sage-100 text-2xl font-semibold text-sage-800">✓</div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-charcoal-500">Order code</p>
            <p className="mt-1 font-display text-2xl font-semibold text-charcoal-950">#{successOrderCode}</p>
          </div>
          <Badge tone="neutral">Order Placed</Badge>
          <p className="text-sm leading-relaxed text-charcoal-600">
            {orderIntentProduct.name} · Frame only · {formatInr(estimatedTotal)} frame subtotal · {fulfilment === 'HOME_DELIVERY' ? 'Local Home Delivery (COD)' : 'Collect from Showroom'}
          </p>
          <p className="rounded-xl bg-bronze-50 p-3 text-left text-xs text-charcoal-700">
            Power or prescription lenses require a showroom visit or a call to our optical team.
          </p>
          <div className="rounded-2xl border border-sage-600/20 bg-sage-100/60 p-4 text-left">
            <p className="text-xs font-semibold uppercase tracking-wide text-sage-800">Payment mode</p>
            <p className="mt-1 text-sm font-semibold text-charcoal-950">
              {fulfilment === 'HOME_DELIVERY' ? 'Cash on Delivery' : 'Pay at Showroom'}
            </p>
            <p className="mt-1 text-sm text-charcoal-700">
              {fulfilment === 'HOME_DELIVERY'
                ? `${formatInr(estimatedTotal)} frame subtotal payable on delivery`
                : `Inspect and pay ${formatInr(estimatedTotal)} frame subtotal at the showroom upon pickup`}
            </p>
          </div>
          <Button
            className="w-full"
            onClick={() => {
              setOrderIntentProduct(null);
              navigate('/account');
            }}
          >
            View My Orders
          </Button>
        </div>
      </Modal>
    );
  }

  if (profile?.role === 'ADMIN') {
    return (
      <Modal
        isOpen
        onClose={() => setOrderIntentProduct(null)}
        title="Use a customer account to order"
        subtitle="Administrator accounts cannot place customer frame orders."
        mobileSheet
      >
        <div className="space-y-4">
          <div className="flex items-center gap-4 rounded-2xl border border-ivory-300 bg-white p-4">
            <img src={orderIntentProduct.images[0]?.imageUrl} alt={orderIntentProduct.name} className="h-20 w-24 rounded-xl border border-ivory-200 object-cover" />
            <div>
              <p className="text-xs font-semibold text-bronze-700">{orderIntentProduct.frameCode}</p>
              <p className="font-display mt-1 text-lg font-semibold text-charcoal-950">{orderIntentProduct.name}</p>
              <p className="mt-1 text-sm font-semibold text-charcoal-800">{formatInr(orderIntentProduct.frameOnlyPriceInr)}</p>
            </div>
          </div>
          <p className="text-sm text-charcoal-600">Sign out, then sign in with a customer account to continue checkout.</p>
          <Button
            className="w-full"
            disabled={authLoading}
            onClick={() => navigate('/login', {
              state: { from: location.pathname, notice: 'Sign in or create an account to place and track your order.' },
            })}
          >
            Login or Create Account
          </Button>
        </div>
      </Modal>
    );
  }

  const submitOrder = async () => {
    if (authLoading) {
      setError('Please wait while we check your account session.');
      return;
    }
    if ((user && !customerProfile) || (profile && !user)) {
      setError('Your signed-in account could not be verified for this order. Please log out or contact the showroom.');
      return;
    }
    const resolvedName = customerName.trim();
    const normalizedPhone = normalizePhone(customerPhone);
    const resolvedEmail = customerEmail.trim();
    if (resolvedName.length < 2 || resolvedName.length > 80) {
      setError('Enter your full name (2–80 characters).');
      return;
    }
    if (!normalizedPhone) {
      setError('Enter a valid Indian mobile number with 10 digits.');
      return;
    }
    if (resolvedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resolvedEmail)) {
      setError('Enter a valid email address or leave it blank.');
      return;
    }
    if (fulfilment === 'HOME_DELIVERY' && deliveryAddress.trim().length < 10) {
      setError('Enter your complete local delivery address.');
      return;
    }
    if (fulfilment === 'HOME_DELIVERY' && landmark.trim().length < 2) {
      setError('Enter a nearby landmark for local delivery.');
      return;
    }
    if (orderIntentProduct.stockStatus !== 'AVAILABLE') {
      setError('This frame is currently unavailable. Please contact the showroom.');
      return;
    }
    if (!Number.isFinite(orderIntentProduct.frameOnlyPriceInr)
      || orderIntentProduct.frameOnlyPriceInr < 450
      || !Number.isFinite(normalizedQuantity)
      || normalizedQuantity < 1
      || normalizedQuantity > 5) {
      setError('This frame price or quantity is invalid. Refresh the catalog and try again.');
      return;
    }
    if (!customerProfile) {
      setError('Sign in with a customer account to place this order. Your details are saved while you sign in.');
      return;
    }
    const authUid = auth.currentUser?.uid ?? null;
    if (!authUid || authUid !== customerProfile.uid || user?.uid !== customerProfile.uid) {
      setError('Your Firebase sign-in session no longer matches this customer account. Sign in again and retry.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (!isFirebaseConfigured) throw new Error('Order services are not configured yet.');
      const orderCollection = 'frameOnlyOrders';
      const orderRef = doc(collection(db, orderCollection));
      const orderCode = `EMO-${orderRef.id.toUpperCase()}`;
      const fulfillmentType = fulfilment === 'HOME_DELIVERY' ? 'HOME_DELIVERY' : 'SHOWROOM_PICKUP';
      const orderPayload = {
        orderCode,
        userId: customerProfile.uid,
        customerId: customerProfile.uid,
        customerName: resolvedName,
        customerPhone: normalizedPhone,
        customerEmail: resolvedEmail,
        whatsappUpdatesOptIn,
        whatsappConsentAt: whatsappUpdatesOptIn ? serverTimestamp() : null,
        items: [{
          productId: orderIntentProduct.id,
          frameCode: orderIntentProduct.frameCode,
          name: orderIntentProduct.name,
          imageUrl: orderIntentProduct.images[0]?.imageUrl ?? '',
          quantity: normalizedQuantity,
          unitPriceInr: orderIntentProduct.frameOnlyPriceInr,
          totalInr: estimatedTotal,
          lensPlan: 'FRAME_ONLY',
        }],
        productId: orderIntentProduct.id,
        frameCode: orderIntentProduct.frameCode,
        productName: orderIntentProduct.name,
        imageUrl: orderIntentProduct.images[0]?.imageUrl ?? '',
        quantity: normalizedQuantity,
        frameOnlyPriceInr: orderIntentProduct.frameOnlyPriceInr,
        totalInr: estimatedTotal,
        totalAmount: estimatedTotal,
        fulfillmentType,
        handoverMethod: fulfilment,
        deliveryMethod: fulfilment === 'HOME_DELIVERY' ? 'LOCAL_HOME_DELIVERY' : 'SHOWROOM_COLLECTION',
        fulfilmentMethod: fulfilment,
        ...(fulfilment === 'HOME_DELIVERY'
          ? { deliveryAddress: deliveryAddress.trim(), landmark: landmark.trim() }
          : {}),
        paymentMethod: fulfilment === 'HOME_DELIVERY' ? 'COD' : 'PAY_AT_SHOWROOM',
        paymentStatus: 'UNPAID',
        lensesIncluded: false,
        lensPlan: 'FRAME_ONLY',
        status: 'ORDER_PLACED',
        cancelReason: null,
        cancelledBy: null,
        expectedFulfillment: '',
        statusNote: '',
        statusUpdatedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (import.meta.env.DEV) {
        const ruleDocumentDiagnostics = await readFrameOrderRuleDiagnostics(authUid, orderIntentProduct.id);
        console.info('[frame-order] Firestore create request', {
          collection: orderCollection,
          documentPath: orderRef.path,
          authUid,
          profileUid: customerProfile.uid,
          authUidMatchesProfile: authUid === customerProfile.uid,
          profileRole: customerProfile.role,
          profileStatus: customerProfile.status,
          payloadKeys: Object.keys(orderPayload),
          payloadSummary: {
            productId: orderIntentProduct.id,
            frameOnlyPriceInr: orderIntentProduct.frameOnlyPriceInr,
            quantity: normalizedQuantity,
            totalAmount: estimatedTotal,
            fulfillmentType,
            paymentMethod: fulfilment === 'HOME_DELIVERY' ? 'COD' : 'PAY_AT_SHOWROOM',
            includesDeliveryAddress: fulfilment === 'HOME_DELIVERY',
          },
          ruleDocumentDiagnostics,
        });
      }
      await setDoc(orderRef, orderPayload);
      setSuccessOrderCode(orderCode);
      setDeliveryAddress('');
      setLandmark('');
      try {
        sessionStorage.removeItem(ORDER_DRAFT_KEY);
      } catch (storageError) {
        console.error('Could not clear the confirmed frame order draft', storageError);
      }
    } catch (submitError) {
      if (import.meta.env.DEV) {
        console.error('[frame-order] Firestore create failed', {
          collection: 'frameOnlyOrders',
          authUid: auth.currentUser?.uid ?? null,
          profileUid: customerProfile.uid,
          payloadKeys: [
            'orderCode', 'userId', 'customerId', 'customerName', 'customerPhone',
            'customerEmail', 'whatsappUpdatesOptIn', 'whatsappConsentAt', 'items',
            'productId', 'frameCode', 'productName', 'imageUrl', 'quantity',
            'frameOnlyPriceInr', 'totalInr', 'totalAmount', 'fulfillmentType',
            'handoverMethod', 'deliveryMethod', 'fulfilmentMethod', 'paymentMethod',
            'paymentStatus', 'lensesIncluded', 'lensPlan', 'status', 'cancelReason',
            'cancelledBy', 'expectedFulfillment', 'statusNote', 'statusUpdatedAt',
            'createdAt', 'updatedAt',
            ...(fulfilment === 'HOME_DELIVERY' ? ['deliveryAddress', 'landmark'] : []),
          ],
        });
      }
      logFirebaseError('Could not save frame order to Firestore', submitError);
      setError(formatFirebaseError(submitError, 'Your order request could not be submitted.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(orderIntentProduct)}
      onClose={() => setOrderIntentProduct(null)}
      title="Order this frame"
      subtitle="Frame only · prescription lenses are fitted in-store"
      maxWidthClass="max-w-2xl"
      mobileSheet
    >
      <div className="min-w-0 space-y-4 sm:space-y-5">
        <div className="flex min-w-0 items-center gap-3 rounded-2xl border border-ivory-300 bg-white p-3 sm:gap-4 sm:p-4">
          <img
            src={orderIntentProduct.images[0]?.imageUrl}
            alt={orderIntentProduct.name}
            className="h-16 w-20 shrink-0 rounded-xl border border-ivory-200 bg-[#F9F6F0] object-contain sm:h-20 sm:w-24"
          />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-bronze-700">
                {orderIntentProduct.frameCode}
              </span>
              <Badge tone="neutral">FRAME ONLY</Badge>
            </div>
            <h3 className="font-display mt-1 break-words text-base font-semibold text-charcoal-950 sm:text-xl">
              {orderIntentProduct.name}
            </h3>
            <p className="mt-1 text-sm font-semibold text-charcoal-900">
              Frame-only price: {formatInr(orderIntentProduct.frameOnlyPriceInr)} each
            </p>
          </div>
        </div>

        <div className="min-w-0 rounded-2xl border border-ivory-300 bg-ivory-50 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-charcoal-950">Customer details</h3>
              <p className="mt-1 text-xs text-charcoal-600">Enter the contact details for the person receiving this order.</p>
            </div>
            <div className="flex items-center gap-2">
              <Badge tone="neutral">Editable</Badge>
              <button
                className="rounded-full border border-ivory-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-charcoal-700 hover:bg-ivory-100"
                onClick={clearCustomerDetails}
                type="button"
              >
                Clear
              </button>
            </div>
          </div>
          <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
            <label className="block min-w-0 space-y-1.5 text-sm font-medium text-charcoal-800">
              Full Name *
              <input
                autoComplete="name"
                className="h-11 w-full min-w-0 rounded-xl border border-ivory-300 bg-white px-3 text-sm focus:border-bronze-600 focus:outline-none"
                maxLength={80}
                minLength={2}
                onChange={(event) => {
                  setCustomerName(event.target.value);
                  setError('');
                }}
                placeholder="Enter your name"
                required
                value={customerName}
              />
            </label>
            <label className="block min-w-0 space-y-1.5 text-sm font-medium text-charcoal-800">
              Phone Number *
              <input
                autoComplete="tel"
                className="h-11 w-full min-w-0 rounded-xl border border-ivory-300 bg-white px-3 text-sm focus:border-bronze-600 focus:outline-none"
                inputMode="numeric"
                maxLength={10}
                onChange={(event) => {
                  setCustomerPhone(event.target.value.replace(/\D/g, '').slice(0, 10));
                  setError('');
                }}
                placeholder="10-digit mobile number"
                required
                type="tel"
                value={customerPhone}
              />
            </label>
            <label className="block min-w-0 space-y-1.5 text-sm font-medium text-charcoal-800 sm:col-span-2">
              Email
              <input
                autoComplete="email"
                className="h-11 w-full min-w-0 rounded-xl border border-ivory-300 bg-white px-3 text-sm focus:border-bronze-600 focus:outline-none"
                maxLength={254}
                onChange={(event) => {
                  setCustomerEmail(event.target.value);
                  setError('');
                }}
                placeholder="you@example.com"
                type="email"
                value={customerEmail}
              />
            </label>
          </div>
          <label className="mt-3 flex min-w-0 cursor-pointer items-start gap-2.5 rounded-xl border border-ivory-200 bg-white p-3 text-xs leading-relaxed text-charcoal-700">
            <input
              checked={whatsappUpdatesOptIn}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#16845B]"
              onChange={(event) => setWhatsappUpdatesOptIn(event.target.checked)}
              type="checkbox"
            />
            <span>
              Send me order and status updates on WhatsApp. This is optional; automated delivery depends on WhatsApp service availability.
            </span>
          </label>
          {!customerProfile && !authLoading ? (
            <p className="mt-3 text-xs leading-relaxed text-charcoal-600">
              Sign in with a customer account before placing the order.{' '}
              <Link
                className="font-semibold text-bronze-700 underline underline-offset-2"
                state={{ from: location.pathname, notice: 'Sign in to place and track your frame order.' }}
                to="/login"
              >
                Sign in
              </Link>
            </p>
          ) : null}
        </div>

        <div className="min-w-0 rounded-xl border border-[#D6C7AE] bg-[#FCFBF8] p-4 text-sm text-charcoal-800 sm:p-5">
          <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
            <p className="min-w-0 flex-1 text-xs font-semibold uppercase tracking-wide text-[#5C4B32]">Frame-only / power-lens notice</p>
            <div aria-label="Notice language" className="inline-flex shrink-0 rounded-full border border-[#D6C7AE] bg-white p-0.5">
              {(Object.keys(lensNoticeLanguageLabels) as LensNoticeLanguage[]).map((language) => (
                <button
                  aria-pressed={lensNoticeLanguage === language}
                  className={`rounded-full px-2.5 py-1 text-[10px] font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-bronze-600 ${
                    lensNoticeLanguage === language
                      ? 'bg-[#1A1714] text-white'
                      : 'text-charcoal-700 hover:bg-[#F3ECE0]'
                  }`}
                  key={language}
                  onClick={() => setLensNoticeLanguage(language)}
                  type="button"
                >
                  {lensNoticeLanguageLabels[language]}
                </button>
              ))}
            </div>
          </div>
          <p
            className={`mt-2 min-w-0 break-words text-sm leading-relaxed text-[#1A1714] [overflow-wrap:anywhere] ${
              lensNoticeLanguage === 'ur' ? 'text-right' : 'text-left'
            }`}
            dir={lensNoticeLanguage === 'ur' ? 'rtl' : 'ltr'}
            lang={lensNoticeLanguage === 'en' ? 'en' : lensNoticeLanguage}
          >
            {lensNoticeCopy[lensNoticeLanguage]}
          </p>
        </div>

        <section className="min-w-0 space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-charcoal-600">Choose handover</h3>
          <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3">
            <button
              type="button"
              aria-pressed={fulfilment === 'SHOWROOM_COLLECTION'}
              onClick={() => setFulfilment('SHOWROOM_COLLECTION')}
              className={`min-w-0 rounded-2xl border p-3 text-left transition sm:p-4 ${
                fulfilment === 'SHOWROOM_COLLECTION'
                  ? 'border-charcoal-900 bg-white shadow-xs'
                  : 'border-ivory-300 bg-ivory-100/60 hover:bg-white'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <MapPin className="h-5 w-5 shrink-0 text-bronze-700" />
                <span className="break-words text-sm font-semibold text-charcoal-950">Collect from Showroom</span>
              </span>
              <p className="mt-1 text-xs leading-relaxed text-charcoal-500">Inspect the frame and pay by cash or UPI at pickup.</p>
            </button>

            <button
              type="button"
              aria-pressed={fulfilment === 'HOME_DELIVERY'}
              onClick={() => setFulfilment('HOME_DELIVERY')}
              className={`min-w-0 rounded-2xl border p-3 text-left transition sm:p-4 ${
                fulfilment === 'HOME_DELIVERY'
                  ? 'border-charcoal-900 bg-white shadow-xs'
                  : 'border-ivory-300 bg-ivory-100/60 hover:bg-white'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Truck className="h-5 w-5 shrink-0 text-bronze-700" />
                <span className="break-words text-sm font-semibold text-charcoal-950">Local Home Delivery</span>
              </span>
              <p className="mt-1 text-xs leading-relaxed text-charcoal-500">For configured local areas; pay at doorstep handover.</p>
            </button>
          </div>
        </section>

        {fulfilment === 'HOME_DELIVERY' ? (
          <div className="min-w-0 space-y-3 rounded-2xl border border-ivory-300 bg-white p-3 sm:p-4">
            <label className="block min-w-0 space-y-1.5 text-sm font-medium text-charcoal-800">
              Delivery Address *
              <textarea
                autoComplete="street-address"
                className="min-h-20 w-full min-w-0 resize-y rounded-xl border border-ivory-300 bg-white px-3 py-2.5 text-sm focus:border-bronze-600 focus:outline-none sm:min-h-24 sm:px-4"
                maxLength={500}
                minLength={10}
                onChange={(event) => setDeliveryAddress(event.target.value)}
                required
                value={deliveryAddress}
              />
            </label>
            <label className="block min-w-0 space-y-1.5 text-sm font-medium text-charcoal-800">
              Nearby Landmark *
              <input
                autoComplete="off"
                className="h-11 w-full min-w-0 rounded-xl border border-ivory-300 bg-white px-3 text-sm focus:border-bronze-600 focus:outline-none"
                maxLength={120}
                onChange={(event) => setLandmark(event.target.value)}
                required
                value={landmark}
              />
            </label>
          </div>
        ) : (
          <div className="min-w-0 rounded-xl border border-ivory-300 bg-white p-3 text-sm">
            <p className="font-semibold text-charcoal-900">Showroom pickup</p>
            <p className="mt-1 break-words text-charcoal-700">{SHOWROOM_ADDRESS}</p>
            <p className="mt-1 break-words text-xs text-charcoal-500">{SHOWROOM_HOURS}</p>
          </div>
        )}

        <div className="flex min-w-0 items-center justify-between rounded-xl border border-ivory-300 bg-white px-3 py-2.5">
          <span className="text-sm font-medium text-charcoal-800">Quantity</span>
          <div className="flex shrink-0 items-center gap-3">
            <button
              type="button"
              aria-label="Decrease quantity"
              onClick={() => setQuantity((current) => Math.max(1, current - 1))}
              className="h-8 w-8 rounded-full border border-ivory-300 text-sm font-semibold hover:bg-ivory-200"
            >
              -
            </button>
            <span className="w-6 text-center text-sm font-semibold">{quantity}</span>
            <button
              type="button"
              aria-label="Increase quantity"
              onClick={() => setQuantity((current) => Math.min(5, current + 1))}
              className="h-8 w-8 rounded-full border border-ivory-300 text-sm font-semibold hover:bg-ivory-200"
            >
              +
            </button>
          </div>
        </div>

        <div className="flex min-w-0 items-start gap-3 rounded-xl border border-sage-600/20 bg-sage-100/60 p-3 text-xs leading-relaxed text-sage-700">
          <Banknote className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="min-w-0">
            <p className="font-semibold text-charcoal-950">
              {fulfilment === 'HOME_DELIVERY' ? 'Cash on Delivery (COD)' : 'Pay at Showroom'}
            </p>
            <p className="mt-1">
              {fulfilment === 'HOME_DELIVERY'
                ? 'Pay by cash or UPI at doorstep handover.'
                : 'Inspect and pay at the showroom when you collect.'}
            </p>
          </div>
        </div>

        {error ? <p role="alert" className="min-w-0 break-words rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}

        <div className="sticky bottom-0 z-10 -mx-4 -mb-4 mt-2 flex min-w-0 items-center justify-between gap-2 border-t border-[#E3D8C6] bg-[#FCFBF8] px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 sm:static sm:mx-0 sm:mb-0 sm:mt-0 sm:rounded-xl sm:border-0 sm:bg-transparent sm:p-0">
          <div className="min-w-0">
            <p className="text-[10px] font-medium text-charcoal-500 sm:text-xs">
              {fulfilment === 'HOME_DELIVERY' ? 'Frame subtotal · COD' : 'Frame subtotal · pay at pickup'}
            </p>
            <p className="text-sm font-bold text-charcoal-950 sm:text-base">{formatInr(estimatedTotal)}</p>
          </div>
          <Button
            className="h-11 min-w-[132px] shrink-0 px-4 text-xs font-bold sm:h-12 sm:px-6 sm:text-sm"
            disabled={busy || authLoading || orderIntentProduct.stockStatus !== 'AVAILABLE'}
            onClick={() => void submitOrder()}
          >
            {busy ? 'Submitting...' : 'Confirm Order'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
