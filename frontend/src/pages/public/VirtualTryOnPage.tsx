import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Camera, CameraOff, Download, RefreshCw, ShieldCheck } from 'lucide-react';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import * as THREE from 'three';
import { PREVIEW_PRODUCTS } from '@/data/devPreviewFixtures';
import { formatFirebaseError, logFirebaseError } from '@/lib/firebase-error';
import { subscribePublishedFrameProducts } from '@/lib/frames';
import { buildVirtualTryOnParams, formatInr } from '@/lib/utils';
import { isFirebaseConfigured } from '@/lib/firebase';
import { BackLink } from '@/components/ui/BackLink';
import type { FrameSize, Product } from '@/types/eyewear';

interface Point {
  x: number;
  y: number;
}

interface FacePlacement {
  leftEye: Point;
  rightEye: Point;
  leftIris: Point;
  rightIris: Point;
  irisDistance: number;
  noseBridge: Point;
  noseTip: Point;
  faceLeft: Point;
  faceRight: Point;
  faceContour: Point[];
  poseMatrix: number[] | null;
  poseRotation: { pitch: number; yaw: number; roll: number } | null;
  eyeBlink: boolean;
}

type FaceTrackingStatus = 'idle' | 'loading' | 'searching' | 'tracking' | 'unavailable';

interface CapturedPhoto {
  dataUrl: string;
  file: File;
}

const MEDIAPIPE_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm';
const FACE_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const FACE_CONTOUR_INDICES = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377,
  152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];

class OneEuroFilter {
  private previousRaw = 0;
  private previousFiltered = 0;
  private previousDerivative = 0;
  private previousTime = 0;
  private initialized = false;

  filter(value: number, timeMs: number, minCutoff = 1.2, beta = 0.025): number {
    if (!this.initialized) {
      this.initialized = true;
      this.previousRaw = value;
      this.previousFiltered = value;
      this.previousTime = timeMs;
      return value;
    }
    const elapsed = Math.max(0.001, (timeMs - this.previousTime) / 1000);
    const derivative = (value - this.previousRaw) / elapsed;
    const derivativeAlpha = this.alpha(1, elapsed);
    const filteredDerivative = derivativeAlpha * derivative
      + (1 - derivativeAlpha) * this.previousDerivative;
    const cutoff = minCutoff + beta * Math.abs(filteredDerivative);
    const alpha = this.alpha(cutoff, elapsed);
    const filtered = alpha * value + (1 - alpha) * this.previousFiltered;
    this.previousRaw = value;
    this.previousFiltered = filtered;
    this.previousDerivative = filteredDerivative;
    this.previousTime = timeMs;
    return filtered;
  }

  private alpha(cutoff: number, elapsed: number): number {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / elapsed);
  }
}

function readDimensions(value: string | null, fallback: Product['dimensions']): Product['dimensions'] {
  if (!value) return fallback;
  try {
    const dimensions = JSON.parse(value) as Partial<Product['dimensions']>;
    if (
      typeof dimensions.lensWidthMm === 'number'
      && typeof dimensions.bridgeMm === 'number'
      && typeof dimensions.templeLengthMm === 'number'
      && typeof dimensions.frameWidthMm === 'number'
    ) return dimensions as Product['dimensions'];
  } catch {
    return fallback;
  }
  return fallback;
}

function getTryOnProduct(searchParams: URLSearchParams, products: Product[]): Product {
  const productId = searchParams.get('productId');
  const frameCode = searchParams.get('frameCode') ?? searchParams.get('frame');
  const match = products.find((item) => item.id === productId)
    ?? products.find((item) => item.frameCode === frameCode);
  if (match) return match;
  const fallback = PREVIEW_PRODUCTS.find((item) => item.id === productId)
    ?? PREVIEW_PRODUCTS.find((item) => item.frameCode === frameCode)
    ?? PREVIEW_PRODUCTS[0];
  const rawPrice = searchParams.get('price');
  const price = rawPrice === null || rawPrice === '' ? Number.NaN : Number(rawPrice);
  const image = searchParams.get('image');
  const audienceValue = searchParams.get('audience');
  const audience: Product['audience'] = audienceValue === 'MEN'
    || audienceValue === 'WOMEN'
    || audienceValue === 'KIDS'
    || audienceValue === 'UNISEX'
    ? audienceValue
    : fallback.audience;
  const stockStatusValue = searchParams.get('stockStatus');
  const stockStatus: Product['stockStatus'] = stockStatusValue === 'UNAVAILABLE'
    ? 'UNAVAILABLE'
    : 'AVAILABLE';
  const frameSizeValue = searchParams.get('frameSize')?.toUpperCase();
  const dimensions = readDimensions(searchParams.get('dimensions'), fallback.dimensions);
  const frameSize: FrameSize = frameSizeValue === 'SMALL'
    || frameSizeValue === 'MEDIUM'
    || frameSizeValue === 'LARGE'
    ? frameSizeValue
    : audience === 'KIDS' || dimensions.frameWidthMm <= 132
      ? 'SMALL'
      : dimensions.frameWidthMm >= 145 ? 'LARGE' : 'MEDIUM';

  return {
    ...fallback,
    id: productId ?? fallback.id,
    frameCode: frameCode ?? fallback.frameCode,
    name: searchParams.get('name') ?? fallback.name,
    categoryName: searchParams.get('category') ?? fallback.categoryName,
    categories: searchParams.has('categories')
      ? (searchParams.get('categories') ?? '').split(',').filter(Boolean)
      : fallback.categories,
    audience,
    frameSize,
    stockStatus: searchParams.has('stockStatus') ? stockStatus : fallback.stockStatus,
    frameShape: searchParams.get('shape') ?? fallback.frameShape,
    frameColour: searchParams.get('colour') ?? fallback.frameColour,
    frameOnlyPriceInr: Number.isFinite(price) && price >= 0 ? price : fallback.frameOnlyPriceInr,
    images: image
      ? [{ ...fallback.images[0], imageUrl: image }]
      : fallback.images,
    dimensions,
  };
}

function getFrameFitTip(shape: string): string {
  const frameShape = shape.toLowerCase();
  if (frameShape.includes('round') || frameShape.includes('oval')) {
    return 'Style tip: softer round frames often complement angular or square face shapes.';
  }
  if (frameShape.includes('square') || frameShape.includes('rectangle') || frameShape.includes('wayfarer')) {
    return 'Style tip: defined angular frames often complement round or oval face shapes.';
  }
  if (frameShape.includes('aviator')) {
    return 'Style tip: aviator frames are a versatile choice for oval, square, or heart-shaped faces.';
  }
  if (frameShape.includes('cat')) {
    return 'Style tip: upswept frames often complement oval or heart-shaped faces.';
  }
  return 'Style tip: compare the frame on your face and choose the fit that feels most comfortable.';
}

function getFacePlacement(
  landmarks: Array<{ x: number; y: number }>,
  poseMatrix: number[] | null,
  eyeBlink: boolean,
): FacePlacement | null {
  const leftOuter = landmarks[33];
  const leftInner = landmarks[133];
  const rightInner = landmarks[362];
  const rightOuter = landmarks[263];
  const faceLeft = landmarks[234];
  const faceRight = landmarks[454];
  const noseBridge = landmarks[168];
  const noseTip = landmarks[1];
  if (
    !leftOuter || !leftInner || !rightInner || !rightOuter
    || !faceLeft || !faceRight || !noseBridge || !noseTip
  ) {
    return null;
  }
  const requiredPoints = [
    leftOuter, leftInner, rightInner, rightOuter, faceLeft, faceRight, noseBridge, noseTip,
  ];
  if (!requiredPoints.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))) {
    return null;
  }

  const estimatedLeftIris = {
    x: (leftOuter.x + leftInner.x) / 2,
    y: (leftOuter.y + leftInner.y) / 2,
  };
  const estimatedRightIris = {
    x: (rightInner.x + rightOuter.x) / 2,
    y: (rightInner.y + rightOuter.y) / 2,
  };
  const detectedLeftIris = landmarks[468];
  const detectedRightIris = landmarks[473];
  const leftIris = detectedLeftIris
    && Number.isFinite(detectedLeftIris.x)
    && Number.isFinite(detectedLeftIris.y)
    ? detectedLeftIris
    : estimatedLeftIris;
  const rightIris = detectedRightIris
    && Number.isFinite(detectedRightIris.x)
    && Number.isFinite(detectedRightIris.y)
    ? detectedRightIris
    : estimatedRightIris;
  let poseRotation: FacePlacement['poseRotation'] = null;
  if (poseMatrix && poseMatrix.length >= 16 && poseMatrix.every(Number.isFinite)) {
    const sourceMatrix = new THREE.Matrix4().fromArray(poseMatrix);
    const rotationMatrix = new THREE.Matrix4().extractRotation(sourceMatrix);
    const rotation = new THREE.Euler().setFromRotationMatrix(rotationMatrix, 'YXZ');
    poseRotation = { pitch: rotation.x, yaw: rotation.y, roll: rotation.z };
  }
  if (poseRotation && !Object.values(poseRotation).every(Number.isFinite)) poseRotation = null;
  const faceContour = FACE_CONTOUR_INDICES.map((index) => landmarks[index]).filter(
    (point): point is { x: number; y: number } => Boolean(point)
      && Number.isFinite(point.x)
      && Number.isFinite(point.y),
  );
  const completeFaceContour = faceContour.length === FACE_CONTOUR_INDICES.length ? faceContour : [];

  return {
    leftEye: {
      x: (leftOuter.x + leftInner.x) / 2,
      y: (leftOuter.y + leftInner.y) / 2,
    },
    rightEye: {
      x: (rightInner.x + rightOuter.x) / 2,
      y: (rightInner.y + rightOuter.y) / 2,
    },
    leftIris: { x: leftIris.x, y: leftIris.y },
    rightIris: { x: rightIris.x, y: rightIris.y },
    irisDistance: Math.hypot(rightIris.x - leftIris.x, rightIris.y - leftIris.y),
    noseBridge: { x: noseBridge.x, y: noseBridge.y },
    noseTip: { x: noseTip.x, y: noseTip.y },
    faceLeft: { x: faceLeft.x, y: faceLeft.y },
    faceRight: { x: faceRight.x, y: faceRight.y },
    faceContour: completeFaceContour,
    poseMatrix,
    poseRotation,
    eyeBlink,
  };
}

