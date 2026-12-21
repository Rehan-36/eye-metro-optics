import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Camera, CameraOff, Download, LoaderCircle, Pause, Play, RefreshCw, ShieldCheck } from 'lucide-react';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import * as THREE from 'three';
import {
  EyewearTryOnEngine,
  getFrameGlbAsset,
  getFramePngAsset,
  isPngFileUrl,
  ShowroomTryOnFallback,
  type EyewearTryOnAsset,
  type EyewearTryOnFrame,
} from '@/components/eyewear/EyewearTryOnEngine';
import { BackLink } from '@/components/ui/BackLink';
import { isFirebaseConfigured } from '@/lib/firebase';
import { logFirebaseError } from '@/lib/firebase-error';
import { subscribePublishedFrameProducts } from '@/lib/frames';
import {
  discardCachedVirtualTryOnGlb,
  disposeCachedVirtualTryOnGlbs,
  loadCachedVirtualTryOnGlb,
} from '@/lib/virtualTryOn';
import { buildVirtualTryOnParams, formatInr } from '@/lib/utils';
import type { FrameSize, Product } from '@/types/eyewear';
import type { GlbVirtualTryOnAsset, VirtualTryOnVector3 } from '@/types/virtualTryOn';

type CameraState = 'stopped' | 'starting' | 'running' | 'error';
type TrackerState = 'idle' | 'loading' | 'searching' | 'tracking' | 'error';
type AssetState = 'idle' | 'loading' | 'ready' | 'error';

interface CapturedPhoto {
  dataUrl: string;
  file: File;
}

interface SmoothValue {
  value: number;
  initialized: boolean;
}

interface LoadedGlb {
  root: THREE.Group;
  bridgeOffset: THREE.Vector3;
}

interface FacePose {
  eyeLeft: { x: number; y: number };
  eyeRight: { x: number; y: number };
  bridge: { x: number; y: number };
  eyeDistance: number;
  yaw: number;
  pitch: number;
  roll: number;
  faceWidth: number;
}

type DetectedFaceLandmarks = ReturnType<FaceLandmarker['detectForVideo']>['faceLandmarks'];

interface PrimaryFace {
  index: number;
  landmarks: DetectedFaceLandmarks[number];
}

type FaceOccluder = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

const MEDIAPIPE_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm';
const FACE_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const CANVAS_WIDTH = 640;
const CANVAS_HEIGHT = 853;
const DEFAULT_VTO_OFFSET_Y = 0.02;
const FACE_OVAL_LANDMARKS = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288,
  397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
  172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];

function smooth(current: SmoothValue, next: number, factor = 0.25): number {
  if (!current.initialized) {
    current.initialized = true;
    current.value = next;
  } else {
    current.value += (next - current.value) * factor;
  }
  return current.value;
}

function selectPrimaryFace(faces: DetectedFaceLandmarks): PrimaryFace | null {
  let primary: PrimaryFace | null = null;
  let widestFace = 0;
  faces.forEach((landmarks, index) => {
    const leftTemple = landmarks[234];
    const rightTemple = landmarks[454];
    if (!leftTemple || !rightTemple) return;
    const width = Math.hypot(
      rightTemple.x - leftTemple.x,
      rightTemple.y - leftTemple.y,
    );
    if (width > widestFace) {
      widestFace = width;
      primary = { index, landmarks };
    }
  });
  return primary;
}

function withTimeout<T>(promise: Promise<T>, milliseconds: number, message: string): Promise<T> {
  let timeoutId = 0;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = window.setTimeout(() => reject(new Error(message)), milliseconds);
  });
  return Promise.race([promise, timeout]).finally(() => window.clearTimeout(timeoutId));
}

function waitForVideoDimensions(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0 && video.videoHeight > 0) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener('loadedmetadata', checkReady);
      video.removeEventListener('loadeddata', checkReady);
      video.removeEventListener('resize', checkReady);
      video.removeEventListener('error', onError);
    };
    const checkReady = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        cleanup();
        resolve();
      }
    };
    const onError = () => {
      cleanup();
      reject(new Error('The camera did not provide usable video dimensions.'));
    };
    video.addEventListener('loadedmetadata', checkReady);
    video.addEventListener('loadeddata', checkReady);
    video.addEventListener('resize', checkReady);
    video.addEventListener('error', onError);
    checkReady();
  });
}

interface VideoCrop {
  sourceX: number;
  sourceY: number;
  sourceWidth: number;
  sourceHeight: number;
}

function getVideoCoverCrop(
  videoWidth: number,
  videoHeight: number,
  targetWidth: number,
  targetHeight: number,
): VideoCrop {
  const targetAspect = targetWidth / targetHeight;
  const sourceAspect = videoWidth / videoHeight;
  if (sourceAspect > targetAspect) {
    const sourceWidth = videoHeight * targetAspect;
    return {
      sourceX: (videoWidth - sourceWidth) / 2,
      sourceY: 0,
      sourceWidth,
      sourceHeight: videoHeight,
    };
  }
  const sourceHeight = videoWidth / targetAspect;
  return {
    sourceX: 0,
    sourceY: (videoHeight - sourceHeight) / 2,
    sourceWidth: videoWidth,
    sourceHeight,
  };
}

function drawMirroredVideoCover(
  context: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  width: number,
  height: number,
  filter = 'none',
): void {
  const videoWidth = video.videoWidth;
  const videoHeight = video.videoHeight;
  const crop = getVideoCoverCrop(videoWidth, videoHeight, width, height);
  context.save();
  context.filter = filter;
  context.translate(width, 0);
  context.scale(-1, 1);
  context.drawImage(
    video,
    crop.sourceX,
    crop.sourceY,
    crop.sourceWidth,
    crop.sourceHeight,
    0,
    0,
    width,
    height,
  );
  context.restore();
}

function drawPngFrame(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  pose: FacePose,
  scale: number,
  offsetX: number,
  offsetY: number,
): void {
  if (canvas.width !== CANVAS_WIDTH) canvas.width = CANVAS_WIDTH;
  if (canvas.height !== CANVAS_HEIGHT) canvas.height = CANVAS_HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  if (!image.naturalWidth || !image.naturalHeight || pose.faceWidth <= 0) return;
  const width = pose.faceWidth * scale;
  const height = width * image.naturalHeight / image.naturalWidth;
  context.save();
  context.translate(pose.bridge.x + offsetX * width, pose.bridge.y - offsetY * width);
  context.rotate(pose.roll);
  context.drawImage(image, -width / 2, -height / 2, width, height);
  context.restore();
}

function faceRotationFromMatrix(data: ArrayLike<number> | undefined): THREE.Euler | null {
  if (!data || data.length !== 16) return null;
  const values = Array.from(data);
  if (!values.every(Number.isFinite)) return null;
  const matrix = new THREE.Matrix4().fromArray(values);
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  matrix.decompose(position, quaternion, scale);
  return new THREE.Euler().setFromQuaternion(quaternion, 'YXZ');
}

