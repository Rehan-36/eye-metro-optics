import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { addDoc, collection, doc, onSnapshot, query, serverTimestamp, where, type DocumentData, type QuerySnapshot } from 'firebase/firestore';
import {
  ArrowRight,
  CalendarDays,
  CalendarCheck,
  CheckCircle2,
  Clock3,
  Copy,
  Eye,
  HeartHandshake,
  MapPin,
  Play,
  Share2,
  Star,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { db, isFirebaseConfigured } from '@/lib/firebase';
import { formatFirebaseError, logFirebaseError } from '@/lib/firebase-error';
import { DEFAULT_DOCTORS, mapDoctorProfile, resolvePublicImageUrl } from '@/data/doctors';
import {
  PREVIEW_CATEGORIES,
  PREVIEW_PRODUCTS,
} from '@/data/devPreviewFixtures';
import { subscribePublishedFrameProducts } from '@/lib/frames';
import { ProductCard } from '@/components/eyewear/ProductCard';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/context/AuthContext';
import {
  buildCampLocationUrl,
  buildCampShareMessage,
  DEFAULT_EYE_CAMP,
  resolveCampBannerImageUrl,
} from '@/lib/community-camps';

interface ShowcaseVideo {
  id: string;
  title: string;
  description: string;
  videoUrl: string;
  thumbnailUrl: string;
  platform: 'YOUTUBE' | 'INSTAGRAM' | 'UPLOAD';
  category: 'SHOWROOM' | 'FRAME' | 'PROMO';
  sortOrder?: number;
}

interface CommunityCamp {
  id: string;
  title: string;
  organizer: string;
  partner: string;
  dateOrDay: string;
  timing: string;
  campAddress: string;
  mapsUrl: string;
  status: string;
  note: string;
  bannerImage: string;
  isActive: boolean;
}

interface CustomerReview {
  id: string;
  customerName: string;
  comment: string;
  rating: number;
}

const defaultCommunityCamp: CommunityCamp = {
  id: 'default-eye-camp',
  ...DEFAULT_EYE_CAMP,
  status: 'UPCOMING',
};

interface SiteContent {
  announcementText: string;
  heroHeadline: string;
  heroDescription: string;
  heroImageUrl: string;
}

const defaultSiteContent: SiteContent = {
  announcementText: '',
  heroHeadline: 'Modern Eyewear, Thoughtful Optics & In-Store Precision.',
  heroDescription: 'Discover handcrafted eyeglasses and sunglasses online, and visit our Govandi showroom.',
  heroImageUrl: '/images/hero-eyewear.jpg',
};

function renderHeroHeadline(headline: string) {
  const highlightedText = 'Thoughtful Optics';
  const highlightIndex = headline.indexOf(highlightedText);

  if (highlightIndex === -1) return headline;

  return (
    <>
      {headline.slice(0, highlightIndex)}
      <span className="text-[#9A5B13]">{highlightedText}</span>
      {headline.slice(highlightIndex + highlightedText.length)}
    </>
  );
}

const reasonsToChoose = [
  {
    title: 'Frames Starting at ₹450 Only',
    description: 'Stylish, durable everyday eyeglasses and sunglasses at honest, pocket-friendly showroom prices.',
    icon: CheckCircle2,
  },
  {
    title: 'Accurate In-Store Eye Testing',
    description: 'Professional vision checkup and prescription guidance at our Road No. 10, Baiganwadi, Govandi showroom.',
    icon: Eye,
  },
  {
    title: 'Expert Lens Fitting',
    description: 'Blue-cut, anti-glare, single-vision, bifocal, and progressive lenses fitted with precision.',
    icon: ShieldCheck,
  },
  {
    title: 'Multi-Frame Showroom Visits',
    description: 'Try your shortlisted styles in person before deciding.',
    icon: CalendarDays,
  },
  {
    title: 'Pay Offline at Handover',
    description: 'Zero online payment stress; pay at delivery or directly at our showroom counter.',
    icon: Wallet,
  },
  {
    title: 'Free Local After-Sales Care',
    description: 'Complimentary frame alignment, nose-pad adjustments, and support whenever you visit.',
    icon: HeartHandshake,
  },
];

function getEmbedUrl(video: ShowcaseVideo): string | null {
  try {
    const url = new URL(video.videoUrl);
    if (video.platform === 'YOUTUBE') {
      const videoId = getYouTubeVideoId(video.videoUrl);
      return videoId && /^[\w-]{11}$/.test(videoId)
        ? `https://www.youtube-nocookie.com/embed/${videoId}`
        : null;
    }
    if (video.platform === 'INSTAGRAM') {
      const match = url.pathname.match(/\/(reel|p)\/([^/]+)/);
      return match ? `https://www.instagram.com/${match[1]}/${match[2]}/embed/` : null;
    }
  } catch {
    return null;
  }
  return null;
}

function getYouTubeVideoId(videoUrl: string): string | null {
  try {
    const url = new URL(videoUrl);
    const videoId = url.hostname === 'youtu.be'
      ? url.pathname.slice(1)
      : url.searchParams.get('v') ?? url.pathname.match(/\/(?:embed|shorts)\/([^/]+)/)?.[1];
    return videoId && /^[\w-]{11}$/.test(videoId) ? videoId : null;
  } catch {
    return null;
  }
}

function videoThumbnailUrl(video: ShowcaseVideo): string {
  if (video.thumbnailUrl) return resolvePublicImageUrl(video.thumbnailUrl);
  const videoId = video.platform === 'YOUTUBE' ? getYouTubeVideoId(video.videoUrl) : null;
  return videoId ? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg` : '';
}

function hasHttpVideoUrl(videoUrl: string): boolean {
  try {
    const url = new URL(videoUrl);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function inferVideoPlatform(videoUrl: string, savedPlatform: unknown): ShowcaseVideo['platform'] {
  try {
    const host = new URL(videoUrl).hostname.toLowerCase();
    if (host === 'instagram.com' || host.endsWith('.instagram.com')) return 'INSTAGRAM';
    if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be') return 'YOUTUBE';
  } catch {
    if (savedPlatform === 'INSTAGRAM' || savedPlatform === 'YOUTUBE' || savedPlatform === 'UPLOAD') {
      return savedPlatform;
    }
    return 'UPLOAD';
  }
  if (savedPlatform === 'INSTAGRAM' || savedPlatform === 'YOUTUBE' || savedPlatform === 'UPLOAD') return savedPlatform;
  return 'UPLOAD';
}

function videoTypeLabel(video: Pick<ShowcaseVideo, 'platform' | 'category'>): string {
  const platform = video.platform === 'UPLOAD' ? 'Uploaded' : video.platform === 'YOUTUBE' ? 'YouTube' : 'Instagram';
  const category = video.category === 'FRAME' ? 'Frame showcase' : video.category === 'PROMO' ? 'Short' : 'Showroom';
  return `${platform} · ${category}`;
}

function titleCaseDoctorLabel(value: string): string {
  return value.trim().split(/\s+/).map((word) => word
    .split(/([-/])/)
    .map((part) => {
      if (part === '-' || part === '/') return part;
      if (/^[A-Z]{2,5}$/.test(part)) return part;
      return part ? `${part[0].toUpperCase()}${part.slice(1).toLowerCase()}` : part;
    })
    .join(''))
    .join(' ');
}

export function HomePage() {
  const { profile } = useAuth();
  const [catalogProducts, setCatalogProducts] = useState(PREVIEW_PRODUCTS);
  const [catalogError, setCatalogError] = useState('');
  const [doctors, setDoctors] = useState(DEFAULT_DOCTORS);
  const [videos, setVideos] = useState<ShowcaseVideo[]>([]);
  const [activeVideo, setActiveVideo] = useState<ShowcaseVideo | null>(null);
  const [siteContent, setSiteContent] = useState<SiteContent>(defaultSiteContent);
  const [camps, setCamps] = useState<CommunityCamp[]>(
    isFirebaseConfigured ? [] : [defaultCommunityCamp],
  );
  const [campsLoading, setCampsLoading] = useState(isFirebaseConfigured);
  const [contentLoading, setContentLoading] = useState(false);
  const [reviews, setReviews] = useState<CustomerReview[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState(isFirebaseConfigured);
  const [reviewsError, setReviewsError] = useState('');
  const [reviewComment, setReviewComment] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewConfirmation, setReviewConfirmation] = useState('');
  const [reviewSubmitError, setReviewSubmitError] = useState('');

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    return subscribePublishedFrameProducts(
      (products) => {
        setCatalogProducts(products.length ? products : PREVIEW_PRODUCTS);
        setCatalogError('');
      },
      (error) => {
        logFirebaseError('Could not load published frames for homepage collections', error);
        setCatalogError(formatFirebaseError(error, 'Featured frames could not be loaded.'));
      },
    );
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured) {
      setReviewsLoading(false);
      setReviewsError('Customer reviews are temporarily unavailable.');
      return;
    }

    let active = true;
    let unsubscribe: (() => void) | undefined;
    const timeout = window.setTimeout(() => {
      if (!active) return;
      setReviewsLoading(false);
      setReviewsError('Reviews are taking too long to load. Please try again later.');
    }, 15_000);
    const handleReviewsError = (error: unknown) => {
      if (!active) return;
      logFirebaseError('Could not load approved customer reviews', error);
      setReviewsError(formatFirebaseError(error, 'Customer reviews could not be loaded.'));
      setReviewsLoading(false);
      window.clearTimeout(timeout);
    };

    try {
      unsubscribe = onSnapshot(
        query(collection(db, 'reviews'), where('approved', '==', true)),
        (snapshot) => {
          if (!active) return;
          try {
            setReviews(snapshot.docs.map((document): CustomerReview => ({
              id: document.id,
              customerName: String(document.get('customerName') ?? ''),
              comment: String(document.get('comment') ?? ''),
              rating: Number(document.get('rating') ?? 0),
            })).filter((review) =>
              review.customerName
              && review.comment
              && Number.isInteger(review.rating)
              && review.rating >= 1
              && review.rating <= 5,
            ));
            setReviewsError('');
          } catch (error) {
            handleReviewsError(error);
          } finally {
            setReviewsLoading(false);
            window.clearTimeout(timeout);
          }
        },
        handleReviewsError,
      );
    } catch (error) {
      handleReviewsError(error);
    }

    return () => {
      active = false;
      window.clearTimeout(timeout);
      unsubscribe?.();
    };
  }, []);

  const submitReview = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setReviewConfirmation('');
    setReviewSubmitError('');
    if (!isFirebaseConfigured) {
      setReviewSubmitError('Reviews are temporarily unavailable. Please try again later.');
      return;
    }
    const customerName = profile?.role === 'CUSTOMER' ? profile.fullName.trim() : '';
    const comment = reviewComment.trim();
    if (!profile || profile.role !== 'CUSTOMER') {
      setReviewSubmitError('Please sign in to a customer account before submitting a review.');
      return;
    }
    if (customerName.length < 2 || comment.length < 3) {
      setReviewSubmitError('Please enter a short review.');
      return;
    }

    setReviewSubmitting(true);
    try {
      await addDoc(collection(db, 'reviews'), {
        userId: profile.uid,
        customerId: profile.uid,
        reviewType: 'STORE',
        customerName,
        comment,
        rating: reviewRating,
        approved: false,
        createdAt: serverTimestamp(),
      });
      setReviewComment('');
      setReviewRating(5);
      setReviewConfirmation('Submitted for admin approval');
    } catch (error) {
      logFirebaseError('Could not submit customer review', error);
      setReviewSubmitError(formatFirebaseError(error, 'Your review could not be submitted. Please try again.'));
    } finally {
      setReviewSubmitting(false);
    }
  };

  const averageReviewRating = reviews.length
    ? reviews.reduce((total, review) => total + review.rating, 0) / reviews.length
    : 0;

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    let active = true;
    setContentLoading(true);
    const unsubscribers: Array<() => void> = [];
    const campsByCollection = new Map<string, CommunityCamp[]>();
    const loadedCampCollections = new Set<string>();
    const loadedContentSources = new Set<string>();
    const showLoadedCamps = (allowPartial = false) => {
      if (!allowPartial && loadedCampCollections.size < 2) return;
      const allCamps = [...campsByCollection.values()].flat();
      const activeCamps = allCamps.filter((camp) => camp.isActive);
      setCamps(allCamps.length ? activeCamps : [defaultCommunityCamp]);
      setCampsLoading(false);
    };
    const finishContentLoading = (source: string) => {
      loadedContentSources.add(source);
      if (loadedContentSources.size >= 3 && active) setContentLoading(false);
    };
    const startSubscription = (
      subscribe: () => (() => void),
      onError: (error: unknown) => void,
    ) => {
      try {
        unsubscribers.push(subscribe());
      } catch (error) {
        onError(error);
      }
    };
    const updateCamps = (collectionName: string, snapshot: QuerySnapshot<DocumentData>) => {
      if (!active) return;
      const collectionCamps = snapshot.docs.map((document): CommunityCamp => {
        const data = document.data();
        return {
          id: `${collectionName}-${document.id}`,
          title: String(data.title ?? data.campTitle ?? DEFAULT_EYE_CAMP.title),
          organizer: String(data.organizer ?? data.organizerName ?? DEFAULT_EYE_CAMP.organizer),
          partner: String(data.partner ?? DEFAULT_EYE_CAMP.partner),
          dateOrDay: String(data.dateOrDay ?? data.date ?? data.dateTime ?? DEFAULT_EYE_CAMP.dateOrDay),
          timing: String(data.timing ?? data.timings ?? data.campTimings ?? data.time ?? DEFAULT_EYE_CAMP.timing),
          campAddress: String(data.campAddress ?? data.fullAddress ?? data.address ?? DEFAULT_EYE_CAMP.campAddress),
          mapsUrl: String(data.mapsUrl ?? data.mapLink ?? data.mapUrl ?? data.googleMapsUrl ?? ''),
          status: String(data.status ?? 'UPCOMING'),
          note: String(data.note ?? data.shortDetails ?? data.description ?? DEFAULT_EYE_CAMP.note),
          bannerImage: resolveCampBannerImageUrl(String(
            data.bannerImage
              ?? data.bannerImageUrl
              ?? data.bannerUrl
              ?? data.imageUrl
              ?? DEFAULT_EYE_CAMP.bannerImage,
          )) || DEFAULT_EYE_CAMP.bannerImage,
          isActive: data.isActive !== false && data.visible !== false,
        };
      });
      campsByCollection.set(collectionName, collectionCamps);
      loadedCampCollections.add(collectionName);
      showLoadedCamps();
    };
    const handleCampError = (collectionName: string, error: unknown) => {
      if (!active) return;
      loadedCampCollections.add(collectionName);
      console.warn('Using default community camp details because public camp data could not be loaded.', error);
      showLoadedCamps();
    };
    const timeout = window.setTimeout(() => {
      if (!active) return;
      if (loadedCampCollections.size < 2) {
        console.warn('Community camp data did not finish loading; showing available camp details.');
        showLoadedCamps(true);
      }
      if (loadedContentSources.size < 3) {
        console.warn('Homepage content did not finish loading; keeping the available fallback content.');
        setContentLoading(false);
      }
    }, 15_000);
    startSubscription(
      () => onSnapshot(
        query(collection(db, 'eye_camps'), where('visible', '==', true)),
        (snapshot) => {
          try {
            updateCamps('eye_camps', snapshot);
          } catch (error) {
            handleCampError('eye_camps', error);
          }
        },
        (error) => handleCampError('eye_camps', error),
      ),
      (error) => handleCampError('eye_camps', error),
    );
    startSubscription(
      () => onSnapshot(
        query(collection(db, 'eyeCamps'), where('visible', '==', true)),
        (snapshot) => {
          try {
            updateCamps('eyeCamps', snapshot);
          } catch (error) {
            handleCampError('eyeCamps', error);
          }
        },
        (error) => handleCampError('eyeCamps', error),
      ),
      (error) => handleCampError('eyeCamps', error),
    );
    const handleDoctorError = (error: unknown) => {
      if (active) {
        console.warn('Using default doctor profiles because public doctor data could not be loaded.', error);
        setDoctors(DEFAULT_DOCTORS);
      }
      finishContentLoading('doctors');
    };
    startSubscription(
      () => onSnapshot(
        query(collection(db, 'doctors'), where('published', '==', true)),
        (doctorDocs) => {
          if (!active) return;
          try {
            const publishedDoctors = doctorDocs.docs
              .map((snapshot) => mapDoctorProfile(snapshot.id, snapshot.data()))
              .filter((doctor) => doctor.name);
            setDoctors(publishedDoctors.length ? publishedDoctors : DEFAULT_DOCTORS);
          } catch (error) {
            handleDoctorError(error);
          } finally {
            finishContentLoading('doctors');
          }
        },
        handleDoctorError,
      ),
      handleDoctorError,
    );
    const handleVideoError = (error: unknown) => {
      if (active) {
        console.warn('Public video data could not be loaded.', error);
        setVideos([]);
      }
      finishContentLoading('videos');
    };
    startSubscription(
      () => onSnapshot(
        query(collection(db, 'videos'), where('published', '==', true)),
        (videoDocs) => {
          if (!active) return;
          try {
            const publishedVideos = videoDocs.docs.map((snapshot, index): ShowcaseVideo => {
              const videoUrl = String(snapshot.get('videoUrl') || snapshot.get('storageUrl') || '').trim();
              const platform = inferVideoPlatform(videoUrl, snapshot.get('platform'));
              const savedCategory = snapshot.get('category');
              const category: ShowcaseVideo['category'] =
                savedCategory === 'FRAME' || savedCategory === 'PROMO' || savedCategory === 'SHOWROOM'
                  ? savedCategory
                  : platform === 'INSTAGRAM' && /\/(?:reel|reels|p)\//i.test(videoUrl)
                    ? 'PROMO'
                    : 'SHOWROOM';
              const savedTitle = String(snapshot.get('title') ?? snapshot.get('caption') ?? '').trim();
              const savedDescription = String(snapshot.get('description') ?? snapshot.get('caption') ?? '').trim();
              const isPlaceholderTitle = (value: string) =>
                /^(?:instagram reel(?:\s*[·-]\s*short)?|showroom video|frame showcase|youtube short|video short|uploaded video|untitled video)$/i.test(value);
              const title = [savedTitle, savedDescription].find((value) => value && !isPlaceholderTitle(value)) ?? '';
              return {
                id: snapshot.id,
                title,
                description: savedDescription === title || isPlaceholderTitle(savedDescription) ? '' : savedDescription,
                videoUrl,
                thumbnailUrl: String(snapshot.get('thumbnailUrl') ?? '').trim(),
                platform,
                category,
                sortOrder: Number(snapshot.get('sortOrder') ?? index),
              } satisfies ShowcaseVideo;
            }).filter((video) => hasHttpVideoUrl(video.videoUrl) && video.title)
              .sort((left, right) => Number(left.sortOrder ?? 0) - Number(right.sortOrder ?? 0));
            setVideos(publishedVideos);
          } catch (error) {
            handleVideoError(error);
          } finally {
            finishContentLoading('videos');
          }
        },
        handleVideoError,
      ),
      handleVideoError,
    );
    const handleSettingsError = (error: unknown) => {
      if (active) console.warn('Using default homepage settings because public site settings could not be loaded.', error);
      finishContentLoading('settings');
    };
    startSubscription(
      () => onSnapshot(
        doc(db, 'siteSettings', 'current'),
        (snapshot) => {
          if (!active) return;
          try {
            const data = snapshot.exists() ? snapshot.data() : {};
            setSiteContent({
              announcementText: String(data.announcementText ?? ''),
              heroHeadline: String(data.heroHeadline ?? defaultSiteContent.heroHeadline),
              heroDescription: String(data.heroDescription ?? defaultSiteContent.heroDescription),
              heroImageUrl: String(data.heroImageUrl ?? defaultSiteContent.heroImageUrl),
            });
          } catch (error) {
            handleSettingsError(error);
          } finally {
            finishContentLoading('settings');
          }
        },
        handleSettingsError,
      ),
      handleSettingsError,
    );
    return () => {
      active = false;
      window.clearTimeout(timeout);
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, []);

  const featuredProducts = useMemo(() => {
    const featured = catalogProducts.filter((product) => product.isFeatured);
    const curated = featured.length
      ? featured
      : catalogProducts.filter((product) => product.isRecommended);
    return curated;
  }, [catalogProducts]);

  return (
    <>
      <div>
      {siteContent.announcementText ? (
        <div className="bg-[#1E1B18] px-4 py-2.5 text-center text-xs font-medium tracking-wide text-[#F9F6F0]">
          {siteContent.announcementText}
        </div>
      ) : null}
      {/* B. Hero Section */}
      <section id="home-hero" className="relative scroll-mt-24 overflow-hidden border-b border-[#E2D7C5] bg-[#F9F6F0] lg:scroll-mt-32">
        <div className="container-editorial py-12 lg:py-20">
          <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45 }}
              className="space-y-5 lg:col-span-6"
            >
              <span className="inline-flex rounded-full bg-[#F3ECE0] px-3.5 py-1 text-xs font-medium text-[#7A6238]">
                Eye Metro Optics • Physical Showroom &amp; Eye Care
              </span>

              <h1 className="max-w-[34rem] font-display text-[clamp(1.5rem,3vw,2.5rem)] font-semibold leading-[1.1] text-balance text-charcoal-950">
                {renderHeroHeadline(siteContent.heroHeadline)}
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-charcoal-600 sm:text-lg">
                {siteContent.heroDescription}
              </p>

              <img
                alt="Metro Optics — Your Vision, Our Priority"
                className="block h-9 w-auto max-w-full object-contain mix-blend-multiply sm:h-12"
                src="/images/metro-optics-logo.png"
              />

              <div className="flex flex-wrap items-center gap-4">
                <Link to="/eyewear" state={{ backTo: '/#home-hero' }}>
                  <span className="inline-flex items-center justify-center gap-2 rounded-full bg-[#1E1B18] px-7 py-3.5 text-base font-medium text-[#F9F6F0] transition-all duration-200 ease-out hover:-translate-y-0.5 hover:bg-[#2B2621] hover:shadow-[0_12px_24px_-16px_rgba(24,24,27,0.6)]">
                    Shop Collection <ArrowRight className="h-4 w-4" />
                  </span>
                </Link>

                <Link to="/book-checkup">
                  <span className="inline-flex items-center justify-center gap-2 rounded-full border border-[#E5DEC9] bg-white px-7 py-3.5 text-base font-medium text-[#18181B] transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-[#C8A96E] hover:shadow-[0_12px_24px_-16px_rgba(184,138,59,0.35)]">
                    <CalendarCheck className="h-4 w-4" />
                    Book Eye Checkup
                  </span>
                </Link>
              </div>

              <div className="grid grid-cols-1 gap-3 border-t border-ivory-300 pt-5 text-xs text-charcoal-600 sm:grid-cols-3">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-sage-700" />
                  <span>Clear frame-only INR prices</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-sage-700" />
                  <span>Pay offline at delivery or counter</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-sage-700" />
                  <span>Expert in-store lens fitting</span>
                </div>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5, delay: 0.1 }}
              className="lg:col-span-6"
            >
              <div className="relative rounded-3xl border border-[#E2D7C5] bg-[#F2ECE1] p-3 shadow-[0_8px_24px_-20px_rgba(73,57,34,0.28)]">
                <img
                  src={siteContent.heroImageUrl || '/images/hero-eyewear.jpg'}
                  alt="Eye Metro Optics sunlit modern optical showroom display"
                  className="aspect-[4/3] w-full rounded-2xl object-cover"
                  onError={(event) => {
                    event.currentTarget.onerror = null;
                    event.currentTarget.src = '/images/hero-eyewear.jpg';
                  }}
                />
                <div className="mt-3 flex items-center gap-3 rounded-xl border border-[#E2D7C5] bg-[#F9F6F0] px-4 py-4 text-[#1A1714] sm:px-5">
                  <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F2ECE1] text-bronze-700">
                    <Eye aria-hidden="true" className="h-5 w-5" />
                  </span>
                  <span className="text-sm font-semibold sm:text-base">Free Computerized Eye Testing</span>
                </div>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* C. Shop by Category */}
      <section id="shop-by-category" className="container-editorial scroll-mt-24 py-16 lg:scroll-mt-32">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-bronze-700">
          Curated Departments
        </p>
        <h2 className="font-display mt-1.5 text-3xl font-semibold text-charcoal-950 sm:text-4xl">
          Shop by Category
        </h2>

        <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {PREVIEW_CATEGORIES
            .filter((category) => [
              'prescription-glasses',
              'sunglasses',
              'trending-frames',
              'contact-lenses',
            ].includes(category.slug))
            .map((category) => (
              <Link
                key={category.id}
                to={category.route ?? `/eyewear?${category.filterQuery}`}
                state={{ backTo: '/#shop-by-category' }}
                className="group relative flex min-w-0 flex-col items-start gap-2 overflow-hidden rounded-2xl border border-[#E5D9C5] bg-white p-3 transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-[#C8A96E] sm:min-h-32 sm:flex-row sm:items-center sm:gap-4 sm:p-4"
              >
                <img
                  src={category.imageUrl}
                  alt={category.name}
                  className="h-20 w-full shrink-0 rounded-xl border border-[#E5D9C5] bg-[#FAF7F2] object-contain p-1 transition duration-300 group-hover:scale-[1.02] sm:h-20 sm:w-24"
                  loading="lazy"
                  onError={(event) => {
                    const image = event.currentTarget;
                    if (image.src.endsWith('/images/frame-aviator-gold.jpg')) {
                      image.hidden = true;
                      return;
                    }
                    image.src = '/images/frame-aviator-gold.jpg';
                  }}
                />
                <div className="min-w-0">
                  <h3 className="font-display line-clamp-2 text-sm font-bold leading-tight text-[#1A1714] sm:text-xl">
                    {category.name}
                  </h3>
                  <p className="mt-1 line-clamp-2 text-[10px] leading-snug text-charcoal-500 sm:text-xs">{category.tagline}</p>
                </div>
              </Link>
            ))}
        </div>
      </section>

      {/* D. Featured Collections */}
      <section id="featured-collection" className="scroll-mt-24 border-y border-[#EAE4D9] bg-[#FAF7F2] py-16 lg:scroll-mt-32">
        <div className="container-editorial">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:gap-4">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-bronze-700">
                A considered edit
              </p>
              <h2 className="font-display mt-1.5 text-3xl font-semibold text-charcoal-950 sm:text-4xl">
                Featured Collection
              </h2>
            </div>
            <Link
              to="/eyewear"
              state={{ backTo: '/#featured-collection' }}
              className="inline-flex max-w-full shrink-0 whitespace-nowrap text-sm font-semibold text-charcoal-900 underline-offset-4 hover:text-bronze-700 hover:underline"
            >
              View All Eyewear →
            </Link>
          </div>

          {catalogError ? <p className="mt-5 text-sm text-red-800" role="alert">{catalogError}</p> : null}
          {featuredProducts.length ? (
            <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4 lg:gap-4">
              {featuredProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          ) : (
            <p className="mt-8 rounded-2xl border border-[#EAE4D9] bg-white p-6 text-sm text-charcoal-600">
              Featured frames are being curated.
            </p>
          )}
        </div>
      </section>

      {/* Section 6: Eye Checkup & Configurable Benefits */}
      <section className="bg-[#2C1A10] py-12 sm:py-16">
        <div className="container-editorial">
          <div className="checkup-banner w-full overflow-hidden rounded-3xl border border-[#5A3A25] bg-[#2C1A10] text-[#F9F6F0] shadow-elevated">
            <div className="grid gap-8 p-8 sm:p-12 lg:grid-cols-12 lg:items-center">
              <div className="space-y-5 lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-bronze-500/30 bg-bronze-500/10 px-3 py-1 text-xs font-medium text-bronze-500">
                <Eye className="h-3.5 w-3.5" />
                <span>Eye Care &amp; Showroom Benefits</span>
              </div>

              <h2 className="font-display text-3xl font-semibold leading-tight text-[#F9F6F0] sm:text-4xl">
                Get Your Eyes Checked. Enjoy Special Eyewear Benefits.
              </h2>

              <p className="max-w-2xl text-sm leading-relaxed text-[#E8E0D4] sm:text-base">
                Book your eye checkup at Eye Metro Optics and explore exclusive benefits on eligible
                frames and spectacle packages. Visit our showroom to learn about available offers
                and find eyewear that suits your needs.
              </p>

              <div className="flex flex-wrap gap-3 pt-1">
                <Link to="/book-checkup">
                  <Button
                    variant="outline"
                    size="lg"
                    className="border-[#E2D7C5]/60 text-[#F9F6F0] hover:border-[#F9F6F0] hover:bg-white/10 hover:text-[#F9F6F0]"
                  >
                    Book Eye Checkup
                  </Button>
                </Link>
                <Link to="/offers">
                  <Button
                    variant="outline"
                    size="lg"
                    className="border-[#E2D7C5]/60 text-[#F9F6F0] hover:border-[#F9F6F0] hover:bg-white/10"
                  >
                    Explore Available Offers
                  </Button>
                </Link>
              </div>
              </div>

              <div className="space-y-3 rounded-2xl border border-[#5A3A25] bg-[#3B2314] p-6 lg:col-span-5">
              <p className="text-xs font-semibold uppercase tracking-widest text-bronze-500">
                In-Store Eye Care Benefits
              </p>
              <ul className="space-y-2.5 text-sm text-[#E8E0D4]">
                <li className="flex items-start gap-2.5">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-bronze-500" />
                  <span>Special benefits on eligible frames after a completed eye checkup</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-bronze-500" />
                  <span>Selected spectacle package &amp; lens-frame combination offers</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-bronze-500" />
                  <span>Seasonal eye-care and eyewear promotions</span>
                </li>
              </ul>
              <p className="border-t border-[#3B352F] pt-3 text-[11px] leading-relaxed text-[#B9AEA1]">
                Ask our team about current offers, eligibility, and validity when you visit.
              </p>
            </div>
            </div>
          </div>
        </div>
      </section>

      {campsLoading || camps.length > 0 ? (
        <section className="community-camps-section border-y border-[#E3D7C3] bg-[#F9F6F0] py-10 sm:py-12">
          <div className="container-editorial">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#5C370C]">
                Local eye care, made accessible
              </p>
              <h2 className="font-display mt-2 text-3xl font-semibold text-[#1A1714] sm:text-4xl">
                Free Community Eye Checkup Camps
              </h2>
            </div>
            {campsLoading && !camps.length ? (
              <p className="mt-6 text-center text-sm text-charcoal-500">Loading community camps...</p>
            ) : null}
            <div className="mt-6 grid gap-3 sm:gap-4 md:grid-cols-2">
              {camps.map((camp) => {
                const locationUrl = buildCampLocationUrl(camp.mapsUrl, camp.campAddress);
                const shareMessage = buildCampShareMessage(camp, locationUrl);
                const statusClass = camp.status === 'LIVE NOW'
                  ? 'bg-sage-100 text-sage-800'
                  : camp.status === 'ENDED'
                    ? 'bg-charcoal-100 text-charcoal-700'
                    : 'bg-bronze-100 text-bronze-800';

                return (
                  <article
                    key={camp.id}
                    className={`grid min-w-0 gap-x-3 gap-y-3 rounded-2xl border border-[#E3D7C3] bg-[#FCFBF8] p-3 shadow-subtle sm:gap-x-4 sm:p-4 ${
                      camp.bannerImage ? 'grid-cols-[92px_minmax(0,1fr)] sm:grid-cols-[128px_minmax(0,1fr)]' : 'grid-cols-1'
                    }`}
                  >
                    {camp.bannerImage ? (
                      <img
                        alt={`${camp.title} camp banner`}
                        className="row-span-2 h-full min-h-40 max-h-52 w-full rounded-xl bg-[#F3ECE0] object-contain"
                        loading="lazy"
                        src={camp.bannerImage}
                        onError={(event) => {
                          const image = event.currentTarget;
                          if (image.src.endsWith(DEFAULT_EYE_CAMP.bannerImage)) {
                            image.hidden = true;
                            return;
                          }
                          image.src = DEFAULT_EYE_CAMP.bannerImage;
                        }}
                      />
                    ) : null}
                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                        <h3 className="font-display min-w-0 break-words text-base font-semibold leading-snug text-charcoal-950 sm:text-lg">{camp.title}</h3>
                        <span className={`shrink-0 rounded-full px-2.5 py-1 text-[9px] font-bold uppercase tracking-wide ${statusClass}`}>
                          {camp.status}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs font-semibold text-charcoal-700">Organized by {camp.organizer}</p>
                      {camp.partner ? <p className="mt-0.5 line-clamp-1 text-[10px] text-charcoal-500">In association with {camp.partner}</p> : null}
                      <div className="mt-2 space-y-1.5 text-[11px] leading-snug text-charcoal-700 sm:text-xs">
                        <p className="flex items-center gap-1.5">
                          <CalendarDays aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-bronze-700" />
                          <span className="min-w-0 break-words font-semibold text-[#1A1714]">{camp.dateOrDay}</span>
                        </p>
                        <p className="flex items-center gap-1.5">
                          <Clock3 aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-bronze-700" />
                          <span className="min-w-0 break-words font-semibold text-[#1A1714]">{camp.timing}</span>
                        </p>
                        <p className="flex items-start gap-1.5">
                          <MapPin aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-bronze-700" />
                          <a className="min-w-0 break-words font-normal text-bronze-800 underline decoration-bronze-300 underline-offset-2 hover:text-bronze-700" href={locationUrl} rel="noreferrer" target="_blank">
                            {camp.campAddress}
                          </a>
                        </p>
                      </div>
                      {camp.note ? (
                        <p className="mt-2 line-clamp-2 border-t border-ivory-200 pt-2 text-[10px] leading-relaxed text-charcoal-600 sm:text-xs">
                          {camp.note}
                        </p>
                      ) : null}
                    </div>
                    <div className={`flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-[#E3D7C3] pt-2 ${camp.bannerImage ? 'col-span-2' : ''}`}>
                      <a
                        className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full bg-[#1E1B18] px-3 py-2 text-center text-xs font-semibold text-[#F9F6F0] transition hover:bg-[#2B2621]"
                        href={locationUrl}
                        rel="noreferrer"
                        target="_blank"
                      >
                        <MapPin aria-hidden="true" className="h-3.5 w-3.5" />
                        Camp Direction
                      </a>
                      <CampShareActions compact campTitle={camp.title} message={shareMessage} />
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>
      ) : null}

      <section className="border-y border-[#6A4D3C] bg-[#2B211B] py-12 sm:py-14">
        <div className="container-editorial">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#D6A76C]">Our Doctors</p>
              <h2 className="font-display mt-1.5 text-3xl font-semibold text-[#F5EEE5] sm:text-4xl">Meet Our Doctors</h2>
            </div>
          </div>
          <div className="mt-6 grid gap-3 md:grid-cols-2 sm:gap-4">
            {doctors.map((doctor) => {
              const doctorName = titleCaseDoctorLabel(doctor.name);
              const doctorRole = titleCaseDoctorLabel(doctor.specialization);
              const doctorIntro = doctor.intro.replace(/\bEye\s+Metro\s+Optics\b/gi, 'Metro Optics');
              return (
              <article key={doctor.id} className="flex h-full min-w-0 items-center gap-3 rounded-2xl border border-[#E2D7C5] bg-white p-3 shadow-[0_8px_24px_-22px_rgba(63,47,31,0.3)] transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-[#C8A96E] hover:shadow-[0_12px_28px_-20px_rgba(63,47,31,0.35)] sm:gap-4 sm:p-4">
                <img
                  alt={`Portrait of ${doctorName}`}
                  className="h-20 w-20 shrink-0 rounded-xl border border-[#E2D7C5] bg-[#F9F6F0] object-cover object-top sm:h-24 sm:w-24"
                  onError={(event) => {
                    event.currentTarget.src = '/images/doctors/doctor-portrait.svg';
                  }}
                  src={doctor.photoUrl}
                />
                <div className="min-w-0">
                  <h3 className="font-display text-lg font-semibold text-[#302D27]">{doctorName}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#76543D]">
                    {doctorRole}
                  </p>
                  {doctorIntro ? (
                    <p className="mt-2 text-[13px] leading-[1.7] text-[#5E5A53] sm:line-clamp-3 sm:text-sm sm:leading-relaxed">
                      {doctorIntro}
                    </p>
                  ) : null}
                </div>
              </article>
              );
            })}
          </div>
        </div>
      </section>

      <section className="showcase-videos-section border-y border-[#D6C7AE] bg-[#F3ECE0] py-12 sm:py-16">
        <div className="container-editorial">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-bronze-700">
              A closer look
            </p>
            <h2 className="font-display mt-2 text-3xl font-semibold text-charcoal-950 sm:text-4xl">
              Showroom &amp; Frame Videos
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-charcoal-600">
              Explore the showroom, discover frame details, and browse the latest eyewear styles.
            </p>
          </div>
          {contentLoading ? (
            <p className="mt-5 text-center text-xs text-charcoal-500">Refreshing video showcase...</p>
          ) : null}
          {videos.length ? (
            <div className="mt-6 grid grid-cols-2 items-stretch gap-3 sm:mt-8 sm:gap-5 lg:grid-cols-3 2xl:grid-cols-4">
            {videos.map((video) => {
              const thumbnailUrl = videoThumbnailUrl(video);
              const embedUrl = video.platform !== 'UPLOAD' ? getEmbedUrl(video) : null;
              return (
                <article
                  key={video.id}
                  className="group flex h-full min-w-0 flex-col overflow-hidden rounded-xl border border-[#D5C5AA] bg-[#FCFBF8] shadow-subtle transition hover:-translate-y-0.5 hover:shadow-elevated sm:rounded-2xl"
                >
                  <div className="relative aspect-video w-full overflow-hidden bg-[#EAE0CE]">
                    {video.platform === 'UPLOAD' ? (
                      <video
                        aria-label={video.title}
                        className="h-full w-full bg-black object-contain"
                        controls
                        playsInline
                        poster={thumbnailUrl || undefined}
                        preload="metadata"
                        src={video.videoUrl}
                      />
                    ) : thumbnailUrl ? (
                      <button
                        aria-label={`Play ${video.title}`}
                        className="group relative h-full w-full text-left"
                        onClick={() => setActiveVideo(video)}
                        type="button"
                      >
                        <img
                          alt=""
                          className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                          loading="lazy"
                          onError={(event) => { event.currentTarget.hidden = true; }}
                          src={thumbnailUrl}
                        />
                        <span className="absolute inset-0 flex items-center justify-center bg-charcoal-950/20 transition group-hover:bg-charcoal-950/35">
                          <span className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/70 bg-charcoal-950/75 text-white shadow-lg sm:h-12 sm:w-12">
                            <Play aria-hidden="true" className="ml-0.5 h-4 w-4 fill-current sm:h-5 sm:w-5" />
                          </span>
                        </span>
                        <span className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-charcoal-950/80 to-transparent px-2.5 pb-2 pt-5 text-[9px] font-semibold text-white sm:px-3 sm:pb-3 sm:text-[10px]">
                          <span className="block line-clamp-2">{video.title}</span>
                        </span>
                      </button>
                    ) : embedUrl ? (
                      <iframe
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                        allowFullScreen
                        className="h-full w-full border-0"
                        loading="lazy"
                        referrerPolicy="strict-origin-when-cross-origin"
                        src={embedUrl}
                        title={video.title}
                      />
                    ) : (
                      <a
                        className="flex h-full flex-col items-center justify-center gap-2 bg-[#2B211B] px-4 text-center text-white transition hover:bg-[#3C2D24]"
                        href={video.videoUrl}
                        rel="noreferrer"
                        target="_blank"
                      >
                        <Play aria-hidden="true" className="h-6 w-6 fill-current" />
                        <span className="line-clamp-2 text-sm font-semibold">{video.title}</span>
                        <span className="text-[10px] uppercase tracking-wider text-white/75">Open video</span>
                      </a>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 p-3 sm:p-5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-bronze-700">
                      {videoTypeLabel(video)}
                    </span>
                    <h3 className="font-display mt-1 line-clamp-2 text-sm font-semibold leading-snug text-charcoal-950 sm:text-lg">{video.title}</h3>
                    {video.description ? (
                      <p className="mt-1.5 line-clamp-2 text-[10px] leading-relaxed text-charcoal-600 sm:text-xs">{video.description}</p>
                    ) : null}
                  </div>
                </article>
              );
            })}
            </div>
          ) : (
            <div className="mt-8 flex min-h-44 items-center justify-center rounded-2xl border border-[#D5C5AA] bg-[#FCFBF8] px-6 py-9 text-center">
              <div>
                <span className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#D5C5AA] bg-[#F3ECE0] text-bronze-700">
                  <Play aria-hidden="true" className="ml-0.5 h-4 w-4 fill-current" />
                </span>
                <p className="mt-3 text-sm font-semibold text-charcoal-900">
                  {contentLoading ? 'Loading videos and reels...' : 'Published videos and reels will appear here.'}
                </p>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="why-choose-section border-y border-[#D6C7AE] bg-[#EFE7D8] py-14 sm:py-16">
        <div className="container-editorial">
          <div className="mx-auto max-w-3xl text-center">
            <span className="inline-flex items-center rounded-full border border-bronze-500/30 bg-bronze-100 px-4 py-2 text-xs font-semibold uppercase tracking-[0.14em] text-bronze-800 sm:text-sm">
              Stylish Frames Starting at ₹450 Only
            </span>
            <p className="mt-5 text-xs font-semibold uppercase tracking-[0.18em] text-bronze-700">
              The Eye Metro Difference
            </p>
            <h2 className="why-choose-heading mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
              Why Choose <span className="font-serif font-medium text-[#9A5B13]">Metro Optics</span>
            </h2>
          </div>

          <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {reasonsToChoose.map(({ title, description, icon: Icon }) => (
              <article
                key={title}
                className="rounded-2xl border border-[#D6C7AE] bg-[#FCFBF8] p-5 transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-[#B87D28] hover:shadow-[0_8px_20px_-16px_rgba(128,100,58,0.28)] sm:p-6"
              >
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#EFE3C8] text-[#B87D28]">
                  <Icon aria-hidden="true" className="h-5 w-5" />
                </span>
                <h3 className="font-display mt-4 text-xl font-semibold text-charcoal-950">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-charcoal-600">{description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="border-y border-[#E2D7C5] bg-[#F9F6F0] py-14 sm:py-16">
        <div className="container-editorial">
          <div className="mx-auto max-w-3xl text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-bronze-700">
              Your experience matters
            </p>
            <h2 className="font-display mt-2 text-3xl font-semibold text-charcoal-950 sm:text-4xl">
              Customer Reviews
            </h2>
            {reviews.length ? (
              <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 text-sm text-charcoal-600">
                <span className="inline-flex items-center gap-0.5 text-bronze-700" aria-label={`${averageReviewRating.toFixed(1)} out of 5 stars`}>
                  {Array.from({ length: 5 }, (_, index) => (
                    <Star
                      aria-hidden="true"
                      className="h-4 w-4"
                      fill={index < Math.round(averageReviewRating) ? 'currentColor' : 'none'}
                      key={index}
                    />
                  ))}
                </span>
                <strong className="text-charcoal-900">{averageReviewRating.toFixed(1)}</strong>
                <span>from {reviews.length} {reviews.length === 1 ? 'review' : 'reviews'}</span>
              </div>
            ) : null}
          </div>

          <div className="mt-8 grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
            <div className="min-w-0 space-y-4">
              {reviewsLoading ? (
                <p className="text-sm text-charcoal-500">Loading approved reviews...</p>
              ) : null}
              {reviewsError ? (
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">
                  Approved reviews are temporarily unavailable.
                </p>
              ) : null}
              {!reviewsLoading && !reviewsError && reviews.length === 0 ? (
                <p className="min-w-0 break-words rounded-2xl border border-[#C8B494] bg-[#EAE0CE] p-5 text-sm text-charcoal-700 [overflow-wrap:anywhere]">
                  No approved reviews yet. Share your experience with us.
                </p>
              ) : null}
              {reviews.map((review) => (
                <article className="min-w-0 rounded-2xl border border-[#C8B494] bg-[#EAE0CE] p-5" key={review.id}>
                  <div className="flex items-start justify-between gap-4">
                    <h3 className="min-w-0 break-words font-semibold text-charcoal-950 [overflow-wrap:anywhere]">{review.customerName}</h3>
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-bronze-700" aria-label={`${review.rating} out of 5 stars`}>
                      {Array.from({ length: review.rating }, (_, index) => (
                        <Star aria-hidden="true" className="h-3.5 w-3.5" fill="currentColor" key={index} />
                      ))}
                    </span>
                  </div>
                  <p className="mt-3 break-words text-sm leading-relaxed text-charcoal-700 [overflow-wrap:anywhere]">{review.comment}</p>
                </article>
              ))}
            </div>

            <form
              className="h-fit min-w-0 rounded-2xl border border-[#C8B494] bg-[#EAE0CE] p-5 sm:p-6"
              onSubmit={(event) => void submitReview(event)}
            >
              <h3 className="font-serif text-xl font-semibold leading-tight text-charcoal-950">Rate &amp; Review</h3>
              <p className="mt-1 text-sm text-charcoal-600">Your review will appear after our team approves it.</p>
              {profile?.role === 'CUSTOMER' ? (
                <p className="mt-3 min-w-0 break-words rounded-xl border border-[#E2D7C5] bg-[#FCFBF8] px-3 py-2.5 text-sm text-charcoal-700 [overflow-wrap:anywhere]">
                  Reviewing as <strong>{profile.fullName}</strong>
                </p>
              ) : (
                <p className="mt-3 min-w-0 break-words rounded-xl border border-[#E2D7C5] bg-[#FCFBF8] px-3 py-2.5 text-sm text-charcoal-700 [overflow-wrap:anywhere]">
                  <Link className="font-semibold text-bronze-700 hover:underline" to="/login" state={{ from: '/' }}>
                    Sign in to your customer account
                  </Link>{' '}
                  to submit a verified store review.
                </p>
              )}

              <fieldset className="mt-5">
                <legend className="review-field-label text-sm font-bold text-[#1A1714]">Your rating</legend>
                <div className="mt-2 flex w-fit flex-wrap gap-1">
                  {Array.from({ length: 5 }, (_, index) => {
                    const rating = index + 1;
                    return (
                      <button
                        aria-label={`Rate ${rating} out of 5`}
                        aria-pressed={reviewRating === rating}
                        className={`rounded-md p-1 transition hover:bg-[#F2ECE1] focus:outline-none focus:ring-2 focus:ring-[#C88A1E] ${
                          rating <= reviewRating ? 'text-[#C88A1E]' : 'text-[#B9AA96]'
                        }`}
                        key={rating}
                        onClick={() => setReviewRating(rating)}
                        type="button"
                      >
                        <Star
                          aria-hidden="true"
                          className="h-6 w-6"
                          fill={rating <= reviewRating ? '#C88A1E' : 'none'}
                          stroke={rating <= reviewRating ? '#C88A1E' : '#B9AA96'}
                        />
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <label className="review-field-label mt-4 block text-sm font-bold text-[#1A1714]" htmlFor="review-comment">
                Short comment
                <textarea
                  className="mt-1.5 min-h-24 w-full min-w-0 resize-y rounded-xl border border-[#E2D7C5] bg-[#FCFBF8] px-3 py-2.5 text-sm text-[#1A1714] focus:border-bronze-600 focus:outline-none focus:ring-2 focus:ring-bronze-600/15"
                  id="review-comment"
                  maxLength={500}
                  minLength={3}
                  onChange={(event) => setReviewComment(event.target.value)}
                  required
                  value={reviewComment}
                />
              </label>

              {reviewConfirmation ? (
                <p className="mt-4 rounded-xl bg-sage-100 px-3 py-2.5 text-sm text-sage-800" role="status">
                  {reviewConfirmation}
                </p>
              ) : null}
              {reviewSubmitError ? (
                <p className="mt-4 rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-800" role="alert">
                  {reviewSubmitError}
                </p>
              ) : null}

              <Button className="mt-5 w-full bg-[#181512] font-bold text-[#F9F6F0] hover:bg-[#2C1A10] focus-visible:ring-[#181512]" disabled={reviewSubmitting || profile?.role !== 'CUSTOMER'} size="lg" type="submit">
                {reviewSubmitting ? 'Submitting...' : 'Submit'}
              </Button>
            </form>
          </div>
        </div>
      </section>
    </div>
      {activeVideo ? (
        <Modal
          isOpen
          maxWidthClass="max-w-4xl"
          onClose={() => setActiveVideo(null)}
          subtitle={activeVideo.description || undefined}
          title={activeVideo.title}
        >
          <div className="overflow-hidden rounded-xl bg-black">
            {activeVideo.platform === 'UPLOAD' ? (
              <video
                autoPlay
                className="aspect-video max-h-[75vh] w-full bg-black object-contain"
                controls
                playsInline
                poster={resolvePublicImageUrl(activeVideo.thumbnailUrl)}
                preload="metadata"
                src={activeVideo.videoUrl}
              />
            ) : getEmbedUrl(activeVideo) ? (
              <iframe
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                className="aspect-video w-full border-0 bg-black"
                referrerPolicy="strict-origin-when-cross-origin"
                src={`${getEmbedUrl(activeVideo)}${getEmbedUrl(activeVideo)?.includes('?') ? '&' : '?'}autoplay=1&playsinline=1`}
                title={activeVideo.title}
              />
            ) : (
              <div className="space-y-4 p-4 text-center sm:p-6">
                <img
                  alt=""
                  className="mx-auto max-h-[55vh] w-full rounded-lg object-contain"
                  src={resolvePublicImageUrl(activeVideo.thumbnailUrl)}
                />
                <a
                  className="inline-flex min-h-10 items-center justify-center rounded-full bg-[#D1B27A] px-5 text-sm font-semibold text-[#201F1B] transition hover:bg-[#DFC18A]"
                  href={activeVideo.videoUrl}
                  rel="noreferrer"
                  target="_blank"
                >
                  Open video
                </a>
              </div>
            )}
          </div>
        </Modal>
      ) : null}
    </>
  );
}

function CampShareActions({ campTitle, message, compact = false }: { campTitle: string; message: string; compact?: boolean }) {
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(''), 4500);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const copyMessage = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(message);
      } else {
        const textArea = document.createElement('textarea');
        textArea.value = message;
        textArea.setAttribute('readonly', '');
        textArea.style.position = 'fixed';
        textArea.style.opacity = '0';
        document.body.appendChild(textArea);
        textArea.select();
        const copied = document.execCommand('copy');
        textArea.remove();
        if (!copied) throw new Error('Clipboard access is unavailable in this browser.');
      }
      setFeedback('Copied! Paste in Instagram or WhatsApp');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not copy the camp message.');
    }
  };

  const shareWithDevice = async () => {
    if (!navigator.share) {
      await copyMessage();
      return;
    }
    try {
      await navigator.share({
        title: campTitle,
        text: message,
        url: window.location.href,
      });
      setFeedback('Camp details shared.');
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      setFeedback(error instanceof Error ? error.message : 'Could not open the share sheet.');
    }
  };

  if (compact) {
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <a
          aria-label="Share camp on WhatsApp"
          className="inline-flex min-h-8 items-center justify-center gap-1 rounded-full bg-[#25D366] px-2.5 py-1.5 text-[10px] font-bold text-white transition hover:bg-[#1ebe57]"
          href={`https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`}
          rel="noreferrer"
          target="_blank"
        >
          <Share2 aria-hidden="true" className="h-3.5 w-3.5" /> WhatsApp
        </a>
        <a
          aria-label="Share camp on Facebook"
          className="inline-flex min-h-8 items-center justify-center rounded-full bg-[#1877F2] px-2.5 py-1.5 text-[10px] font-bold text-white transition hover:bg-[#1669D5]"
          href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(window.location.href)}&quote=${encodeURIComponent(message)}`}
          rel="noreferrer"
          target="_blank"
        >
          Facebook
        </a>
        <button
          aria-label="Share camp"
          className="inline-flex min-h-8 items-center justify-center rounded-full bg-charcoal-900 px-2.5 py-1.5 text-[10px] font-bold text-white transition hover:bg-charcoal-800"
          onClick={() => void shareWithDevice()}
          type="button"
        >
          Share
        </button>
        <button
          aria-label="Copy camp details"
          className="inline-flex min-h-8 items-center justify-center gap-1 rounded-full border border-charcoal-900/15 bg-white px-2.5 py-1.5 text-[10px] font-semibold text-charcoal-800 transition hover:bg-ivory-100"
          onClick={() => void copyMessage()}
          type="button"
        >
          <Copy aria-hidden="true" className="h-3.5 w-3.5" /> Copy
        </button>
        {feedback ? <p aria-live="polite" className="w-full text-right text-[10px] font-semibold text-sage-800" role="status">{feedback}</p> : null}
      </div>
    );
  }

  return (
    <div className="mt-4 rounded-2xl border border-ivory-200 bg-ivory-50 p-4">
      <p className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-charcoal-700">Share this camp</p>
      <div className="grid gap-2 sm:grid-cols-3">
        <a
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#25D366] px-3 py-2 text-center text-xs font-bold text-white transition hover:bg-[#1ebe57]"
          href={`https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`}
          rel="noreferrer"
          target="_blank"
        >
          <Share2 aria-hidden="true" className="h-4 w-4" /> WhatsApp
        </a>
        <a
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#1877F2] px-3 py-2 text-center text-xs font-bold text-white transition hover:bg-[#1669D5]"
          href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(window.location.href)}&quote=${encodeURIComponent(message)}`}
          rel="noreferrer"
          target="_blank"
        >
          Facebook
        </a>
        <button
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-charcoal-900 px-3 py-2 text-center text-xs font-bold text-white transition hover:bg-charcoal-800"
          onClick={() => void shareWithDevice()}
          type="button"
        >
          <Share2 aria-hidden="true" className="h-4 w-4" /> Instagram / Share
        </button>
      </div>
      <button
        className="mt-2 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-full border border-charcoal-900/15 bg-white px-3 py-2 text-xs font-semibold text-charcoal-800 transition hover:bg-ivory-100"
        onClick={() => void copyMessage()}
        type="button"
      >
        <Copy aria-hidden="true" className="h-4 w-4" /> Copy for Instagram / Link
      </button>
      {feedback ? <p aria-live="polite" className="mt-2 text-center text-xs font-semibold text-sage-800" role="status">{feedback}</p> : null}
    </div>
  );
}