interface CameraCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

function getCameraCrop(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number,
  placement: FacePlacement | null,
): CameraCrop {
  const coverScale = Math.max(targetWidth / sourceWidth, targetHeight / sourceHeight);
  const usablePlacement = placement
    && [placement.noseBridge, placement.faceLeft, placement.faceRight]
      .every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
    ? placement
    : null;
  const faceWidth = usablePlacement
    ? Math.abs(usablePlacement.faceRight.x - usablePlacement.faceLeft.x) * sourceWidth * coverScale
    : 0;
  const faceContour = usablePlacement?.faceContour ?? [];
  const faceTop = faceContour.length
    ? Math.min(...faceContour.map((point) => point.y)) * sourceHeight
    : usablePlacement ? usablePlacement.faceLeft.y * sourceHeight : 0;
  const faceBottom = faceContour.length
    ? Math.max(...faceContour.map((point) => point.y)) * sourceHeight
    : usablePlacement ? usablePlacement.faceRight.y * sourceHeight : sourceHeight;
  const faceHeight = Math.max(0, faceBottom - faceTop) * coverScale;
  const zoomForWidth = faceWidth > 0 ? (targetWidth * 0.72) / faceWidth : 1;
  const zoomForHeight = faceHeight > 0 ? (targetHeight * 0.78) / faceHeight : 1;
  const zoom = Math.max(1, Math.min(1.75, zoomForWidth, zoomForHeight));
  const cropWidth = targetWidth / (coverScale * zoom);
  const cropHeight = targetHeight / (coverScale * zoom);
  const centerX = usablePlacement ? usablePlacement.noseBridge.x * sourceWidth : sourceWidth / 2;
  const centerY = usablePlacement ? (faceTop + faceBottom) / 2 : sourceHeight * 0.46;
  return {
    x: Math.max(0, Math.min(sourceWidth - cropWidth, centerX - cropWidth / 2)),
    y: Math.max(0, Math.min(sourceHeight - cropHeight, centerY - cropHeight / 2)),
    width: cropWidth,
    height: cropHeight,
  };
}

function mapPointToCrop(
  point: Point,
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number,
  crop: CameraCrop,
  mirror: boolean,
): Point {
  const x = (point.x * sourceWidth - crop.x) * (targetWidth / crop.width);
  return {
    x: mirror ? targetWidth - x : x,
    y: (point.y * sourceHeight - crop.y) * (targetHeight / crop.height),
  };
}

function getFrameGeometry(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number,
  facePlacement: FacePlacement,
  crop: CameraCrop,
  mirror: boolean,
  frameWidthMm: number,
) {
  const mappedLeftEye = mapPointToCrop(
    facePlacement.leftEye,
    sourceWidth,
    sourceHeight,
    targetWidth,
    targetHeight,
    crop,
    mirror,
  );
  const mappedRightEye = mapPointToCrop(
    facePlacement.rightEye,
    sourceWidth,
    sourceHeight,
    targetWidth,
    targetHeight,
    crop,
    mirror,
  );
  const leftEye = mirror ? mappedRightEye : mappedLeftEye;
  const rightEye = mirror ? mappedLeftEye : mappedRightEye;
  const eyeDistance = Math.hypot(rightEye.x - leftEye.x, rightEye.y - leftEye.y);
  const faceLeft = mapPointToCrop(
    facePlacement.faceLeft,
    sourceWidth,
    sourceHeight,
    targetWidth,
    targetHeight,
    crop,
    mirror,
  );
  const faceRight = mapPointToCrop(
    facePlacement.faceRight,
    sourceWidth,
    sourceHeight,
    targetWidth,
    targetHeight,
    crop,
    mirror,
  );
  const faceWidth = Math.hypot(faceRight.x - faceLeft.x, faceRight.y - faceLeft.y);
  const eyeCenterX = (leftEye.x + rightEye.x) / 2;
  const eyeCenterY = (leftEye.y + rightEye.y) / 2;
  const noseBridge = mapPointToCrop(
    facePlacement.noseBridge,
    sourceWidth,
    sourceHeight,
    targetWidth,
    targetHeight,
    crop,
    mirror,
  );
  const leftIris = mapPointToCrop(
    facePlacement.leftIris,
    sourceWidth,
    sourceHeight,
    targetWidth,
    targetHeight,
    crop,
    mirror,
  );
  const rightIris = mapPointToCrop(
    facePlacement.rightIris,
    sourceWidth,
    sourceHeight,
    targetWidth,
    targetHeight,
    crop,
    mirror,
  );
  const irisDistance = Math.hypot(rightIris.x - leftIris.x, rightIris.y - leftIris.y);
  const noseTip = mapPointToCrop(
    facePlacement.noseTip,
    sourceWidth,
    sourceHeight,
    targetWidth,
    targetHeight,
    crop,
    mirror,
  );
  const yaw = eyeDistance > 0
    ? Math.max(-0.55, Math.min(0.55, facePlacement.poseRotation?.yaw
      ?? ((noseTip.x - eyeCenterX) / eyeDistance) * 2.5))
    : 0;
  const faceContour = facePlacement.faceContour.map((point) => mapPointToCrop(
    point,
    sourceWidth,
    sourceHeight,
    targetWidth,
    targetHeight,
    crop,
    mirror,
  ));
  const bridgeBelowEyeLine = Math.max(0, noseBridge.y - eyeCenterY);
  const bridgeDrop = Math.min(eyeDistance * 0.12, bridgeBelowEyeLine * 0.4);
  const eyeLineAnchoredWidth = frameWidthMm * (irisDistance / 63);
  const geometry = {
    centerX: noseBridge.x,
    centerY: eyeCenterY + bridgeDrop,
    yaw,
    eyeDistance,
    irisDistance,
    faceWidth,
    faceContour,
    frameWidth: faceWidth > 0
      ? Math.min(eyeLineAnchoredWidth, faceWidth * 1.12)
      : eyeLineAnchoredWidth,
    rotation: facePlacement.poseRotation?.roll
      ?? Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x),
  };
  const geometryValues = [
    geometry.centerX,
    geometry.centerY,
    geometry.yaw,
    geometry.eyeDistance,
    geometry.irisDistance,
    geometry.faceWidth,
    geometry.frameWidth,
    geometry.rotation,
    ...geometry.faceContour.flatMap((point) => [point.x, point.y]),
  ];
  return geometryValues.every(Number.isFinite) && geometry.frameWidth > 0
    ? geometry
    : null;
}

function getFrameSize(product: Product): FrameSize {
  if (product.frameSize) return product.frameSize;
  if (product.audience === 'KIDS' || product.dimensions.frameWidthMm <= 132) return 'SMALL';
  return product.dimensions.frameWidthMm >= 145 ? 'LARGE' : 'MEDIUM';
}

function getFrameSizeLabel(size: FrameSize): string {
  return size === 'SMALL' ? 'Small / Kids' : size === 'LARGE' ? 'Large' : 'Medium';
}

function getFrameWidthMm(size: FrameSize): number {
  return size === 'SMALL' ? 130 : size === 'LARGE' ? 146 : 138;
}

function getApproximateFitLabel(
  product: Product,
  placement: FacePlacement | null,
  source: HTMLVideoElement | null,
): 'Narrow' | 'Good Fit' | 'Wide' | 'Align your face' {
  if (!placement || !source?.videoWidth || !source.videoHeight || placement.irisDistance <= 0) {
    return 'Align your face';
  }
  const irisDistancePx = Math.hypot(
    (placement.rightIris.x - placement.leftIris.x) * source.videoWidth,
    (placement.rightIris.y - placement.leftIris.y) * source.videoHeight,
  );
  const faceWidthPx = Math.hypot(
    (placement.faceRight.x - placement.faceLeft.x) * source.videoWidth,
    (placement.faceRight.y - placement.faceLeft.y) * source.videoHeight,
  );
  if (!irisDistancePx || !faceWidthPx) return 'Align your face';
  const estimatedFaceWidthMm = (faceWidthPx / irisDistancePx) * 63;
  const frameWidthMm = getFrameWidthMm(getFrameSize(product));
  const widthRatio = frameWidthMm / estimatedFaceWidthMm;
  if (widthRatio < 0.92) return 'Narrow';
  if (widthRatio > 1.08) return 'Wide';
  return 'Good Fit';
}