function createFaceOccluder(): FaceOccluder {
  const geometry = new THREE.BufferGeometry();
  const vertexCount = FACE_OVAL_LANDMARKS.length + 1;
  const positions = new Float32Array(vertexCount * 3);
  const indices: number[] = [];
  for (let index = 0; index < FACE_OVAL_LANDMARKS.length; index += 1) {
    indices.push(0, index + 1, ((index + 1) % FACE_OVAL_LANDMARKS.length) + 1);
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  const material = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthTest: true,
    depthWrite: true,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  mesh.visible = false;
  return mesh;
}

function updateFaceOccluder(
  mesh: FaceOccluder | null,
  landmarks: ReturnType<FaceLandmarker['detectForVideo']>['faceLandmarks'][number],
  mapPoint: (point: { x: number; y: number }) => { x: number; y: number },
  eyeDistance: number,
): void {
  if (!mesh) return;
  const position = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  let centerX = 0;
  let centerY = 0;
  let centerZ = 0;
  const contour = FACE_OVAL_LANDMARKS.map((landmarkIndex) => {
    const landmark = landmarks[landmarkIndex];
    const point = mapPoint(landmark);
    const z = Number.isFinite(landmark.z) ? -landmark.z * eyeDistance : 0;
    centerX += point.x;
    centerY += point.y;
    centerZ += z;
    return { ...point, z };
  });
  centerX /= contour.length;
  centerY /= contour.length;
  centerZ /= contour.length;
  position.setXYZ(0, centerX - CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 - centerY, centerZ);
  contour.forEach((point, index) => {
    position.setXYZ(index + 1, point.x - CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 - point.y, point.z);
  });
  position.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
  mesh.visible = true;
}

function getFrameSize(product: Product): FrameSize {
  if (product.frameSize) return product.frameSize;
  if (product.audience === 'KIDS' || product.dimensions.frameWidthMm <= 132) return 'SMALL';
  if (product.dimensions.frameWidthMm >= 145) return 'LARGE';
  return 'MEDIUM';
}

function getSelectedProduct(searchParams: URLSearchParams, products: Product[]): Product | null {
  const id = searchParams.get('productId')?.trim();
  const code = searchParams.get('frameCode')?.trim()
    || searchParams.get('frame')?.trim();
  if (id) return products.find((item) => item.id === id) ?? null;
  if (code) {
    const normalizedCode = code.toUpperCase();
    return products.find((item) => item.frameCode.trim().toUpperCase() === normalizedCode) ?? null;
  }
  return null;
}

function getPrimaryImage(product: Product): string {
  return product.images.find((image) => image.isPrimary)?.imageUrl
    ?? product.images[0]?.imageUrl
    ?? '';
}

function toTryOnFrame(product: Product): EyewearTryOnFrame {
  const assets = [
    ...(product.virtualTryOnAssets ?? []),
    ...(product.virtualTryOn?.assets ?? []),
  ];
  const glbAsset = assets.find((asset) => asset.kind === 'GLB' && asset.status === 'APPROVED');
  return {
    ...product,
    fitSize: getFrameSize(product),
    measurements: product.dimensions,
    vtoAssetId: product.vtoAssetId ?? glbAsset?.id ?? null,
  };
}

function vectorFromCalibration(anchor: VirtualTryOnVector3): THREE.Vector3 {
  return new THREE.Vector3(anchor.x, anchor.y, anchor.z);
}

function createNormalizedGlb(
  model: THREE.Object3D,
  calibration: GlbVirtualTryOnAsset['calibration'],
): LoadedGlb {
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model);
  const dimensions = bounds.getSize(new THREE.Vector3());
  if (!Number.isFinite(dimensions.x) || dimensions.x <= 0) {
    throw new Error('The approved GLB has no usable eyewear geometry.');
  }

  const boundsCenter = bounds.getCenter(new THREE.Vector3());
  const bridgeAnchor = calibration?.bridgeAnchor
    ? vectorFromCalibration(calibration.bridgeAnchor).applyMatrix4(model.matrixWorld)
    : boundsCenter;
  const unitScale = 1 / dimensions.x;
  const root = new THREE.Group();
  const normalizedModel = new THREE.Group();
  normalizedModel.add(model);
  normalizedModel.scale.setScalar(unitScale);
  normalizedModel.position.set(
    -boundsCenter.x * unitScale,
    -boundsCenter.y * unitScale,
    -boundsCenter.z * unitScale,
  );
  root.add(normalizedModel);
  return {
    root,
    bridgeOffset: bridgeAnchor.sub(boundsCenter).multiplyScalar(unitScale),
  };
}

function cloneGlbMaterials(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const sourceMaterials = Array.isArray(object.material) ? object.material : [object.material];
    const clonedMaterials = sourceMaterials.map((source) => {
      const material = source.clone();
      material.depthTest = true;
      material.depthWrite = true;
      if (/lens|glass|visor/i.test(material.name)) {
        material.transparent = true;
        material.opacity = Math.min(material.opacity, 0.18);
        material.depthWrite = false;
      }
      return material;
    });
    object.material = Array.isArray(object.material) ? clonedMaterials : clonedMaterials[0];
  });
}

function disposeGlbClone(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    materials.forEach((material) => material.dispose());
  });
}

export function VirtualTryOnPage() {
  const [searchParams] = useSearchParams();
  const [publishedProducts, setPublishedProducts] = useState<Product[]>([]);
  const [catalogueLoading, setCatalogueLoading] = useState(isFirebaseConfigured);
  const [catalogueError, setCatalogueError] = useState(
    isFirebaseConfigured ? '' : 'Virtual Try-On requires a connected published frame catalog.',
  );

  useEffect(() => {
    if (!isFirebaseConfigured) return undefined;
    return subscribePublishedFrameProducts(
      (products) => {
        setPublishedProducts(products);
        setCatalogueError('');
        setCatalogueLoading(false);
      },
      (error) => {
        logFirebaseError('Could not load Virtual Try-On frames', error);
        setCatalogueError('Published frames could not be loaded for Virtual Try-On. Please try again later.');
        setCatalogueLoading(false);
      },
    );
  }, []);

  const availableProducts = publishedProducts;
  const product = useMemo(
    () => getSelectedProduct(searchParams, availableProducts)
      ?? availableProducts.find((candidate) => {
        const candidateFrame = toTryOnFrame(candidate);
        return Boolean(getFrameGlbAsset(candidateFrame) ?? getFramePngAsset(candidateFrame));
      })
      ?? availableProducts[0]
      ?? null,
    [searchParams, availableProducts],
  );
  const tryOnFrames = useMemo(() => availableProducts.map(toTryOnFrame), [availableProducts]);
  const selectedFrame = useMemo(
    () => tryOnFrames.find((frame) => frame.id === product?.id)
      ?? (product ? toTryOnFrame(product) : null),
    [product, tryOnFrames],
  );
  const glbAssetForDiagnostics = useMemo(
    () => selectedFrame ? getFrameGlbAsset(selectedFrame) : null,
    [selectedFrame],
  );
  const pngFallbackAsset = useMemo(
    () => selectedFrame ? getFramePngAsset(selectedFrame) : null,
    [selectedFrame],
  );
  useEffect(() => {
    if (!import.meta.env.DEV || !selectedFrame) return;
    console.debug('[Virtual Try-On] Selected frame asset resolution.', {
      frameCode: selectedFrame.frameCode,
      glbUrl: selectedFrame.glbUrl,
      tryOnPngUrl: selectedFrame.tryOnPngUrl,
      pngUrl: selectedFrame.pngUrl,
      vtoAssetId: selectedFrame.vtoAssetId,
      status: selectedFrame.status,
      isApproved: selectedFrame.isApproved,
      selectedAssetKind: glbAssetForDiagnostics?.kind ?? pngFallbackAsset?.kind ?? null,
      selectedAssetUrl: glbAssetForDiagnostics?.url ?? pngFallbackAsset?.url ?? null,
      virtualTryOnAssets: selectedFrame.virtualTryOnAssets?.map((asset) => ({
        id: asset.id,
        kind: asset.kind,
        status: asset.status,
      })),
    });
  }, [glbAssetForDiagnostics, pngFallbackAsset, selectedFrame]);

  if (catalogueLoading || catalogueError || !availableProducts.length || !product || !selectedFrame) {
    const hasRequestedFrame = Boolean(
      searchParams.get('productId')?.trim()
      || searchParams.get('frameCode')?.trim()
      || searchParams.get('frame')?.trim(),
    );
    const message = catalogueLoading
      ? 'Loading published frames…'
      : catalogueError
        ? catalogueError
        : !availableProducts.length
          ? 'No published frames are available for Virtual Try-On yet.'
          : hasRequestedFrame
            ? 'The selected frame is no longer available in the published catalog.'
            : 'Choose a frame from the catalog to start Virtual Try-On.';
    return (
      <main className="container-editorial py-6 sm:py-8">
        <BackLink to="/eyewear" label="Back to frames" />
        <section
          aria-live={catalogueLoading ? 'polite' : undefined}
          className="mx-auto mt-5 max-w-xl rounded-2xl border border-ivory-300 bg-white p-5 text-sm text-charcoal-700"
          role={catalogueLoading ? 'status' : catalogueError ? 'alert' : 'status'}
        >
          {message}
        </section>
      </main>
    );
  }

  return (
    <>
      <EyewearTryOnEngine frame={selectedFrame}>
        {(frame, asset) => (
          <VirtualTryOnExperience
            availableProducts={tryOnFrames}
            frame={frame}
            tryOnAsset={asset}
            pngFallbackAsset={pngFallbackAsset}
          />
        )}
      </EyewearTryOnEngine>
    </>
  );
}

