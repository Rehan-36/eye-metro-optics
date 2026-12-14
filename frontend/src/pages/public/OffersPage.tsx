import { useEffect, useState } from 'react';
import { collection, getDocs, query, Timestamp, where } from 'firebase/firestore';
import { Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { db, isFirebaseConfigured } from '@/lib/firebase';
import { logFirebaseError } from '@/lib/firebase-error';

interface Offer {
  id: string;
  title: string;
  description: string;
  discountValue?: string | number;
  conditions?: string;
  endsAt?: Timestamp;
}

export function OffersPage() {
  const [offers, setOffers] = useState<Offer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    let active = true;
    if (!isFirebaseConfigured) {
      setOffers([]);
      setError('');
      setLoading(false);
      return () => { active = false; };
    }
    let timeoutId: number | undefined;
    setLoading(true);
    setError('');
    const now = Timestamp.now();
    const offersQuery = getDocs(query(
      collection(db, 'offers'),
      where('active', '==', true),
      where('startsAt', '<=', now),
      where('endsAt', '>', now),
    ));
    const timeout = new Promise<never>((_, reject) => {
      timeoutId = window.setTimeout(
        () => reject(new Error('Current offers are taking too long to load. Please try again later.')),
        15_000,
      );
    });
    void Promise.race([offersQuery, timeout])
      .then((result) => {
        if (active) {
          setOffers(result.docs.map((snapshot) => ({
            id: snapshot.id,
            title: String(snapshot.get('title') ?? ''),
            description: String(snapshot.get('description') ?? ''),
            discountValue: snapshot.get('discountValue'),
            conditions: typeof snapshot.get('conditions') === 'string' ? snapshot.get('conditions') : undefined,
            endsAt: snapshot.get('endsAt') as Timestamp | undefined,
          })));
        }
      })
      .catch((loadError: unknown) => {
        logFirebaseError('Could not load storefront offers', loadError);
        if (active) {
          setOffers([]);
          setError('Offers are temporarily unavailable. Please contact the showroom for current eye-care and eyewear benefits.');
        }
      })
      .finally(() => {
        if (timeoutId !== undefined) window.clearTimeout(timeoutId);
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    };
  }, [retryToken]);

  return (
    <div className="container-editorial py-12 sm:py-16">
      <div className="mx-auto max-w-4xl">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-bronze-700">Eye care & eyewear</p>
        <h1 className="font-display mt-2 text-4xl font-semibold text-charcoal-950 sm:text-5xl">Offers &amp; Eye Benefits</h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-charcoal-600">
          Any benefits shown here are subject to their stated eligibility and validity. Prescription choices and final quotations are confirmed in person.
        </p>
        {error ? (
          <div role="alert" className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E8E2D8] bg-[#FCFBF8] p-4 text-sm text-charcoal-700">
            <p>{error}</p>
            <button
              className="shrink-0 rounded-full border border-[#D5C5AA] px-4 py-2 text-xs font-semibold text-charcoal-900 transition hover:bg-[#F1EBDD]"
              onClick={() => setRetryToken((token) => token + 1)}
              type="button"
            >
              Try again
            </button>
          </div>
        ) : null}
        {loading ? <p className="mt-8 text-sm text-charcoal-600">Loading current offers...</p> : null}
        {!loading && !error && offers.length === 0 ? (
          <div className="mt-8">
            <EmptyState icon={<Sparkles className="h-5 w-5" />} title="No current offers" description="Please contact the showroom for current eye-care and eyewear benefits." />
          </div>
        ) : null}
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          {offers.map((offer) => (
            <article key={offer.id} className="rounded-2xl border border-ivory-300 bg-white p-6 shadow-subtle">
              <Badge tone="bronze">Current offer</Badge>
              <h2 className="font-display mt-3 text-2xl font-semibold text-charcoal-950">{offer.title}</h2>
              {offer.discountValue !== undefined ? <p className="mt-2 text-sm font-semibold text-bronze-700">{offer.discountValue}</p> : null}
              <p className="mt-2 text-sm leading-relaxed text-charcoal-600">{offer.description}</p>
              {offer.conditions ? <p className="mt-3 border-t border-ivory-200 pt-3 text-xs leading-relaxed text-charcoal-500">{offer.conditions}</p> : null}
              {offer.endsAt ? <p className="mt-3 text-xs text-charcoal-500">Valid through {offer.endsAt.toDate().toLocaleDateString('en-IN')}</p> : null}
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
