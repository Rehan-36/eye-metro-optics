export type VirtualTryOnAssetKind = 'PNG' | 'GLB';
export type VirtualTryOnApprovalStatus =
  | 'PROCESSING'
  | 'NEEDS_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'FAILED'
  | 'DISABLED';
export type VirtualTryOnMode = 'GLB' | 'PNG' | 'UNAVAILABLE';

export interface VirtualTryOnPoint2D {
  x: number;
  y: number;
}

export interface VirtualTryOnVector3 {
  x: number;
  y: number;
  z: number;
}

export interface PngVirtualTryOnCalibration {
  leftLensCenter: VirtualTryOnPoint2D;
  rightLensCenter: VirtualTryOnPoint2D;
  bridgeCenter: VirtualTryOnPoint2D;
  leftTempleReference: VirtualTryOnPoint2D;
  rightTempleReference: VirtualTryOnPoint2D;
  sourceImageWidth: number;
  sourceImageHeight: number;
}

export interface GlbVirtualTryOnCalibration {
  modelScale: number;
  modelOffsetX: number;
  modelOffsetY: number;
  modelOffsetZ: number;
  rotationOffset: VirtualTryOnVector3;
  leftEyeAnchor: VirtualTryOnVector3;
  rightEyeAnchor: VirtualTryOnVector3;
  bridgeAnchor: VirtualTryOnVector3;
  modelUnitScale: number;
}

interface VirtualTryOnAssetBase {
  id?: string;
  url: string;
  status: VirtualTryOnApprovalStatus;
  previewUrl?: string;
  previewStoragePath?: string;
  storagePath?: string;
  failureReason?: string;
  approvedBy?: string;
  approvedAt?: unknown;
  rejectedBy?: string;
  rejectedAt?: unknown;
  rejectionReason?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PngVirtualTryOnAsset extends VirtualTryOnAssetBase {
  kind: 'PNG';
  calibration?: PngVirtualTryOnCalibration;
}

export interface GlbVirtualTryOnAsset extends VirtualTryOnAssetBase {
  kind: 'GLB';
  calibration?: GlbVirtualTryOnCalibration;
}

export type VirtualTryOnAsset = PngVirtualTryOnAsset | GlbVirtualTryOnAsset;

export interface VirtualTryOnConfiguration {
  enabled?: boolean;
  assets?: VirtualTryOnAsset[];
}

export type SelectedVirtualTryOnAsset =
  | { mode: 'GLB'; asset: GlbVirtualTryOnAsset }
  | { mode: 'PNG'; asset: PngVirtualTryOnAsset }
  | { mode: 'UNAVAILABLE'; asset: null };
