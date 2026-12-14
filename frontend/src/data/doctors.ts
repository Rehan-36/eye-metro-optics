export interface DoctorProfile {
  id: string;
  name: string;
  intro: string;
  photoUrl: string;
  specialization: string;
}

export const DEFAULT_DOCTORS: DoctorProfile[] = [
  {
    id: 'dr-salman-t-khan',
    name: 'Dr. Salman T. Khan',
    intro: '',
    photoUrl: '/images/doctors/doctor-salman-portrait.svg',
    specialization: 'Eye Care & Vision Consultation',
  },
  {
    id: 'dr-shahnawaz',
    name: 'Dr. Shahnawaz',
    intro: '',
    photoUrl: '/images/doctors/doctor-shahnawaz-portrait.svg',
    specialization: 'Eye Care & Vision Consultation',
  },
];

export function resolvePublicImageUrl(value: string): string {
  const path = value.trim();
  if (path.startsWith('/public/')) return path.slice('/public'.length);
  if (path.startsWith('public/')) return `/${path.slice('public/'.length)}`;
  return path;
}

export function mapDoctorProfile(id: string, data: Record<string, unknown>): DoctorProfile {
  const name = String(data.name ?? '').trim();
  const photoUrl = resolvePublicImageUrl(String(data.photoUrl ?? '').trim());
  return {
    id,
    name,
    intro: String(data.intro ?? data.shortIntro ?? ''),
    photoUrl: photoUrl || '/images/doctors/doctor-portrait.svg',
    specialization: String(data.specialization ?? 'Eye Care & Vision Consultation'),
  };
}