function VirtualTryOnExperience({
  availableProducts,
  frame,
  tryOnAsset,
  pngFallbackAsset,
}: {
  availableProducts: EyewearTryOnFrame[];
  frame: EyewearTryOnFrame;
  tryOnAsset: EyewearTryOnAsset | null;
  pngFallbackAsset: EyewearTryOnAsset | null;
}) {
  const location = useLocation();
  const [, setSearchParams] = useSearchParams();
  const requestedBackTo = (location.state as { backTo?: unknown } | null)?.backTo;
  const backTo = typeof requestedBackTo === 'string'
    && requestedBackTo.startsWith('/')
    && !requestedBackTo.startsWith('//')
    ? requestedBackTo
    : '/eyewear';

  const [cameraState, setCameraState] = useState<CameraState>('stopped');
  const [cameraStatus, setCameraStatus] = useState('Camera is off.');
  const [cameraError, setCameraError] = useState('');
  const [cameraDevices, setCameraDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [trackerState, setTrackerState] = useState<TrackerState>('idle');
  const [trackerError, setTrackerError] = useState('');
  const [paused, setPaused] = useState(false);
  const [lowLight, setLowLight] = useState(false);
  const [assetState, setAssetState] = useState<AssetState>('idle');
  const [renderMode, setRenderMode] = useState<'GLB' | 'PNG' | 'NONE'>(tryOnAsset?.kind ?? 'NONE');
  const [capturedPhoto, setCapturedPhoto] = useState<CapturedPhoto | null>(null);
  const [photoError, setPhotoError] = useState('');
  const [shareNotice, setShareNotice] = useState('');
  const [fitLabel, setFitLabel] = useState('Align your face');
  const [faceVisible, setFaceVisible] = useState(false);
  const [turnHint, setTurnHint] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const pngCanvasRef = useRef<HTMLCanvasElement>(null);
  const webglCanvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<FaceLandmarker | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const cameraStartIdRef = useRef(0);
  const lastDetectTimestampRef = useRef(0);
  const lastDetectionLogAtRef = useRef(0);
  const hasTrackedFaceRef = useRef(false);
  const trackingLostAtRef = useRef<number | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const renderCameraRef = useRef<THREE.OrthographicCamera | null>(null);
  const faceOccluderRef = useRef<FaceOccluder | null>(null);
  const pngImageRef = useRef<HTMLImageElement | null>(null);
  const loadedGlbRef = useRef<LoadedGlb | null>(null);
  const activeAssetRef = useRef<EyewearTryOnAsset | null>(null);
  const activeFrameRef = useRef<EyewearTryOnFrame | null>(null);
  const frameCountRef = useRef(0);
  const lightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const failedAssetKeyRef = useRef('');
  const activeRequestKeyRef = useRef('');
  const tryOnAssetKey = `${frame.id}:${tryOnAsset ? `${tryOnAsset.id ?? ''}:${tryOnAsset.kind}:${tryOnAsset.url}` : 'none'}`;
  const activeAssetMatchesRequest = Boolean(
    tryOnAsset
      && activeFrameRef.current?.id === frame.id
      && activeRequestKeyRef.current === tryOnAssetKey,
  );
  const assetSwapPending = cameraState === 'running'
    && Boolean(tryOnAsset)
    && !activeAssetMatchesRequest
    && failedAssetKeyRef.current !== tryOnAssetKey;
  const showAssetLoading = assetState === 'loading' || assetSwapPending;
  const smoothedRef = useRef({
    leftX: { value: 320, initialized: false },
    leftY: { value: 340, initialized: false },
    rightX: { value: 320, initialized: false },
    rightY: { value: 340, initialized: false },
    bridgeX: { value: 320, initialized: false },
    bridgeY: { value: 330, initialized: false },
    yaw: { value: 0, initialized: false },
    pitch: { value: 0, initialized: false },
    roll: { value: 0, initialized: false },
    faceWidth: { value: 0, initialized: false },
    scale: { value: 0, initialized: false },
  });

  const clearActiveAsset = useCallback(() => {
    const activeGlb = loadedGlbRef.current;
    if (activeGlb) {
      sceneRef.current?.remove(activeGlb.root);
      disposeGlbClone(activeGlb.root);
    }
    loadedGlbRef.current = null;
    activeAssetRef.current = null;
    activeFrameRef.current = null;
    activeRequestKeyRef.current = '';
    if (faceOccluderRef.current) faceOccluderRef.current.visible = false;
    const activePng = pngImageRef.current;
    if (activePng) {
      activePng.onload = null;
      activePng.onerror = null;
      activePng.src = '';
    }
    pngImageRef.current = null;
    pngCanvasRef.current?.getContext('2d')?.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    rendererRef.current?.clear();
  }, []);

  const initializeTracker = useCallback(async (runId: number) => {
    setTrackerState('loading');
    setCameraStatus('Loading face tracking…');
    const vision = await withTimeout(
      FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL),
      12000,
      'Face tracker assets timed out. Check your connection and retry.',
    ).catch((error: unknown) => {
      console.error('[Virtual Try-On] MediaPipe WASM initialization failed.', {
        loaded: false,
        wasmPath: MEDIAPIPE_WASM_URL,
        taskModelPath: FACE_LANDMARKER_MODEL_URL,
        error,
      });
      throw error;
    });
    const options = (delegate: 'GPU' | 'CPU') => ({
      baseOptions: { modelAssetPath: FACE_LANDMARKER_MODEL_URL, delegate },
      runningMode: 'VIDEO' as const,
      numFaces: 3,
      outputFacialTransformationMatrixes: true,
      minFaceDetectionConfidence: 0.55,
      minFacePresenceConfidence: 0.55,
      minTrackingConfidence: 0.55,
    });
    let gpuPromise: Promise<FaceLandmarker> | null = null;
    try {
      gpuPromise = FaceLandmarker.createFromOptions(vision, options('GPU'));
      const tracker = await withTimeout(gpuPromise, 12000, 'GPU face tracking initialization timed out.');
      if (runId !== cameraStartIdRef.current) {
        tracker.close();
        throw new Error('Camera start was cancelled.');
      }
      console.debug('[Virtual Try-On] FaceLandmarker initialized.', {
        loaded: true,
        delegate: 'GPU',
        wasmPath: MEDIAPIPE_WASM_URL,
        taskModelPath: FACE_LANDMARKER_MODEL_URL,
      });
      return tracker;
    } catch (gpuError) {
      if (runId !== cameraStartIdRef.current) throw new Error('Camera start was cancelled.');
      console.warn('[Virtual Try-On] GPU FaceLandmarker initialization failed; retrying on CPU.', {
        loaded: false,
        delegate: 'GPU',
        wasmPath: MEDIAPIPE_WASM_URL,
        taskModelPath: FACE_LANDMARKER_MODEL_URL,
        error: gpuError,
      });
      if (gpuPromise) void gpuPromise.then((tracker) => tracker.close()).catch(() => undefined);
      const cpuPromise = FaceLandmarker.createFromOptions(vision, options('CPU'));
      try {
        const tracker = await withTimeout(cpuPromise, 12000, 'Face tracking could not initialize. Retry to try again.');
        if (runId !== cameraStartIdRef.current) {
          tracker.close();
          throw new Error('Camera start was cancelled.');
        }
        console.debug('[Virtual Try-On] FaceLandmarker initialized.', {
          loaded: true,
          delegate: 'CPU',
          wasmPath: MEDIAPIPE_WASM_URL,
          taskModelPath: FACE_LANDMARKER_MODEL_URL,
        });
        return tracker;
      } catch (error) {
        console.error('[Virtual Try-On] FaceLandmarker model initialization failed on CPU.', {
          loaded: false,
          delegate: 'CPU',
          wasmPath: MEDIAPIPE_WASM_URL,
          taskModelPath: FACE_LANDMARKER_MODEL_URL,
          error,
        });
        void cpuPromise.then((tracker) => tracker.close()).catch(() => undefined);
        throw error;
      }
    }
  }, []);

  const startCamera = useCallback(async (deviceId?: string) => {
    const runId = ++cameraStartIdRef.current;
    hasTrackedFaceRef.current = false;
    trackingLostAtRef.current = null;
    Object.values(smoothedRef.current).forEach((value) => {
      value.initialized = false;
    });
    streamRef.current?.getTracks().forEach((track) => track.stop());
    trackerRef.current?.close();
    trackerRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraState('error');
      setCameraStatus('Camera access is unavailable.');
      setCameraError('Camera access requires HTTPS or localhost.');
      return;
    }

    setCameraState('starting');
    setCameraStatus('Requesting camera access…');
    setCameraError('');
    setTrackerError('');
    setPaused(false);
    try {
      const streamPromise = navigator.mediaDevices.getUserMedia({
        audio: false,
        video: deviceId
          ? { deviceId: { exact: deviceId }, width: { ideal: 960 }, height: { ideal: 1280 } }
          : { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 1280 } },
      });
      void streamPromise.then((lateStream) => {
        if (runId !== cameraStartIdRef.current) lateStream.getTracks().forEach((track) => track.stop());
      }).catch(() => undefined);
      const stream = await withTimeout(
        streamPromise,
        10000,
        'Camera startup timed out. Check camera permission and retry.',
      );
      if (runId !== cameraStartIdRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error('The camera preview is unavailable.');
      video.srcObject = stream;
      setCameraStatus('Opening camera preview…');
      await withTimeout(video.play(), 5000, 'Camera preview did not start. Retry camera access.');
      await withTimeout(
        waitForVideoDimensions(video),
        5000,
        'Camera preview opened without usable video dimensions. Retry camera access.',
      );
      setCameraState('running');
      setCameraStatus('Camera ready. Position your face in the frame.');
      setTrackerState('loading');
      setCameraDevices([]);
      setSelectedCameraId(stream.getVideoTracks()[0]?.getSettings().deviceId ?? '');
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        setCameraDevices(devices.filter((item) => item.kind === 'videoinput'));
      } catch (error) {
        console.warn('[Virtual Try-On] Could not list available cameras.', error);
      }
      try {
        const tracker = await initializeTracker(runId);
        if (runId !== cameraStartIdRef.current) {
          tracker.close();
          return;
        }
        trackerRef.current = tracker;
        setTrackerState('searching');
      } catch (error) {
        if (runId !== cameraStartIdRef.current) return;
        setTrackerState('error');
        setTrackerError(error instanceof Error ? error.message : 'Face tracking could not initialize.');
      }
    } catch (error) {
      if (runId !== cameraStartIdRef.current) return;
      console.warn('[Virtual Try-On] Camera startup failed.', error);
      cameraStartIdRef.current += 1;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
      setCameraState('error');
      setCameraStatus('Camera could not start.');
      setTrackerState('error');
      const message = error instanceof DOMException && error.name === 'NotAllowedError'
        ? 'Camera permission was denied. Allow camera access, then retry.'
        : error instanceof Error
          ? error.message
          : 'Camera could not start.';
      setCameraError(message);
      setTrackerError(message);
    }
  }, [initializeTracker]);

  useEffect(() => () => {
    cameraStartIdRef.current += 1;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
    trackerRef.current?.close();
    if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
    disposeCachedVirtualTryOnGlbs();
  }, []);

  useEffect(() => {
    if (cameraState !== 'running') return undefined;
    const canvas = webglCanvasRef.current;
    if (!canvas) return undefined;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true,
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(CANVAS_WIDTH, CANVAS_HEIGHT, false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.setClearColor(0x000000, 0);
    } catch (error) {
      console.warn('[Virtual Try-On] WebGL renderer initialization failed.', error);
      return undefined;
    }

    const scene = new THREE.Scene();
    const faceOccluder = createFaceOccluder();
    faceOccluderRef.current = faceOccluder;
    scene.add(faceOccluder);
    scene.add(new THREE.HemisphereLight('#FFFFFF', '#46392E', 2));
    const light = new THREE.DirectionalLight('#FFFFFF', 2.2);
    light.position.set(-1, 2, 4);
    scene.add(light);
    const renderCamera = new THREE.OrthographicCamera(
      -CANVAS_WIDTH / 2,
      CANVAS_WIDTH / 2,
      CANVAS_HEIGHT / 2,
      -CANVAS_HEIGHT / 2,
      0.1,
      2000,
    );
    renderCamera.position.z = 700;
    rendererRef.current = renderer;
    sceneRef.current = scene;
    renderCameraRef.current = renderCamera;

    return () => {
      clearActiveAsset();
      faceOccluder.geometry.dispose();
      faceOccluder.material.dispose();
      if (faceOccluderRef.current === faceOccluder) faceOccluderRef.current = null;
      scene.clear();
      renderer.clear();
      renderer.dispose();
      if (rendererRef.current === renderer) rendererRef.current = null;
      if (sceneRef.current === scene) sceneRef.current = null;
      renderCameraRef.current = null;
    };
  }, [cameraState, clearActiveAsset]);

  useEffect(() => {
    let active = true;
    let pendingPngImage: HTMLImageElement | null = null;

    const failAsset = () => {
      if (!active) return;
      clearActiveAsset();
      failedAssetKeyRef.current = tryOnAssetKey;
      setRenderMode('NONE');
      setAssetState('error');
    };

    const activateAsset = (
      asset: EyewearTryOnAsset,
      targetFrame: EyewearTryOnFrame,
      loadedGlb?: LoadedGlb,
      loadedPng?: HTMLImageElement,
    ) => {
      if (!active) return;
      clearActiveAsset();
      if (loadedGlb) {
        const scene = sceneRef.current;
        if (!scene) {
          disposeGlbClone(loadedGlb.root);
          failAsset();
          return;
        }
        loadedGlbRef.current = loadedGlb;
        scene.add(loadedGlb.root);
      }
      if (loadedPng) pngImageRef.current = loadedPng;
      activeAssetRef.current = asset;
      activeFrameRef.current = targetFrame;
      activeRequestKeyRef.current = tryOnAssetKey;
      failedAssetKeyRef.current = '';
      setRenderMode(asset.kind);
      setAssetState('ready');
    };

    const loadPngAsset = (asset: EyewearTryOnAsset): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
      const image = new Image();
      pendingPngImage = image;
      image.crossOrigin = 'anonymous';
      image.onload = () => {
        image.onload = null;
        image.onerror = null;
        resolve(image);
      };
      image.onerror = () => {
        image.onload = null;
        image.onerror = null;
        reject(new Error(`Could not load PNG frame ${asset.url}.`));
      };
      image.src = asset.url;
    });

    const loadGlbAsset = async (asset: Extract<EyewearTryOnAsset, { kind: 'GLB' }>) => {
      const scene = sceneRef.current;
      if (!scene) throw new Error('The 3D renderer is unavailable.');
      const gltf = await withTimeout(
        loadCachedVirtualTryOnGlb(asset.url),
        12000,
        `3D model loading timed out: ${asset.url}`,
      );
      if (!active) return;
      const clone = gltf.scene.clone(true);
      cloneGlbMaterials(clone);
      let loaded: LoadedGlb;
      try {
        loaded = createNormalizedGlb(clone, asset.calibration);
      } catch (error) {
        disposeGlbClone(clone);
        throw error;
      }
      activateAsset(asset, frame, loaded);
    };

    const loadRequestedAsset = async () => {
      if (cameraState !== 'running') {
        setRenderMode(tryOnAsset?.kind ?? 'NONE');
        setAssetState('idle');
        return;
      }
      if (!tryOnAsset) {
        clearActiveAsset();
        failedAssetKeyRef.current = '';
        setRenderMode('NONE');
        setAssetState('idle');
        return;
      }

      setAssetState('loading');
      if (tryOnAsset.kind === 'GLB') {
        try {
          await loadGlbAsset(tryOnAsset);
          return;
        } catch (error) {
          if (!active) return;
          discardCachedVirtualTryOnGlb(tryOnAsset.url);
          console.warn(`[Virtual Try-On] Could not load GLB ${tryOnAsset.url}.`, error);
          if (pngFallbackAsset?.kind === 'PNG' && isPngFileUrl(pngFallbackAsset.url)) {
            try {
              const image = await loadPngAsset(pngFallbackAsset);
              activateAsset(pngFallbackAsset, frame, undefined, image);
              return;
            } catch (pngError) {
              if (!active) return;
              console.warn(`[Virtual Try-On] Could not load PNG frame ${pngFallbackAsset.url}.`, pngError);
            }
          }
          failAsset();
          return;
        }
      }

      if (tryOnAsset.kind === 'PNG' && isPngFileUrl(tryOnAsset.url)) {
        try {
          const image = await loadPngAsset(tryOnAsset);
          activateAsset(tryOnAsset, frame, undefined, image);
        } catch (error) {
          if (!active) return;
          console.warn(`[Virtual Try-On] Could not load PNG frame ${tryOnAsset.url}.`, error);
          failAsset();
        }
        return;
      }
      failAsset();
    };

    void loadRequestedAsset();
    return () => {
      active = false;
      if (pendingPngImage && pngImageRef.current !== pendingPngImage) {
        pendingPngImage.onload = null;
        pendingPngImage.onerror = null;
        pendingPngImage.src = '';
      }
    };
  }, [cameraState, clearActiveAsset, frame, pngFallbackAsset, tryOnAssetKey]);

  const stopCamera = useCallback(() => {
    cameraStartIdRef.current += 1;
    if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
    animationFrameRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
    }
    trackerRef.current?.close();
    trackerRef.current = null;
    hasTrackedFaceRef.current = false;
    trackingLostAtRef.current = null;
    Object.values(smoothedRef.current).forEach((value) => {
      value.initialized = false;
    });
    setCameraState('stopped');
    setCameraStatus('Camera is off.');
    setTrackerState('idle');
    setFaceVisible(false);
    setLowLight(false);
    setFitLabel('Align your face');
    setPaused(false);
  }, []);

  const retryFaceTracker = useCallback(async () => {
    const stream = streamRef.current;
    if (!stream) {
      await startCamera();
      return;
    }
    const runId = cameraStartIdRef.current;
    trackerRef.current?.close();
    trackerRef.current = null;
    setTrackerState('loading');
    setTrackerError('');
    try {
      const tracker = await initializeTracker(runId);
      if (runId !== cameraStartIdRef.current || streamRef.current !== stream) {
        tracker.close();
        return;
      }
      trackerRef.current = tracker;
      setTrackerState('searching');
    } catch (error) {
      if (runId !== cameraStartIdRef.current) return;
      setTrackerState('error');
      setTrackerError(error instanceof Error ? error.message : 'Face tracking could not initialize.');
    }
  }, [initializeTracker, startCamera]);

  const derivePose = useCallback((
    landmarks: ReturnType<FaceLandmarker['detectForVideo']>['faceLandmarks'][number],
    mapPoint: (point: { x: number; y: number }) => { x: number; y: number },
    transformationMatrix?: ArrayLike<number>,
  ): FacePose => {
    const points = smoothedRef.current;
    const positionSmoothing = 0.25;
    const rotationSmoothing = 0.25;
    const mappedEyeA = mapPoint(landmarks[33]);
    const mappedEyeB = mapPoint(landmarks[263]);
    const [leftEye, rightEye] = mappedEyeA.x <= mappedEyeB.x
      ? [mappedEyeA, mappedEyeB]
      : [mappedEyeB, mappedEyeA];
    const bridgePoint = mapPoint(landmarks[168]);
    const leftX = smooth(points.leftX, leftEye.x, positionSmoothing);
    const leftY = smooth(points.leftY, leftEye.y, positionSmoothing);
    const rightX = smooth(points.rightX, rightEye.x, positionSmoothing);
    const rightY = smooth(points.rightY, rightEye.y, positionSmoothing);
    const bridgeX = smooth(points.bridgeX, bridgePoint.x, positionSmoothing);
    const bridgeY = smooth(points.bridgeY, bridgePoint.y, positionSmoothing);
    const eyeDistance = Math.hypot(rightX - leftX, rightY - leftY);
    const eyeCenterX = (leftX + rightX) / 2;
    const eyeCenterY = (leftY + rightY) / 2;
    const rawFaceWidth = Math.hypot(
      mapPoint(landmarks[454]).x - mapPoint(landmarks[234]).x,
      mapPoint(landmarks[454]).y - mapPoint(landmarks[234]).y,
    );
    const faceWidth = smooth(points.faceWidth, rawFaceWidth, positionSmoothing);
    const faceHeight = Math.max(
      Math.abs(mapPoint(landmarks[152]).y - mapPoint(landmarks[10]).y),
      1,
    );
    const rawRoll = Math.atan2(rightY - leftY, rightX - leftX);
    const rawYaw = THREE.MathUtils.clamp(
      ((bridgeX - eyeCenterX) / Math.max(eyeDistance, 1)) * 1.8,
      -0.75,
      0.75,
    );
    const rawPitch = THREE.MathUtils.clamp(
      ((bridgeY - eyeCenterY) / faceHeight - 0.12) * 1.8,
      -0.45,
      0.45,
    );
    const matrixRotation = faceRotationFromMatrix(transformationMatrix);
    return {
      eyeLeft: { x: leftX, y: leftY },
      eyeRight: { x: rightX, y: rightY },
      bridge: { x: bridgeX, y: bridgeY },
      eyeDistance,
      yaw: smooth(points.yaw, matrixRotation ? -matrixRotation.y : rawYaw, rotationSmoothing),
      pitch: smooth(points.pitch, matrixRotation?.x ?? rawPitch, rotationSmoothing),
      roll: smooth(points.roll, matrixRotation ? -matrixRotation.z : rawRoll, rotationSmoothing),
      faceWidth,
    };
  }, []);

  const renderGlbFrame = useCallback((
    pose: FacePose,
    renderFrame: EyewearTryOnFrame,
    calibration?: GlbVirtualTryOnAsset['calibration'],
  ) => {
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = renderCameraRef.current;
    const loaded = loadedGlbRef.current;
    if (!renderer || !scene || !camera || !loaded) return;
    const frameScale = THREE.MathUtils.clamp(renderFrame.vtoScale ?? 1.05, 0.7, 1.5);
    const rawModelScale = pose.faceWidth * (calibration?.modelScale ?? 1) * frameScale;
    const modelScale = smooth(smoothedRef.current.scale, rawModelScale, 0.25);
    const offsetX = (calibration?.modelOffsetX ?? 0) + (renderFrame.vtoOffsetX ?? 0);
    const offsetY = (calibration?.modelOffsetY ?? 0) + (
      renderFrame.vtoOffsetY ?? DEFAULT_VTO_OFFSET_Y
    );
    const offsetZ = (calibration?.modelOffsetZ ?? 0) + (renderFrame.vtoOffsetZ ?? 0);
    const rotationOffset = calibration?.rotationOffset;

    loaded.root.position.set(
      pose.bridge.x - CANVAS_WIDTH / 2 + offsetX * modelScale,
      CANVAS_HEIGHT / 2 - pose.bridge.y + offsetY * modelScale,
      offsetZ * modelScale,
    );
    loaded.root.rotation.set(
      pose.pitch + (rotationOffset?.x ?? 0),
      pose.yaw + (rotationOffset?.y ?? 0),
      pose.roll + (rotationOffset?.z ?? 0),
    );
    loaded.root.scale.setScalar(modelScale);
    const bridgeOffset = loaded.bridgeOffset.clone()
      .applyEuler(loaded.root.rotation)
      .multiplyScalar(modelScale);
    loaded.root.position.x -= bridgeOffset.x;
    loaded.root.position.y -= bridgeOffset.y;
    loaded.root.position.z -= bridgeOffset.z;
    loaded.root.visible = true;
    renderer.resetState();
    renderer.clear();
    renderer.render(scene, camera);
  }, []);

  const processFrame = useCallback(() => {
    const video = videoRef.current;
    if (
      !video
      || video.readyState < 2
      || video.videoWidth <= 0
      || video.videoHeight <= 0
    ) {
      animationFrameRef.current = requestAnimationFrame(processFrame);
      return;
    }
    const videoWidth = video.videoWidth || CANVAS_WIDTH;
    const videoHeight = video.videoHeight || CANVAS_HEIGHT;
    const crop = getVideoCoverCrop(videoWidth, videoHeight, CANVAS_WIDTH, CANVAS_HEIGHT);

    frameCountRef.current += 1;
    if (frameCountRef.current % 12 === 0) {
      const lightCanvas = lightCanvasRef.current ?? document.createElement('canvas');
      lightCanvas.width = 16;
      lightCanvas.height = 16;
      lightCanvasRef.current = lightCanvas;
      const lightContext = lightCanvas.getContext('2d', { willReadFrequently: true });
      if (lightContext) {
        lightContext.drawImage(video, 0, 0, 16, 16);
        const { data } = lightContext.getImageData(0, 0, 16, 16);
        let luminance = 0;
        for (let index = 0; index < data.length; index += 4) {
          luminance += data[index] * 0.2126 + data[index + 1] * 0.7152 + data[index + 2] * 0.0722;
        }
        setLowLight(luminance / (data.length / 4) < 42);
      }
    }

    const clearGlbFrame = () => {
      if (loadedGlbRef.current) loadedGlbRef.current.root.visible = false;
      if (faceOccluderRef.current) faceOccluderRef.current.visible = false;
      const renderer = rendererRef.current;
      const scene = sceneRef.current;
      const camera = renderCameraRef.current;
      if (renderer && scene && camera) {
        renderer.clear();
        renderer.render(scene, camera);
      }
      const pngCanvas = pngCanvasRef.current;
      pngCanvas?.getContext('2d')?.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    };
    const tracker = trackerRef.current;
    if (paused) {
      clearGlbFrame();
    } else if (tracker) {
      try {
        const timestamp = Math.max(performance.now(), lastDetectTimestampRef.current + 0.001);
        lastDetectTimestampRef.current = timestamp;
        let result: ReturnType<FaceLandmarker['detectForVideo']>;
        try {
          result = tracker.detectForVideo(video, timestamp);
        } catch (error) {
          console.error('[Virtual Try-On] detectForVideo failed.', {
            loaded: true,
            wasmPath: MEDIAPIPE_WASM_URL,
            taskModelPath: FACE_LANDMARKER_MODEL_URL,
            videoReadyState: video.readyState,
            videoWidth: video.videoWidth,
            videoHeight: video.videoHeight,
            timestamp,
            error,
          });
          throw error;
        }
        const logTime = performance.now();
        if (logTime - lastDetectionLogAtRef.current >= 1000) {
          lastDetectionLogAtRef.current = logTime;
          console.debug('[Virtual Try-On] detectForVideo.', {
            loaded: true,
            wasmPath: MEDIAPIPE_WASM_URL,
            taskModelPath: FACE_LANDMARKER_MODEL_URL,
            videoReadyState: video.readyState,
            videoWidth: video.videoWidth,
            videoHeight: video.videoHeight,
            timestamp,
            faceLandmarksLength: result.faceLandmarks.length,
          });
        }
        const primaryFace = selectPrimaryFace(result.faceLandmarks);
        if (primaryFace) {
          const { index: faceIndex, landmarks } = primaryFace;
          hasTrackedFaceRef.current = true;
          trackingLostAtRef.current = null;
          const mapPoint = (point: { x: number; y: number }) => ({
            x: CANVAS_WIDTH - ((point.x * videoWidth - crop.sourceX) / crop.sourceWidth) * CANVAS_WIDTH,
            y: ((point.y * videoHeight - crop.sourceY) / crop.sourceHeight) * CANVAS_HEIGHT,
          });
          const pose = derivePose(
            landmarks,
            mapPoint,
            result.facialTransformationMatrixes?.[faceIndex]?.data,
          );
          updateFaceOccluder(faceOccluderRef.current, landmarks, mapPoint, pose.eyeDistance);
          setFaceVisible(true);
          setTrackerState('tracking');
          setTurnHint(renderMode === 'PNG' && Math.abs(pose.yaw) > 0.42);
          const activeFrame = activeFrameRef.current ?? frame;
          const activeAsset = activeAssetRef.current;
          if (renderMode === 'GLB' && activeAsset?.kind === 'GLB') {
            renderGlbFrame(pose, activeFrame, activeAsset.calibration);
          } else if (renderMode === 'PNG') {
            const image = pngImageRef.current;
            const canvas = pngCanvasRef.current;
            if (image && canvas) {
              const scale = THREE.MathUtils.clamp(activeFrame.vtoScale ?? 1.05, 0.7, 1.5);
              const offsetX = activeFrame.vtoOffsetX ?? 0;
              const offsetY = activeFrame.vtoOffsetY ?? DEFAULT_VTO_OFFSET_Y;
              drawPngFrame(canvas, image, pose, scale, offsetX, offsetY);
            }
          }
          const relativeFrameWidth = (pose.eyeDistance * 2.1) / Math.max(pose.faceWidth, 1);
          setFitLabel(relativeFrameWidth > 0.84 ? 'Good Fit' : relativeFrameWidth < 0.58 ? 'Try Larger' : 'Adjust Fit');
        } else {
          setTurnHint(false);
          setTrackerState('searching');
          const now = performance.now();
          if (hasTrackedFaceRef.current) {
            trackingLostAtRef.current ??= now;
            if (now - trackingLostAtRef.current >= 400) {
              hasTrackedFaceRef.current = false;
              trackingLostAtRef.current = null;
              setFaceVisible(false);
              setFitLabel('Align your face');
              clearGlbFrame();
            }
          } else {
            setFaceVisible(false);
            setFitLabel('Align your face');
            clearGlbFrame();
          }
        }
      } catch (error) {
        console.error('[Virtual Try-On] Face landmark tracking failed.', error);
        tracker.close();
        trackerRef.current = null;
        hasTrackedFaceRef.current = false;
        trackingLostAtRef.current = null;
        clearGlbFrame();
        setFaceVisible(false);
        setTurnHint(false);
        setTrackerState('error');
        setTrackerError(error instanceof Error ? error.message : 'Face tracking stopped unexpectedly.');
      }
    }
    animationFrameRef.current = requestAnimationFrame(processFrame);
  }, [
    derivePose,
    frame,
    paused,
    renderMode,
    renderGlbFrame,
  ]);

  useEffect(() => {
    if (cameraState !== 'running') return undefined;
    if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
    animationFrameRef.current = requestAnimationFrame(processFrame);
    return () => {
      if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    };
  }, [cameraState, processFrame]);

  const switchCamera = async () => {
    if (cameraDevices.length < 2) {
      setCameraError('No other camera is available on this device.');
      return;
    }
    const currentIndex = cameraDevices.findIndex((device) => device.deviceId === selectedCameraId);
    const nextDevice = cameraDevices[(currentIndex + 1) % cameraDevices.length];
    if (nextDevice) await startCamera(nextDevice.deviceId);
  };

  const selectProduct = (item: Product) => {
    setCapturedPhoto(null);
    setSearchParams(buildVirtualTryOnParams(item), { replace: true });
  };

  const capturePhoto = async () => {
    setPhotoError('');
    setShareNotice('');
    const video = videoRef.current;
    const pngCanvas = pngCanvasRef.current;
    const webglCanvas = webglCanvasRef.current;
    if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      setPhotoError('Camera preview is not ready.');
      return;
    }
    try {
      const snapshot = document.createElement('canvas');
      snapshot.width = CANVAS_WIDTH;
      snapshot.height = CANVAS_HEIGHT;
      const context = snapshot.getContext('2d');
      if (!context) throw new Error('Snapshot canvas is unavailable.');
      drawMirroredVideoCover(
        context,
        video,
        CANVAS_WIDTH,
        CANVAS_HEIGHT,
        lowLight ? 'brightness(1.08) contrast(1.04)' : 'none',
      );
      if (pngCanvas) context.drawImage(pngCanvas, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      if (webglCanvas) context.drawImage(webglCanvas, 0, 0);
      const blob = await new Promise<Blob>((resolve, reject) => {
        snapshot.toBlob((result) => result
          ? resolve(result)
          : reject(new Error('Could not create snapshot. Check that the selected asset permits image export.')),
        'image/png');
      });
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not prepare snapshot.'));
        reader.readAsDataURL(blob);
      });
      setCapturedPhoto({
        dataUrl,
        file: new File([blob], `${frame.frameCode}-virtual-try-on.png`, { type: 'image/png' }),
      });
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : 'The snapshot could not be created.');
    }
  };

  const shareOrDownload = async () => {
    if (!capturedPhoto) return;
    try {
      if (navigator.share && navigator.canShare?.({ files: [capturedPhoto.file] })) {
        await navigator.share({
          title: `${frame.name} Virtual Try-On`,
          text: `My Virtual Try-On with ${frame.name} (${frame.frameCode})`,
          files: [capturedPhoto.file],
        });
        setShareNotice('Snapshot shared.');
        return;
      }
      const anchor = document.createElement('a');
      anchor.href = capturedPhoto.dataUrl;
      anchor.download = capturedPhoto.file.name;
      anchor.click();
      setShareNotice('Snapshot downloaded.');
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : 'The snapshot could not be shared.');
    }
  };

  const startButton = cameraState === 'error'
    ? 'Retry Camera'
    : cameraState === 'starting'
      ? 'Starting…'
      : 'Start Camera';
  if (cameraState === 'error') {
    return (
      <ShowroomTryOnFallback
        frame={frame}
        message={cameraError || 'Camera access is unavailable. Book a showroom visit or order through WhatsApp.'}
        onRetryCamera={() => void startCamera()}
      />
    );
  }

  return (
    <main className="container-editorial py-6 sm:py-8">
      <BackLink to={backTo} label={backTo === '/eyewear' ? 'Back to frames' : 'Back'} />
      <header className="mx-auto mt-4 flex w-full max-w-[360px] items-end justify-between gap-3 sm:max-w-[380px]">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-bronze-700">Virtual Try-On</p>
          <h1 className="font-display mt-1 text-2xl font-semibold text-charcoal-950 sm:text-3xl">See a frame on your face</h1>
        </div>
        <span className="shrink-0 rounded-full border border-ivory-300 bg-white px-3 py-1.5 text-[11px] text-charcoal-600">
          {cameraState === 'running' ? 'Live' : cameraState === 'starting' ? 'Starting…' : 'Camera off'}
        </span>
      </header>

      <section className="mx-auto mt-3 w-full max-w-[360px] sm:max-w-[380px]" aria-label="Virtual Try-On camera">
        <div className="relative isolate mx-auto aspect-[3/4] w-full overflow-hidden rounded-[1.5rem] border border-charcoal-800 bg-charcoal-950 shadow-[0_20px_60px_-32px_rgba(26,23,20,0.75)]">
          <video
            ref={videoRef}
            className="pointer-events-none absolute inset-0 z-0 h-full w-full -scale-x-100 object-cover"
            style={lowLight ? { filter: 'brightness(1.08) contrast(1.04)' } : undefined}
            autoPlay
            playsInline
            muted
          />
          <canvas
            ref={pngCanvasRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10 h-full w-full opacity-100"
          />
          <canvas
            ref={webglCanvasRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10 h-full w-full opacity-100"
          />

          {cameraState !== 'running' ? (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-charcoal-950/80 px-6 text-center backdrop-blur-sm">
              <div>
                <p className="text-sm text-ivory-100">{cameraStatus}</p>
                <button
                  type="button"
                  disabled={cameraState === 'starting'}
                  onClick={() => void startCamera()}
                  className="mt-4 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-charcoal-900 disabled:opacity-60"
                >
                  {startButton}
                </button>
              </div>
            </div>
          ) : null}

          {cameraState === 'running' && (!faceVisible || trackerState === 'error' || paused) ? (
            <div className="absolute inset-x-3 bottom-3 z-10 rounded-xl bg-charcoal-950/45 px-3 py-2 text-center text-[11px] text-white backdrop-blur">
              {paused
                ? 'Try-on paused.'
                : trackerState === 'error'
                  ? trackerError || 'Face tracking stopped.'
                  : 'Face not detected — move into view.'}
              {trackerState === 'error' ? (
                <button type="button" onClick={() => void retryFaceTracker()} className="ml-2 underline">
                  Retry
                </button>
              ) : null}
            </div>
          ) : null}
          {cameraState === 'running' && renderMode === 'PNG' && faceVisible && turnHint ? (
            <p className="pointer-events-none absolute top-3 left-1/2 z-10 -translate-x-1/2 rounded-full bg-charcoal-950/45 px-3 py-1.5 text-[10px] text-white backdrop-blur-sm">
              Look straight for best 2D preview
            </p>
          ) : null}
        </div>

        {showAssetLoading || renderMode !== 'NONE' || assetState === 'error' ? (
          <div className="mt-2 rounded-xl border border-ivory-300 bg-white px-3 py-2">
            <p className="flex items-center gap-2 text-[11px] leading-relaxed text-charcoal-700" role="status" aria-live="polite">
              {showAssetLoading ? <LoaderCircle aria-hidden="true" className="h-3.5 w-3.5 shrink-0 animate-spin" /> : null}
              <span>{showAssetLoading
                ? 'Loading selected frame…'
                : renderMode === 'NONE'
                  ? 'Preview Mode (uncalibrated). This asset could not be loaded; live camera preview remains available.'
                  : assetState === 'ready'
                    ? `This frame’s ${renderMode === 'GLB' ? '3D model' : '2D frame'} is ready.`
                    : `This frame’s ${renderMode === 'GLB' ? '3D model' : '2D frame'} will load when you start the camera.`}
              </span>
            </p>
          </div>
        ) : null}

        <div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-ivory-300 bg-white px-3 py-2">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-charcoal-500">Approximate fit</p>
            <p className="truncate text-xs text-charcoal-600">{frame.fitSize} frame · guidance only</p>
          </div>
          <span className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ${
            fitLabel === 'Good Fit' ? 'bg-emerald-100 text-emerald-900' : 'bg-ivory-100 text-charcoal-700'
          }`}>{fitLabel}</span>
        </div>

        <div className="mt-2 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Change frame">
          {availableProducts.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={item.id === frame.id}
              aria-label={`Change frame to ${item.frameCode}, ${item.name}`}
              onClick={() => selectProduct(item)}
              className={`w-[5.25rem] shrink-0 rounded-xl border p-1.5 text-left transition ${
                item.id === frame.id
                  ? 'border-charcoal-900 bg-[#FCFBF8] ring-1 ring-charcoal-900'
                  : 'border-ivory-300 bg-white hover:border-charcoal-500'
              }`}
            >
              <img src={getPrimaryImage(item)} alt="" className="h-10 w-full rounded-lg bg-ivory-100 object-contain" />
              <span className="mt-1 block truncate text-[10px] font-semibold text-charcoal-800">{item.frameCode}</span>
            </button>
          ))}
        </div>

        <div className="mt-2 grid grid-cols-2 gap-2">
          {cameraState === 'running' ? (
            <>
              <button type="button" onClick={stopCamera} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-ivory-300 bg-white px-3 text-xs font-semibold text-charcoal-800">
                <CameraOff className="h-4 w-4" /> Stop Camera
              </button>
              <button type="button" disabled={cameraDevices.length < 2} onClick={() => void switchCamera()} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-ivory-300 bg-white px-3 text-xs font-semibold text-charcoal-800 disabled:opacity-50">
                <RefreshCw className="h-4 w-4" /> Switch Camera
              </button>
              <button type="button" onClick={() => setPaused((value) => !value)} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-ivory-300 bg-white px-3 text-xs font-semibold text-charcoal-800">
                {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                {paused ? 'Resume' : 'Pause'}
              </button>
              <button type="button" disabled={renderMode === 'NONE' ? cameraState !== 'running' : !faceVisible || assetState !== 'ready'} onClick={() => void capturePhoto()} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-full bg-bronze-700 px-3 text-xs font-semibold text-white disabled:opacity-50">
                <Camera className="h-4 w-4" /> Snapshot
              </button>
            </>
          ) : (
            <button type="button" disabled={cameraState === 'starting'} onClick={() => void startCamera()} className="col-span-2 inline-flex min-h-10 items-center justify-center gap-2 rounded-full bg-charcoal-900 px-3 text-xs font-semibold text-white disabled:opacity-50">
              <Camera className="h-4 w-4" /> {startButton}
            </button>
          )}
          <button type="button" disabled={!capturedPhoto} onClick={() => void shareOrDownload()} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-full bg-[#14532D] px-3 text-xs font-semibold text-white hover:bg-[#0F3F22] disabled:opacity-50">
            <Download className="h-4 w-4" /> Share
          </button>
          <Link to={backTo} onClick={stopCamera} className="inline-flex min-h-10 items-center justify-center rounded-full border border-ivory-300 bg-white px-3 text-xs font-semibold text-charcoal-800">
            Close
          </Link>
        </div>

        {cameraError ? <p role="alert" className="mt-2 text-xs text-red-800">{cameraError}</p> : null}
        {photoError ? <p role="alert" className="mt-2 text-xs text-red-800">{photoError}</p> : null}
        {shareNotice ? <p role="status" className="mt-2 text-center text-xs text-sage-800">{shareNotice}</p> : null}
      </section>

      <section className="mx-auto mt-3 grid w-full max-w-[360px] gap-3 sm:max-w-[380px] sm:grid-cols-2">
        <div className="rounded-xl border border-ivory-300 bg-white p-3">
          <div className="flex items-center gap-3">
            <img src={getPrimaryImage(frame)} alt={`${frame.name} catalogue photo`} className="h-14 w-16 shrink-0 rounded-lg border border-ivory-200 bg-ivory-100 object-contain" />
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-bronze-700">{frame.frameCode} · {frame.frameShape}</p>
              <h2 className="font-display mt-1 truncate text-sm font-semibold text-charcoal-950">{frame.name}</h2>
              <p className="mt-1 text-xs font-semibold text-charcoal-900">{formatInr(frame.frameOnlyPriceInr)} frame only</p>
            </div>
          </div>
          <p className="mt-2 flex items-start gap-2 text-[10px] leading-relaxed text-charcoal-600">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Only this frame’s try-on asset is rendered. Fit guidance is approximate.
          </p>
        </div>
        {capturedPhoto ? (
          <div className="rounded-xl border border-ivory-300 bg-white p-3">
            <h2 className="font-display text-sm font-semibold text-charcoal-950">Captured preview</h2>
            <img src={capturedPhoto.dataUrl} alt={`Virtual try-on preview with ${frame.name}`} className="mt-2 w-full rounded-lg border border-ivory-200" />
            <button type="button" onClick={() => { setCapturedPhoto(null); setPhotoError(''); setShareNotice(''); }} className="mt-2 min-h-9 w-full rounded-full border border-[#1877F2] bg-[#1877F2] text-xs font-medium text-white hover:bg-[#166FE5] active:bg-[#1464CC]">
              Retake snapshot
            </button>
          </div>
        ) : null}
      </section>
    </main>
  );
}
