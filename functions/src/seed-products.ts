import { initializeApp, getApps } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

if (!getApps().length) initializeApp();

const products = [
  ['EM-1625', 'Aurelia Brushed Gold Optical', 'Metro Atelier', 'WOMEN', 'EYEGLASSES', 'Aviator', 'Beta-Titanium', 'Brushed Gold', 999, '/images/frame-aviator-gold.jpg'],
  ['EM-1630', 'Verona Matte Obsidian Square', 'Metro Classic', 'MEN', 'PRESCRIPTION_FRAMES', 'Square', 'Acetate', 'Matte Black', 750, '/images/frame-wayfarer-black.jpg'],
  ['EM-1640', 'Solis Tortoise Keyhole Round', 'Metro Heritage', 'WOMEN', 'EYEGLASSES', 'Round', 'Acetate', 'Warm Tortoiseshell', 999, '/images/frame-round-tortoise.jpg'],
  ['EM-1702', 'Solstice Champagne & Emerald Sun', 'Metro Sun', 'UNISEX', 'SUNGLASSES', 'Aviator', 'Metal Acetate', 'Champagne Gold & Emerald', 1299, '/images/frame-sun-emerald.jpg'],
  ['EM-1810', 'Junior Flex Active Navy', 'Metro Kids', 'KIDS', 'EYEGLASSES', 'Rectangle', 'TR90', 'Navy Blue', 450, '/images/frame-kids-navy.jpg'],
  ['EM-1711', 'Coastline Amber Round Sun', 'Metro Sun', 'MEN', 'SUNGLASSES', 'Round', 'Acetate', 'Amber Tortoiseshell', 750, '/images/frame-sun-amber-round.jpg'],
  ['EM-1712', 'Luna Champagne Circle Sun', 'Metro Sun', 'WOMEN', 'SUNGLASSES', 'Round', 'Metal', 'Champagne Gold & Deep Green', 999, '/images/frame-sun-champagne-round.jpg'],
  ['EM-1713', 'Aster Blush Square Sun', 'Metro Sun', 'WOMEN', 'SUNGLASSES', 'Square', 'Acetate', 'Blush Champagne', 599, '/images/frame-sun-blush-square.jpg'],
] as const;

const sampleVideos = [
  {
    title: 'A Contemporary Optical Showroom',
    description: 'Explore refined showroom layouts and thoughtfully arranged frame displays.',
    platform: 'YOUTUBE',
    videoUrl: 'https://www.youtube.com/results?search_query=modern+optical+showroom+tour',
    thumbnailUrl: '/images/hero-eyewear.jpg',
  },
  {
    title: 'Everyday Eyeglasses',
    description: 'Discover classic silhouettes for work and everyday wear.',
    platform: 'YOUTUBE',
    videoUrl: 'https://www.youtube.com/results?search_query=eyeglasses+frames+collection+showcase',
    thumbnailUrl: '/images/frame-round-tortoise.jpg',
  },
  {
    title: 'The Sunglasses Edit',
    description: 'Explore distinctive shapes and sunwear styling.',
    platform: 'YOUTUBE',
    videoUrl: 'https://www.youtube.com/results?search_query=sunglasses+collection+eyewear+showcase',
    thumbnailUrl: '/images/frame-sun-emerald.jpg',
  },
  {
    title: 'A Closer Look at Frame Details',
    description: 'See frame profiles, materials, and finishing details up close.',
    platform: 'YOUTUBE',
    videoUrl: 'https://www.youtube.com/results?search_query=eyeglass+frame+details+close+up',
    thumbnailUrl: '/images/frame-wayfarer-black.jpg',
  },
];

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

async function main() {
  const db = getFirestore();
  const [existingProducts, existingVideos] = await Promise.all([
    db.collection('products').limit(1).get(),
    db.collection('videos').limit(1).get(),
  ]);
  const batch = db.batch();
  let updatedProductPrices = 0;

  if (existingProducts.empty) {
    for (const [
      frameCode,
      name,
      brand,
      audience,
      eyewearType,
      frameShape,
      frameMaterial,
      frameColour,
      frameOnlyPriceInr,
      imageUrl,
    ] of products) {
      const slug = `${frameCode.toLowerCase()}-${slugify(name)}`;
      const audienceCategory = audience === 'MEN'
        ? 'Men'
        : audience === 'WOMEN'
          ? 'Women'
          : audience === 'KIDS'
            ? 'Kids'
            : 'Unisex';
      const eyewearCategory = eyewearType === 'SUNGLASSES' ? 'Sunglasses' : 'Eyeglasses';
      batch.create(db.collection('products').doc(slug), {
        frameCode,
        slug,
        name,
        title: name,
        brand,
        categorySlug: audienceCategory.toLowerCase(),
        categoryName: audienceCategory,
        category: eyewearCategory,
        categories: [audienceCategory, eyewearCategory],
        audience,
        eyewearType,
        frameShape,
        shape: frameShape,
        frameMaterial,
        material: frameMaterial,
        frameColour,
        color: frameColour,
        colour: frameColour,
        colourVariants: [frameColour],
        dimensions: { lensWidthMm: 52, bridgeMm: 18, templeLengthMm: 145, frameWidthMm: 138 },
        frameOnlyPriceInr,
        priceInr: frameOnlyPriceInr,
        lensesIncluded: false,
        lensStartingPriceNote: null,
        description: `${name} ${frameShape.toLowerCase()} frame in ${frameColour.toLowerCase()}. Frame-only price; prescription lens fitting is available in-store.`,
        stockStatus: 'AVAILABLE',
        published: true,
        isNewArrival: true,
        isBestSeller: false,
        isTrending: true,
        isFeatured: true,
        isPremium: frameOnlyPriceInr >= 3500,
        isRecommended: true,
        isSeasonal: false,
        hasOffer: false,
        popularityScore: 80,
        imageUrl,
        images: [{ id: `${slug}-front`, imageUrl, angleLabel: 'Front', isPrimary: true }],
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
  } else {
    const seededProductRefs = await Promise.all(products.map(async (product) => {
      const [frameCode, name, , , , , , , frameOnlyPriceInr] = product;
      const reference = db.collection('products').doc(`${frameCode.toLowerCase()}-${slugify(name)}`);
      const snapshot = await reference.get();
      return { frameCode, frameOnlyPriceInr, reference, snapshot };
    }));
    for (const { frameCode, frameOnlyPriceInr, reference, snapshot } of seededProductRefs) {
      if (snapshot.exists && snapshot.get('frameCode') === frameCode) {
        batch.update(reference, {
          frameOnlyPriceInr,
          priceInr: frameOnlyPriceInr,
          updatedAt: FieldValue.serverTimestamp(),
        });
        updatedProductPrices += 1;
      }
    }
  }

  if (existingVideos.empty) {
    for (const video of sampleVideos) {
      const id = slugify(video.title);
      batch.create(db.collection('videos').doc(id), {
        ...video,
        published: true,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
  }

  if (!existingProducts.empty && !existingVideos.empty && updatedProductPrices === 0) {
    console.log('Products and videos already exist; nothing to seed.');
    return;
  }
  await batch.commit();
  console.log(
    `${existingProducts.empty ? `${products.length} products` : `${updatedProductPrices} seeded frame prices synchronized`}; `
    + `${existingVideos.empty ? `${sampleVideos.length} videos` : 'videos unchanged'}.`,
  );
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
