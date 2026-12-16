import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type {
  GlbVirtualTryOnCalibration,
  GlbVirtualTryOnAsset,
  PngVirtualTryOnCalibration,
  PngVirtualTryOnAsset,
  SelectedVirtualTryOnAsset,
  VirtualTryOnAsset,
  VirtualTryOnApprovalStatus,
  VirtualTryOnConfiguration,
  VirtualTryOnPoint2D,
  VirtualTryOnVector3,
} from '@/types/virtualTryOn';

type UnknownRecord = Record<string, unknown>;

const gltfLoader = new GLTFLoader();
const gltfCache = new Map<string, Promise<GLTF>>();

function disposeGltf(gltf: GLTF, disposedTextures = new Set<THREE.Texture>()) {
  const disposedMaterials = new Set<THREE.Material>();
  const disposedGeometries = new Set<THREE.BufferGeometry>();
  for (const scene of gltf.scenes) {
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      if (!disposedGeometries.has(object.geometry)) {
        disposedGeometries.add(object.geometry);
        object.geometry.dispose();
      }
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (disposedMaterials.has(material)) continue;
        disposedMaterials.add(material);
        for (const value of Object.values(material)) {
          if (value instanceof THREE.Texture && !disposedTextures.has(value)) {
            disposedTextures.add(value);
            value.dispose();
          }
        }
        material.dispose();
      }
    });
  }
}

