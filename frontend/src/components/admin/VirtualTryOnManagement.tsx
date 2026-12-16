import { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteField,
  doc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import * as THREE from 'three';
import { Check, RotateCcw, Save, X } from 'lucide-react';
import { MediaUploadField } from '@/components/admin/MediaUploadField';
import { db } from '@/lib/firebase';
import { loadCachedVirtualTryOnGlb, mapVirtualTryOnAssets } from '@/lib/virtualTryOn';
import type {
  GlbVirtualTryOnCalibration,
  GlbVirtualTryOnAsset,
  PngVirtualTryOnCalibration,
  PngVirtualTryOnAsset,
  VirtualTryOnAssetKind,
  VirtualTryOnApprovalStatus,
} from '@/types/virtualTryOn';

const ASSET_COLLECTION = 'virtualTryOnAssets';
const STATUS_LABELS: Record<VirtualTryOnApprovalStatus | 'NOT_CONFIGURED', string> = {
  NOT_CONFIGURED: 'NOT CONFIGURED',
  PROCESSING: 'PROCESSING',
  NEEDS_REVIEW: 'NEEDS REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  FAILED: 'FAILED',
  DISABLED: 'DISABLED',
};

interface TryOnProduct {
  id: string;
  _collection: string;
  name?: unknown;
  title?: unknown;
  frameCode?: unknown;
  imageUrl?: unknown;
  image?: unknown;
  images?: unknown;
  virtualTryOn?: unknown;
  isVirtualTryOnEnabled?: unknown;
}

interface ManagedAssetMetadata {
  id: string;
  productId: string;
  productName: string;
  productCode: string;
  storagePath: string;
  previewStoragePath: string;
  previewUrl: string;
  failureReason?: string;
  approvedBy?: string;
  rejectedBy?: string;
  rejectionReason?: string;
}

type ManagedAsset =
  | (PngVirtualTryOnAsset & ManagedAssetMetadata)
  | (GlbVirtualTryOnAsset & ManagedAssetMetadata);
type PngManagedAsset = Extract<ManagedAsset, { kind: 'PNG' }>;
type GlbManagedAsset = Extract<ManagedAsset, { kind: 'GLB' }>;

type Calibration = PngVirtualTryOnCalibration | GlbVirtualTryOnCalibration;
type AssetLoadState = 'PROCESSING' | 'FAILED';

const DEFAULT_PNG: PngVirtualTryOnCalibration = {
  leftLensCenter: { x: 320, y: 300 },
  rightLensCenter: { x: 680, y: 300 },
  bridgeCenter: { x: 500, y: 340 },
  leftTempleReference: { x: 40, y: 300 },
  rightTempleReference: { x: 960, y: 300 },
  sourceImageWidth: 1000,
  sourceImageHeight: 600,
};

const DEFAULT_GLB: GlbVirtualTryOnCalibration = {
  modelScale: 1,
  modelOffsetX: 0,
  modelOffsetY: 0,
  modelOffsetZ: 0,
  rotationOffset: { x: 0, y: 0, z: 0 },
  leftEyeAnchor: { x: -0.035, y: 0, z: 0 },
  rightEyeAnchor: { x: 0.035, y: 0, z: 0 },
  bridgeAnchor: { x: 0, y: 0, z: 0 },
  modelUnitScale: 1,
};

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function productImage(product: TryOnProduct): string {
  if (typeof product.imageUrl === 'string') return product.imageUrl;
  if (typeof product.image === 'string') return product.image;
  if (Array.isArray(product.images)) {
    const first = product.images.find((item) => item && typeof item === 'object') as Record<string, unknown> | undefined;
    return text(first?.imageUrl ?? first?.url);
  }
  return '';
}

function createDefaultPngCalibration(): PngVirtualTryOnCalibration {
  return {
    ...DEFAULT_PNG,
    leftLensCenter: { ...DEFAULT_PNG.leftLensCenter },
    rightLensCenter: { ...DEFAULT_PNG.rightLensCenter },
    bridgeCenter: { ...DEFAULT_PNG.bridgeCenter },
    leftTempleReference: { ...DEFAULT_PNG.leftTempleReference },
    rightTempleReference: { ...DEFAULT_PNG.rightTempleReference },
  };
}

function createDefaultGlbCalibration(): GlbVirtualTryOnCalibration {
  return {
    ...DEFAULT_GLB,
    rotationOffset: { ...DEFAULT_GLB.rotationOffset },
    leftEyeAnchor: { ...DEFAULT_GLB.leftEyeAnchor },
    rightEyeAnchor: { ...DEFAULT_GLB.rightEyeAnchor },
    bridgeAnchor: { ...DEFAULT_GLB.bridgeAnchor },
  };
}

function createDefaultCalibration(kind: 'PNG'): PngVirtualTryOnCalibration;
function createDefaultCalibration(kind: 'GLB'): GlbVirtualTryOnCalibration;
function createDefaultCalibration(kind: VirtualTryOnAssetKind): Calibration;
function createDefaultCalibration(kind: VirtualTryOnAssetKind): Calibration {
  return kind === 'PNG' ? createDefaultPngCalibration() : createDefaultGlbCalibration();
}

function loadImageDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timeout = window.setTimeout(() => {
      image.src = '';
      reject(new Error('The uploaded PNG preview timed out while loading.'));
    }, 10_000);
    image.onload = () => {
      window.clearTimeout(timeout);
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    };
    image.onerror = () => {
      window.clearTimeout(timeout);
      reject(new Error('The uploaded PNG could not be loaded for calibration.'));
    };
    image.src = url;
  });
}

