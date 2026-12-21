import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/context/AuthContext';
import { normalizePhone } from '@/lib/auth';
import { auth, db, isFirebaseConfigured } from '@/lib/firebase';
import { formatFirebaseError, logFirebaseError } from '@/lib/firebase-error';

const DRAFT_KEY = 'emo_draft_eye_checkup';
const TIME_SLOTS = ['10:00 AM – 12:00 PM', '12:00 PM – 2:00 PM', '2:00 PM – 4:00 PM', '4:00 PM – 6:00 PM'];

interface CheckupDraft {
  fullName: string;
  phone: string;
  requestedDate: string;
  timeSlot: string;
  reason: string;
}

const emptyDraft: CheckupDraft = {
  fullName: '',
  phone: '',
  requestedDate: '',
  timeSlot: '',
  reason: '',
};

function readDraft(): CheckupDraft {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return emptyDraft;
    const saved = JSON.parse(raw) as Partial<CheckupDraft>;
    return {
      fullName: typeof saved.fullName === 'string' ? saved.fullName : '',
      phone: typeof saved.phone === 'string' ? saved.phone : '',
      requestedDate: typeof saved.requestedDate === 'string' ? saved.requestedDate : '',
      timeSlot: typeof saved.timeSlot === 'string' ? saved.timeSlot : '',
      reason: typeof saved.reason === 'string' ? saved.reason : '',
    };
  } catch {
    return emptyDraft;
  }
}

const fieldClass =
  'h-11 w-full rounded-xl border border-ivory-300 bg-white px-4 text-sm text-charcoal-950 placeholder:text-charcoal-400 focus:border-bronze-600 focus:outline-none focus:ring-2 focus:ring-bronze-600/15';

