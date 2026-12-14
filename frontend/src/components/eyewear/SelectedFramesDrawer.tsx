import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Briefcase, Trash2, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useStorefront } from '@/context/StorefrontContext';
import { formatInr } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

export function SelectedFramesDrawer() {
  const { selectedFrames, removeVisitFrame, isTrayOpen, setIsTrayOpen } = useStorefront();

  return (
    <AnimatePresence>
      {isTrayOpen ? (
        <div className="fixed inset-0 z-50 flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setIsTrayOpen(false)}
            className="fixed inset-0 bg-charcoal-950/50"
          />
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'tween', duration: 0.24 }}
            className="relative z-10 flex h-full w-full max-w-md flex-col bg-[#F4EDE0] shadow-elevated"
            aria-label="My Selected Frames"
          >
            <div className="flex items-center justify-between border-b border-[#D5C5AA] px-6 py-5">
              <div>
                <h2 className="font-display text-2xl font-semibold text-charcoal-950">
                  My Selected Frames
                </h2>
                <p className="text-xs text-charcoal-500">
                  Combine multiple frames into one showroom visit request
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsTrayOpen(false)}
                className="rounded-full p-2 text-charcoal-500 hover:bg-ivory-200 hover:text-charcoal-950"
                aria-label="Close Selected Frames tray"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-6">
              {selectedFrames.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#D5C5AA] bg-[#FCFBF8] p-8 text-center">
                  <Briefcase className="mx-auto h-8 w-8 text-charcoal-400" />
                  <p className="mt-3 text-sm font-medium text-charcoal-900">
                    No frames selected for your visit yet
                  </p>
                  <p className="mt-1 text-xs text-charcoal-500">
                    Click “Book Store Visit” on any frame or in Virtual Try-On to add frames here.
                  </p>
                </div>
              ) : (
                selectedFrames.map(({ product, source }) => (
                  <div
                    key={product.id}
                    className="flex items-center gap-3.5 rounded-2xl border border-[#D5C5AA] bg-[#FCFBF8] p-3.5"
                  >
                    <img
                      src={product.images[0]?.imageUrl}
                      alt={product.name}
                      className="h-16 w-20 rounded-xl border border-ivory-200 object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-semibold text-bronze-700">
                          {product.frameCode}
                        </span>
                        <Badge tone="muted">
                          {source === 'VIRTUAL_TRY_ON' ? 'Virtual Try-On' : 'Product Page'}
                        </Badge>
                      </div>
                      <Link
                        to={`/products/${product.slug}`}
                        onClick={() => setIsTrayOpen(false)}
                        className="mt-0.5 block truncate text-sm font-semibold text-charcoal-950 hover:underline"
                      >
                        {product.name}
                      </Link>
                      <p className="text-xs text-charcoal-500">
                        {formatInr(product.frameOnlyPriceInr)} • Frame-only price
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeVisitFrame(product.id)}
                      className="rounded-full p-2 text-charcoal-400 transition hover:bg-red-50 hover:text-red-600"
                      aria-label={`Remove ${product.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-3 border-t border-[#C8B494] bg-[#EAE0CE] p-6">
              <p className="rounded-xl bg-ivory-100 p-3 text-[11px] leading-relaxed text-charcoal-600">
                A showroom visit booking is a try-on &amp; consultation request (not a purchase or
                stock reservation). Prescription lenses &amp; final quotes are confirmed in-store.
              </p>
              <div className="flex gap-2.5">
                <Link
                  to="/eyewear"
                  onClick={() => setIsTrayOpen(false)}
                  className="inline-flex flex-1 items-center justify-center rounded-full border border-charcoal-900/20 px-4 py-2.5 text-xs font-semibold text-charcoal-900 hover:bg-ivory-200/70"
                >
                  Add More Frames
                </Link>
                <Link
                  to="/book-visit"
                  onClick={() => setIsTrayOpen(false)}
                  className="flex-1"
                >
                  <Button fullWidth size="md" disabled={selectedFrames.length === 0}>
                    Continue to Booking
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
              </div>
            </div>
          </motion.aside>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
