import { useEffect, useState } from 'react';
import { collection, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Banknote, MapPin, MessageCircle, Truck } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/context/AuthContext';
import {
  CONTACT_LENS_CATALOG_TYPE,
  CONTACT_LENS_SUBTYPE_OPTIONS,
  type ContactLensProduct,
} from '@/lib/contact-lenses';
import { formatFirebaseError, logFirebaseError } from '@/lib/firebase-error';
import { auth, db, isFirebaseConfigured } from '@/lib/firebase';
import { normalizePhone } from '@/lib/auth';
import { buildMetroOpticsWhatsAppUrl } from '@/lib/order-whatsapp';
import { formatInr } from '@/lib/utils';

type Fulfilment = 'HOME_DELIVERY' | 'SHOWROOM_COLLECTION';

function phoneInputValue(phone?: string): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.startsWith('91') && digits.length === 12 ? digits.slice(2) : digits.slice(-10);
}

export function ContactLensOrderIntentModal({
  product,
  onClose,
}: {
  product: ContactLensProduct | null;
  onClose: () => void;
}) {
  const location = useLocation();
  const { user, profile, loading: authLoading } = useAuth();
  const isInactiveCustomer = Boolean(
    user && profile && user.uid === profile.uid
    && profile.role === 'CUSTOMER' && profile.status !== 'ACTIVE',
  );
  const customerProfile = user && profile && user.uid === profile.uid
    && profile.role === 'CUSTOMER' && profile.status === 'ACTIVE'
    ? profile
    : null;
  const [fulfilment, setFulfilment] = useState<Fulfilment>('SHOWROOM_COLLECTION');
  const [quantity, setQuantity] = useState(1);
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [landmark, setLandmark] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [whatsappUpdatesOptIn, setWhatsappUpdatesOptIn] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [successOrderCode, setSuccessOrderCode] = useState('');
  const [successWhatsAppUrl, setSuccessWhatsAppUrl] = useState('');

  useEffect(() => {
    if (!product) return;
    setFulfilment('SHOWROOM_COLLECTION');
    setQuantity(1);
    setDeliveryAddress('');
    setLandmark('');
    setCustomerName(customerProfile?.fullName ?? '');
    setCustomerPhone(phoneInputValue(customerProfile?.phone));
    setCustomerEmail(customerProfile?.email || customerProfile?.authEmail || '');
    setWhatsappUpdatesOptIn(false);
    setError('');
    setSuccessOrderCode('');
    setSuccessWhatsAppUrl('');
  }, [
    product?.id,
    customerProfile?.uid,
    customerProfile?.fullName,
    customerProfile?.phone,
    customerProfile?.email,
    customerProfile?.authEmail,
  ]);

  if (!product) return null;

  const total = product.priceInr * quantity;
  const subtypeLabel = CONTACT_LENS_SUBTYPE_OPTIONS[product.contactLensGroup]
    .find((option) => option.value === product.contactLensSubType)?.label ?? product.contactLensSubType;

  const submitOrder = async () => {
    if (authLoading) {
      setError('Please wait while we verify your account.');
      return;
    }
    if (isInactiveCustomer) {
      setError('Your customer account is inactive. Contact the showroom to reactivate it before ordering.');
      return;
    }
    if (!customerProfile || !user || user.uid !== customerProfile.uid || auth.currentUser?.uid !== user.uid) {
      setError('Sign in with an active customer account before placing this order.');
      return;
    }
    if (!product.published || product.stockStatus !== 'AVAILABLE') {
      setError('This contact lens product is currently unavailable. Please contact the showroom.');
      return;
    }
    if (!Number.isFinite(product.priceInr) || product.priceInr <= 0) {
      setError('This product does not have a valid price yet. Please contact the showroom.');
      return;
    }

    const resolvedName = customerName.trim();
    const normalizedPhone = normalizePhone(customerPhone);
    const resolvedEmail = customerEmail.trim();
    const normalizedQuantity = Math.trunc(Number(quantity));
    if (resolvedName.length < 2 || resolvedName.length > 80) {
      setError('Enter your full name (2–80 characters).');
      return;
    }
    if (!normalizedPhone) {
      setError('Enter a valid Indian mobile number with 10 digits.');
      return;
    }
    if (resolvedEmail.length > 254 || (resolvedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resolvedEmail))) {
      setError('Enter a valid email address or leave it blank.');
      return;
    }
    if (!Number.isInteger(normalizedQuantity) || normalizedQuantity < 1 || normalizedQuantity > 5) {
      setError('Choose a quantity between 1 and 5.');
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

    setBusy(true);
    setError('');
    const collectionName = 'orders';
    let payloadKeys: string[] = [];

    try {
      if (!isFirebaseConfigured) throw new Error('Order services are not configured yet.');
      if (auth.currentUser?.uid !== customerProfile.uid) {
        setError('Your account changed before the order could be saved. Please try again.');
        return;
      }
      const orderRef = doc(collection(db, collectionName));
      const orderCode = `EMO-CL-${orderRef.id.toUpperCase()}`;
      const priceInr = product.priceInr;
      const totalAmount = priceInr * normalizedQuantity;
      const fulfillmentType = fulfilment === 'HOME_DELIVERY' ? 'HOME_DELIVERY' : 'SHOWROOM_PICKUP';
      const orderPayload = {
        orderCode,
        orderType: CONTACT_LENS_CATALOG_TYPE,
        catalogType: CONTACT_LENS_CATALOG_TYPE,
        userId: customerProfile.uid,
        customerId: customerProfile.uid,
        customerName: resolvedName,
        customerPhone: normalizedPhone,
        customerEmail: resolvedEmail,
        whatsappUpdatesOptIn,
        whatsappConsentAt: whatsappUpdatesOptIn ? serverTimestamp() : null,
        items: [{
          catalogType: CONTACT_LENS_CATALOG_TYPE,
          productId: product.id,
          contactLensCode: product.contactLensCode,
          contactLensGroup: product.contactLensGroup,
          contactLensSubType: product.contactLensSubType,
          name: product.name,
          imageUrl: product.imageUrl,
          quantity: normalizedQuantity,
          unitPriceInr: priceInr,
          totalInr: totalAmount,
        }],
        productId: product.id,
        contactLensCode: product.contactLensCode,
        contactLensGroup: product.contactLensGroup,
        contactLensSubType: product.contactLensSubType,
        productName: product.name,
        imageUrl: product.imageUrl,
        quantity: normalizedQuantity,
        priceInr,
        totalInr: totalAmount,
        totalAmount,
        fulfillmentType,
        handoverMethod: fulfilment,
        deliveryMethod: fulfilment === 'HOME_DELIVERY' ? 'LOCAL_HOME_DELIVERY' : 'SHOWROOM_COLLECTION',
        fulfilmentMethod: fulfilment === 'HOME_DELIVERY' ? 'HOME_DELIVERY' : 'SHOWROOM_COLLECTION',
        paymentMethod: fulfilment === 'HOME_DELIVERY' ? 'COD' : 'PAY_AT_SHOWROOM',
        paymentStatus: 'PENDING',
        status: 'RECEIVED',
        lensPlan: 'CONTACT_LENS',
        cancelReason: null,
        cancelledBy: null,
        statusNote: '',
        statusUpdatedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        ...(fulfilment === 'HOME_DELIVERY'
          ? { deliveryAddress: deliveryAddress.trim(), landmark: landmark.trim() }
          : {}),
      };
      payloadKeys = Object.keys(orderPayload);
      await setDoc(orderRef, orderPayload);
      if (auth.currentUser?.uid === customerProfile.uid) {
        setSuccessOrderCode(orderCode);
        setSuccessWhatsAppUrl(buildMetroOpticsWhatsAppUrl(orderPayload));
      } else {
        setError(`Order ${orderCode} was saved to the previous account. Do not submit it again; sign back in to that account to view it.`);
      }
    } catch (submitError) {
      const currentUser = auth.currentUser;
      const errorCode = typeof submitError === 'object' && submitError !== null && 'code' in submitError
        ? String(submitError.code)
        : 'unknown';
      console.error('[contact-lens-order] Firestore create failed', {
        collection: collectionName,
        isSignedIn: currentUser !== null,
        uid: currentUser?.uid ?? null,
        profileUid: customerProfile.uid,
        profileRole: customerProfile.role,
        profileStatus: customerProfile.status,
        errorCode,
        error: submitError,
        payloadKeys,
      });
      logFirebaseError('Could not save Contact Lens order to Firestore', submitError);
      setError(errorCode === 'permission-denied'
        ? 'Your order was not saved because Firestore denied this customer order. Please verify your account is active and try again, or contact the showroom.'
        : formatFirebaseError(submitError, 'Your order request could not be submitted. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(product)}
      onClose={onClose}
      title={successOrderCode ? 'Order received' : 'Order contact lenses'}
      subtitle={successOrderCode ? 'Your request has been sent to Eye Metro Optics.' : 'Choose local delivery (COD) or showroom pickup.'}
      maxWidthClass="max-w-2xl"
      mobileSheet
    >
      {successOrderCode ? (
        <div className="space-y-4 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-sage-100 text-2xl font-semibold text-sage-800">✓</div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-charcoal-500">Order code</p>
            <p className="mt-1 font-display text-2xl font-semibold text-charcoal-950">#{successOrderCode}</p>
          </div>
          <Badge tone="neutral">Order placed</Badge>
          <p className="text-sm leading-relaxed text-charcoal-600">
            {product.name} · {quantity} item{quantity === 1 ? '' : 's'} · {formatInr(total)}
          </p>
          <div className="space-y-2">
            <a
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#16845B] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#116B49] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#16845B] focus-visible:ring-offset-2"
              href={successWhatsAppUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              <MessageCircle aria-hidden="true" className="h-4 w-4" />
              Send Order on WhatsApp
            </a>
            <p className="text-xs leading-relaxed text-charcoal-600">
              Opens a prefilled message to the Govandi showroom. Tap Send in WhatsApp to share it.
            </p>
          </div>
          <Button className="w-full" onClick={onClose}>Continue shopping</Button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-2xl border border-ivory-300 bg-white p-3">
            {product.imageUrl ? (
              <img alt="" className="h-16 w-20 rounded-xl bg-[#F9F6F0] object-contain" src={product.imageUrl} />
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-bronze-700">{subtypeLabel}</p>
              <h3 className="mt-1 font-display text-base font-semibold text-charcoal-950">{product.name}</h3>
              <p className="mt-1 text-sm font-semibold text-charcoal-900">{formatInr(product.priceInr)} each</p>
            </div>
          </div>

          {isInactiveCustomer ? (
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800" role="status">
              Your customer account is inactive. Contact the showroom to reactivate it before ordering.
            </p>
          ) : !customerProfile && !authLoading ? (
            <p className="rounded-xl bg-bronze-50 p-3 text-sm text-charcoal-700">
              Sign in with an active customer account to place and track your order.{' '}
              <Link className="font-semibold text-bronze-700 underline" state={{ from: location.pathname }} to="/login">Sign in</Link>
            </p>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1.5 text-xs font-medium text-charcoal-800">
              Full Name *
              <input autoComplete="name" className="h-11 w-full rounded-xl border border-ivory-300 bg-white px-3 text-sm" maxLength={80} onChange={(event) => setCustomerName(event.target.value)} required value={customerName} />
            </label>
            <label className="space-y-1.5 text-xs font-medium text-charcoal-800">
              Phone Number *
              <input autoComplete="tel" className="h-11 w-full rounded-xl border border-ivory-300 bg-white px-3 text-sm" inputMode="numeric" maxLength={10} onChange={(event) => setCustomerPhone(event.target.value.replace(/\D/g, '').slice(0, 10))} required value={customerPhone} />
            </label>
            <label className="space-y-1.5 text-xs font-medium text-charcoal-800 sm:col-span-2">
              Email
              <input autoComplete="email" className="h-11 w-full rounded-xl border border-ivory-300 bg-white px-3 text-sm" maxLength={254} onChange={(event) => setCustomerEmail(event.target.value)} type="email" value={customerEmail} />
            </label>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-ivory-200 bg-white p-3 text-xs leading-relaxed text-charcoal-700">
            <input checked={whatsappUpdatesOptIn} className="mt-0.5 h-4 w-4 shrink-0 accent-[#16845B]" onChange={(event) => setWhatsappUpdatesOptIn(event.target.checked)} type="checkbox" />
            <span>Send me order and status updates on WhatsApp. This is optional; automated delivery depends on WhatsApp service availability.</span>
          </label>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-charcoal-600">Choose handover</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                aria-pressed={fulfilment === 'SHOWROOM_COLLECTION'}
                className={`rounded-2xl border p-3 text-left transition ${fulfilment === 'SHOWROOM_COLLECTION' ? 'border-charcoal-900 bg-white shadow-xs' : 'border-ivory-300 bg-ivory-100/60 hover:bg-white'}`}
                onClick={() => setFulfilment('SHOWROOM_COLLECTION')}
                type="button"
              >
                <span className="flex items-center gap-2 text-sm font-semibold text-charcoal-900"><MapPin className="h-4 w-4" /> Showroom pickup</span>
                <span className="mt-1 block text-xs text-charcoal-600">Pay at the showroom when you collect.</span>
              </button>
              <button
                aria-pressed={fulfilment === 'HOME_DELIVERY'}
                className={`rounded-2xl border p-3 text-left transition ${fulfilment === 'HOME_DELIVERY' ? 'border-charcoal-900 bg-white shadow-xs' : 'border-ivory-300 bg-ivory-100/60 hover:bg-white'}`}
                onClick={() => setFulfilment('HOME_DELIVERY')}
                type="button"
              >
                <span className="flex items-center gap-2 text-sm font-semibold text-charcoal-900"><Truck className="h-4 w-4" /> Local home delivery</span>
                <span className="mt-1 block text-xs text-charcoal-600">Cash or UPI at doorstep handover.</span>
              </button>
            </div>
          </section>

          {fulfilment === 'HOME_DELIVERY' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1.5 text-xs font-medium text-charcoal-800 sm:col-span-2">
                Delivery address *
                <textarea className="min-h-20 w-full rounded-xl border border-ivory-300 bg-white px-3 py-2 text-sm" maxLength={500} onChange={(event) => setDeliveryAddress(event.target.value)} required value={deliveryAddress} />
              </label>
              <label className="space-y-1.5 text-xs font-medium text-charcoal-800 sm:col-span-2">
                Landmark *
                <input className="h-11 w-full rounded-xl border border-ivory-300 bg-white px-3 text-sm" maxLength={120} onChange={(event) => setLandmark(event.target.value)} required value={landmark} />
              </label>
            </div>
          ) : null}

          <div className="flex items-center justify-between rounded-xl border border-ivory-300 bg-white px-3 py-2.5">
            <span className="text-sm font-medium text-charcoal-800">Quantity</span>
            <div className="flex items-center gap-3">
              <button aria-label="Decrease quantity" className="h-8 w-8 rounded-full border border-ivory-300" onClick={() => setQuantity((current) => Math.max(1, current - 1))} type="button">-</button>
              <span className="w-6 text-center text-sm font-semibold">{quantity}</span>
              <button aria-label="Increase quantity" className="h-8 w-8 rounded-full border border-ivory-300" onClick={() => setQuantity((current) => Math.min(5, current + 1))} type="button">+</button>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-xl border border-sage-600/20 bg-sage-100/60 p-3 text-xs text-sage-700">
            <Banknote className="h-5 w-5 shrink-0" />
            <div>
              <p className="font-semibold text-charcoal-950">{fulfilment === 'HOME_DELIVERY' ? 'Cash on Delivery (COD)' : 'Pay at Showroom'}</p>
              <p className="mt-1">{fulfilment === 'HOME_DELIVERY' ? 'Pay by cash or UPI at doorstep handover.' : 'Inspect and pay at the showroom when you collect.'}</p>
            </div>
          </div>

          {error ? <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p> : null}

          <div className="flex items-center justify-between gap-3 border-t border-ivory-300 pt-3">
            <div>
              <p className="text-[10px] font-medium text-charcoal-500">Order total</p>
              <p className="text-base font-bold text-charcoal-950">{formatInr(total)}</p>
            </div>
            <Button
              className="min-w-[140px]"
              disabled={busy || authLoading || !customerProfile || product.priceInr <= 0 || product.stockStatus !== 'AVAILABLE'}
              onClick={() => void submitOrder()}
            >
              {busy ? 'Submitting...' : 'Confirm Order'}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
