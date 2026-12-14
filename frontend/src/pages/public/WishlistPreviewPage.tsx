import { Heart } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { PREVIEW_PRODUCTS } from '@/data/devPreviewFixtures';
import { useStorefront } from '@/context/StorefrontContext';
import { ProductCard } from '@/components/eyewear/ProductCard';
import { EmptyState } from '@/components/ui/EmptyState';
import { Badge } from '@/components/ui/Badge';

export function WishlistPreviewPage() {
  const navigate = useNavigate();
  const { wishlistIds } = useStorefront();
  const savedProducts = PREVIEW_PRODUCTS.filter((p) => wishlistIds.includes(p.id));

  return (
    <div className="container-editorial py-12">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ivory-300 pb-5">
        <div>
          <Badge tone="neutral">Saved Frames</Badge>
          <h1 className="font-display mt-2 text-4xl font-semibold text-charcoal-950">
            My Wishlist
          </h1>
          <p className="mt-1 text-xs text-charcoal-500">
            Save frames you would like to compare or try during a showroom visit.
          </p>
        </div>
      </div>

      <div className="mt-8">
        {savedProducts.length === 0 ? (
          <EmptyState
            icon={<Heart className="h-6 w-6" />}
            title="Your wishlist is empty"
            description="Tap the heart icon on any frame while browsing to save favourites here for comparison or a showroom visit."
            actionLabel="Browse Eyewear"
            onAction={() => navigate('/eyewear')}
          />
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4 lg:gap-4">
            {savedProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
