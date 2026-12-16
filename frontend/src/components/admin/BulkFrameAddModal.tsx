import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/Button';

type FramePreset = 'MEN_PRESCRIPTION' | 'MEN_SUNGLASSES' | 'WOMEN_EYEGLASSES' | 'KIDS_FRAMES';

interface BulkFrameItem {
  id: string;
  file: File;
  previewUrl: string;
  name: string;
  frameCode: string;
}

export interface BulkFramePublishInput {
  items: Array<Pick<BulkFrameItem, 'file' | 'name' | 'frameCode'>>;
  priceInr: number;
  categories: string[];
  virtualTryOnEnabled: boolean;
}

const PRESETS: Array<{ value: FramePreset; label: string; categories: string[] }> = [
  { value: 'MEN_PRESCRIPTION', label: 'Men Prescription', categories: ['Men', 'Eyeglasses', 'Prescription Frames'] },
  { value: 'MEN_SUNGLASSES', label: 'Men Sunglasses', categories: ['Men', 'Sunglasses'] },
  { value: 'WOMEN_EYEGLASSES', label: 'Women Eyeglasses', categories: ['Women', 'Eyeglasses'] },
  { value: 'KIDS_FRAMES', label: 'Kids Frames', categories: ['Kids', 'Eyeglasses'] },
];

function filenameStem(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
}

function codeFromFilename(fileName: string): string {
  return filenameStem(fileName).toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 28);
}

function isSupportedImage(file: File): boolean {
  return ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
    || /\.(jpe?g|png|webp)$/i.test(file.name);
}