function removeStudioBackground(image: HTMLImageElement): HTMLCanvasElement {
  const scale = Math.min(1, 768 / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const sourceCanvas = document.createElement('canvas');
  sourceCanvas.width = width;
  sourceCanvas.height = height;
  const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!sourceContext) throw new Error('Transparent photo processing is unavailable in this browser.');
  sourceContext.drawImage(image, 0, 0, width, height);

  let pixels: ImageData;
  try {
    pixels = sourceContext.getImageData(0, 0, width, height);
  } catch {
    throw new Error('This product photo cannot be cleaned for live preview. Use an image hosted with cross-origin access enabled.');
  }
  const data = pixels.data;
  const samplePoints = [
    [2, 2], [width - 3, 2], [2, height - 3], [width - 3, height - 3],
  ];
  const background = [0, 0, 0];
  let sampleCount = 0;
  samplePoints.forEach(([sampleX, sampleY]) => {
    for (let y = Math.max(0, sampleY - 2); y <= Math.min(height - 1, sampleY + 2); y += 1) {
      for (let x = Math.max(0, sampleX - 2); x <= Math.min(width - 1, sampleX + 2); x += 1) {
        const index = (y * width + x) * 4;
        if (data[index + 3] < 16) continue;
        background[0] += data[index];
        background[1] += data[index + 1];
        background[2] += data[index + 2];
        sampleCount += 1;
      }
    }
  });
  if (sampleCount) {
    background[0] /= sampleCount;
    background[1] /= sampleCount;
    background[2] /= sampleCount;
  }
  const brightness = (background[0] + background[1] + background[2]) / 3;
  const chroma = Math.max(...background) - Math.min(...background);
  const lightStudioBackground = brightness > 172 && chroma < 78;
  const hardThreshold = lightStudioBackground ? 32 : 34;
  const softThreshold = lightStudioBackground ? 112 : 76;
  const pixelCount = width * height;
  const visited = new Uint8Array(pixelCount);
  const queue = new Int32Array(pixelCount);
  let head = 0;
  let tail = 0;
  const isBackgroundCandidate = (pixelIndex: number) => {
    const index = pixelIndex * 4;
    if (data[index + 3] < 16) return true;
    const red = data[index] - background[0];
    const green = data[index + 1] - background[1];
    const blue = data[index + 2] - background[2];
    const distance = Math.sqrt(red * red + green * green + blue * blue);
    if (distance > softThreshold) return false;
    if (!lightStudioBackground) return true;
    const value = (data[index] + data[index + 1] + data[index + 2]) / 3;
    const localChroma = Math.max(data[index], data[index + 1], data[index + 2])
      - Math.min(data[index], data[index + 1], data[index + 2]);
    return value > 142 && localChroma < 112;
  };
  const addSeed = (pixelIndex: number) => {
    if (visited[pixelIndex] || !isBackgroundCandidate(pixelIndex)) return;
    visited[pixelIndex] = 1;
    queue[tail] = pixelIndex;
    tail += 1;
  };
  for (let x = 0; x < width; x += 1) {
    addSeed(x);
    addSeed((height - 1) * width + x);
  }
  for (let y = 0; y < height; y += 1) {
    addSeed(y * width);
    addSeed(y * width + width - 1);
  }
  while (head < tail) {
    const pixelIndex = queue[head];
    head += 1;
    const x = pixelIndex % width;
    const y = Math.floor(pixelIndex / width);
    if (x > 0) addSeed(pixelIndex - 1);
    if (x + 1 < width) addSeed(pixelIndex + 1);
    if (y > 0) addSeed(pixelIndex - width);
    if (y + 1 < height) addSeed(pixelIndex + width);
  }

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let removed = 0;
  for (let pixelIndex = 0; pixelIndex < pixelCount; pixelIndex += 1) {
    if (!visited[pixelIndex]) continue;
    const index = pixelIndex * 4;
    const red = data[index] - background[0];
    const green = data[index + 1] - background[1];
    const blue = data[index + 2] - background[2];
    const distance = Math.sqrt(red * red + green * green + blue * blue);
    const alpha = distance <= hardThreshold
      ? 0
      : Math.round(data[index + 3] * Math.pow(
          Math.max(0, Math.min(1, (distance - hardThreshold) / (softThreshold - hardThreshold))),
          2,
        ));
    if (alpha < 16) {
      data[index + 3] = 0;
      removed += 1;
      continue;
    }
    const alphaRatio = alpha / 255;
    data[index] = Math.max(0, Math.min(255, Math.round((data[index] - background[0] * (1 - alphaRatio)) / alphaRatio)));
    data[index + 1] = Math.max(0, Math.min(255, Math.round((data[index + 1] - background[1] * (1 - alphaRatio)) / alphaRatio)));
    data[index + 2] = Math.max(0, Math.min(255, Math.round((data[index + 2] - background[2] * (1 - alphaRatio)) / alphaRatio)));
    data[index + 3] = alpha;
  }
  for (let pixelIndex = 0; pixelIndex < pixelCount; pixelIndex += 1) {
    if (data[pixelIndex * 4 + 3] < 16) continue;
    const x = pixelIndex % width;
    const y = Math.floor(pixelIndex / width);
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  if (removed < pixelCount * 0.002 || maxX < minX || maxY < minY) {
    throw new Error('Could not separate the frame from its background. Use a clear frame photo on a plain background.');
  }
  sourceContext.putImageData(pixels, 0, 0);

  const padding = Math.round(Math.max(maxX - minX + 1, maxY - minY + 1) * 0.04);
  const left = Math.max(0, minX - padding);
  const top = Math.max(0, minY - padding);
  const cropWidth = Math.min(width - left, maxX - minX + 1 + padding * 2);
  const cropHeight = Math.min(height - top, maxY - minY + 1 + padding * 2);
  const cutout = document.createElement('canvas');
  cutout.width = cropWidth;
  cutout.height = cropHeight;
  const cutoutContext = cutout.getContext('2d');
  if (!cutoutContext) throw new Error('Transparent photo processing is unavailable in this browser.');
  cutoutContext.drawImage(sourceCanvas, left, top, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
  softenLensAreas(cutout, background, lightStudioBackground, hardThreshold, softThreshold);
  return cutout;
}

function softenLensAreas(
  canvas: HTMLCanvasElement,
  background: number[],
  lightStudioBackground: boolean,
  hardThreshold: number,
  softThreshold: number,
): void {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return;
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = image.data;
  const areas = [
    { left: 0.19, right: 0.48 },
    { left: 0.52, right: 0.81 },
  ];

  areas.forEach(({ left, right }) => {
    const centerX = (left + right) / 2;
    const centerY = 0.5;
    const radiusX = (right - left) * 0.48;
    const radiusY = 0.31;
    const sampleLeft = Math.round((left + (right - left) * 0.23) * canvas.width);
    const sampleRight = Math.round((right - (right - left) * 0.23) * canvas.width);
    const sampleTop = Math.round(0.31 * canvas.height);
    const sampleBottom = Math.round(0.69 * canvas.height);
    const samples: number[][] = [];
    for (let y = sampleTop; y < sampleBottom; y += 1) {
      for (let x = sampleLeft; x < sampleRight; x += 1) {
        const index = (y * canvas.width + x) * 4;
        if (pixels[index + 3] < 96) continue;
        const backgroundDistance = Math.hypot(
          pixels[index] - background[0],
          pixels[index + 1] - background[1],
          pixels[index + 2] - background[2],
        );
        if (lightStudioBackground && backgroundDistance < softThreshold) continue;
        samples.push([pixels[index], pixels[index + 1], pixels[index + 2]]);
      }
    }
    if (samples.length < 24) return;
    const lensColor = [0, 1, 2].map((channel) =>
      samples.reduce((sum, sample) => sum + sample[channel], 0) / samples.length,
    );
    const uniformPixels = samples.filter((sample) => Math.hypot(
      sample[0] - lensColor[0],
      sample[1] - lensColor[1],
      sample[2] - lensColor[2],
    ) < 42).length;
    const meanBrightness = (lensColor[0] + lensColor[1] + lensColor[2]) / 3;
    const lensChroma = Math.max(...lensColor) - Math.min(...lensColor);
    const looksTinted = (meanBrightness < 176 || lensChroma > 26)
      && uniformPixels / samples.length > 0.38;

    const startX = Math.max(0, Math.floor(left * canvas.width));
    const endX = Math.min(canvas.width, Math.ceil(right * canvas.width));
    const startY = Math.max(0, Math.floor(0.19 * canvas.height));
    const endY = Math.min(canvas.height, Math.ceil(0.81 * canvas.height));
    for (let y = startY; y < endY; y += 1) {
      for (let x = startX; x < endX; x += 1) {
        const ellipseDistance = Math.hypot(
          (x / canvas.width - centerX) / radiusX,
          (y / canvas.height - centerY) / radiusY,
        );
        if (ellipseDistance > 1 || pixels[(y * canvas.width + x) * 4 + 3] < 16) continue;
        const index = (y * canvas.width + x) * 4;
        const backgroundDistance = Math.hypot(
          pixels[index] - background[0],
          pixels[index + 1] - background[1],
          pixels[index + 2] - background[2],
        );
        const edgeWeight = Math.max(0, Math.min(1, (1 - ellipseDistance) / 0.18));
        if (lightStudioBackground && backgroundDistance < softThreshold) {
          const transparency = Math.max(
            0,
            Math.min(1, (backgroundDistance - hardThreshold) / (softThreshold - hardThreshold)),
          );
          pixels[index + 3] = Math.round(pixels[index + 3] * transparency * edgeWeight);
          continue;
        }
        if (!looksTinted) continue;
        const colorDistance = Math.hypot(
          pixels[index] - lensColor[0],
          pixels[index + 1] - lensColor[1],
          pixels[index + 2] - lensColor[2],
        );
        if (colorDistance < 42) {
          pixels[index + 3] = Math.round(pixels[index + 3] * (1 - 0.3 * edgeWeight));
        }
      }
    }
  });
  context.putImageData(image, 0, 0);
}

function cameraErrorMessage(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'Camera access was denied. Allow camera access in your browser settings, then retry.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera was found on this device.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'The camera is already in use by another app. Close it and retry.';
  }
  if (name === 'OverconstrainedError') {
    return 'The front camera is unavailable on this device.';
  }
  return error instanceof Error
    ? `The camera could not start: ${error.message}`
    : 'The camera could not start. Check camera availability and try again.';
}

interface CameraDeviceOption {
  deviceId: string;
  label: string;
}

function isLikelyNonRgbCamera(label: string): boolean {
  return /\b(?:ir|infrared|depth|virtual|obs|manycam|snap camera|droidcam)\b/i.test(label);
}

async function enumerateCameraDevices(): Promise<CameraDeviceOption[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((device) => device.kind === 'videoinput')
    .map((device, index) => ({
      deviceId: device.deviceId,
      label: device.label || `Camera ${index + 1}`,
    }));
}

function waitForVideoReady(video: HTMLVideoElement, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    let timeoutId = 0;
    const cleanup = () => {
      window.clearTimeout(timeoutId);
      video.removeEventListener('loadedmetadata', checkReady);
      video.removeEventListener('loadeddata', checkReady);
      video.removeEventListener('canplay', checkReady);
      video.removeEventListener('error', onError);
      signal.removeEventListener('abort', onAbort);
    };
    const checkReady = () => {
      if (
        video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA
        || !video.videoWidth
        || !video.videoHeight
      ) return;
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('The camera opened but did not provide a video feed.'));
    };
    const onAbort = () => {
      cleanup();
      reject(new DOMException('Camera start cancelled.', 'AbortError'));
    };
    if (signal.aborted) {
      reject(new DOMException('Camera start cancelled.', 'AbortError'));
      return;
    }
    timeoutId = window.setTimeout(() => {
      cleanup();
      reject(new Error('The camera did not provide a video feed. Check camera access and try again.'));
    }, 12_000);
    video.addEventListener('loadedmetadata', checkReady);
    video.addEventListener('loadeddata', checkReady);
    video.addEventListener('canplay', checkReady);
    video.addEventListener('error', onError);
    signal.addEventListener('abort', onAbort, { once: true });
    checkReady();
  });
}

