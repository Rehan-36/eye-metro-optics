import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useStorefront } from '@/context/StorefrontContext';
import { buildMetroOpticsWhatsAppUrl } from '@/lib/order-whatsapp';
import type { FrameDimensions, FrameSize, Product } from '@/types/eyewear';
import type {
  GlbVirtualTryOnCalibration,
  PngVirtualTryOnCalibration,
  VirtualTryOnAsset,
} from '@/types/virtualTryOn';

export interface EyewearTryOnFrame extends Product {
  fitSize: FrameSize;
  measurements: FrameDimensions;
  vtoAssetId: string | null;
}

export type EyewearTryOnAsset =
  | { kind: 'GLB'; id?: string; url: string; calibration?: GlbVirtualTryOnCalibration }
  | { kind: 'PNG'; id?: string; url: string; calibration?: PngVirtualTryOnCalibration };

interface EyewearTryOnEngineProps {
  frame: EyewearTryOnFrame;
  assetOverride?: EyewearTryOnAsset | null;
  children: (frame: EyewearTryOnFrame, asset: EyewearTryOnAsset | null) => ReactNode;
}

export function isGlbFileUrl(value: string): boolean {
  try {
    const url = new URL(value, window.location.origin);
    return (url.protocol === 'https:' || url.protocol === 'http:')
      && url.pathname.toLowerCase().endsWith('.glb');
  } catch {
    return false;
  }
}

export function isPngFileUrl(value: string): boolean {
  try {
    const url = new URL(value, window.location.origin);
    return (url.protocol === 'https:' || url.protocol === 'http:')
      && url.pathname.toLowerCase().endsWith('.png');
  } catch {
    return false;
  }
}

function frameAssets(frame: EyewearTryOnFrame): VirtualTryOnAsset[] {
  return [
    ...(frame.virtualTryOnAssets ?? []),
    ...(frame.virtualTryOn?.assets ?? []),
  ];
}

export function getFrameGlbAsset(frame: EyewearTryOnFrame): EyewearTryOnAsset | null {
  const assets = frameAssets(frame);
  const uniqueAssets = [...new Map(
    assets.map((asset) => [asset.id ?? `${asset.kind}:${asset.url}`, asset]),
  ).values()];
  const glbAssets = uniqueAssets.filter(
    (asset): asset is Extract<VirtualTryOnAsset, { kind: 'GLB' }> =>
      asset.kind === 'GLB' && asset.status === 'APPROVED',
  );
  const selectedAsset = frame.vtoAssetId
    ? glbAssets.find((asset) => asset.id === frame.vtoAssetId && isGlbFileUrl(asset.url))
    : undefined;
  const selectedGlb = selectedAsset ?? glbAssets.find((asset) => isGlbFileUrl(asset.url));
  if (selectedGlb && isGlbFileUrl(selectedGlb.url)) {
    return {
      id: selectedGlb.id,
      kind: 'GLB',
      url: selectedGlb.url,
      calibration: selectedGlb.calibration,
    };
  }

  const legacyUrl = frame.glbUrl?.trim();
  const legacyApproved = frame.isApproved === true
    || (typeof frame.status === 'string' && frame.status.trim().toUpperCase() === 'APPROVED');
  if (legacyUrl && legacyApproved && isGlbFileUrl(legacyUrl)) {
    return {
      id: frame.vtoAssetId ?? `${frame.id}-glb`,
      kind: 'GLB',
      url: legacyUrl,
    };
  }
  return null;
}

export function getFramePngAsset(frame: EyewearTryOnFrame): EyewearTryOnAsset | null {
  const assets = frameAssets(frame);
  const pngAsset = assets.find(
    (asset): asset is Extract<VirtualTryOnAsset, { kind: 'PNG' }> =>
      asset.kind === 'PNG' && isPngFileUrl(asset.url),
  );
  const directUrl = frame.tryOnPngUrl?.trim() || frame.pngUrl?.trim();
  if (pngAsset) {
    return {
      id: pngAsset.id,
      kind: 'PNG',
      url: pngAsset.url,
      calibration: pngAsset.calibration,
    };
  }
  if (directUrl && isPngFileUrl(directUrl)) {
    return { id: `${frame.id}-png`, kind: 'PNG', url: directUrl };
  }
  return null;
}

export function getFrameTryOnAsset(frame: EyewearTryOnFrame): EyewearTryOnAsset | null {
  return getFrameGlbAsset(frame) ?? getFramePngAsset(frame);
}

export function EyewearTryOnEngine({
  frame,
  assetOverride,
  children,
}: EyewearTryOnEngineProps) {
  const asset = assetOverride ?? getFrameTryOnAsset(frame);
  return children(frame, asset);
}

export function ShowroomTryOnFallback({
  frame,
  message,
  onRetryCamera,
}: {
  frame: EyewearTryOnFrame;
  message?: string;
  onRetryCamera?: () => void;
}) {
  const { addVisitFrame, setIsTrayOpen } = useStorefront();
  const whatsappUrl = buildMetroOpticsWhatsAppUrl({
    productName: frame.name,
    frameCode: frame.frameCode,
    frameOnlyPriceInr: frame.frameOnlyPriceInr,
    quantity: 1,
    lensesIncluded: false,
  });

  return (
    <main className="container-editorial py-6 sm:py-8">
      <section className="mx-auto max-w-lg rounded-2xl border border-ivory-300 bg-white p-6 text-center shadow-subtle sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-bronze-700">
          Virtual Try-On · {frame.frameCode}
        </p>
        <h1 className="font-display mt-2 text-2xl font-semibold text-charcoal-950">Try this frame in our showroom</h1>
        <p className="mt-2 text-sm leading-relaxed text-charcoal-600">
          {message ?? 'Virtual Try-On isn’t available for this frame. Book an in-person try-on or contact us to order.'}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link
            to="/book-visit"
            onClick={() => {
              addVisitFrame(frame, 'VIRTUAL_TRY_ON');
              setIsTrayOpen(false);
            }}
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-charcoal-900 px-5 text-sm font-semibold text-white hover:bg-charcoal-800"
          >
            Book Showroom Visit
          </Link>
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-ivory-300 px-5 text-sm font-semibold text-charcoal-800 hover:bg-ivory-100"
          >
            WhatsApp Order
          </a>
          {onRetryCamera ? (
            <button
              type="button"
              onClick={onRetryCamera}
              className="inline-flex min-h-11 items-center justify-center rounded-full border border-ivory-300 px-5 text-sm font-semibold text-charcoal-800 hover:bg-ivory-100"
            >
              Retry Camera
            </button>
          ) : null}
        </div>
      </section>
    </main>
  );
}
