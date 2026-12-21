import { useEffect, useState, type FormEvent } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/context/AuthContext';
import { useStorefront } from '@/context/StorefrontContext';
import { auth, db, isFirebaseConfigured } from '@/lib/firebase';
import { formatFirebaseError, logFirebaseError } from '@/lib/firebase-error';
import { normalizePhone } from '@/lib/auth';

const VISIT_DRAFT_KEY = 'emo_draft_showroom_visit';

interface VisitDraft {
  customerName: string;
  customerPhone: string;
  note: string;
  preferredDate: string;
  preferredTime: string;
  frames: Array<{ productId: string; frameCode: string; name: string; imageUrl: string }>;
}

function readVisitDraft(): VisitDraft {
  try {
    const raw = sessionStorage.getItem(VISIT_DRAFT_KEY);
    if (!raw) return { customerName: '', customerPhone: '', note: '', preferredDate: '', preferredTime: '', frames: [] };
    const draft = JSON.parse(raw) as Partial<Record<keyof VisitDraft, unknown>> & {
      requestedDate?: unknown;
      requestedTime?: unknown;
    };
    return {
      customerName: typeof draft.customerName === 'string' ? draft.customerName : '',
      customerPhone: typeof draft.customerPhone === 'string' ? draft.customerPhone : '',
      note: typeof draft.note === 'string' ? draft.note : '',
      preferredDate: typeof draft.preferredDate === 'string'
        ? draft.preferredDate
        : typeof draft.requestedDate === 'string' ? draft.requestedDate : '',
      preferredTime: typeof draft.preferredTime === 'string'
        ? draft.preferredTime
        : typeof draft.requestedTime === 'string' ? draft.requestedTime : '',
      frames: Array.isArray(draft.frames)
        ? draft.frames.filter((frame): frame is VisitDraft['frames'][number] => (
            typeof frame === 'object'
            && frame !== null
            && 'productId' in frame
            && typeof frame.productId === 'string'
            && 'frameCode' in frame
            && typeof frame.frameCode === 'string'
            && 'name' in frame
            && typeof frame.name === 'string'
            && 'imageUrl' in frame
            && typeof frame.imageUrl === 'string'
          ))
        : [],
    };
  } catch {
    return { customerName: '', customerPhone: '', note: '', preferredDate: '', preferredTime: '', frames: [] };
  }
}