function statusClass(status: VirtualTryOnApprovalStatus | 'NOT_CONFIGURED'): string {
  if (status === 'APPROVED') return 'bg-emerald-100 text-emerald-800';
  if (status === 'REJECTED' || status === 'FAILED') return 'bg-rose-100 text-rose-800';
  if (status === 'PROCESSING') return 'bg-sky-100 text-sky-800';
  if (status === 'DISABLED') return 'bg-stone-200 text-stone-700';
  return 'bg-amber-100 text-amber-900';
}

function CalibrationNumber({
  label,
  value,
  onChange,
  min,
  max,
  step = 'any',
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number | 'any';
}) {
  return (
    <label className="block min-w-0 text-[10px] font-medium text-[#716A5E]">
      {label}
      <input
        className="mt-1 h-9 w-full rounded-lg border border-[#E3DACE] bg-white px-2 text-xs text-[#302D27] outline-none focus:border-[#A98550]"
        max={max}
        min={min}
        onChange={(event) => onChange(Number(event.target.value))}
        step={step}
        type="number"
        value={Number.isFinite(value) ? value : 0}
      />
    </label>
  );
}

function PngPreview({
  url,
  calibration,
}: {
  url: string;
  calibration: PngVirtualTryOnCalibration;
}) {
  const eyeSpan = Math.max(
    1,
    Math.abs(calibration.rightLensCenter.x - calibration.leftLensCenter.x),
  );
  const sourceWidth = Math.max(1, calibration.sourceImageWidth);
  const sourceHeight = Math.max(1, calibration.sourceImageHeight);
  const width = Math.min(92, (34 * sourceWidth) / eyeSpan);
  const height = width * sourceHeight / sourceWidth;
  const midpointX = (calibration.leftLensCenter.x + calibration.rightLensCenter.x) / 2
    / sourceWidth;
  const bridgeY = calibration.bridgeCenter.y / sourceHeight;
  return (
    <div className="relative h-52 overflow-hidden rounded-xl border border-[#E4DED5] bg-gradient-to-b from-[#F8F3EC] to-[#E7D7C6]">
      <svg aria-hidden="true" className="absolute inset-0 h-full w-full" viewBox="0 0 320 208">
        <path d="M66 206c4-48 21-70 54-82l-5-42c-2-29 17-52 45-52s48 23 45 52l-6 42c32 12 50 34 55 82" fill="#D6BCA4" />
        <path d="M115 96c14-8 29-8 42 0m7 0c14-8 29-8 42 0" fill="none" stroke="#674B37" strokeLinecap="round" strokeWidth="4" />
        <path d="M158 101l-5 30 9 2" fill="none" stroke="#A98263" strokeLinecap="round" strokeWidth="3" />
        <path d="M143 153c10 6 22 6 32 0" fill="none" stroke="#9A6E5B" strokeLinecap="round" strokeWidth="3" />
      </svg>
      <img
        alt="Live PNG calibration preview over a sample face"
        className="absolute max-w-none object-contain"
        src={url}
        style={{
          left: `${50 - midpointX * width}%`,
          top: `${51 - bridgeY * height}%`,
          width: `${width}%`,
        }}
      />
      <span className="absolute bottom-2 left-2 rounded-full bg-white/80 px-2 py-1 text-[9px] text-[#61584D]">
        Anchor preview updates as calibration changes
      </span>
    </div>
  );
}

