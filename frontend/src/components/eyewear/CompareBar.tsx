import { useState } from 'react';
import { Columns2, X } from 'lucide-react';
import { PREVIEW_PRODUCTS } from '@/data/devPreviewFixtures';
import { useStorefront } from '@/context/StorefrontContext';
import { formatInr } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';

export function CompareBar() {
  const { compareIds, toggleCompare, clearCompare } = useStorefront();
  const [open, setOpen] = useState(false);

  const products = PREVIEW_PRODUCTS.filter((p) => compareIds.includes(p.id));
  if (products.length === 0) return null;

  return (
    <>
      <div className="fixed bottom-4 left-1/2 z-30 w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 rounded-full border border-charcoal-800 bg-charcoal-950/95 px-4 py-2.5 text-white shadow-elevated backdrop-blur-md">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 overflow-x-auto">
            <Columns2 className="h-4 w-4 shrink-0 text-bronze-500" />
            <span className="whitespace-nowrap text-xs font-medium">
              Compare ({products.length}/4):
            </span>
            <div className="flex items-center gap-1.5">
              {products.map((p) => (
                <span
                  key={p.id}
                  className="inline-flex items-center gap-1 rounded-full bg-charcoal-800 px-2.5 py-1 text-[11px]"
                >
                  {p.frameCode}
                  <button
                    type="button"
                    onClick={() => toggleCompare(p.id)}
                    aria-label={`Remove ${p.frameCode} from comparison`}
                    className="text-charcoal-400 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={clearCompare}
              className="text-xs text-charcoal-400 hover:text-white"
            >
              Clear
            </button>
            <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
              Compare Now
            </Button>
          </div>
        </div>
      </div>

      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title="Compare Frames Side by Side"
        subtitle="Frame specifications and frame-only prices (no online checkout)"
        maxWidthClass="max-w-4xl"
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-ivory-300">
                <th className="py-3 pr-4 text-xs font-semibold uppercase tracking-wider text-charcoal-500">
                  Specification
                </th>
                {products.map((p) => (
                  <th key={p.id} className="px-3 py-3 align-top">
                    <img
                      src={p.images[0]?.imageUrl}
                      alt={p.name}
                      className="mb-2 h-24 w-36 rounded-xl border border-ivory-300 object-cover"
                    />
                    <p className="text-xs font-semibold text-bronze-700">{p.frameCode}</p>
                    <p className="font-display text-lg font-semibold text-charcoal-950">{p.name}</p>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-ivory-200 text-xs">
              <tr>
                <td className="py-2.5 font-semibold text-charcoal-600">Frame-Only Price</td>
                {products.map((p) => (
                  <td key={p.id} className="px-3 py-2.5 font-semibold text-charcoal-950">
                    {formatInr(p.frameOnlyPriceInr)}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 font-semibold text-charcoal-600">Brand</td>
                {products.map((p) => (
                  <td key={p.id} className="px-3 py-2.5 text-charcoal-800">
                    {p.brand ?? '—'}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 font-semibold text-charcoal-600">Shape</td>
                {products.map((p) => (
                  <td key={p.id} className="px-3 py-2.5 text-charcoal-800">
                    {p.frameShape}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 font-semibold text-charcoal-600">Material</td>
                {products.map((p) => (
                  <td key={p.id} className="px-3 py-2.5 text-charcoal-800">
                    {p.frameMaterial}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 font-semibold text-charcoal-600">Colour</td>
                {products.map((p) => (
                  <td key={p.id} className="px-3 py-2.5 text-charcoal-800">
                    {p.frameColour}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 font-semibold text-charcoal-600">Dimensions (mm)</td>
                {products.map((p) => (
                  <td key={p.id} className="px-3 py-2.5 text-charcoal-800">
                    {p.dimensions.lensWidthMm}-{p.dimensions.bridgeMm}-{p.dimensions.templeLengthMm}{' '}
                    (Width {p.dimensions.frameWidthMm})
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 font-semibold text-charcoal-600">Availability</td>
                {products.map((p) => (
                  <td key={p.id} className="px-3 py-2.5">
                    <Badge tone={p.stockStatus === 'AVAILABLE' ? 'sage' : 'danger'}>
                      {p.stockStatus === 'AVAILABLE' ? 'Available' : 'Unavailable'}
                    </Badge>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </Modal>
    </>
  );
}