export function ShowroomBookingPage() {
  const navigate = useNavigate();
  const { user, profile, loading: authLoading } = useAuth();
  const { selectedFrames, removeVisitFrame } = useStorefront();
  const [visitDraft, setVisitDraft] = useState<VisitDraft>(() => {
    const draft = readVisitDraft();
    return {
      ...draft,
      customerName: draft.customerName || profile?.fullName || '',
      customerPhone: draft.customerPhone || profile?.phone || '',
    };
  });
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      sessionStorage.setItem(VISIT_DRAFT_KEY, JSON.stringify(visitDraft));
    } catch (error) {
      console.error('Could not save showroom visit details on this device', error);
    }
  }, [visitDraft]);

  useEffect(() => {
    if (!profile) return;
    setVisitDraft((current) => ({
      ...current,
      customerName: profile.fullName,
      customerPhone: profile.phone,
    }));
  }, [profile?.uid, profile?.fullName, profile?.phone]);

  useEffect(() => {
    if (!selectedFrames.length) return;
    setVisitDraft((current) => ({
      ...current,
      frames: selectedFrames.map(({ product }) => ({
        productId: product.id,
        frameCode: product.frameCode,
        name: product.name,
        imageUrl: product.images[0]?.imageUrl ?? '',
      })),
    }));
  }, [selectedFrames]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setConfirmation('');
    if (authLoading) {
      setError('Please wait while we check your account session.');
      return;
    }
    const customerProfile = user && profile && user.uid === profile.uid
      && profile.role === 'CUSTOMER' && profile.status === 'ACTIVE'
      ? profile
      : null;
    if (
      (user && !customerProfile)
      || (profile && !user)
      || (customerProfile && auth.currentUser?.uid !== customerProfile.uid)
    ) {
      setError('Your signed-in account could not be verified for this request. Please log out or contact the showroom.');
      return;
    }
    if (profile && profile.role !== 'CUSTOMER') {
      setError('A customer account is required to request a showroom visit.');
      return;
    }
    if (!customerProfile) {
      try {
        sessionStorage.setItem(VISIT_DRAFT_KEY, JSON.stringify({
          ...visitDraft,
          frames: selectedFrames.map(({ product }) => ({
            productId: product.id,
            frameCode: product.frameCode,
            name: product.name,
            imageUrl: product.images[0]?.imageUrl ?? '',
          })),
        }));
      } catch {
        setError('Your visit details could not be saved on this device. Please keep this page open while signing in.');
        return;
      }
      navigate('/login', {
        state: {
          from: '/book-visit',
          notice: 'Sign in to save this visit to your account. Your selected frames and visit details are retained on this device.',
        },
      });
      return;
    }
    const customerName = customerProfile?.fullName.trim() ?? visitDraft.customerName.trim();
    const customerPhone = normalizePhone(customerProfile?.phone ?? visitDraft.customerPhone);
    if (customerName.length < 2 || customerName.length > 80) {
      setError('Enter your full name (2–80 characters).');
      return;
    }
    if (!customerPhone) {
      setError('Enter a valid Indian mobile number with 10 digits.');
      return;
    }
    if (!visitDraft.preferredDate || !visitDraft.preferredTime) {
      setError('Choose your preferred visit date and time.');
      return;
    }
    const appointmentFrames = selectedFrames.length
      ? selectedFrames.map(({ product }) => ({
          productId: product.id,
          frameCode: product.frameCode,
          name: product.name,
          imageUrl: product.images[0]?.imageUrl ?? '',
        }))
      : visitDraft.frames;
    if (!appointmentFrames.length) {
      setError('Select at least one frame before requesting a showroom visit.');
      return;
    }
    setBusy(true);
    try {
      if (!isFirebaseConfigured) throw new Error('Booking services are not configured yet.');
      if (auth.currentUser?.uid !== customerProfile.uid) {
        setError('Your account changed before the visit could be saved. Please try again.');
        return;
      }
      const booking = await addDoc(collection(db, 'showroomBookings'), {
        userId: customerProfile.uid,
        customerId: customerProfile.uid,
        customerName: customerProfile.fullName,
        customerPhone,
        note: visitDraft.note.trim(),
        preferredDate: visitDraft.preferredDate,
        preferredTime: visitDraft.preferredTime,
        frames: appointmentFrames,
        requestedVisitDate: visitDraft.preferredDate,
        requestedTime: visitDraft.preferredTime,
        source: 'WEBSITE',
        status: 'Pending',
        availabilityConfirmed: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const reference = `EMB-${booking.id.slice(0, 8).toUpperCase()}`;
      if (auth.currentUser?.uid !== customerProfile.uid) {
        setError(`Visit request ${reference} was saved to the previous account. Sign back in to that account to view it.`);
        return;
      }
      setConfirmation(`Your showroom visit request ${reference} has been received. The showroom will confirm availability.`);
      try {
        sessionStorage.removeItem(VISIT_DRAFT_KEY);
      } catch (storageError) {
        console.error('Could not clear the confirmed showroom visit draft', storageError);
      }
      selectedFrames.forEach(({ product }) => removeVisitFrame(product.id));
    } catch (submitError) {
      logFirebaseError('Could not save showroom visit to Firestore', submitError);
      setError(formatFirebaseError(submitError, 'Your booking could not be submitted. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const appointmentFrameList = selectedFrames.length
    ? selectedFrames.map(({ product }) => ({
        productId: product.id,
        frameCode: product.frameCode,
        name: product.name,
        imageUrl: product.images[0]?.imageUrl ?? '',
      }))
    : visitDraft.frames;

  return (
    <div className="container-editorial py-12 sm:py-16">
      <div className="mx-auto max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-bronze-700">In-person frame consultation</p>
        <h1 className="font-display mt-2 text-4xl font-semibold text-charcoal-950 sm:text-5xl">Request a Showroom Visit</h1>
        <p className="mt-3 text-sm leading-relaxed text-charcoal-600">
          Bring your selected frames together for an in-store try-on. Prescription verification, lens selection, availability, and final quotation are confirmed by the showroom.
        </p>
        <form onSubmit={submit} className="mt-7 rounded-3xl border border-ivory-300 bg-white p-6 shadow-subtle sm:p-8">
          {appointmentFrameList.length ? (
            <ul className="space-y-3">
              {appointmentFrameList.map((frame) => (
                <li key={frame.productId} className="flex items-center gap-3 rounded-xl bg-ivory-100 p-3">
                  {frame.imageUrl ? <img className="h-14 w-16 rounded-lg object-cover" src={frame.imageUrl} alt={frame.name} /> : null}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-charcoal-900">{frame.name}</p>
                    <p className="text-xs text-charcoal-600">{frame.frameCode}</p>
                  </div>
                  <button
                    className="text-xs font-medium text-charcoal-600 hover:text-red-700"
                    onClick={() => {
                      removeVisitFrame(frame.productId);
                      setVisitDraft((current) => ({
                        ...current,
                        frames: current.frames.filter((item) => item.productId !== frame.productId),
                      }));
                    }}
                    type="button"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-xl bg-ivory-100 p-4 text-sm text-charcoal-700">
              Your selected-frame tray is empty. <Link className="font-semibold text-bronze-700 hover:underline" to="/eyewear">Browse frames</Link> and add the styles you would like to try in-store.
            </p>
          )}
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5 text-sm font-medium text-charcoal-800">
              Customer Full Name *
              <input
                autoComplete="name"
                className="h-11 w-full rounded-xl border border-ivory-300 bg-white px-4 text-sm focus:border-bronze-600 focus:outline-none"
                maxLength={80}
                onChange={(event) => setVisitDraft((current) => ({ ...current, customerName: event.target.value }))}
                readOnly={Boolean(profile)}
                required
                value={visitDraft.customerName}
              />
            </label>
            <label className="block space-y-1.5 text-sm font-medium text-charcoal-800">
              Phone Number *
              <input
                autoComplete="tel"
                className="h-11 w-full rounded-xl border border-ivory-300 bg-white px-4 text-sm focus:border-bronze-600 focus:outline-none"
                inputMode="tel"
                onChange={(event) => setVisitDraft((current) => ({ ...current, customerPhone: event.target.value }))}
                readOnly={Boolean(profile)}
                required
                type="tel"
                value={visitDraft.customerPhone}
              />
            </label>
          </div>
          {!profile && !authLoading ? (
            <p className="mt-4 rounded-xl bg-bronze-100 p-4 text-sm text-charcoal-800">
              Log in or register to save this visit to your account and manage it from My Showroom Visits on any device.
            </p>
          ) : null}
          <label className="mt-4 block space-y-1.5 text-sm font-medium text-charcoal-800">
            Optional Note / Area
            <textarea
              className="min-h-20 w-full rounded-xl border border-ivory-300 bg-white px-4 py-3 text-sm focus:border-bronze-600 focus:outline-none"
              maxLength={500}
              onChange={(event) => setVisitDraft((current) => ({ ...current, note: event.target.value }))}
              placeholder="Your area or the frames/lenses you are interested in"
              value={visitDraft.note}
            />
          </label>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5 text-sm font-medium text-charcoal-800">
              Preferred Visit Date *
              <input
                className="h-11 w-full rounded-xl border border-ivory-300 bg-white px-4 text-sm focus:border-bronze-600 focus:outline-none"
                min={new Date().toISOString().slice(0, 10)}
                onChange={(event) => setVisitDraft((current) => ({ ...current, preferredDate: event.target.value }))}
                required
                type="date"
                value={visitDraft.preferredDate}
              />
            </label>
            <label className="block space-y-1.5 text-sm font-medium text-charcoal-800">
              Preferred Visit Time *
              <input
                className="h-11 w-full rounded-xl border border-ivory-300 bg-white px-4 text-sm focus:border-bronze-600 focus:outline-none"
                onChange={(event) => setVisitDraft((current) => ({ ...current, preferredTime: event.target.value }))}
                required
                type="time"
                value={visitDraft.preferredTime}
              />
            </label>
          </div>
          {error ? <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
          {confirmation ? <p role="status" className="mt-4 rounded-xl bg-sage-100 p-3 text-sm text-sage-800">{confirmation}</p> : null}
          <Button className="mt-5 w-full" disabled={busy || authLoading || Boolean(confirmation) || appointmentFrameList.length === 0} size="lg" type="submit">
            {busy ? 'Submitting request...' : confirmation ? 'Request Received' : profile?.role === 'CUSTOMER' ? 'Request Showroom Visit' : 'Sign in to Request Visit'}
          </Button>
        </form>
      </div>
    </div>
  );
}