export function BulkFrameAddModal({
  existingFrameCodes,
  onClose,
  onPublish,
}: {
  existingFrameCodes: string[];
  onClose: () => void;
  onPublish: (input: BulkFramePublishInput) => Promise<void>;
}) {
  const [preset, setPreset] = useState<FramePreset>('MEN_PRESCRIPTION');
  const [items, setItems] = useState<BulkFrameItem[]>([]);
  const [price, setPrice] = useState('');
  const [virtualTryOnEnabled, setVirtualTryOnEnabled] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => () => itemsRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl)), []);

  const selectedPreset = PRESETS.find((item) => item.value === preset) ?? PRESETS[0];
  const duplicateCodes = useMemo(() => {
    const seen = new Set(existingFrameCodes.map((code) => code.trim().toUpperCase()));
    const duplicates = new Set<string>();
    for (const item of items) {
      const code = item.frameCode.trim().toUpperCase();
      if (seen.has(code)) duplicates.add(code);
      seen.add(code);
    }
    return duplicates;
  }, [existingFrameCodes, items]);

  const addFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const selected = Array.from(files);
    const invalidFile = selected.find((file) => !isSupportedImage(file) || file.size > 10 * 1024 * 1024);
    if (invalidFile) {
      setError(!isSupportedImage(invalidFile)
        ? `${invalidFile.name}: choose a JPEG, PNG, or WebP image.`
        : `${invalidFile.name}: images must be 10 MB or smaller.`);
      return;
    }
    if (items.length + selected.length > 450) {
      setError('A batch can contain up to 450 frames. Publish this batch before starting another.');
      return;
    }
    const knownCodes = new Set([
      ...existingFrameCodes.map((code) => code.trim().toUpperCase()),
      ...items.map((item) => item.frameCode.toUpperCase()),
    ]);
    const nextItems = selected.map((file, index) => {
      const base = codeFromFilename(file.name) || `FRAME-${Date.now()}-${index + 1}`;
      let frameCode = base;
      let suffix = 2;
      while (knownCodes.has(frameCode.toUpperCase())) {
        frameCode = `${base.slice(0, 24)}-${suffix}`;
        suffix += 1;
      }
      knownCodes.add(frameCode.toUpperCase());
      return {
        id: `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        name: filenameStem(file.name),
        frameCode,
      };
    });
    setItems((current) => [...current, ...nextItems]);
    setError('');
  };

  const publish = async () => {
    const priceInr = Number(price);
    if (!items.length) {
      setError('Choose at least one frame image.');
      return;
    }
    if (!Number.isFinite(priceInr) || priceInr < 450) {
      setError('Enter a shared frame price of at least ₹450.');
      return;
    }
    if (items.some((item) => !item.name.trim() || !item.frameCode.trim())) {
      setError('Each frame needs a name and a frame code.');
      return;
    }
    if (duplicateCodes.size) {
      setError(`Frame codes must be unique in this batch: ${[...duplicateCodes].join(', ')}`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onPublish({
        items: items.map(({ file, name, frameCode }) => ({ file, name: name.trim(), frameCode: frameCode.trim() })),
        priceInr,
        categories: selectedPreset.categories,
        virtualTryOnEnabled,
      });
    } catch (publishError) {
      setError(publishError instanceof Error ? publishError.message : 'The frames could not be published. Retry the batch.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-[#141413]/60 p-3 backdrop-blur-sm sm:p-6">
      <section aria-labelledby="bulk-frame-title" aria-modal="true" className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-[#E4DED5] bg-[#FAF7F2] shadow-[0_24px_70px_-36px_rgba(20,20,19,0.45)]" role="dialog">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E9E4DC] bg-[#FAF8F5] px-4 py-3 sm:px-5">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#96774A]">Catalog tools</p>
            <h2 className="mt-1 font-serif text-xl font-semibold text-[#1D1C19]" id="bulk-frame-title">Batch add frames</h2>
          </div>
          <button aria-label="Close batch frame add" className="rounded-full p-2 text-[#77736B] hover:bg-[#EFEBE4]" disabled={busy} onClick={onClose} type="button">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {error ? <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800" role="alert">{error}</p> : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block space-y-1.5 text-xs font-medium text-[#504D46] sm:col-span-2">
              Preset
              <select className="h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm" onChange={(event) => setPreset(event.target.value as FramePreset)} value={preset}>
                {PRESETS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <label className="block space-y-1.5 text-xs font-medium text-[#504D46]">
              Shared price (₹)
              <input className="h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm" min="450" onChange={(event) => setPrice(event.target.value)} required type="number" value={price} />
            </label>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#504D46]">
            <input checked={virtualTryOnEnabled} className="h-4 w-4 accent-[#80643A]" onChange={(event) => setVirtualTryOnEnabled(event.target.checked)} type="checkbox" />
            Enable Virtual Try-On (assets still require separate approval)
          </label>
          <label className="flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-dashed border-[#D8D1C6] bg-white px-3 py-3 text-center text-xs font-semibold text-[#615D54] hover:border-[#A98550]">
            Choose multiple frame photos
            <input accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" className="sr-only" multiple onChange={(event) => {
              addFiles(event.target.files);
              event.target.value = '';
            }} type="file" />
          </label>
          <p className="text-[10px] text-[#8D887E]">JPEG, PNG, or WebP · up to 10 MB each · choose up to 450 frames. Names and codes are generated from filenames and editable below.</p>

          {items.length ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#504D46]">{items.length} selected · {selectedPreset.label}</p>
              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {items.map((item) => (
                  <div className="grid grid-cols-[48px_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-[#EAE5DC] bg-white p-2" key={item.id}>
                    <img alt="" className="h-12 w-12 rounded-lg bg-[#F5F2ED] object-contain" src={item.previewUrl} />
                    <label className="min-w-0 text-[10px] font-medium text-[#716A5E]">
                      Name
                      <input className="mt-1 h-8 w-full min-w-0 rounded-lg border border-[#E4DED5] px-2 text-xs text-[#302D27]" maxLength={100} onChange={(event) => setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, name: event.target.value } : entry))} value={item.name} />
                    </label>
                    <label className="min-w-0 text-[10px] font-medium text-[#716A5E]">
                      Code
                      <input className="mt-1 h-8 w-full min-w-0 rounded-lg border border-[#E4DED5] px-2 text-xs uppercase text-[#302D27]" maxLength={32} onChange={(event) => setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, frameCode: event.target.value.toUpperCase() } : entry))} value={item.frameCode} />
                    </label>
                    <button aria-label={`Remove ${item.name}`} className="rounded-full px-2 py-1 text-[10px] font-semibold text-rose-700 hover:bg-rose-50" onClick={() => {
                      URL.revokeObjectURL(item.previewUrl);
                      setItems((current) => current.filter((entry) => entry.id !== item.id));
                    }} type="button">Remove</button>
                  </div>
                ))}
              </div>
              <p className="text-[10px] text-[#8D887E]">Categories: {selectedPreset.categories.join(' · ')}</p>
            </div>
          ) : null}
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[#E9E4DC] bg-[#FAF8F5] px-4 py-3 sm:px-5">
          <Button disabled={busy} onClick={onClose} type="button" variant="outline">Cancel</Button>
          <Button disabled={busy || items.length === 0} onClick={() => void publish()} type="button">
            {busy ? 'Uploading & publishing…' : `Publish ${items.length || ''} frame${items.length === 1 ? '' : 's'}`}
          </Button>
        </footer>
      </section>
    </div>
  );
}
