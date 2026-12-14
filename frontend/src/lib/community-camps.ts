export interface CampShareDetails {
  title: string;
  organizer: string;
  partner: string;
  campAddress: string;
  timing: string;
  dateOrDay: string;
  note: string;
}

export const DEFAULT_EYE_CAMP = {
  title: 'Free Eye Checkup Camp',
  organizer: 'Al Youth Foundation',
  partner: 'Eye Metro Optics, Govandi',
  campAddress: 'Road No. 14, Near Bihari Masjid, Baiganwadi, Govandi, Mumbai - 400043',
  mapsUrl: '',
  timing: '2:00 PM – 4:00 PM',
  dateOrDay: 'Sunday',
  note: 'Agar ghar mein purana chashma ya eye slip rakhi hai toh saath le aayein.',
  bannerImage: '/images/community-eye-camp-al-youth-foundation.svg',
  isActive: true,
};

export function resolveCampBannerImageUrl(value: string): string {
  return value.startsWith('/public/') ? value.slice('/public'.length) : value;
}

export function buildCampLocationUrl(mapLink: string, fullAddress: string, landmark = ''): string {
  const directLink = mapLink.trim();
  if (directLink) return directLink;
  const destination = [fullAddress.trim(), landmark.trim()].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(destination)}`;
}

export function buildCampShareMessage(camp: CampShareDetails, mapsLink: string): string {
  return [
    `👓 *FREE EYE CHECKUP CAMP — ${camp.organizer.toUpperCase()}* 👓`,
    `*In Association with ${camp.partner}*`,
    '',
    'Aankhon ki free checkup aur vision guidance ke liye zaroor aayein!',
    '',
    `📍 *Camp Address:* ${camp.campAddress}`,
    `⏰ *Timing:* ${camp.timing}`,
    `📅 *Day/Date:* ${camp.dateOrDay}`,
    '',
    '🗺️ *Google Maps Direction (Camp Location):*',
    mapsLink,
    '',
    `✅ *Zaroori Baat:* ${camp.note}`,
    '👨‍👩‍👧‍👦 *Apne parivaar aur mohalle ke doston ke saath zaroor share karein taaki zarooratmand logon ko madad mil sake.*',
    '',
    '_Shared via Eye Metro Optics_',
  ].join('\n');
}

export function isGoogleMapsLocationUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return url.protocol === 'https:'
      && (
        host === 'goo.gl'
        || host === 'maps.app.goo.gl'
        || host === 'google.com'
        || host.endsWith('.google.com')
        || host === 'google.co.in'
        || host.endsWith('.google.co.in')
      );
  } catch {
    return false;
  }
}