function GlbPreview({
  url,
  calibration,
}: {
  url: string;
  calibration: GlbVirtualTryOnCalibration;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const calibrationRef = useRef(calibration);
  const [previewError, setPreviewError] = useState('');
  calibrationRef.current = calibration;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    setPreviewError('');
    let active = true;
    let frameId = 0;
    let content: THREE.Object3D | null = null;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#F4EFE7');
    const camera = new THREE.PerspectiveCamera(36, 1, 0.01, 100);
    camera.position.set(0, 0.08, 2.8);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x74614d, 2));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
    keyLight.position.set(-2, 3, 4);
    scene.add(keyLight);
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    } catch (renderError) {
      console.error('Could not initialize the GLB calibration preview:', renderError);
      setPreviewError('WebGL is unavailable. GLB preview cannot be rendered in this browser.');
      return undefined;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    host.appendChild(renderer.domElement);
    const group = new THREE.Group();
    scene.add(group);
    const resize = () => {
      if (!host) return;
      const width = Math.max(host.clientWidth, 1);
      const height = Math.max(host.clientHeight, 1);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    resize();
    void loadCachedVirtualTryOnGlb(url).then((gltf) => {
      if (!active) return;
      content = gltf.scene.clone(true);
      const bounds = new THREE.Box3().setFromObject(content);
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      const maxDimension = Math.max(size.x, size.y, size.z, 0.001);
      content.position.sub(center);
      content.scale.setScalar(1.15 / maxDimension);
      group.add(content);
    }).catch((error: unknown) => {
      if (active) {
        console.error('Could not render GLB calibration preview:', error);
        setPreviewError('GLB preview failed to load. Verify the file and upload it again.');
      }
    });
    const animate = () => {
      if (!active) return;
      const values = calibrationRef.current;
      const eyeSpan = Math.hypot(
        values.rightEyeAnchor.x - values.leftEyeAnchor.x,
        values.rightEyeAnchor.y - values.leftEyeAnchor.y,
        values.rightEyeAnchor.z - values.leftEyeAnchor.z,
      );
      const scale = values.modelScale * values.modelUnitScale * (0.07 / Math.max(eyeSpan, 0.001));
      group.scale.setScalar(scale);
      group.position.set(
        values.modelOffsetX - values.bridgeAnchor.x * scale,
        values.modelOffsetY - values.bridgeAnchor.y * scale,
        values.modelOffsetZ - values.bridgeAnchor.z * scale,
      );
      group.rotation.set(
        values.rotationOffset.x,
        values.rotationOffset.y,
        values.rotationOffset.z,
      );
      renderer.render(scene, camera);
      frameId = window.requestAnimationFrame(animate);
    };
    frameId = window.requestAnimationFrame(animate);
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    return () => {
      active = false;
      window.cancelAnimationFrame(frameId);
      observer.disconnect();
      group.removeFromParent();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [url]);

  return (
    <div className="relative h-52 overflow-hidden rounded-xl border border-[#E4DED5]">
      <div className="h-full w-full" ref={hostRef} />
      {previewError ? <p className="absolute inset-x-2 top-2 rounded-lg bg-rose-50/95 px-2 py-1 text-[10px] text-rose-800" role="alert">{previewError}</p> : null}
      <span className="absolute bottom-2 left-2 rounded-full bg-white/85 px-2 py-1 text-[9px] text-[#61584D]">
        Live GLB transform preview
      </span>
    </div>
  );
}

function parseManagedAsset(id: string, value: Record<string, unknown>): ManagedAsset | null {
  const [asset] = mapVirtualTryOnAssets([{ ...value, id }]);
  if (!asset) return null;
  return {
    ...asset,
    id,
    productId: text(value.productId),
    productName: text(value.productName),
    productCode: text(value.productCode),
    storagePath: text(value.storagePath),
    previewStoragePath: text(value.previewStoragePath),
    previewUrl: text(value.previewUrl),
    failureReason: text(value.failureReason) || undefined,
    approvedBy: text(value.approvedBy) || undefined,
    rejectedBy: text(value.rejectedBy) || undefined,
    rejectionReason: text(value.rejectionReason) || undefined,
  };
}

function timestampValue(value: unknown): number {
  if (value && typeof value === 'object' && 'toMillis' in value && typeof value.toMillis === 'function') {
    return value.toMillis();
  }
  if (typeof value === 'string') return Date.parse(value) || 0;
  return 0;
}

export function VirtualTryOnManagement({
  products,
  adminName,
  embedded = false,
  productsLoading = false,
  productsError = '',
}: {
  products: TryOnProduct[];
  adminName: string;
  embedded?: boolean;
  productsLoading?: boolean;
  productsError?: string;
}) {
  const [assets, setAssets] = useState<ManagedAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busyId, setBusyId] = useState('');
  const [uploadStates, setUploadStates] = useState<Record<string, AssetLoadState>>({});
  const [calibrationDrafts, setCalibrationDrafts] = useState<Record<string, Calibration>>({});
  const [rejectionDrafts, setRejectionDrafts] = useState<Record<string, string>>({});
  const [selectedProductKey, setSelectedProductKey] = useState('');

  useEffect(() => onSnapshot(
    collection(db, ASSET_COLLECTION),
    (snapshot) => {
      setAssets(snapshot.docs
        .map((item) => parseManagedAsset(item.id, item.data() as Record<string, unknown>))
        .filter((item): item is ManagedAsset => item !== null)
        .sort((left, right) => timestampValue(right.createdAt) - timestampValue(left.createdAt)));
      setError('');
      setLoading(false);
    },
    (snapshotError: unknown) => {
      console.error('Could not load Virtual Try-On assets:', snapshotError);
      setError('Virtual Try-On assets could not be loaded. Check your admin access and retry.');
      setLoading(false);
    },
  ), []);

  const assetsByProduct = useMemo(() => {
    const grouped = new Map<string, ManagedAsset[]>();
    for (const asset of assets) {
      grouped.set(asset.productId, [...(grouped.get(asset.productId) ?? []), asset]);
    }
    return grouped;
  }, [assets]);
  const visibleProducts = embedded
    ? products
    : products.filter((product) => `${product._collection}:${product.id}` === selectedProductKey);

  function calibrationFor(asset: PngManagedAsset): PngVirtualTryOnCalibration;
  function calibrationFor(asset: GlbManagedAsset): GlbVirtualTryOnCalibration;
  function calibrationFor(asset: ManagedAsset): Calibration;
  function calibrationFor(asset: ManagedAsset): Calibration {
    const draft = calibrationDrafts[asset.id];
    if (asset.kind === 'PNG') {
      if (draft && 'sourceImageWidth' in draft) return draft;
      return asset.calibration ?? createDefaultPngCalibration();
    }
    if (draft && 'modelScale' in draft) return draft;
    return asset.calibration ?? createDefaultGlbCalibration();
  }

  const updateCalibration = (
    assetId: string,
    update: (current: Calibration) => Calibration,
    kind: VirtualTryOnAssetKind,
    savedCalibration?: Calibration,
  ) => {
    setCalibrationDrafts((current) => ({
      ...current,
      [assetId]: update(current[assetId] ?? savedCalibration ?? createDefaultCalibration(kind)),
    }));
  };

  const writeUploadState = (product: TryOnProduct, kind: VirtualTryOnAssetKind, state: AssetLoadState) => {
    setUploadStates((current) => ({ ...current, [`${product.id}:${kind}`]: state }));
  };

  const saveUploadedAsset = async (
    product: TryOnProduct,
    kind: VirtualTryOnAssetKind,
    url: string,
    storagePath: string,
    existingAsset?: ManagedAsset,
  ) => {
    const productName = text(product.name ?? product.title) || 'Unnamed frame';
    const productCode = text(product.frameCode) || product.id;
    const folder = `virtual-tryon/${product.id}/${kind.toLowerCase()}`;
    try {
      let calibration = createDefaultCalibration(kind);
      if (kind === 'PNG') {
        const { width, height } = await loadImageDimensions(url);
        const pngCalibration = createDefaultPngCalibration();
        const scaleX = width / pngCalibration.sourceImageWidth;
        const scaleY = height / pngCalibration.sourceImageHeight;
        calibration = {
          ...pngCalibration,
          sourceImageWidth: width,
          sourceImageHeight: height,
          leftLensCenter: { x: pngCalibration.leftLensCenter.x * scaleX, y: pngCalibration.leftLensCenter.y * scaleY },
          rightLensCenter: { x: pngCalibration.rightLensCenter.x * scaleX, y: pngCalibration.rightLensCenter.y * scaleY },
          bridgeCenter: { x: pngCalibration.bridgeCenter.x * scaleX, y: pngCalibration.bridgeCenter.y * scaleY },
          leftTempleReference: { x: pngCalibration.leftTempleReference.x * scaleX, y: pngCalibration.leftTempleReference.y * scaleY },
          rightTempleReference: { x: pngCalibration.rightTempleReference.x * scaleX, y: pngCalibration.rightTempleReference.y * scaleY },
        };
      }
      const assetData = {
        productId: product.id,
        productName,
        productCode,
        kind,
        url,
        storagePath: storagePath || folder,
        previewUrl: kind === 'PNG' ? url : '',
        previewStoragePath: kind === 'PNG' ? storagePath : '',
        calibration,
        status: 'NEEDS_REVIEW',
        createdBy: adminName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const assetId = existingAsset?.id;
      if (assetId) {
        await updateDoc(doc(db, ASSET_COLLECTION, assetId), {
          ...assetData,
          approvedBy: deleteField(),
          approvedAt: deleteField(),
          rejectedBy: deleteField(),
          rejectedAt: deleteField(),
          rejectionReason: deleteField(),
        });
      } else {
        const assetRef = await addDoc(collection(db, ASSET_COLLECTION), assetData);
        setCalibrationDrafts((current) => ({ ...current, [assetRef.id]: calibration }));
      }
      setUploadStates((current) => {
        const next = { ...current };
        delete next[`${product.id}:${kind}`];
        return next;
      });
      if (assetId) setCalibrationDrafts((current) => ({ ...current, [assetId]: calibration }));
      setFeedback(`${kind} asset uploaded. Calibration and approval are required before it appears in customer try-on.`);
    } catch (saveError) {
      console.error('Could not save Virtual Try-On asset metadata:', saveError);
      setUploadStates((current) => ({ ...current, [`${product.id}:${kind}`]: 'FAILED' }));
      setError('The upload completed, but its asset record could not be saved. Retry after checking Firebase permissions.');
    }
  };

  const recordFailedUpload = async (product: TryOnProduct, kind: VirtualTryOnAssetKind, message: string) => {
    writeUploadState(product, kind, 'FAILED');
    const reason = message || 'Upload did not complete.';
    setError(`${kind} upload failed: ${reason}`);
    try {
      await addDoc(collection(db, ASSET_COLLECTION), {
        productId: product.id,
        productName: text(product.name ?? product.title) || 'Unnamed frame',
        productCode: text(product.frameCode) || product.id,
        kind,
        url: '',
        storagePath: `virtual-tryon/${product.id}/${kind.toLowerCase()}`,
        status: 'FAILED',
        failureReason: reason,
        createdBy: adminName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (saveError) {
      console.error('Could not record the failed Virtual Try-On upload:', saveError);
    }
  };

  const savePreviewImage = async (asset: ManagedAsset, url: string, storagePath: string) => {
    setBusyId(asset.id);
    setError('');
    try {
      await updateDoc(doc(db, ASSET_COLLECTION, asset.id), {
        previewUrl: url,
        previewStoragePath: storagePath,
        updatedAt: serverTimestamp(),
      });
      setFeedback('GLB preview image saved.');
    } catch (saveError) {
      console.error('Could not save GLB preview image metadata:', saveError);
      setError('The preview image could not be saved. Retry after checking permissions.');
    } finally {
      setBusyId('');
    }
  };

  const saveCalibration = async (asset: ManagedAsset) => {
    let calibration: Calibration;
    let invalidCalibration: boolean;
    if (asset.kind === 'PNG') {
      const png = calibrationFor(asset);
      const points = [
        png.leftLensCenter,
        png.rightLensCenter,
        png.bridgeCenter,
        png.leftTempleReference,
        png.rightTempleReference,
      ];
      invalidCalibration = png.sourceImageWidth <= 0
        || png.sourceImageHeight <= 0
        || points.some((point) => !Number.isFinite(point.x)
          || !Number.isFinite(point.y)
          || point.x < 0
          || point.y < 0
          || point.x > png.sourceImageWidth
          || point.y > png.sourceImageHeight)
        || (png.leftLensCenter.x === png.rightLensCenter.x
          && png.leftLensCenter.y === png.rightLensCenter.y);
      calibration = png;
    } else {
      const glb = calibrationFor(asset);
      const vectors = [glb.rotationOffset, glb.leftEyeAnchor, glb.rightEyeAnchor, glb.bridgeAnchor];
      invalidCalibration = glb.modelScale <= 0
        || glb.modelUnitScale <= 0
        || vectors.some((vector) => ![vector.x, vector.y, vector.z].every(Number.isFinite))
        || ![
          glb.modelOffsetX,
          glb.modelOffsetY,
          glb.modelOffsetZ,
          glb.modelScale,
          glb.modelUnitScale,
        ].every(Number.isFinite)
        || Math.hypot(
          glb.rightEyeAnchor.x - glb.leftEyeAnchor.x,
          glb.rightEyeAnchor.y - glb.leftEyeAnchor.y,
          glb.rightEyeAnchor.z - glb.leftEyeAnchor.z,
        ) === 0;
      calibration = glb;
    }
    if (invalidCalibration) {
      setError('Calibration dimensions and scale must be greater than zero.');
      return;
    }
    setBusyId(asset.id);
    setError('');
    try {
      await updateDoc(doc(db, ASSET_COLLECTION, asset.id), {
        calibration,
        status: 'NEEDS_REVIEW',
        approvedBy: deleteField(),
        approvedAt: deleteField(),
        rejectedBy: deleteField(),
        rejectedAt: deleteField(),
        rejectionReason: deleteField(),
        updatedAt: serverTimestamp(),
      });
      setFeedback('Calibration saved. The asset returned to review so the updated fit is not shown before approval.');
    } catch (saveError) {
      console.error('Could not save Virtual Try-On calibration:', saveError);
      setError('Calibration could not be saved. Check your connection and permissions, then retry.');
    } finally {
      setBusyId('');
    }
  };

  const approveAsset = async (asset: ManagedAsset) => {
    if (!asset.url) {
      setError('This asset has no valid uploaded URL and cannot be approved.');
      return;
    }
    setBusyId(asset.id);
    setError('');
    try {
      await updateDoc(doc(db, ASSET_COLLECTION, asset.id), {
        status: 'APPROVED',
        approvedBy: adminName,
        approvedAt: serverTimestamp(),
        rejectedBy: deleteField(),
        rejectedAt: deleteField(),
        rejectionReason: deleteField(),
        updatedAt: serverTimestamp(),
      });
      setFeedback(`${asset.kind} asset approved for customer try-on.`);
    } catch (approvalError) {
      console.error('Could not approve Virtual Try-On asset:', approvalError);
      setError('The asset could not be approved. Check your permissions and retry.');
    } finally {
      setBusyId('');
    }
  };

  const setAssetStatus = async (
    asset: ManagedAsset,
    status: 'NEEDS_REVIEW' | 'DISABLED' | 'REJECTED',
  ) => {
    const reason = rejectionDrafts[asset.id]?.trim() ?? '';
    if (status === 'REJECTED' && !reason) {
      setError('Add a rejection reason before rejecting this asset.');
      return;
    }
    setBusyId(asset.id);
    setError('');
    try {
      await updateDoc(doc(db, ASSET_COLLECTION, asset.id), {
        status,
        ...(status === 'REJECTED'
          ? {
              rejectedBy: adminName,
              rejectedAt: serverTimestamp(),
              rejectionReason: reason,
              approvedBy: deleteField(),
              approvedAt: deleteField(),
            }
          : {
              approvedBy: deleteField(),
              approvedAt: deleteField(),
              rejectedBy: deleteField(),
              rejectedAt: deleteField(),
              rejectionReason: deleteField(),
            }),
        updatedAt: serverTimestamp(),
      });
      setFeedback(status === 'DISABLED' ? 'Asset disabled for customer try-on.' : status === 'REJECTED' ? 'Asset rejected.' : 'Asset returned to review.');
    } catch (statusError) {
      console.error(`Could not change Virtual Try-On asset status to ${status}:`, statusError);
      setError('The asset status could not be changed. Check your permissions and retry.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <section className="space-y-5">
      {!embedded ? (
        <div className="rounded-2xl border border-[#E8E0D4] bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-serif text-xl font-semibold text-[#302D27]">Virtual Try-On Management</h2>
              <p className="mt-1 max-w-3xl text-xs leading-5 text-[#777065]">
                Upload transparent PNG overlays or GLB models, calibrate their anchors, then approve them. Pending, rejected, failed, and disabled assets are not available to customers.
              </p>
            </div>
            <span className="rounded-full bg-[#F3EEE6] px-3 py-1.5 text-[10px] font-semibold text-[#685A47]">
              {products.length} catalog frames
            </span>
          </div>
        </div>
      ) : null}

      {productsError ? <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800" role="alert">{productsError}</p> : null}
      {error ? <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800" role="alert">{error}</p> : null}
      {feedback ? <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800" role="status">{feedback}</p> : null}
      {!embedded && !productsLoading && !productsError && products.length > 0 ? (
        <label className="block max-w-xl text-xs font-medium text-[#504D46]">
          Select a catalog frame
          <select
            className="mt-1.5 h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm outline-none focus:border-[#A98550]"
            onChange={(event) => setSelectedProductKey(event.target.value)}
            value={selectedProductKey}
          >
            <option value="">Choose a frame…</option>
            {products.map((product) => (
              <option key={`${product._collection}:${product.id}`} value={product.id}>
                {text(product.name ?? product.title) || 'Unnamed frame'} · {text(product.frameCode) || product.id}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {productsLoading ? <p className="py-4 text-center text-sm text-[#777065]">Loading catalog frames…</p> : null}
      {loading ? <p className="py-8 text-center text-sm text-[#777065]">Loading Virtual Try-On assets…</p> : null}

      {!productsLoading && !productsError && products.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D8CEBF] bg-white px-5 py-10 text-center text-sm text-[#777065]">
          No catalog products are available for asset management.
        </div>
      ) : null}
      {!embedded && !productsLoading && !productsError && products.length > 0 && !selectedProductKey ? (
        <p className="rounded-xl border border-dashed border-[#D8CEBF] bg-white px-4 py-5 text-center text-xs text-[#777065]">
          Choose a frame above to upload, preview, and approve its Virtual Try-On asset.
        </p>
      ) : null}

      <div className="space-y-4">
        {visibleProducts.map((product) => {
          const productAssets = assetsByProduct.get(product.id) ?? [];
          const enabled = product.isVirtualTryOnEnabled !== false
            && !(product.virtualTryOn && typeof product.virtualTryOn === 'object'
              && (product.virtualTryOn as Record<string, unknown>).enabled === false);
          const hasApproved = productAssets.some((asset) => asset.status === 'APPROVED');
          const activeMode = !enabled
            ? 'UNAVAILABLE'
            : productAssets.some((asset) => asset.status === 'APPROVED' && asset.kind === 'GLB')
              ? 'GLB'
              : productAssets.some((asset) => asset.status === 'APPROVED' && asset.kind === 'PNG')
                ? 'PNG'
                : 'UNAVAILABLE';
          const pendingUpload = (['PNG', 'GLB'] as const).find(
            (kind) => uploadStates[`${product.id}:${kind}`] === 'PROCESSING',
          );
          const overallStatus: VirtualTryOnApprovalStatus | 'NOT_CONFIGURED' = !enabled
            ? 'DISABLED'
            : hasApproved
              ? 'APPROVED'
              : pendingUpload
                ? 'PROCESSING'
                : productAssets.length === 0
                  ? 'NOT_CONFIGURED'
                  : productAssets.some((asset) => asset.status === 'NEEDS_REVIEW')
                    ? 'NEEDS_REVIEW'
                    : productAssets.some((asset) => asset.status === 'PROCESSING')
                      ? 'PROCESSING'
                      : productAssets.some((asset) => asset.status === 'FAILED')
                        ? 'FAILED'
                        : productAssets.some((asset) => asset.status === 'REJECTED')
                          ? 'REJECTED'
                          : 'DISABLED';
          const folderRoot = `virtual-tryon/${product.id}`;
          return (
            <article className="overflow-hidden rounded-2xl border border-[#E8E0D4] bg-white shadow-sm" key={`${product._collection}:${product.id}`}>
              <div className="flex flex-wrap items-center gap-3 border-b border-[#EEE8DE] bg-[#FCFAF7] p-4">
                {productImage(product) ? (
                  <img alt="" className="h-14 w-16 rounded-lg border border-[#E8E0D4] bg-white object-contain" src={productImage(product)} />
                ) : (
                  <div className="flex h-14 w-16 items-center justify-center rounded-lg border border-[#E8E0D4] bg-white text-[9px] text-[#8D867B]">No image</div>
                )}
                <div className="min-w-[140px] flex-1">
                  <h3 className="text-sm font-semibold text-[#302D27]">{text(product.name ?? product.title) || 'Unnamed frame'}</h3>
                  <p className="mt-1 text-[10px] text-[#81796D]">{text(product.frameCode) || product.id}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-2.5 py-1 text-[9px] font-bold ${statusClass(overallStatus)}`}>
                    {STATUS_LABELS[overallStatus]}
                  </span>
                  <span className="rounded-full border border-[#E7E0D6] bg-white px-2.5 py-1 text-[9px] font-semibold text-[#675E52]">
                    Active mode: {activeMode}
                  </span>
                  <span className={`rounded-full px-2.5 py-1 text-[9px] font-semibold ${hasApproved && enabled ? 'bg-emerald-50 text-emerald-800' : 'bg-stone-100 text-stone-600'}`}>
                    {hasApproved && enabled ? 'AR AVAILABLE' : 'AR UNAVAILABLE'}
                  </span>
                </div>
              </div>

              <div className="grid gap-4 p-4 xl:grid-cols-2">
                {(['PNG', 'GLB'] as const).map((kind) => {
                  const asset = productAssets.find((item) => item.kind === kind);
                  const key = `${product.id}:${kind}`;
                  const uploadState = uploadStates[key];
                  return (
                    <section className="min-w-0 rounded-xl border border-[#EEE8DE] p-3" key={kind}>
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <h4 className="text-xs font-semibold text-[#443E34]">{kind} asset</h4>
                        {asset ? (
                          <span className={`rounded-full px-2 py-1 text-[9px] font-bold ${statusClass(asset.status)}`}>{STATUS_LABELS[asset.status]}</span>
                        ) : uploadState ? (
                          <span className={`rounded-full px-2 py-1 text-[9px] font-bold ${statusClass(uploadState)}`}>{STATUS_LABELS[uploadState]}</span>
                        ) : (
                          <span className={`rounded-full px-2 py-1 text-[9px] font-bold ${statusClass('NOT_CONFIGURED')}`}>NOT CONFIGURED</span>
                        )}
                      </div>

                      {asset?.url ? (
                        <div className="mb-3">
                          {asset.kind === 'PNG' ? (
                            <PngPreview url={asset.url} calibration={calibrationFor(asset)} />
                          ) : (
                            <GlbPreview url={asset.url} calibration={calibrationFor(asset)} />
                          )}
                        </div>
                      ) : null}

                      <MediaUploadField
                        allowRemove={false}
                        folder={`${folderRoot}/${kind.toLowerCase()}`}
                        kind={kind === 'PNG' ? 'image' : 'model'}
                        label={`Upload ${kind} asset`}
                        showEmptyPreview={false}
                        allowedImageTypes={kind === 'PNG' ? ['image/png'] : undefined}
                        onChange={(url, path) => void saveUploadedAsset(product, kind, url, path, asset)}
                        onUploadStatus={(status, message) => {
                          if (status === 'processing') writeUploadState(product, kind, 'PROCESSING');
                          if (status === 'failed') void recordFailedUpload(product, kind, message ?? '');
                        }}
                        storagePath={asset?.storagePath ?? ''}
                        url={asset?.url ?? ''}
                      />

                      {asset ? (
                        <>
                          {asset.kind === 'GLB' ? (
                            <div className="mt-3 space-y-2">
                              <MediaUploadField
                                folder={`${folderRoot}/previews`}
                                kind="image"
                                label="Optional GLB preview image"
                                onChange={(url, path) => void savePreviewImage(asset, url, path)}
                                showEmptyPreview={false}
                                allowedImageTypes={['image/png']}
                                storagePath={asset.previewStoragePath}
                                url={asset.previewUrl}
                              />
                            </div>
                          ) : null}
                          <details className="mt-3 rounded-xl border border-[#EEE8DE] px-3 py-2">
                            <summary className="cursor-pointer text-[10px] font-semibold text-[#62594D]">
                              Calibration settings
                            </summary>
                            <div className="pt-2">
                          {asset.kind === 'PNG' ? (
                            <div className="mt-4 space-y-3">
                              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                                <CalibrationNumber label="Source width" min={1} value={calibrationFor(asset).sourceImageWidth} onChange={(value) => updateCalibration(asset.id, (current) => 'sourceImageWidth' in current ? ({ ...current, sourceImageWidth: value }) : current, asset.kind, calibrationFor(asset))} />
                                <CalibrationNumber label="Source height" min={1} value={calibrationFor(asset).sourceImageHeight} onChange={(value) => updateCalibration(asset.id, (current) => 'sourceImageHeight' in current ? ({ ...current, sourceImageHeight: value }) : current, asset.kind, calibrationFor(asset))} />
                                {([
                                  ['leftLensCenter', 'Left lens center'],
                                  ['rightLensCenter', 'Right lens center'],
                                  ['bridgeCenter', 'Bridge center'],
                                  ['leftTempleReference', 'Left temple'],
                                  ['rightTempleReference', 'Right temple'],
                                ] as const).map(([field, label]) => {
                                  const point = calibrationFor(asset)[field];
                                  return (
                                    <div className="rounded-lg bg-[#FAF8F4] p-2" key={field}>
                                      <p className="mb-1 text-[9px] font-semibold text-[#6D6458]">{label}</p>
                                      <div className="grid grid-cols-2 gap-1">
                                        <CalibrationNumber label="X" value={point.x} onChange={(value) => updateCalibration(asset.id, (current) => {
                                          if (!('sourceImageWidth' in current)) return current;
                                          return { ...current, [field]: { ...current[field], x: value } };
                                        }, asset.kind, calibrationFor(asset))} />
                                        <CalibrationNumber label="Y" value={point.y} onChange={(value) => updateCalibration(asset.id, (current) => {
                                          if (!('sourceImageWidth' in current)) return current;
                                          return { ...current, [field]: { ...current[field], y: value } };
                                        }, asset.kind, calibrationFor(asset))} />
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          ) : (
                            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                              {([
                                ['modelScale', 'Model scale'],
                                ['modelUnitScale', 'Unit scale'],
                                ['modelOffsetX', 'Offset X'],
                                ['modelOffsetY', 'Offset Y'],
                                ['modelOffsetZ', 'Offset Z'],
                              ] as const).map(([field, label]) => (
                                <CalibrationNumber
                                  key={field}
                                  label={label}
                                  min={field === 'modelScale' || field === 'modelUnitScale' ? 0.0001 : undefined}
                                  value={calibrationFor(asset)[field]}
                                  onChange={(value) => updateCalibration(asset.id, (current) => 'modelScale' in current ? ({ ...current, [field]: value }) : current, asset.kind, calibrationFor(asset))}
                                />
                              ))}
                              {([
                                ['rotationOffset', 'Rotation'],
                                ['leftEyeAnchor', 'Left eye anchor'],
                                ['rightEyeAnchor', 'Right eye anchor'],
                                ['bridgeAnchor', 'Bridge anchor'],
                              ] as const).map(([field, label]) => {
                                const vector = calibrationFor(asset)[field];
                                return (
                                  <div className="rounded-lg bg-[#FAF8F4] p-2" key={field}>
                                    <p className="mb-1 text-[9px] font-semibold text-[#6D6458]">{label}</p>
                                    <div className="grid grid-cols-3 gap-1">
                                      {(['x', 'y', 'z'] as const).map((axis) => (
                                        <CalibrationNumber
                                          key={axis}
                                          label={axis.toUpperCase()}
                                          value={vector[axis]}
                                          onChange={(value) => updateCalibration(asset.id, (current) => {
                                            if (!('modelScale' in current)) return current;
                                            const glb = current;
                                            return {
                                              ...glb,
                                              [field]: { ...glb[field], [axis]: value },
                                            };
                                          }, asset.kind, calibrationFor(asset))}
                                        />
                                      ))}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          <div className="mt-3 flex flex-wrap gap-2">
                            <button className="inline-flex items-center gap-1.5 rounded-lg bg-[#352F27] px-3 py-2 text-[10px] font-semibold text-white disabled:opacity-50" disabled={busyId === asset.id} onClick={() => void saveCalibration(asset)} type="button">
                              <Save className="h-3.5 w-3.5" /> Save calibration
                            </button>
                            <button className="inline-flex items-center gap-1.5 rounded-lg border border-[#DED5C8] px-3 py-2 text-[10px] font-semibold text-[#62594D]" onClick={() => setCalibrationDrafts((current) => ({ ...current, [asset.id]: createDefaultCalibration(kind) }))} type="button">
                              <RotateCcw className="h-3.5 w-3.5" /> Reset
                            </button>
                          </div>
                            </div>
                          </details>

                          <div className="mt-3 flex flex-wrap gap-2">
                            {asset.status !== 'APPROVED' ? (
                              <button className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-[10px] font-semibold text-white disabled:opacity-50" disabled={busyId === asset.id || !asset.url} onClick={() => void approveAsset(asset)} type="button">
                                <Check className="h-3.5 w-3.5" /> Approve
                              </button>
                            ) : null}
                            {asset.status === 'APPROVED' ? (
                              <button className="rounded-lg border border-amber-300 px-3 py-2 text-[10px] font-semibold text-amber-900 disabled:opacity-50" disabled={busyId === asset.id} onClick={() => void setAssetStatus(asset, 'DISABLED')} type="button">
                                Disable
                              </button>
                            ) : (
                              <button className="rounded-lg border border-[#DED5C8] px-3 py-2 text-[10px] font-semibold text-[#62594D] disabled:opacity-50" disabled={busyId === asset.id} onClick={() => void setAssetStatus(asset, 'NEEDS_REVIEW')} type="button">
                                Return to review
                              </button>
                            )}
                          </div>

                          <div className="mt-3 flex flex-wrap items-end gap-2">
                            <label className="min-w-[180px] flex-1 text-[10px] font-medium text-[#716A5E]">
                              Rejection reason
                              <input className="mt-1 h-9 w-full rounded-lg border border-[#E3DACE] bg-white px-2 text-xs outline-none focus:border-[#A98550]" onChange={(event) => setRejectionDrafts((current) => ({ ...current, [asset.id]: event.target.value }))} value={rejectionDrafts[asset.id] ?? asset.rejectionReason ?? ''} />
                            </label>
                            <button className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-2 text-[10px] font-semibold text-rose-800 disabled:opacity-50" disabled={busyId === asset.id} onClick={() => void setAssetStatus(asset, 'REJECTED')} type="button">
                              <X className="h-3.5 w-3.5" /> Reject
                            </button>
                          </div>
                          {asset.approvedBy ? <p className="mt-2 text-[9px] text-emerald-800">Approved by {asset.approvedBy}</p> : null}
                          {asset.rejectedBy ? <p className="mt-1 text-[9px] text-rose-800">Rejected by {asset.rejectedBy}{asset.rejectionReason ? `: ${asset.rejectionReason}` : ''}</p> : null}
                        </>
                      ) : null}
                    </section>
                  );
                })}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