function record(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as UnknownRecord
    : null;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function positiveNumber(value: unknown): number | null {
  const number = finiteNumber(value);
  return number !== null && number > 0 ? number : null;
}

function readPoint2D(value: unknown): VirtualTryOnPoint2D | null {
  const item = record(value);
  const x = finiteNumber(item?.x);
  const y = finiteNumber(item?.y);
  return x === null || y === null ? null : { x, y };
}

function readVector3(value: unknown): VirtualTryOnVector3 | null {
  const item = record(value);
  const x = finiteNumber(item?.x);
  const y = finiteNumber(item?.y);
  const z = finiteNumber(item?.z);
  return x === null || y === null || z === null ? null : { x, y, z };
}

function mapPngCalibration(value: unknown): PngVirtualTryOnCalibration | undefined {
  const item = record(value);
  if (!item) return undefined;
  const leftLensCenter = readPoint2D(item.leftLensCenter);
  const rightLensCenter = readPoint2D(item.rightLensCenter);
  const bridgeCenter = readPoint2D(item.bridgeCenter);
  const leftTempleReference = readPoint2D(item.leftTempleReference);
  const rightTempleReference = readPoint2D(item.rightTempleReference);
  const sourceImageWidth = positiveNumber(item.sourceImageWidth);
  const sourceImageHeight = positiveNumber(item.sourceImageHeight);
  if (
    !leftLensCenter
    || !rightLensCenter
    || !bridgeCenter
    || !leftTempleReference
    || !rightTempleReference
    || sourceImageWidth === null
    || sourceImageHeight === null
  ) return undefined;
  return {
    leftLensCenter,
    rightLensCenter,
    bridgeCenter,
    leftTempleReference,
    rightTempleReference,
    sourceImageWidth,
    sourceImageHeight,
  };
}

function mapGlbCalibration(value: unknown): GlbVirtualTryOnCalibration | undefined {
  const item = record(value);
  if (!item) return undefined;
  const modelScale = positiveNumber(item.modelScale);
  const modelOffsetX = finiteNumber(item.modelOffsetX);
  const modelOffsetY = finiteNumber(item.modelOffsetY);
  const modelOffsetZ = finiteNumber(item.modelOffsetZ);
  const rotationOffset = readVector3(item.rotationOffset);
  const leftEyeAnchor = readVector3(item.leftEyeAnchor);
  const rightEyeAnchor = readVector3(item.rightEyeAnchor);
  const bridgeAnchor = readVector3(item.bridgeAnchor);
  const modelUnitScale = positiveNumber(item.modelUnitScale);
  if (
    modelScale === null
    || modelOffsetX === null
    || modelOffsetY === null
    || modelOffsetZ === null
    || !rotationOffset
    || !leftEyeAnchor
    || !rightEyeAnchor
    || !bridgeAnchor
    || modelUnitScale === null
  ) return undefined;
  return {
    modelScale,
    modelOffsetX,
    modelOffsetY,
    modelOffsetZ,
    rotationOffset,
    leftEyeAnchor,
    rightEyeAnchor,
    bridgeAnchor,
    modelUnitScale,
  };
}

function assetKind(value: unknown, url: string): VirtualTryOnAsset['kind'] | null {
  const kind = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (kind === 'PNG' || kind === 'GLB') return kind;
  const path = url.split(/[?#]/, 1)[0].toLowerCase();
  if (path.endsWith('.glb')) return 'GLB';
  if (path.endsWith('.png')) return 'PNG';
  return null;
}

function approvalStatus(value: unknown): VirtualTryOnApprovalStatus | null {
  if (typeof value !== 'string') return null;
  const status = value.trim().toUpperCase();
  return [
    'PROCESSING',
    'NEEDS_REVIEW',
    'APPROVED',
    'REJECTED',
    'FAILED',
    'DISABLED',
  ].includes(status)
    ? status as VirtualTryOnApprovalStatus
    : status === 'PENDING' ? 'NEEDS_REVIEW' : null;
}

export function mapVirtualTryOnAssets(value: unknown): VirtualTryOnAsset[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate): VirtualTryOnAsset[] => {
    const item = record(candidate);
    if (!item) return [];
    const urlValue = item.url ?? item.assetUrl ?? item.imageUrl ?? item.pngUrl ?? item.glbUrl;
    if (typeof urlValue !== 'string') return [];
    const url = urlValue.trim();
    const kind = assetKind(item.kind ?? item.assetType ?? item.type, url);
    const status = approvalStatus(item.status ?? item.approvalStatus);
    if (!kind || !status) return [];
    const calibrationSource = item.calibration ?? item;
    const id = typeof item.id === 'string' ? item.id : undefined;
    const shared = {
      id,
      url,
      kind,
      status,
      ...(typeof item.previewUrl === 'string' ? { previewUrl: item.previewUrl } : {}),
      ...(typeof item.previewStoragePath === 'string' ? { previewStoragePath: item.previewStoragePath } : {}),
      ...(typeof item.storagePath === 'string' ? { storagePath: item.storagePath } : {}),
      ...(typeof item.failureReason === 'string' ? { failureReason: item.failureReason } : {}),
      ...(typeof item.approvedBy === 'string' ? { approvedBy: item.approvedBy } : {}),
      ...(item.approvedAt !== undefined ? { approvedAt: item.approvedAt } : {}),
      ...(typeof item.rejectedBy === 'string' ? { rejectedBy: item.rejectedBy } : {}),
      ...(item.rejectedAt !== undefined ? { rejectedAt: item.rejectedAt } : {}),
      ...(typeof item.rejectionReason === 'string' ? { rejectionReason: item.rejectionReason } : {}),
      ...(item.createdAt !== undefined ? { createdAt: item.createdAt } : {}),
      ...(item.updatedAt !== undefined ? { updatedAt: item.updatedAt } : {}),
    };

    if (kind === 'PNG') {
      const asset: PngVirtualTryOnAsset = {
        ...shared,
        kind: 'PNG',
        calibration: mapPngCalibration(calibrationSource),
      };
      return [asset];
    }
    const asset: GlbVirtualTryOnAsset = {
      ...shared,
      kind: 'GLB',
      calibration: mapGlbCalibration(calibrationSource),
    };
    return [asset];
  });
}

export function mapVirtualTryOnConfiguration(value: unknown): VirtualTryOnConfiguration | null {
  if (typeof value === 'boolean') return { enabled: value };
  const item = record(value);
  if (!item) return null;
  return {
    ...(typeof item.enabled === 'boolean' ? { enabled: item.enabled } : {}),
    assets: mapVirtualTryOnAssets(item.assets),
  };
}

export function selectApprovedVirtualTryOnAsset(
  assets: readonly VirtualTryOnAsset[] | null | undefined,
): SelectedVirtualTryOnAsset {
  const approved = assets?.filter((asset) => asset.status === 'APPROVED') ?? [];
  const glb = approved.find((asset) => asset.kind === 'GLB');
  if (glb) return { mode: 'GLB', asset: glb };
  const png = approved.find((asset) => asset.kind === 'PNG');
  if (png) return { mode: 'PNG', asset: png };
  return { mode: 'UNAVAILABLE', asset: null };
}

export function loadCachedVirtualTryOnGlb(url: string): Promise<GLTF> {
  const cached = gltfCache.get(url);
  if (cached) return cached;
  const load = gltfLoader.loadAsync(url).catch((error: unknown) => {
    gltfCache.delete(url);
    throw error;
  });
  gltfCache.set(url, load);
  return load;
}

export function discardCachedVirtualTryOnGlb(url: string): void {
  const load = gltfCache.get(url);
  gltfCache.delete(url);
  if (load) void load.then((gltf) => disposeGltf(gltf)).catch(() => undefined);
}

export function disposeCachedVirtualTryOnGlbs(): void {
  for (const url of gltfCache.keys()) discardCachedVirtualTryOnGlb(url);
}