function getMediaStreamWithTimeout(
  constraints: MediaStreamConstraints,
  signal: AbortSignal,
  isCurrentRun: () => boolean,
): Promise<MediaStream> {
  if (signal.aborted) return Promise.reject(new DOMException('Camera start cancelled.', 'AbortError'));
  const request = navigator.mediaDevices.getUserMedia(constraints);
  return new Promise((resolve, reject) => {
    let settled = false;
    let invalidated = false;
    let timeoutId = 0;
    const cleanup = () => {
      window.clearTimeout(timeoutId);
      signal.removeEventListener('abort', onAbort);
    };
    const rejectOnce = (error: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const onAbort = () => {
      invalidated = true;
      rejectOnce(new DOMException('Camera start cancelled.', 'AbortError'));
    };

    if (signal.aborted) {
      invalidated = true;
      rejectOnce(new DOMException('Camera start cancelled.', 'AbortError'));
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    timeoutId = window.setTimeout(() => {
      invalidated = true;
      rejectOnce(new Error('Camera permission was not resolved. Check browser camera permissions and retry.'));
    }, 20_000);

    void request.then((lateStream) => {
      if (invalidated || !isCurrentRun()) {
        lateStream.getTracks().forEach((track) => track.stop());
      }
    }, () => undefined);
    request.then(
      (stream) => {
        if (settled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        settled = true;
        cleanup();
        resolve(stream);
      },
      rejectOnce,
    );
  });
}

export function VirtualTryOnPage() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedBackTo = (location.state as { backTo?: unknown } | null)?.backTo;
  const backTo = typeof requestedBackTo === 'string'
    && requestedBackTo.startsWith('/')
    && !requestedBackTo.startsWith('//')
    ? requestedBackTo
    : '/eyewear';
  const [availableProducts, setAvailableProducts] = useState<Product[]>(PREVIEW_PRODUCTS);
  const [cameraState, setCameraState] = useState<'stopped' | 'starting' | 'running'>('starting');
  const [cameraError, setCameraError] = useState('');
  const [cameraDevices, setCameraDevices] = useState<CameraDeviceOption[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [productError, setProductError] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [shareNotice, setShareNotice] = useState('');
  const [capturedPhoto, setCapturedPhoto] = useState<CapturedPhoto | null>(null);
  const [facePlacement, setFacePlacement] = useState<FacePlacement | null>(null);
  const [faceTrackingStatus, setFaceTrackingStatus] = useState<FaceTrackingStatus>('idle');
  const [faceTrackingError, setFaceTrackingError] = useState('');
  const [faceLandmarkerInitialized, setFaceLandmarkerInitialized] = useState(false);
  const [framePhotoReady, setFramePhotoReady] = useState(false);
  const [framePhotoError, setFramePhotoError] = useState('');
  const [framePhotoRetryAttempt, setFramePhotoRetryAttempt] = useState(0);
  const [faceTrackerRetryAttempt, setFaceTrackerRetryAttempt] = useState(0);
  const [frameRenderError, setFrameRenderError] = useState('');
  const [previewVideo, setPreviewVideo] = useState<HTMLVideoElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraCanvasRef = useRef<HTMLCanvasElement>(null);
  const frameCanvasRef = useRef<HTMLCanvasElement>(null);
  const framePhotoRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraStartAbortRef = useRef<AbortController | null>(null);
  const faceLandmarkerRef = useRef<FaceLandmarker | null>(null);
  const renderErrorShownRef = useRef(false);
  const runIdRef = useRef(0);
  const mountedRef = useRef(false);
  const previewReady = cameraState === 'running';
  const attachVideoElement = useCallback((video: HTMLVideoElement | null) => {
    videoRef.current = video;
    setPreviewVideo(video);
  }, []);
  const product = useMemo(
    () => getTryOnProduct(searchParams, availableProducts),
    [searchParams, availableProducts],
  );
  const productImageUrl = product.images.find((image) => image.isPrimary)?.imageUrl
    ?? product.images[0]?.imageUrl
    ?? '';
  const selectedFrameSize = getFrameSize(product);
  const selectedFrameWidthMm = getFrameWidthMm(selectedFrameSize);
  const approximateFit = getApproximateFitLabel(product, facePlacement, previewVideo);
  const facePlacementRef = useRef<FacePlacement | null>(facePlacement);
  facePlacementRef.current = facePlacement;

  useEffect(() => {
    let active = true;
    let imageLoadTimeout = 0;
    framePhotoRef.current = null;
    setFramePhotoReady(false);
    setFramePhotoError('');
    setCapturedPhoto(null);
    if (!productImageUrl) {
      setFramePhotoError('This frame does not have a product photo for Virtual Try-On.');
      return () => { active = false; };
    }

    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      if (!active) return;
      window.clearTimeout(imageLoadTimeout);
      setFramePhotoError('');
      try {
        framePhotoRef.current = removeStudioBackground(image);
        setFramePhotoReady(true);
      } catch (error) {
        console.error('Virtual Try-On could not prepare the frame product photo:', error);
        setFramePhotoError(error instanceof Error
          ? error.message
          : 'This frame photo could not be prepared for live preview.');
      }
    };
    image.onerror = () => {
      window.clearTimeout(imageLoadTimeout);
      if (active) setFramePhotoError('The frame product photo could not be loaded for live preview.');
    };
    imageLoadTimeout = window.setTimeout(() => {
      if (active) setFramePhotoError('The frame product photo is taking too long to load. Retry to try again.');
    }, 15_000);
    image.src = productImageUrl;
    return () => {
      active = false;
      window.clearTimeout(imageLoadTimeout);
      image.onload = null;
      image.onerror = null;
    };
  }, [productImageUrl, framePhotoRetryAttempt]);

  useEffect(() => {
    if (!previewReady) return;
    const video = videoRef.current;
    const cameraCanvas = cameraCanvasRef.current;
    const frameCanvas = frameCanvasRef.current;
    const cameraContext = cameraCanvas?.getContext('2d');
    const frameContext = frameCanvas?.getContext('2d');
    if (!video || !cameraCanvas || !frameCanvas || !cameraContext || !frameContext) return;

    let active = true;
    let animationFrame = 0;
    let lastDrawAt = 0;
    let drawCount = 0;
    let cameraBrightness = 1;
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 8;
    sampleCanvas.height = 8;
    const sampleContext = sampleCanvas.getContext('2d', { willReadFrequently: true });
    const pixelRatio = Math.min(
      window.devicePixelRatio || 1,
      window.matchMedia('(max-width: 640px)').matches ? 1.25 : 1.5,
    );
    const resize = () => {
      const bounds = cameraCanvas.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      const width = Math.round(bounds.width * pixelRatio);
      const height = Math.round(bounds.height * pixelRatio);
      if (cameraCanvas.width !== width || cameraCanvas.height !== height) {
        cameraCanvas.width = width;
        cameraCanvas.height = height;
        frameCanvas.width = width;
        frameCanvas.height = height;
      }
      cameraContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      frameContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(cameraCanvas);
    resize();

    const render = (timestamp: number) => {
      if (!active) return;
      animationFrame = window.requestAnimationFrame(render);
      if (timestamp - lastDrawAt < 30 || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
      lastDrawAt = timestamp;
      const bounds = cameraCanvas.getBoundingClientRect();
      if (!bounds.width || !bounds.height || !video.videoWidth || !video.videoHeight) return;
      const placement = facePlacementRef.current;
      const crop = getCameraCrop(video.videoWidth, video.videoHeight, bounds.width, bounds.height, placement);

      cameraContext.clearRect(0, 0, bounds.width, bounds.height);
      cameraContext.save();
      cameraContext.translate(bounds.width, 0);
      cameraContext.scale(-1, 1);
      cameraContext.drawImage(
        video,
        crop.x,
        crop.y,
        crop.width,
        crop.height,
        0,
        0,
        bounds.width,
        bounds.height,
      );
      cameraContext.restore();

      frameContext.clearRect(0, 0, bounds.width, bounds.height);
      const framePhoto = framePhotoRef.current;
      if (placement && framePhoto) {
        const geometry = getFrameGeometry(
          video.videoWidth,
          video.videoHeight,
          bounds.width,
          bounds.height,
          placement,
          crop,
          true,
          selectedFrameWidthMm,
        );
        if (!geometry) {
          if (!renderErrorShownRef.current) {
            renderErrorShownRef.current = true;
            setFrameRenderError('Frame alignment is unavailable for these camera landmarks. Recenter and retry tracking.');
          }
        } else {
          if (renderErrorShownRef.current) {
            renderErrorShownRef.current = false;
            setFrameRenderError('');
          }
          const photoHeight = geometry.frameWidth * (framePhoto.height / framePhoto.width);
          const center = geometry.faceContour.reduce(
            (sum, point) => ({ x: sum.x + point.x / geometry.faceContour.length, y: sum.y + point.y / geometry.faceContour.length }),
            { x: 0, y: 0 },
          );
          frameContext.save();
          if (geometry.faceContour.length > 2) {
            frameContext.beginPath();
            geometry.faceContour.forEach((point, index) => {
              const expandedX = center.x + (point.x - center.x) * 1.08;
              const expandedY = center.y + (point.y - center.y) * 1.08;
              if (index === 0) frameContext.moveTo(expandedX, expandedY);
              else frameContext.lineTo(expandedX, expandedY);
            });
            frameContext.closePath();
            frameContext.clip();
          }
          frameContext.translate(geometry.centerX, geometry.centerY);
          const pitch = Math.max(-0.55, Math.min(0.55, placement.poseRotation?.pitch ?? 0));
          const yaw = Math.max(
            -0.65,
            Math.min(0.65, placement.poseRotation ? -placement.poseRotation.yaw : geometry.yaw),
          );
          const roll = placement.poseRotation ? -placement.poseRotation.roll : geometry.rotation;
          frameContext.rotate(roll);
          frameContext.scale(Math.max(0.56, Math.cos(yaw)), Math.max(0.82, Math.cos(pitch)));
          frameContext.transform(1, Math.sin(pitch) * 0.06, Math.sin(yaw) * 0.08, 1, 0, 0);

          const shadowY = photoHeight * 0.13;
          const shadow = frameContext.createRadialGradient(0, shadowY, 1, 0, shadowY, geometry.frameWidth * 0.22);
          shadow.addColorStop(0, 'rgba(24, 19, 16, 0.30)');
          shadow.addColorStop(0.55, 'rgba(24, 19, 16, 0.12)');
          shadow.addColorStop(1, 'rgba(24, 19, 16, 0)');
          frameContext.fillStyle = shadow;
          frameContext.beginPath();
          frameContext.ellipse(0, shadowY, geometry.frameWidth * 0.22, geometry.frameWidth * 0.07, 0, 0, Math.PI * 2);
          frameContext.fill();

          frameContext.filter = `brightness(${cameraBrightness}) contrast(1.05) saturate(1.14)`;
          frameContext.drawImage(
            framePhoto,
            -geometry.frameWidth / 2,
            -photoHeight / 2,
            geometry.frameWidth,
            photoHeight,
          );
          frameContext.filter = 'none';
          frameContext.globalCompositeOperation = 'source-atop';
          frameContext.globalAlpha = 0.2;
          const sheen = frameContext.createLinearGradient(-geometry.frameWidth * 0.32, -photoHeight * 0.36, geometry.frameWidth * 0.2, photoHeight * 0.14);
          sheen.addColorStop(0, 'rgba(255,255,255,0.48)');
          sheen.addColorStop(0.42, 'rgba(255,255,255,0.04)');
          sheen.addColorStop(1, 'rgba(255,255,255,0)');
          frameContext.fillStyle = sheen;
          frameContext.fillRect(-geometry.frameWidth / 2, -photoHeight / 2, geometry.frameWidth, photoHeight * 0.58);
          frameContext.globalCompositeOperation = 'source-over';
          frameContext.globalAlpha = 1;
          frameContext.restore();
        }
      } else if (renderErrorShownRef.current) {
        renderErrorShownRef.current = false;
        setFrameRenderError('');
      }

      drawCount += 1;
      if (drawCount % 10 === 0 && sampleContext) {
        try {
          sampleContext.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, 8, 8);
          const sample = sampleContext.getImageData(0, 0, 8, 8).data;
          let luminance = 0;
          for (let index = 0; index < sample.length; index += 4) {
            luminance += (sample[index] * 0.2126 + sample[index + 1] * 0.7152 + sample[index + 2] * 0.0722) / 255;
          }
          cameraBrightness = Math.max(0.9, Math.min(1.08, 0.84 + luminance / 64 * 0.2));
        } catch (error) {
          console.warn('Virtual Try-On camera brightness matching is unavailable.', error);
        }
      }
    };
    animationFrame = window.requestAnimationFrame(render);

    return () => {
      active = false;
      observer.disconnect();
      window.cancelAnimationFrame(animationFrame);
    };
  }, [previewReady, selectedFrameWidthMm]);

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    const selectedFromUrl = getTryOnProduct(searchParams, PREVIEW_PRODUCTS);
    return subscribePublishedFrameProducts(
      (liveProducts) => {
        const availableLiveProducts = liveProducts
          .filter((item) => item.isVirtualTryOnEnabled !== false);
        const selectedIsListed = availableLiveProducts.some(
          (item) => item.id === selectedFromUrl.id || item.frameCode === selectedFromUrl.frameCode,
        );
        setAvailableProducts(
          availableLiveProducts.length
            ? selectedIsListed ? availableLiveProducts : [selectedFromUrl, ...availableLiveProducts]
            : [selectedFromUrl, ...PREVIEW_PRODUCTS.filter((item) => item.id !== selectedFromUrl.id)],
        );
        setProductError('');
      },
      (error) => {
        logFirebaseError('Could not load frames for Virtual Try-On', error);
        setProductError(formatFirebaseError(error, 'The frame catalogue could not be loaded.'));
        setAvailableProducts([
          selectedFromUrl,
          ...PREVIEW_PRODUCTS.filter(
            (item) => item.id !== selectedFromUrl.id && item.frameCode !== selectedFromUrl.frameCode,
          ),
        ]);
      },
    );
  }, []);

  const stopCamera = useCallback((updateState = true) => {
    runIdRef.current += 1;
    cameraStartAbortRef.current?.abort();
    cameraStartAbortRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
    }
    [cameraCanvasRef.current, frameCanvasRef.current].forEach((canvas) => {
      const context = canvas?.getContext('2d');
      if (canvas && context) context.clearRect(0, 0, canvas.width, canvas.height);
    });
    if (updateState && mountedRef.current) {
      setCameraState('stopped');
      setFacePlacement(null);
      setFaceTrackingStatus('idle');
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopCamera(false);
    };
  }, [stopCamera]);

  const startCamera = useCallback(async (deviceId?: string) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      const error = new Error(
        window.isSecureContext
          ? 'Camera access is not available in this browser. Try a current browser with camera support.'
          : 'Camera access requires HTTPS or localhost. Open this page over a secure connection and try again.',
      );
      console.error('Virtual Try-On camera error:', error);
      setCameraError(cameraErrorMessage(error));
      setCameraState('stopped');
      return;
    }

    const runId = ++runIdRef.current;
    const abortController = new AbortController();
    cameraStartAbortRef.current = abortController;
    setCameraError('');
    setCameraState('starting');
    let requestedStream: MediaStream | null = null;
    try {
      const isCurrentRun = () => runIdRef.current === runId
        && mountedRef.current
        && !abortController.signal.aborted;
      const videoConstraints = {
        width: { ideal: 1280 },
        height: { ideal: 720 },
      };
      if (deviceId) {
        requestedStream = await getMediaStreamWithTimeout(
          { video: { ...videoConstraints, deviceId: { exact: deviceId } }, audio: false },
          abortController.signal,
          isCurrentRun,
        );
      } else {
        try {
          requestedStream = await getMediaStreamWithTimeout({
            video: { ...videoConstraints, facingMode: 'user' },
            audio: false,
          }, abortController.signal, isCurrentRun);
        } catch (frontCameraError) {
          if (!isCurrentRun()) throw frontCameraError;
          console.warn('Front camera constraints failed; retrying with the default camera.', frontCameraError);
          requestedStream = await getMediaStreamWithTimeout(
            { video: true, audio: false },
            abortController.signal,
            isCurrentRun,
          );
        }
      }
      if (runIdRef.current !== runId || !mountedRef.current) {
        requestedStream.getTracks().forEach((track) => track.stop());
        return;
      }

      let activeTrack = requestedStream.getVideoTracks()[0];
      let devices: CameraDeviceOption[] = [];
      try {
        devices = await enumerateCameraDevices();
        setCameraDevices(devices);
      } catch (error) {
        console.warn('Virtual Try-On could not enumerate available cameras.', error);
      }
      const activeDeviceId = activeTrack?.getSettings().deviceId ?? '';
      if (!deviceId && activeTrack && isLikelyNonRgbCamera(activeTrack.label)) {
        const rgbCandidate = devices.find(
          (device) => device.deviceId !== activeDeviceId && !isLikelyNonRgbCamera(device.label),
        );
        if (rgbCandidate) {
          console.warn('Selected camera appears to be IR or virtual; switching to another camera.', {
            selectedLabel: activeTrack.label,
            fallbackLabel: rgbCandidate.label,
          });
          requestedStream.getTracks().forEach((track) => track.stop());
          requestedStream = await getMediaStreamWithTimeout({
            video: { ...videoConstraints, deviceId: { exact: rgbCandidate.deviceId } },
            audio: false,
          }, abortController.signal, isCurrentRun);
          activeTrack = requestedStream.getVideoTracks()[0];
        }
      }
      setSelectedCameraId(activeTrack?.getSettings().deviceId ?? '');
      streamRef.current = requestedStream;
      let video = videoRef.current;
      if (!video) throw new Error('The live camera preview is unavailable.');
      const attachAndPlay = async (target: HTMLVideoElement) => {
        target.muted = true;
        target.playsInline = true;
        target.autoplay = true;
        if (target.srcObject !== requestedStream) target.srcObject = requestedStream;
        await target.play();
        await waitForVideoReady(target, abortController.signal);
        if (!target.videoWidth || !target.videoHeight) {
          throw new Error('The camera started but is not providing live video frames. Retry the camera.');
        }
        const track = requestedStream?.getVideoTracks()[0];
        if (!track || track.readyState !== 'live' || track.muted) {
          throw new Error('The camera started but is not sending live video. Retry the camera.');
        }
      };
      await attachAndPlay(video);
      if (videoRef.current !== video) {
        video = videoRef.current;
        if (!video) throw new Error('The live camera preview is unavailable.');
        await attachAndPlay(video);
      }
      if (runIdRef.current !== runId || !mountedRef.current) return;
      console.info('Virtual Try-On camera runtime state:', {
        track: activeTrack ? {
          label: activeTrack.label,
          readyState: activeTrack.readyState,
          muted: activeTrack.muted,
          settings: activeTrack.getSettings(),
        } : null,
        video: {
          videoWidth: video.videoWidth,
          videoHeight: video.videoHeight,
          readyState: video.readyState,
          paused: video.paused,
        },
        availableCameras: devices,
      });
      if (cameraStartAbortRef.current === abortController) cameraStartAbortRef.current = null;
      setCameraState('running');
    } catch (error) {
      if (cameraStartAbortRef.current === abortController) cameraStartAbortRef.current = null;
      if (requestedStream && streamRef.current !== requestedStream) {
        requestedStream.getTracks().forEach((track) => track.stop());
      }
      if (runIdRef.current !== runId) return;
      console.error('Virtual Try-On camera error:', error);
      stopCamera();
      setCameraError(cameraErrorMessage(error));
    }
  }, [stopCamera]);

  useEffect(() => {
    void startCamera();
  }, [startCamera]);

  useEffect(() => {
    const video = previewVideo;
    const stream = streamRef.current;
    if (!video || !stream || video.srcObject === stream) return;

    const runId = ++runIdRef.current;
    cameraStartAbortRef.current?.abort();
    const abortController = new AbortController();
    cameraStartAbortRef.current = abortController;
    setCameraState('starting');
    setCameraError('');
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.srcObject = stream;

    void (async () => {
      await video.play();
      await waitForVideoReady(video, abortController.signal);
      const track = stream.getVideoTracks()[0];
      if (!video.videoWidth || !video.videoHeight || !track || track.readyState !== 'live' || track.muted) {
        throw new Error('The camera started but is not providing live video frames. Retry the camera.');
      }
      if (
        runIdRef.current !== runId
        || !mountedRef.current
        || videoRef.current !== video
      ) return;
      if (cameraStartAbortRef.current === abortController) cameraStartAbortRef.current = null;
      setCameraState('running');
    })().catch((error: unknown) => {
      if (runIdRef.current !== runId || abortController.signal.aborted) return;
      console.error('Virtual Try-On preview reattachment failed:', error);
      if (cameraStartAbortRef.current === abortController) cameraStartAbortRef.current = null;
      stopCamera();
      setCameraError(cameraErrorMessage(error));
    });

    return () => {
      abortController.abort();
      if (cameraStartAbortRef.current === abortController) cameraStartAbortRef.current = null;
    };
  }, [previewVideo, stopCamera]);

  useEffect(() => {
    if (cameraState !== 'running') return;
    const video = videoRef.current;
    const stream = streamRef.current;
    const track = stream?.getVideoTracks()[0];
    if (
      !video
      || !stream
      || !track
      || video.srcObject !== stream
      || !video.videoWidth
      || !video.videoHeight
      || track.muted
    ) {
      stopCamera();
      setCameraError('The camera started but is not providing live video frames. Retry the camera.');
      return;
    }

    let failed = false;
    let lastCurrentTime = video.currentTime;
    let lastFrameCount = video.getVideoPlaybackQuality?.().totalVideoFrames ?? 0;
    let lastProgressAt = performance.now();
    let blankFrameSamples = 0;
    let previousPixels: Uint8ClampedArray | null = null;
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 32;
    sampleCanvas.height = 18;
    const sampleContext = sampleCanvas.getContext('2d', { willReadFrequently: true });
    const failPreview = (message: string) => {
      if (failed) return;
      failed = true;
      stopCamera();
      setCameraError(message);
    };
    const onTrackEnded = () => failPreview('The camera stopped sending video. Retry to start it again.');
    const onTrackMuted = () => failPreview('The camera is not sending live video. Check camera access and retry.');
    const onVideoError = () => failPreview('The live camera preview failed. Retry the camera.');
    const checkFrames = () => {
      if (
        videoRef.current !== video
        || video.srcObject !== stream
        || !stream.active
        || track.readyState !== 'live'
        || track.muted
        || !video.videoWidth
        || !video.videoHeight
      ) {
        failPreview('The camera stopped sending video. Retry to start it again.');
        return;
      }
      const currentTime = video.currentTime;
      const frameCount = video.getVideoPlaybackQuality?.().totalVideoFrames ?? lastFrameCount;
      if (currentTime > lastCurrentTime || frameCount > lastFrameCount) {
        lastCurrentTime = currentTime;
        lastFrameCount = frameCount;
        lastProgressAt = performance.now();
      } else if (performance.now() - lastProgressAt > 3_000) {
        failPreview('The camera preview is not receiving live frames. Retry the camera.');
        return;
      }
      if (sampleContext) {
        try {
          sampleContext.drawImage(video, 0, 0, sampleCanvas.width, sampleCanvas.height);
          const pixels = sampleContext.getImageData(0, 0, sampleCanvas.width, sampleCanvas.height).data;
          let luminanceTotal = 0;
          let changedPixels = 0;
          for (let index = 0; index < pixels.length; index += 4) {
            const luminance = (pixels[index] + pixels[index + 1] + pixels[index + 2]) / 3;
            luminanceTotal += luminance;
            if (
              previousPixels
              && (
                Math.abs(pixels[index] - previousPixels[index]) > 12
                || Math.abs(pixels[index + 1] - previousPixels[index + 1]) > 12
                || Math.abs(pixels[index + 2] - previousPixels[index + 2]) > 12
              )
            ) {
              changedPixels += 1;
            }
          }
          const averageLuminance = luminanceTotal / (pixels.length / 4);
          blankFrameSamples = averageLuminance < 5.5 && changedPixels < 2
            ? blankFrameSamples + 1
            : 0;
          previousPixels = new Uint8ClampedArray(pixels);
          if (blankFrameSamples >= 6) {
            console.error('Virtual Try-On camera is returning a static, nearly black image.', {
              trackLabel: track.label,
              settings: track.getSettings(),
              averageLuminance,
              changedPixels,
            });
            failPreview(
              'The camera is active but returning a blank or very dark image. Check its privacy shutter or choose another camera, then retry.',
            );
          }
        } catch (error) {
          console.warn('Virtual Try-On could not inspect camera frame content.', error);
          sampleContext.clearRect(0, 0, sampleCanvas.width, sampleCanvas.height);
        }
      }
    };
    const frameCheckInterval = window.setInterval(checkFrames, 500);
    track.addEventListener('ended', onTrackEnded);
    track.addEventListener('mute', onTrackMuted);
    video.addEventListener('error', onVideoError);

    return () => {
      window.clearInterval(frameCheckInterval);
      track.removeEventListener('ended', onTrackEnded);
      track.removeEventListener('mute', onTrackMuted);
      video.removeEventListener('error', onVideoError);
    };
  }, [cameraState, previewVideo, stopCamera]);

  useEffect(() => {
    let active = true;
    let tracker: FaceLandmarker | null = null;
    const trackingTimeout = window.setTimeout(() => {
      if (!active) return;
      setFaceTrackingStatus('unavailable');
      setFaceTrackingError('Face tracking is taking too long to start. Check your connection and retry.');
    }, 15_000);
    setFaceLandmarkerInitialized(false);
    setFaceTrackingError('');
    setFaceTrackingStatus('loading');

    const loadFaceLandmarker = async () => {
      const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
      try {
        tracker = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: FACE_LANDMARKER_MODEL_URL, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numFaces: 1,
          outputFacialTransformationMatrixes: true,
          outputFaceBlendshapes: true,
        });
      } catch (gpuError) {
        if (!active) return;
        console.warn('Virtual Try-On GPU face tracking unavailable; using CPU.', gpuError);
        tracker = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: FACE_LANDMARKER_MODEL_URL, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numFaces: 1,
          outputFacialTransformationMatrixes: true,
          outputFaceBlendshapes: true,
        });
      }

      if (!active) {
        tracker.close();
        tracker = null;
        return;
      }
      window.clearTimeout(trackingTimeout);
      faceLandmarkerRef.current = tracker;
      tracker = null;
      setFaceTrackingError('');
      setFaceLandmarkerInitialized(true);
      setFaceTrackingStatus('searching');
    };

    void loadFaceLandmarker().catch((error: unknown) => {
      if (!active) return;
      window.clearTimeout(trackingTimeout);
      console.error('Virtual Try-On face tracking could not start.', error);
      setFaceTrackingError('Face tracking could not load. Check your connection, then retry.');
      setFaceTrackingStatus('unavailable');
    });

    return () => {
      active = false;
      window.clearTimeout(trackingTimeout);
      tracker?.close();
      faceLandmarkerRef.current?.close();
      faceLandmarkerRef.current = null;
    };
  }, [faceTrackerRetryAttempt]);

  useEffect(() => {
    const video = videoRef.current;
    if (cameraState !== 'running' || !video?.videoWidth || !video.videoHeight || !faceLandmarkerInitialized) {
      setFacePlacement(null);
      return;
    }

    let active = true;
    let animationFrame = 0;
    const tracker = faceLandmarkerRef.current;
    if (!tracker) {
      setFaceTrackingStatus('unavailable');
      setFaceTrackingError('The face tracker is not ready. Retry to initialize it again.');
      return;
    }
    let lastVideoTime = -1;
    let lastDetectionTime = 0;
    let lastFaceDetectionState: boolean | null = null;
    let smoothedPlacement: FacePlacement | null = null;
    const placementFilters = new Map<string, OneEuroFilter>();
    const detectionInterval = window.matchMedia('(max-width: 640px)').matches ? 40 : 33;
    const filterValue = (key: string, value: number, time: number) => {
      let filter = placementFilters.get(key);
      if (!filter) {
        filter = new OneEuroFilter();
        placementFilters.set(key, filter);
      }
      return filter.filter(value, time);
    };
    const smoothPoint = (key: string, point: Point, time: number): Point => ({
      x: filterValue(`${key}.x`, point.x, time),
      y: filterValue(`${key}.y`, point.y, time),
    });
    setFaceTrackingStatus('searching');

    const detect = (timestamp: number) => {
      if (!active) return;
      if (
        video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
        && video.currentTime !== lastVideoTime
        && timestamp - lastDetectionTime >= detectionInterval
      ) {
        lastVideoTime = video.currentTime;
        lastDetectionTime = timestamp;
        try {
          const result = tracker.detectForVideo(video, timestamp);
          const landmarks = result.faceLandmarks[0] ?? [];
          const blinkScore = (result.faceBlendshapes[0]?.categories ?? [])
            .filter((category) => category.categoryName.includes('eyeBlink'))
            .reduce((maximum, category) => Math.max(maximum, category.score), 0);
          const nextPlacement = getFacePlacement(
            landmarks,
            result.facialTransformationMatrixes[0]?.data
              ? Array.from(result.facialTransformationMatrixes[0].data)
              : null,
            blinkScore > 0.5,
          );
          if (lastFaceDetectionState !== Boolean(nextPlacement)) {
            lastFaceDetectionState = Boolean(nextPlacement);
            console.info('Virtual Try-On face tracking state changed:', {
              status: nextPlacement ? 'face-detected' : 'searching',
              landmarkCount: landmarks.length,
              videoWidth: video.videoWidth,
              videoHeight: video.videoHeight,
            });
          }
          smoothedPlacement = nextPlacement ? {
            ...nextPlacement,
            leftEye: smoothPoint('leftEye', nextPlacement.leftEye, timestamp),
            rightEye: smoothPoint('rightEye', nextPlacement.rightEye, timestamp),
            leftIris: nextPlacement.eyeBlink && smoothedPlacement
              ? smoothedPlacement.leftIris
              : smoothPoint('leftIris', nextPlacement.leftIris, timestamp),
            rightIris: nextPlacement.eyeBlink && smoothedPlacement
              ? smoothedPlacement.rightIris
              : smoothPoint('rightIris', nextPlacement.rightIris, timestamp),
            noseBridge: smoothPoint('noseBridge', nextPlacement.noseBridge, timestamp),
            noseTip: smoothPoint('noseTip', nextPlacement.noseTip, timestamp),
            faceLeft: smoothPoint('faceLeft', nextPlacement.faceLeft, timestamp),
            faceRight: smoothPoint('faceRight', nextPlacement.faceRight, timestamp),
            faceContour: nextPlacement.faceContour.map((point, index) =>
              smoothPoint(`contour.${index}`, point, timestamp)),
            irisDistance: nextPlacement.eyeBlink && smoothedPlacement
              ? smoothedPlacement.irisDistance
              : filterValue('irisDistance', nextPlacement.irisDistance, timestamp),
            poseRotation: nextPlacement.poseRotation ? {
              pitch: filterValue('pose.pitch', nextPlacement.poseRotation.pitch, timestamp),
              yaw: filterValue('pose.yaw', nextPlacement.poseRotation.yaw, timestamp),
              roll: filterValue('pose.roll', nextPlacement.poseRotation.roll, timestamp),
            } : null,
          } : null;
          if (!nextPlacement) placementFilters.clear();
          setFacePlacement(smoothedPlacement);
          setFaceTrackingStatus(smoothedPlacement ? 'tracking' : 'searching');
        } catch (error) {
          console.error('Virtual Try-On face tracking error:', error);
          tracker.close();
          faceLandmarkerRef.current = null;
          smoothedPlacement = null;
          setFacePlacement(null);
          setFaceTrackingError('Face tracking stopped unexpectedly. Retry to restart it.');
          setFaceTrackingStatus('unavailable');
          return;
        }
      }
      animationFrame = window.requestAnimationFrame(detect);
    };

    animationFrame = window.requestAnimationFrame(detect);
    return () => {
      active = false;
      window.cancelAnimationFrame(animationFrame);
    };
  }, [cameraState, faceLandmarkerInitialized]);

  const selectProduct = (productId: string) => {
    const selected = availableProducts.find((item) => item.id === productId);
    if (!selected || selected.id === product.id) return;
    setCapturedPhoto(null);
    setPhotoError('');
    setShareNotice('');
    setSearchParams(buildVirtualTryOnParams(selected), { replace: true });
  };

  const useLiveCamera = () => {
    if (cameraState === 'running' || cameraState === 'starting') return;
    stopCamera();
    setCameraError('');
    setPhotoError('');
    setCapturedPhoto(null);
    void startCamera(selectedCameraId || undefined);
  };

  const changeCameraDevice = (deviceId: string) => {
    if (!deviceId || deviceId === selectedCameraId) return;
    setSelectedCameraId(deviceId);
    stopCamera();
    setCameraError('');
    void startCamera(deviceId);
  };

  const capturePhoto = async () => {
    setPhotoError('');
    setShareNotice('');
    const cameraCanvas = cameraCanvasRef.current;
    const frameCanvas = frameCanvasRef.current;
    if (!framePhotoReady || !cameraCanvas || !frameCanvas) {
      setPhotoError('The frame photo is still being prepared. Wait a moment before capturing.');
      return;
    }
    if (!previewReady || !facePlacement) {
      setPhotoError('Center your face in the camera and wait for the frame to align before capturing.');
      return;
    }

    try {
      const canvas = document.createElement('canvas');
      canvas.width = cameraCanvas.width;
      canvas.height = cameraCanvas.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Photo capture is not available in this browser.');
      context.drawImage(cameraCanvas, 0, 0, canvas.width, canvas.height);
      context.drawImage(frameCanvas, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((result) => {
          if (result) resolve(result);
          else reject(new Error('The photo could not be encoded.'));
        }, 'image/png');
      });
      const safeCode = product.frameCode.replace(/[^A-Za-z0-9-]/g, '-');
      setCapturedPhoto({
        dataUrl: canvas.toDataURL('image/png'),
        file: new File([blob], `${safeCode}-virtual-try-on.png`, { type: 'image/png' }),
      });
    } catch (error) {
      console.error('Virtual Try-On photo capture error:', error);
      setPhotoError(formatFirebaseError(error, 'The photo could not be captured. Please try again.'));
    }
  };

  const shareOnWhatsApp = async () => {
    if (!capturedPhoto) return;
    setPhotoError('');
    setShareNotice('');
    const message = [
      `Virtual Try-On: ${product.name} (${product.frameCode})`,
      `Frame-only price: ${formatInr(product.frameOnlyPriceInr)}`,
      'Preview from Eye Metro Optics.',
    ].join('\n');

    try {
      if (
        typeof navigator.share === 'function'
        && typeof navigator.canShare === 'function'
        && navigator.canShare({ files: [capturedPhoto.file] })
      ) {
        await navigator.share({
          files: [capturedPhoto.file],
          title: `${product.name} — Eye Metro Optics`,
          text: message,
        });
        return;
      }

      const download = document.createElement('a');
      download.href = capturedPhoto.dataUrl;
      download.download = capturedPhoto.file.name;
      document.body.appendChild(download);
      download.click();
      download.remove();
      window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
      setShareNotice('Photo downloaded. Attach it to the WhatsApp message to share the image.');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      console.error('Virtual Try-On share error:', error);
      setPhotoError(formatFirebaseError(error, 'The photo could not be shared. Please download it and try again.'));
    }
  };

  const retryFramePhoto = () => {
    framePhotoRef.current = null;
    setFramePhotoReady(false);
    setFramePhotoError('');
    setFramePhotoRetryAttempt((attempt) => attempt + 1);
  };

  const retryFaceTracking = () => {
    setFacePlacement(null);
    setFaceTrackingError('');
    setFrameRenderError('');
    renderErrorShownRef.current = false;
    setFaceTrackingStatus('loading');
    setFaceTrackerRetryAttempt((attempt) => attempt + 1);
  };

  return (
    <main className="container-editorial py-8 sm:py-12">
      <BackLink to={backTo} label={backTo === '/eyewear' ? 'Back to frames' : 'Back'} />

      <header className="mx-auto mt-5 flex w-full max-w-[380px] items-end justify-between gap-3 sm:max-w-[400px]">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-bronze-700">
            Live Virtual Try-On
          </p>
          <h1 className="font-display mt-1 text-2xl font-semibold text-charcoal-950 sm:text-3xl">
            See a frame on your face
          </h1>
        </div>
        <span className="shrink-0 rounded-full border border-ivory-300 bg-white px-3 py-1.5 text-[11px] text-charcoal-600">
          {cameraState === 'running'
            ? 'Live'
            : cameraState === 'starting' ? 'Connecting…' : 'Camera off'}
        </span>
      </header>

      <section className="mx-auto mt-4 w-full max-w-[380px] sm:max-w-[400px]" aria-label="Virtual Try-On camera">
        <div className="relative aspect-[3/4] overflow-hidden rounded-[1.75rem] border border-charcoal-800 bg-charcoal-950 shadow-[0_20px_60px_-32px_rgba(26,23,20,0.75)]">
          <video
            ref={attachVideoElement}
            className="pointer-events-none absolute h-px w-px opacity-0"
            autoPlay
            playsInline
            muted
            aria-label="Live camera source for virtual try-on"
          />
          <canvas
            ref={cameraCanvasRef}
            aria-hidden="true"
            className="absolute inset-0 h-full w-full"
          />
          <canvas
            ref={frameCanvasRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[1] bg-[radial-gradient(ellipse_at_center,transparent_58%,rgba(16,14,12,0.2)_100%)]"
          />
          {!previewReady ? (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-charcoal-950/75 px-6 text-center backdrop-blur-sm">
              <p className="text-sm text-ivory-100">
                {cameraState === 'starting'
                  ? 'Opening your camera…'
                  : 'Camera is off. Start Virtual Try-On to continue.'}
              </p>
            </div>
          ) : null}
          {previewReady && framePhotoError ? (
            <div role="alert" className="absolute inset-x-4 bottom-4 z-10 rounded-2xl bg-charcoal-950/85 px-4 py-3 text-center text-xs leading-relaxed text-white backdrop-blur">
              <p>{framePhotoError}</p>
              <button
                type="button"
                onClick={retryFramePhoto}
                className="mt-2 rounded-full border border-white/50 px-3 py-1.5 font-semibold hover:bg-white/10"
              >
                Retry frame photo
              </button>
            </div>
          ) : null}
          {previewReady && !framePhotoReady && !framePhotoError ? (
            <p role="status" className="absolute left-1/2 top-4 z-10 -translate-x-1/2 rounded-full bg-charcoal-950/65 px-3 py-1.5 text-center text-[11px] text-white backdrop-blur">
              Preparing frame photo…
            </p>
          ) : null}
          {previewReady && !framePhotoError && !frameRenderError && faceTrackingStatus !== 'unavailable' ? (
            <div
              aria-hidden={faceTrackingStatus === 'tracking'}
              className={`pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity duration-500 ${
                faceTrackingStatus === 'searching' || faceTrackingStatus === 'loading'
                  ? 'opacity-100'
                  : 'opacity-0'
              }`}
            >
              <div className="relative h-[52%] w-[70%] rounded-[48%] border border-white/65 shadow-[0_0_0_999px_rgba(10,9,8,0.08)]">
                <span className="absolute left-1/2 top-[42%] h-2 w-2 -translate-x-1/2 rounded-full bg-white/80 shadow-[0_0_16px_rgba(255,255,255,0.8)]" />
              </div>
              <span className="absolute bottom-[9%] rounded-full bg-charcoal-950/55 px-3 py-1.5 text-[11px] text-white backdrop-blur">
                {faceTrackingStatus === 'loading'
                  ? 'Starting face tracking…'
                  : 'Looking for face—face a light source'}
              </span>
            </div>
          ) : null}
          {previewReady && (faceTrackingStatus === 'unavailable' || frameRenderError) ? (
            <div role="alert" className="absolute inset-x-4 bottom-4 z-10 rounded-xl bg-red-950/85 px-4 py-3 text-center text-xs text-white backdrop-blur">
              <p>{frameRenderError || faceTrackingError || 'Face tracking could not start.'}</p>
              <button
                type="button"
                onClick={retryFaceTracking}
                className="mt-2 rounded-full border border-white/60 px-3 py-1.5 font-semibold hover:bg-white/10"
              >
                Retry face tracking
              </button>
            </div>
          ) : null}
        </div>

        <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-ivory-300 bg-white px-3 py-2.5">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-charcoal-500">
              Approximate fit guidance
            </p>
            <p className="mt-0.5 truncate text-xs text-charcoal-600">
              {getFrameSizeLabel(selectedFrameSize)} frame · not a sizing measurement
            </p>
          </div>
          <span className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ${
            approximateFit === 'Good Fit'
              ? 'bg-emerald-100 text-emerald-900'
              : approximateFit === 'Align your face'
                ? 'bg-ivory-100 text-charcoal-700'
                : 'bg-amber-100 text-amber-900'
          }`}>
            {approximateFit}
          </span>
        </div>

        <div className="mt-3 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Available frames">
          {availableProducts.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={item.id === product.id}
              aria-label={`Try ${item.frameCode}, ${item.name}`}
              onClick={() => selectProduct(item.id)}
              className={`w-[5.5rem] shrink-0 rounded-xl border p-1.5 text-left transition ${
                item.id === product.id
                  ? 'border-[#1A1714] bg-[#FCFBF8] ring-1 ring-[#1A1714] shadow-sm'
                  : 'border-ivory-300 bg-white hover:border-charcoal-500'
              }`}
            >
              <img
                src={item.images.find((image) => image.isPrimary)?.imageUrl ?? item.images[0]?.imageUrl}
                alt=""
                className="h-12 w-full rounded-lg bg-[#F3ECE0] object-contain"
              />
              <span className="mt-1 block truncate text-[10px] font-semibold text-charcoal-800">
                {item.frameCode}
              </span>
              <span className="block truncate text-[9px] text-charcoal-500">{item.name}</span>
            </button>
          ))}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!previewReady || !facePlacement || !framePhotoReady}
            onClick={() => void capturePhoto()}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-bronze-700 px-3 text-sm font-semibold text-white hover:bg-bronze-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Camera className="h-4 w-4" />
            Snapshot
          </button>
          <button
            type="button"
            disabled={!capturedPhoto}
            onClick={() => void shareOnWhatsApp()}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#14532D] px-3 text-sm font-semibold text-white hover:bg-[#0F3F22] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Share
          </button>
        </div>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          {previewReady ? (
            <button
              type="button"
              onClick={() => stopCamera()}
              className="inline-flex min-h-10 items-center gap-2 rounded-full border border-ivory-300 bg-white px-4 text-xs font-semibold text-charcoal-800 hover:bg-ivory-100"
            >
              <CameraOff className="h-4 w-4" />
              Stop camera
            </button>
          ) : (
            <button
              type="button"
              disabled={cameraState === 'starting'}
              onClick={useLiveCamera}
              className="inline-flex min-h-10 items-center gap-2 rounded-full bg-charcoal-900 px-4 text-xs font-semibold text-white hover:bg-charcoal-800 disabled:opacity-60"
            >
              <Camera className="h-4 w-4" />
              {cameraState === 'starting' ? 'Starting camera…' : cameraError ? 'Retry camera' : 'Start camera'}
            </button>
          )}
          {cameraDevices.length > 1 ? (
            <button
              type="button"
              onClick={() => {
                const currentIndex = cameraDevices.findIndex((device) => device.deviceId === selectedCameraId);
                const nextDevice = cameraDevices[(currentIndex + 1) % cameraDevices.length];
                if (nextDevice) changeCameraDevice(nextDevice.deviceId);
              }}
              className="inline-flex min-h-10 items-center gap-2 rounded-full border border-ivory-300 bg-white px-4 text-xs font-semibold text-charcoal-800 hover:bg-ivory-100"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Flip camera
            </button>
          ) : null}
          <Link
            to="/eyewear"
            className="inline-flex min-h-10 items-center rounded-full border border-ivory-300 bg-white px-4 text-xs font-semibold text-charcoal-800 hover:bg-ivory-100"
          >
            Exit try-on
          </Link>
        </div>

        {cameraError ? (
          <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {cameraError}
          </p>
        ) : null}
        {framePhotoError ? (
          <p role="alert" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900">
            {framePhotoError}
          </p>
        ) : null}
        {productError ? (
          <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {productError}
          </p>
        ) : null}
        {photoError ? (
          <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {photoError}
          </p>
        ) : null}
        {shareNotice ? <p role="status" className="mt-3 text-center text-xs text-sage-800">{shareNotice}</p> : null}
      </section>

      <section className="mx-auto mt-5 grid w-full max-w-[380px] gap-3 sm:max-w-[400px] sm:grid-cols-2">
        <div className="rounded-2xl border border-ivory-300 bg-white p-4">
          <div className="flex items-center gap-3">
            <img
              src={productImageUrl}
              alt={`${product.name} product reference`}
              className="h-16 w-20 shrink-0 rounded-xl border border-ivory-200 bg-ivory-100 object-contain"
            />
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-bronze-700">
                {product.frameCode} · {product.frameShape}
              </p>
              <h2 className="font-display mt-1 truncate text-base font-semibold leading-tight text-charcoal-950">
                {product.name}
              </h2>
              <p className="mt-1 text-sm font-semibold text-charcoal-900">
                {formatInr(product.frameOnlyPriceInr)}
                <span className="ml-1 text-[10px] font-normal text-charcoal-500">frame only</span>
              </p>
            </div>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-charcoal-600">
            {getFrameFitTip(product.frameShape)} This on-camera fit estimate is approximate.
          </p>
        </div>

        {capturedPhoto ? (
          <div className="rounded-2xl border border-ivory-300 bg-white p-4">
            <h2 className="font-display text-base font-semibold text-charcoal-950">Captured preview</h2>
            <img
              src={capturedPhoto.dataUrl}
              alt={`Virtual try-on preview with ${product.name}`}
              className="mt-2 w-full rounded-xl border border-ivory-200"
            />
            <button
              type="button"
              onClick={() => {
                setCapturedPhoto(null);
                setPhotoError('');
                setShareNotice('');
              }}
              className="mt-2 inline-flex min-h-9 w-full items-center justify-center rounded-full border border-ivory-300 px-3 text-xs font-medium text-charcoal-800 hover:bg-ivory-100"
            >
              Retake snapshot
            </button>
          </div>
        ) : null}
      </section>

      <div className="mx-auto mt-4 flex w-full max-w-[380px] items-start gap-3 rounded-2xl border border-sage-600/20 bg-sage-100/60 p-4 sm:max-w-[400px]">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-sage-700" />
        <div>
          <h2 className="text-sm font-semibold text-charcoal-950">Private on-device preview</h2>
          <p className="mt-1 text-xs leading-relaxed text-charcoal-600">
            Camera tracking and face alignment stay on this device. A snapshot is shared only when you choose to send it.
          </p>
        </div>
      </div>
    </main>
  );
}