export function EyeCheckupPage() {
  const navigate = useNavigate();
  const { user, profile, loading } = useAuth();
  const [values, setValues] = useState<CheckupDraft>(readDraft);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (profile?.role !== 'CUSTOMER') return;
    setValues((current) => ({
      ...current,
      fullName: current.fullName || profile.fullName,
      phone: current.phone || profile.phone,
    }));
  }, [profile]);

  const update = (key: keyof CheckupDraft, value: string) => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setConfirmation('');
    if (loading) {
      setError('Please wait while we verify your account.');
      return;
    }
    const normalizedPhone = normalizePhone(values.phone);
    if (!normalizedPhone) {
      setError('Enter a valid Indian mobile number.');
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

    if (!customerProfile) {
      try {
        sessionStorage.setItem(DRAFT_KEY, JSON.stringify(values));
      } catch {
        setError('We could not save your details on this device. Please keep this page open and try again.');
        return;
      }
      navigate('/login', {
        state: {
          from: '/book-checkup',
          notice: 'Sign in required to confirm your booking. Your details are saved on this device.',
        },
      });
      return;
    }

    setBusy(true);
    try {
      if (!isFirebaseConfigured) throw new Error('Appointment services are not configured yet.');
      if (auth.currentUser?.uid !== customerProfile.uid) {
        setError('Your account changed before the appointment could be saved. Please try again.');
        return;
      }
      const appointment = await addDoc(collection(db, 'appointments'), {
        userId: customerProfile.uid,
        customerId: customerProfile.uid,
        patientName: values.fullName.trim(),
        customerName: values.fullName.trim(),
        customerPhone: normalizedPhone,
        phone: normalizedPhone,
        appointmentType: 'Eye Checkup',
        requestedDate: values.requestedDate,
        timeSlot: values.timeSlot,
        notes: values.reason.trim(),
        reason: values.reason.trim(),
        status: 'REQUESTED',
        source: 'WEBSITE',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (auth.currentUser?.uid !== customerProfile.uid) {
        setError(`Appointment ${appointment.id.slice(0, 8).toUpperCase()} was saved to the previous account. Sign back in to that account to view it.`);
        return;
      }
      try {
        sessionStorage.removeItem(DRAFT_KEY);
      } catch (storageError) {
        console.error('Could not clear the confirmed eye checkup draft', storageError);
      }
      setValues(emptyDraft);
      setConfirmation('Your booking request is confirmed. The showroom will contact you to finalize the appointment.');
    } catch (submitError) {
      logFirebaseError('Could not save eye checkup appointment to Firestore', submitError);
      setError(formatFirebaseError(submitError, 'Your booking could not be submitted. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container-editorial py-12 sm:py-16">
      <div className="mx-auto max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-bronze-700">A considered moment for your vision</p>
        <h1 className="font-display mt-2 text-4xl font-semibold text-charcoal-950 sm:text-5xl">Book an Eye Checkup</h1>
        <p className="mt-3 text-sm leading-relaxed text-charcoal-600">
          Choose a preferred date and time, and tell us what you need. You can complete the form first; sign-in is only needed to confirm your request.
        </p>

        {confirmation ? (
          <section aria-labelledby="checkup-confirmed-title" className="mt-7 space-y-4 rounded-3xl border border-sage-600/20 bg-white p-6 text-center shadow-subtle sm:p-8" role="status">
            <div aria-hidden="true" className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-sage-100 text-2xl font-semibold text-sage-800">✓</div>
            <div>
              <h2 className="font-display text-2xl font-semibold text-charcoal-950" id="checkup-confirmed-title">Booking Confirmed</h2>
              <p className="mt-2 text-sm leading-relaxed text-charcoal-600">{confirmation}</p>
            </div>
            <Button onClick={() => {
              setValues(emptyDraft);
              setError('');
              setConfirmation('');
            }} type="button">
              Book another checkup
            </Button>
          </section>
        ) : (
        <form onSubmit={submit} className="mt-7 space-y-5 rounded-3xl border border-ivory-300 bg-white p-6 shadow-subtle sm:p-8">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5 text-sm font-medium text-charcoal-800">
              Full Name
              <input
                autoComplete="name"
                className={fieldClass}
                maxLength={80}
                minLength={2}
                onChange={(event) => update('fullName', event.target.value)}
                required
                value={values.fullName}
              />
            </label>
            <label className="block space-y-1.5 text-sm font-medium text-charcoal-800">
              Phone Number
              <input
                autoComplete="tel"
                className={fieldClass}
                inputMode="tel"
                maxLength={16}
                minLength={10}
                onChange={(event) => update('phone', event.target.value)}
                placeholder="+91 98765 43210"
                required
                value={values.phone}
              />
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5 text-sm font-medium text-charcoal-800">
              Preferred Date
              <input
                className={fieldClass}
                min={new Date().toISOString().slice(0, 10)}
                onChange={(event) => update('requestedDate', event.target.value)}
                required
                type="date"
                value={values.requestedDate}
              />
            </label>
            <label className="block space-y-1.5 text-sm font-medium text-charcoal-800">
              Time Slot
              <select
                className={fieldClass}
                onChange={(event) => update('timeSlot', event.target.value)}
                required
                value={values.timeSlot}
              >
                <option value="">Select a preferred time</option>
                {TIME_SLOTS.map((timeSlot) => <option key={timeSlot} value={timeSlot}>{timeSlot}</option>)}
              </select>
            </label>
          </div>

          <label className="block space-y-1.5 text-sm font-medium text-charcoal-800">
            Reason / Notes <span className="font-normal text-charcoal-500">(optional)</span>
            <textarea
              className="min-h-28 w-full rounded-xl border border-ivory-300 bg-white px-4 py-3 text-sm text-charcoal-950 placeholder:text-charcoal-400 focus:border-bronze-600 focus:outline-none focus:ring-2 focus:ring-bronze-600/15"
              maxLength={1500}
              onChange={(event) => update('reason', event.target.value)}
              placeholder="Share anything you would like our team to know before your visit."
              value={values.reason}
            />
          </label>

          {error ? <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p> : null}

          <Button className="w-full" disabled={busy || loading} size="lg" type="submit">
            {busy ? 'Confirming...' : profile?.role === 'CUSTOMER' ? 'Confirm Booking' : 'Sign in to Confirm Booking'}
          </Button>
          <p className="text-center text-xs text-charcoal-500">
            Prefer to explore first? <Link className="font-medium text-bronze-700 hover:underline" to="/eye-care">Back to Eye Care</Link>
          </p>
        </form>
        )}
      </div>
    </div>
  );
}
