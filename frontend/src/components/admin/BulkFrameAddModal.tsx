import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ImagePlus, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  DEFAULT_FRAME_COLLECTIONS,
  FRAME_AUDIENCE_OPTIONS,
  FRAME_COLLECTION_OPTIONS,
  FRAME_TYPE_CATEGORY_OPTIONS,
  type FrameCollectionFlags,
} from '@/lib/frame-catalog';
import type { AudienceGender, StockStatus } from '@/types/eyewear';

interface BulkFrameItem {
  id: string;
  file: File | null;
  previewUrl: string;
  imageStatus: 'empty' | 'invalid' | 'loading' | 'loaded' | 'failed';
  name: string;
  frameCode: string;
  imageUrl: string;
}

export interface BulkFramePublishInput {
  items: Array<{
    file: File | null;
    name: string;
    frameCode: string;
    frameOnlyPriceInr: number;
    imageUrl: string;
  }>;
  categories: string[];
  audience: AudienceGender;
  stockStatus: StockStatus;
  published: boolean;
  virtualTryOnEnabled: boolean;
  collectionFlags: FrameCollectionFlags;
}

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

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function createEmptyItem(): BulkFrameItem {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    file: null,
    previewUrl: '',
    imageStatus: 'empty',
    name: '',
    frameCode: '',
    imageUrl: '',
  };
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
  const [frameOnlyPriceInr, setFrameOnlyPriceInr] = useState('');
  const [categories, setCategories] = useState<string[]>(['Eyeglasses']);
  const [audience, setAudience] = useState<AudienceGender>('UNISEX');
  const [stockStatus, setStockStatus] = useState<StockStatus>('AVAILABLE');
  const [published, setPublished] = useState(true);
  const virtualTryOnEnabled = true;
  const [collectionFlags, setCollectionFlags] = useState<FrameCollectionFlags>(() => ({ ...DEFAULT_FRAME_COLLECTIONS }));
  const [items, setItems] = useState<BulkFrameItem[]>(() => [createEmptyItem()]);
  const [collectionsOpen, setCollectionsOpen] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => () => itemsRef.current.forEach((item) => {
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
  }), []);

  const duplicateCodes = useMemo(() => {
    const seen = new Set(existingFrameCodes.map((code) => code.trim().toUpperCase()).filter(Boolean));
    const duplicates = new Set<string>();
    for (const item of items) {
      const code = item.frameCode.trim().toUpperCase();
      if (!code) continue;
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
      ...items.map((item) => item.frameCode.trim().toUpperCase()),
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
        imageStatus: 'loading' as const,
        name: filenameStem(file.name),
        frameCode,
        imageUrl: '',
      };
    });
    setItems((current) => [...current, ...nextItems]);
    setError('');
  };

  const updateItem = (id: string, patch: Partial<BulkFrameItem>) => {
    setItems((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
  };

  const updateImageUrl = (id: string, imageUrl: string) => {
    const trimmedUrl = imageUrl.trim();
    const imageStatus = !trimmedUrl ? 'empty' : isHttpUrl(trimmedUrl) ? 'loading' : 'invalid';
    updateItem(id, { imageUrl, imageStatus });
  };

  const updateImageStatus = (
    id: string,
    source: string,
    imageStatus: BulkFrameItem['imageStatus'],
  ) => {
    setItems((current) => current.map((item) => {
      const currentSource = item.file ? item.previewUrl : item.imageUrl.trim();
      return item.id === id && currentSource === source ? { ...item, imageStatus } : item;
    }));
  };

  const addUrlRow = () => {
    if (items.length >= 450) {
      setError('A batch can contain up to 450 frames. Publish this batch before starting another.');
      return;
    }
    setItems((current) => [...current, createEmptyItem()]);
    setError('');
  };

  const removeItem = (item: BulkFrameItem) => {
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    setItems((current) => current.filter((entry) => entry.id !== item.id));
  };

  const toggleCategory = (category: string, checked: boolean) => {
    setCategories((current) => checked
      ? [...new Set([...current, category])]
      : current.filter((item) => item !== category));
  };

  const publish = async () => {
    if (!items.length) {
      setError('Add at least one frame row.');
      return;
    }
    if (!categories.length) {
      setError('Choose at least one frame category.');
      return;
    }
    const sharedPrice = Number(frameOnlyPriceInr);
    if (!Number.isFinite(sharedPrice) || sharedPrice < 450) {
      setError('Enter a shared frame-only price of at least ₹450.');
      return;
    }
    const invalidRow = items.findIndex((item) => {
      return !item.name.trim()
        || (!item.file && !item.imageUrl.trim())
        || (!item.file && item.imageUrl.trim() && !isHttpUrl(item.imageUrl.trim()));
    });
    if (invalidRow >= 0) {
      const item = items[invalidRow];
      const reason = !item.name.trim()
        ? 'enter a frame name'
        : !item.file && !item.imageUrl.trim()
          ? 'enter an image URL or choose an image'
          : 'enter a valid http(s) image URL';
      setError(`Frame ${invalidRow + 1}: ${reason}.`);
      return;
    }
    const imageNotReadyRow = items.findIndex((item) => item.imageStatus !== 'loaded');
    if (imageNotReadyRow >= 0) {
      const item = items[imageNotReadyRow];
      const reason = item.imageStatus === 'invalid'
        ? 'enter a valid HTTP or HTTPS image URL'
        : item.imageStatus === 'failed'
          ? 'the image preview could not load; correct the URL or choose another image'
          : 'wait for the image preview to load';
      setError(`Frame ${imageNotReadyRow + 1}: ${reason}.`);
      return;
    }
    if (duplicateCodes.size) {
      setError(`Frame codes must be unique: ${[...duplicateCodes].join(', ')}`);
      return;
    }

    setBusy(true);
    setError('');
    try {
      await onPublish({
        items: items.map((item) => ({
          file: item.file,
          name: item.name.trim(),
          frameCode: item.frameCode.trim(),
          frameOnlyPriceInr: sharedPrice,
          imageUrl: item.imageUrl.trim(),
        })),
        categories,
        audience,
        stockStatus,
        published,
        virtualTryOnEnabled,
        collectionFlags: { ...collectionFlags },
      });
    } catch (publishError) {
      setError(publishError instanceof Error ? publishError.message : 'The frames could not be published. Retry the batch.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-[#141413]/60 p-3 backdrop-blur-sm sm:p-6">
      <section aria-labelledby="bulk-frame-title" aria-modal="true" className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-[#E4DED5] bg-[#FAF7F2] shadow-[0_24px_70px_-36px_rgba(20,20,19,0.45)]" role="dialog">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E9E4DC] bg-[#FAF8F5] px-4 py-3 sm:px-5">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#96774A]">Catalog tools</p>
            <h2 className="mt-1 font-serif text-xl font-semibold text-[#1D1C19]" id="bulk-frame-title">Add Multiple Frames</h2>
          </div>
          <button aria-label="Close multiple frame add" className="rounded-full p-2 text-[#77736B] hover:bg-[#EFEBE4]" disabled={busy} onClick={onClose} type="button">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {error ? <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800" role="alert">{error}</p> : null}
          <section className="space-y-3 rounded-2xl border border-[#EAE5DC] bg-white p-3 sm:p-4">
            <div>
              <h3 className="text-xs font-semibold text-[#504D46]">Shared defaults</h3>
              <p className="mt-1 text-[10px] text-[#8D887E]">Set once for every frame in this batch.</p>
            </div>
            <label className="block space-y-1.5 text-xs font-medium text-[#504D46]">
              Frame-only price (₹) — applies to every row
              <input
                className="h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm"
                min="450"
                onChange={(event) => setFrameOnlyPriceInr(event.target.value)}
                type="number"
                value={frameOnlyPriceInr}
              />
            </label>
            <fieldset>
              <legend className="text-[11px] font-medium text-[#504D46]">Frame categories</legend>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {FRAME_TYPE_CATEGORY_OPTIONS.map(({ category, label }) => (
                  <label className={`flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[11px] font-medium ${categories.includes(category) ? 'border-[#80643A] bg-[#F3EAD8] text-[#5E4A2D]' : 'border-[#EAE5DC] bg-white text-[#4C4942]'}`} key={category}>
                    <input checked={categories.includes(category)} className="h-3.5 w-3.5 accent-[#80643A]" onChange={(event) => toggleCategory(category, event.target.checked)} type="checkbox" />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="text-[11px] font-medium text-[#504D46]">Audience</legend>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {FRAME_AUDIENCE_OPTIONS.map(({ value, label }) => (
                  <label className={`flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[11px] font-medium ${audience === value ? 'border-[#80643A] bg-[#F3EAD8] text-[#5E4A2D]' : 'border-[#EAE5DC] bg-white text-[#4C4942]'}`} key={value}>
                    <input checked={audience === value} className="h-3.5 w-3.5 accent-[#80643A]" name="bulk-frame-audience" onChange={() => setAudience(value)} type="radio" />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1.5 text-xs font-medium text-[#504D46]">
                Availability
                <select className="h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm" onChange={(event) => setStockStatus(event.target.value as StockStatus)} value={stockStatus}>
                  <option value="AVAILABLE">Available</option>
                  <option value="UNAVAILABLE">Unavailable</option>
                </select>
              </label>
              <div className="space-y-2 sm:pt-5">
                <label className="flex min-h-8 cursor-pointer items-center gap-2 text-xs font-medium text-[#504D46]">
                  <input checked={published} className="h-4 w-4 accent-[#80643A]" onChange={(event) => setPublished(event.target.checked)} type="checkbox" />
                  Visible in catalog
                </label>
              </div>
            </div>
            <div className="overflow-hidden rounded-xl border border-[#EAE5DC]">
              <button
                aria-expanded={collectionsOpen}
                className="flex min-h-10 w-full items-center justify-between gap-3 bg-[#FCFBF9] px-3 py-2 text-left"
                onClick={() => setCollectionsOpen((current) => !current)}
                type="button"
              >
                <span className="text-[11px] font-medium text-[#504D46]">Storefront collections (optional)</span>
                <ChevronDown className={`h-4 w-4 transition ${collectionsOpen ? 'rotate-180' : ''}`} />
              </button>
              {collectionsOpen ? (
                <fieldset className="grid gap-2 border-t border-[#EAE5DC] p-3 sm:grid-cols-2">
                  <legend className="sr-only">Storefront collections</legend>
                  {FRAME_COLLECTION_OPTIONS.map(({ key, label }) => (
                    <label className="flex min-h-9 cursor-pointer items-center gap-2 rounded-xl border border-[#EAE5DC] px-3 text-[11px] font-medium text-[#4C4942]" key={key}>
                      <input checked={collectionFlags[key]} className="h-3.5 w-3.5 accent-[#80643A]" onChange={(event) => setCollectionFlags((current) => ({ ...current, [key]: event.target.checked }))} type="checkbox" />
                      {label}
                    </label>
                  ))}
                </fieldset>
              ) : null}
            </div>
          </section>

          <section className="space-y-3 rounded-2xl border border-[#EAE5DC] bg-white p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-[#504D46]">Frame rows</h3>
                <p className="mt-1 text-[10px] text-[#8D887E]">Paste each image URL for an instant preview; file uploads are optional.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy || items.length >= 450} onClick={addUrlRow} size="sm" type="button">
                  <Plus className="h-3.5 w-3.5" /> Add frame row
                </Button>
                <label className="inline-flex min-h-9 cursor-pointer items-center justify-center rounded-full border border-[#E4DED5] bg-white px-3 text-[11px] font-semibold text-[#615D54] hover:border-[#A98550]">
                  Upload photos (optional)
                  <input accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" className="sr-only" multiple onChange={(event) => {
                    addFiles(event.target.files);
                    event.target.value = '';
                  }} type="file" />
                </label>
              </div>
            </div>
            <p className="text-[10px] text-[#8D887E]">Uploaded files are JPEG, PNG, or WebP · up to 10 MB each · maximum 450 frames. Names and codes from filenames remain editable.</p>

            {items.length ? (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#504D46]">{items.length} frame{items.length === 1 ? '' : 's'} ready</p>
                <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                  {items.map((item, index) => {
                    const previewUrl = item.file ? item.previewUrl : item.imageUrl.trim();
                    const showPreview = previewUrl
                      && item.imageStatus !== 'invalid'
                      && item.imageStatus !== 'failed';
                    return (
                      <article className="rounded-xl border border-[#EAE5DC] bg-[#FCFBF9] p-2.5" key={item.id}>
                        <div className="flex items-start gap-2">
                          {showPreview ? (
                            <img
                              alt=""
                              className="h-12 w-12 shrink-0 rounded-lg bg-white object-contain"
                              key={`${item.id}-${previewUrl}`}
                              onError={() => updateImageStatus(item.id, previewUrl, 'failed')}
                              onLoad={() => updateImageStatus(item.id, previewUrl, 'loaded')}
                              src={previewUrl}
                            />
                          ) : (
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-white text-[#A59F93]">
                              <ImagePlus className="h-4 w-4" />
                            </div>
                          )}
                          <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
                            <label className="min-w-0 text-[10px] font-medium text-[#716A5E]">
                              Frame name
                              <input className="mt-1 h-9 w-full min-w-0 rounded-lg border border-[#E4DED5] bg-white px-2 text-xs text-[#302D27]" maxLength={100} onChange={(event) => updateItem(item.id, { name: event.target.value })} value={item.name} />
                            </label>
                            <label className="min-w-0 text-[10px] font-medium text-[#716A5E]">
                              Frame code (optional; auto-generated if blank)
                              <input className="mt-1 h-9 w-full min-w-0 rounded-lg border border-[#E4DED5] bg-white px-2 text-xs uppercase text-[#302D27]" maxLength={32} onChange={(event) => updateItem(item.id, { frameCode: event.target.value.toUpperCase() })} placeholder="Auto-generated" value={item.frameCode} />
                            </label>
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap items-end gap-2">
                          <label className="min-w-0 flex-1 text-[10px] font-medium text-[#716A5E]">
                            Paste image URL {item.file ? '(uploaded file will be used)' : ''}
                            <input className="mt-1 h-9 w-full min-w-0 rounded-lg border border-[#E4DED5] bg-white px-2 text-xs text-[#302D27]" disabled={Boolean(item.file)} maxLength={2048} onChange={(event) => {
                              updateImageUrl(item.id, event.target.value);
                            }} placeholder="https://…" type="url" value={item.imageUrl} />
                          </label>
                          <Button aria-label={`Remove frame ${index + 1}`} className="shrink-0" disabled={busy} onClick={() => removeItem(item)} size="sm" type="button" variant="outline">Remove</Button>
                        </div>
                        {duplicateCodes.has(item.frameCode.trim().toUpperCase()) ? (
                          <p className="mt-1 text-[10px] text-rose-700">This code is already used; enter a unique code or leave it blank to auto-generate.</p>
                        ) : null}
                        {item.imageStatus === 'invalid' ? (
                          <p className="mt-1 text-[10px] text-rose-700" role="alert">Enter a valid HTTP or HTTPS image URL.</p>
                        ) : item.imageStatus === 'failed' ? (
                          <p className="mt-1 text-[10px] text-rose-700" role="alert">Image preview failed to load. Correct the URL or choose another image.</p>
                        ) : item.imageStatus === 'loading' ? (
                          <p className="mt-1 text-[10px] text-[#8D887E]">Loading image preview…</p>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </section>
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
