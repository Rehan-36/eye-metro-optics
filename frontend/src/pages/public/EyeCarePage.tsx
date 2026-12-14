import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { DEFAULT_DOCTORS, mapDoctorProfile } from '@/data/doctors';
import { db, isFirebaseConfigured } from '@/lib/firebase';

export function EyeCarePage() {
  const [doctors, setDoctors] = useState(DEFAULT_DOCTORS);

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    let active = true;
    const unsubscribe = onSnapshot(
      query(collection(db, 'doctors'), where('published', '==', true)),
      (snapshot) => {
        if (!active) return;
        const publishedDoctors = snapshot.docs
          .map((doctor) => mapDoctorProfile(doctor.id, doctor.data()))
          .filter((doctor) => doctor.name);
        setDoctors(publishedDoctors.length ? publishedDoctors : DEFAULT_DOCTORS);
      },
      (error: unknown) => {
        if (!active) return;
        console.warn('Using default doctor profiles because public doctor data could not be loaded.', error);
        setDoctors(DEFAULT_DOCTORS);
      },
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return (
      <div className="container-editorial py-12 sm:py-16">
        <div className="mx-auto max-w-3xl">
          <p className="text-center text-xs font-semibold uppercase tracking-[0.18em] text-bronze-700">Care for your vision</p>
          <h1 className="font-display mt-2 text-center text-4xl font-semibold text-charcoal-950 sm:text-5xl">Eye Care at the Showroom</h1>
          <p className="mx-auto mt-3 max-w-2xl text-center text-sm leading-relaxed text-charcoal-600">
            Request an eye-care appointment. The showroom will contact you to confirm the visit time; prescription verification and lens fitting take place in person.
          </p>

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <section className="rounded-3xl border border-charcoal-800 bg-charcoal-950 p-6 text-ivory-50 sm:p-8">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-bronze-500">Our doctors</p>
              <div className="mt-5 space-y-4">
                {doctors.map((doctor) => (
                  <article key={doctor.name} className="flex items-start gap-5 rounded-2xl border border-[#EAE4D9] bg-[#FFFFFF] p-4 text-charcoal-950 transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-[#C8A96E] hover:shadow-[0_16px_30px_-20px_rgba(128,100,58,0.38)]">
                    <img
                      alt={`Portrait of ${doctor.name}`}
                      className="h-28 w-28 shrink-0 rounded-2xl border border-[#C8A96E]/35 bg-[#F3EBDD] object-cover object-top ring-1 ring-[#C8A96E]/20"
                      onError={(event) => {
                        event.currentTarget.src = '/images/doctors/doctor-portrait.svg';
                      }}
                      src={doctor.photoUrl}
                    />
                    <div>
                      <h2 className="font-display text-xl font-semibold">{doctor.name}</h2>
                      <p className="mt-1 text-xs leading-relaxed text-charcoal-600">{doctor.specialization}</p>
                      {doctor.intro ? (
                        <p className="mt-2 line-clamp-4 text-sm leading-relaxed text-charcoal-600">{doctor.intro}</p>
                      ) : null}
                    </div>
                  </article>
                ))}
              </div>
            </section>

            <div className="flex flex-col justify-center rounded-3xl border border-ivory-300 bg-white p-6 shadow-subtle sm:p-8">
              <h2 className="font-display text-2xl font-semibold text-charcoal-950">Eye Checkup Appointment</h2>
              <p className="mt-2 text-sm leading-relaxed text-charcoal-600">
                Share your preferred date and appointment details. Sign in only when you are ready to confirm.
              </p>
              <Link className="mt-5 block" to="/book-checkup">
                <Button className="w-full" size="lg">Book Eye Checkup</Button>
              </Link>
            </div>
          </div>
        </div>
      </div>
  );
}
