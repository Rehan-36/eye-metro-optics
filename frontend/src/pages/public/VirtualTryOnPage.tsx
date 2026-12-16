import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Camera, CameraOff, Download, Pause, Play, RefreshCw, ShieldCheck } from 'lucide-react';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import * as THREE from 'three';
import { PREVIEW_PRODUCTS } from '@/data/devPreviewFixtures';
import { BackLink } from '@/components/ui/BackLink';
import { isFirebaseConfigured } from '@/lib/firebase';
import { logFirebaseError } from '@/lib/firebase-error';
import { subscribePublishedFrameProducts } from '@/lib/frames';
import {
  discardCachedVirtualTryOnGlb,
  disposeCachedVirtualTryOnGlbs,
  loadCachedVirtualTryOnGlb,
  selectApprovedVirtualTryOnAsset,
} from '@/lib/virtualTryOn';
import { buildVirtualTryOnParams, formatInr } from '@/lib/utils';
import type { FrameSize, Product } from '@/types/eyewear';
import type {
  GlbVirtualTryOnAsset,
  PngVirtualTryOnAsset,
  VirtualTryOnAsset,
  VirtualTryOnPoint2D,
  VirtualTryOnVector3,
} from '@/types/virtualTryOn';

type CameraState = 'stopped' | 'starting' | 'running' | 'error';
type TrackerState = 'idle' | 'loading' | 'searching' | 'tracking' | 'error';
type AssetState = 'idle' | 'loading' | 'ready' | 'error' | 'unavailable';

interface CapturedPhoto {
  dataUrl: string;
  file: File;
}

interface SmoothValue {
  value: number;
  initialized: boolean;
}

interface LoadedPng {
  image: HTMLImageElement;
  bounds: { x: number; y: number; width: number; height: number };
}

interface LoadedGlb {
  root: THREE.Group;
  normalizedEyeSpan: number;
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

const MEDIAPIPE_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm';
const FACE_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const CANVAS_WIDTH = 640;
const CANVAS_HEIGHT = 853;

function smooth(current: SmoothValue, next: number, factor = 0.3): number {
  if (!current.initialized) {
    current.initialized = true;
    current.value = next;
  } else {
    current.value += (next - current.value) * factor;
  }
  return current.value;
}

function withTimeout<T>(promise: Promise<T>, milliseconds: number, message: string): Promise<T> {
  let timeoutId = 0;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = window.setTimeout(() => reject(new Error(message)), milliseconds);
  });
  return Promise.race([promise, timeout]).finally(() => window.clearTimeout(timeoutId));
}

function getFrameSize(product: Product): FrameSize {
  if (product.frameSize) return product.frameSize;
  if (product.audience === 'KIDS' || product.dimensions.frameWidthMm <= 132) return 'SMALL';
  if (product.dimensions.frameWidthMm >= 145) return 'LARGE';
  return 'MEDIUM';
}

function getSelectedProduct(searchParams: URLSearchParams, products: Product[]): Product {
  const id = searchParams.get('productId');
  const code = searchParams.get('frameCode') ?? searchParams.get('frame');
  return products.find((item) => item.id === id)
    ?? products.find((item) => item.frameCode === code)
    ?? PREVIEW_PRODUCTS.find((item) => item.id === id)
    ?? PREVIEW_PRODUCTS.find((item) => item.frameCode === code)
    ?? PREVIEW_PRODUCTS[0];
}

function getPrimaryImage(product: Product): string {
  return product.images.find((image) => image.isPrimary)?.imageUrl
    ?? product.images[0]?.imageUrl
    ?? '';
}

function readPngBounds(image: HTMLImageElement): LoadedPng['bounds'] {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return { x: 0, y: 0, width, height };
  context.drawImage(image, 0, 0);
  let data: Uint8ClampedArray;
  try {
    data = context.getImageData(0, 0, width, height).data;
  } catch {
    return { x: 0, y: 0, width, height };
  }
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] > 8) {
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
    }
  }
  if (right < left || bottom < top) throw new Error('The approved PNG is fully transparent.');
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

function normalizedPngCalibration(
  asset: PngVirtualTryOnAsset,
  image: HTMLImageElement,
): {
  leftLensCenter: VirtualTryOnPoint2D;
  rightLensCenter: VirtualTryOnPoint2D;
  bridgeCenter: VirtualTryOnPoint2D;
} {
  const calibration = asset.calibration;
  if (!calibration) {
    return {
      leftLensCenter: { x: image.naturalWidth * 0.29, y: image.naturalHeight * 0.48 },
      rightLensCenter: { x: image.naturalWidth * 0.71, y: image.naturalHeight * 0.48 },
      bridgeCenter: { x: image.naturalWidth * 0.5, y: image.naturalHeight * 0.51 },
    };
  }
  const scaleX = image.naturalWidth / calibration.sourceImageWidth;
  const scaleY = image.naturalHeight / calibration.sourceImageHeight;
  return {
    leftLensCenter: {
      x: calibration.leftLensCenter.x * scaleX,
      y: calibration.leftLensCenter.y * scaleY,
    },
    rightLensCenter: {
      x: calibration.rightLensCenter.x * scaleX,
      y: calibration.rightLensCenter.y * scaleY,
    },
    bridgeCenter: {
      x: calibration.bridgeCenter.x * scaleX,
      y: calibration.bridgeCenter.y * scaleY,
    },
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
  const leftAnchor = calibration?.leftEyeAnchor
    ? vectorFromCalibration(calibration.leftEyeAnchor).applyMatrix4(model.matrixWorld)
    : new THREE.Vector3(bounds.min.x + dimensions.x * 0.25, boundsCenter.y, boundsCenter.z);
  const rightAnchor = calibration?.rightEyeAnchor
    ? vectorFromCalibration(calibration.rightEyeAnchor).applyMatrix4(model.matrixWorld)
    : new THREE.Vector3(bounds.max.x - dimensions.x * 0.25, boundsCenter.y, boundsCenter.z);
  const pivot = calibration?.bridgeAnchor
    ? vectorFromCalibration(calibration.bridgeAnchor).applyMatrix4(model.matrixWorld)
    : boundsCenter;
  const unitScale = (calibration?.modelUnitScale ?? 1) / dimensions.x;
  const root = new THREE.Group();
  root.add(model);
  root.scale.setScalar(unitScale);
  root.position.set(-pivot.x * unitScale, -pivot.y * unitScale, -pivot.z * unitScale);
  return {
    root,
    normalizedEyeSpan: Math.max(leftAnchor.distanceTo(rightAnchor) * unitScale, 0.01),
  };
}

function cloneGlbMaterials(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const sourceMaterials = Array.isArray(object.material) ? object.material : [object.material];
    const clonedMaterials = sourceMaterials.map((source) => {
      const material = source.clone();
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
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedBackTo = (location.state as { backTo?: unknown } | null)?.backTo;
  const backTo = typeof requestedBackTo === 'string'
    && requestedBackTo.startsWith('/')
    && !requestedBackTo.startsWith('//')
    ? requestedBackTo
    : '/eyewear';

  const [availableProducts, setAvailableProducts] = useState<Product[]>(PREVIEW_PRODUCTS);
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
  const [assetError, setAssetError] = useState('');
  const [assetRetry, setAssetRetry] = useState(0);
  const [loadedPng, setLoadedPng] = useState<LoadedPng | null>(null);
  const [capturedPhoto, setCapturedPhoto] = useState<CapturedPhoto | null>(null);
  const [photoError, setPhotoError] = useState('');
  const [shareNotice, setShareNotice] = useState('');
  const [fitLabel, setFitLabel] = useState('Align your face');
  const [faceVisible, setFaceVisible] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraCanvasRef = useRef<HTMLCanvasElement>(null);
  const pngCanvasRef = useRef<HTMLCanvasElement>(null);
  const webglCanvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<FaceLandmarker | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const cameraStartIdRef = useRef(0);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const renderCameraRef = useRef<THREE.OrthographicCamera | null>(null);
  const loadedGlbRef = useRef<LoadedGlb | null>(null);
  const frameCountRef = useRef(0);
  const lightCanvasRef = useRef<HTMLCanvasElement | null>(null);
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
  });

  useEffect(() => {
    if (!isFirebaseConfigured) return undefined;
    return subscribePublishedFrameProducts(
      (products) => {
        const enabled = products.filter((item) => item.isVirtualTryOnEnabled !== false);
        if (enabled.length) setAvailableProducts(enabled);
      },
      (error) => logFirebaseError('Could not load Virtual Try-On frames', error),
    );
  }, []);

  const product = useMemo(
    () => getSelectedProduct(searchParams, availableProducts),
    [searchParams, availableProducts],
  );
  const assets = useMemo(() => {
    const productAssets = product.virtualTryOnAssets ?? product.virtualTryOn?.assets ?? [];
    return selectApprovedVirtualTryOnAsset(productAssets);
  }, [product.virtualTryOnAssets, product.virtualTryOn?.assets]);
  const selectedAsset: VirtualTryOnAsset | null = assets.mode === 'UNAVAILABLE' ? null : assets.asset;

  useEffect(() => {
    setAssetError('');
    setLoadedPng(null);
    if (assets.mode !== 'PNG') {
      setAssetState(assets.mode === 'GLB' ? 'idle' : 'unavailable');
      return undefined;
    }
    setAssetState('loading');
    let active = true;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      if (!active) return;
      try {
        const bounds = readPngBounds(image);
        setLoadedPng({ image, bounds });
        setAssetState('ready');
      } catch (error) {
        setAssetState('error');
        setAssetError(error instanceof Error ? error.message : 'The approved PNG could not be prepared.');
      }
    };
    image.onerror = () => {
      if (!active) return;
      setAssetState('error');
      setAssetError(`The approved PNG failed to load: ${assets.asset.url}`);
    };
    image.src = assets.asset.url;
    return () => {
      active = false;
    };
  }, [assets, assetRetry]);

  const initializeTracker = useCallback(async (runId: number) => {
    setTrackerState('loading');
    setCameraStatus('Loading face tracking…');
    const vision = await withTimeout(
      FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL),
      12000,
      'Face tracker assets timed out. Check your connection and retry.',
    );
    const options = (delegate: 'GPU' | 'CPU') => ({
      baseOptions: { modelAssetPath: FACE_LANDMARKER_MODEL_URL, delegate },
      runningMode: 'VIDEO' as const,
      numFaces: 1,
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
      return tracker;
    } catch {
      if (gpuPromise) void gpuPromise.then((tracker) => tracker.close()).catch(() => undefined);
      const cpuPromise = FaceLandmarker.createFromOptions(vision, options('CPU'));
      try {
        const tracker = await withTimeout(cpuPromise, 12000, 'Face tracking could not initialize. Retry to try again.');
        if (runId !== cameraStartIdRef.current) {
          tracker.close();
          throw new Error('Camera start was cancelled.');
        }
        return tracker;
      } catch (error) {
        void cpuPromise.then((tracker) => tracker.close()).catch(() => undefined);
        throw error;
      }
    }
  }, []);

  const startCamera = useCallback(async (deviceId?: string) => {
    const runId = ++cameraStartIdRef.current;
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
      const tracker = await initializeTracker(runId);
      if (runId !== cameraStartIdRef.current) {
        tracker.close();
        return;
      }
      trackerRef.current = tracker;
      setCameraState('running');
      setCameraStatus('Camera ready. Position your face in the frame.');
      setTrackerState('searching');
      const devices = await navigator.mediaDevices.enumerateDevices();
      setCameraDevices(devices.filter((item) => item.kind === 'videoinput'));
      setSelectedCameraId(stream.getVideoTracks()[0]?.getSettings().deviceId ?? '');
    } catch (error) {
      if (runId !== cameraStartIdRef.current) return;
      cameraStartIdRef.current += 1;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
      trackerRef.current?.close();
      trackerRef.current = null;
      setCameraState('error');
      setCameraStatus('Camera or face tracking could not start.');
      setTrackerState('error');
      const message = error instanceof DOMException && error.name === 'NotAllowedError'
        ? 'Camera permission was denied. Allow camera access, then retry.'
        : error instanceof Error
          ? error.message
          : 'Camera and face tracking could not start.';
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
    rendererRef.current?.dispose();
    disposeCachedVirtualTryOnGlbs();
  }, []);

  useEffect(() => {
    if (cameraState !== 'running' || assets.mode !== 'GLB') {
      rendererRef.current?.dispose();
      rendererRef.current = null;
      sceneRef.current?.clear();
      sceneRef.current = null;
      renderCameraRef.current = null;
      loadedGlbRef.current = null;
      setAssetState(assets.mode === 'UNAVAILABLE' ? 'unavailable' : 'idle');
      return undefined;
    }

    const canvas = webglCanvasRef.current;
    if (!canvas || assets.mode !== 'GLB') return undefined;
    setAssetState('loading');
    setAssetError('');
    let active = true;
    let clone: THREE.Object3D | null = null;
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
      setAssetState('error');
      setAssetError(error instanceof Error ? error.message : 'WebGL could not initialize for the approved GLB.');
      return undefined;
    }

    const scene = new THREE.Scene();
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

    const glbAsset = assets.asset as GlbVirtualTryOnAsset;
    void withTimeout(
      loadCachedVirtualTryOnGlb(glbAsset.url),
      12000,
      `3D model loading timed out: ${glbAsset.url}`,
    ).then((gltf) => {
      if (!active) return;
      clone = gltf.scene.clone(true);
      cloneGlbMaterials(clone);
      const loaded = createNormalizedGlb(clone, glbAsset.calibration);
      clone = null;
      loadedGlbRef.current = loaded;
      scene.add(loaded.root);
      setAssetState('ready');
    }).catch((error: unknown) => {
      if (!active) return;
      discardCachedVirtualTryOnGlb(glbAsset.url);
      setAssetState('error');
      const message = error instanceof Error ? error.message : 'The approved 3D model could not be loaded.';
      setAssetError(`${message} URL: ${glbAsset.url}`);
    });

    return () => {
      active = false;
      if (clone) disposeGlbClone(clone);
      if (loadedGlbRef.current) disposeGlbClone(loadedGlbRef.current.root);
      loadedGlbRef.current = null;
      scene.clear();
      renderer.dispose();
      if (rendererRef.current === renderer) rendererRef.current = null;
      if (sceneRef.current === scene) sceneRef.current = null;
      renderCameraRef.current = null;
    };
  }, [assets, cameraState, assetRetry]);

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
    setCameraState('stopped');
    setCameraStatus('Camera is off.');
    setTrackerState('idle');
    setFaceVisible(false);
    setFitLabel('Align your face');
    setPaused(false);
  }, []);

  const derivePose = useCallback((
    landmarks: ReturnType<FaceLandmarker['detectForVideo']>['faceLandmarks'][number],
    mapPoint: (point: { x: number; y: number }) => { x: number; y: number },
  ): FacePose => {
    const points = smoothedRef.current;
    const leftEye = mapPoint(landmarks[33]);
    const rightEye = mapPoint(landmarks[263]);
    const bridgePoint = mapPoint(landmarks[6]);
    const leftX = smooth(points.leftX, leftEye.x);
    const leftY = smooth(points.leftY, leftEye.y);
    const rightX = smooth(points.rightX, rightEye.x);
    const rightY = smooth(points.rightY, rightEye.y);
    const bridgeX = smooth(points.bridgeX, bridgePoint.x);
    const bridgeY = smooth(points.bridgeY, bridgePoint.y);
    const eyeDistance = Math.hypot(rightX - leftX, rightY - leftY);
    const eyeCenterX = (leftX + rightX) / 2;
    const eyeCenterY = (leftY + rightY) / 2;
    const faceWidth = Math.abs(mapPoint(landmarks[454]).x - mapPoint(landmarks[234]).x);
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
    return {
      eyeLeft: { x: leftX, y: leftY },
      eyeRight: { x: rightX, y: rightY },
      bridge: { x: bridgeX, y: bridgeY },
      eyeDistance,
      yaw: smooth(points.yaw, rawYaw, 0.2),
      pitch: smooth(points.pitch, rawPitch, 0.2),
      roll: smooth(points.roll, rawRoll, 0.22),
      faceWidth,
    };
  }, []);

  const renderPngFrame = useCallback((pose: FacePose, asset: PngVirtualTryOnAsset) => {
    const canvas = pngCanvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context || !loadedPng) return;
    const { image, bounds } = loadedPng;
    const calibration = normalizedPngCalibration(asset, image);
    const eyeSpan = Math.hypot(
      calibration.rightLensCenter.x - calibration.leftLensCenter.x,
      calibration.rightLensCenter.y - calibration.leftLensCenter.y,
    );
    if (eyeSpan <= 0) return;
    const size = getFrameSize(product);
    const sizeScale = size === 'SMALL' ? 0.96 : size === 'LARGE' ? 1.04 : 1;
    const dimensionScale = THREE.MathUtils.clamp(product.dimensions.frameWidthMm / 140, 0.84, 1.16);
    const faceScale = THREE.MathUtils.clamp(pose.faceWidth / Math.max(pose.eyeDistance * 2.25, 1), 0.9, 1.1);
    const scale = (pose.eyeDistance / eyeSpan) * sizeScale * dimensionScale * faceScale;
    const bridgeInCropX = calibration.bridgeCenter.x - bounds.x;
    const bridgeInCropY = calibration.bridgeCenter.y - bounds.y;

    context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    context.save();
    context.translate(pose.bridge.x, pose.bridge.y);
    context.rotate(pose.roll);
    context.drawImage(
      image,
      bounds.x,
      bounds.y,
      bounds.width,
      bounds.height,
      -bridgeInCropX * scale,
      -bridgeInCropY * scale,
      bounds.width * scale,
      bounds.height * scale,
    );
    context.restore();
  }, [loadedPng, product]);

  const renderGlbFrame = useCallback((pose: FacePose, asset: GlbVirtualTryOnAsset) => {
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = renderCameraRef.current;
    const loaded = loadedGlbRef.current;
    if (!renderer || !scene || !camera || !loaded) return;
    const calibration = asset.calibration;
    const size = getFrameSize(product);
    const sizeScale = size === 'SMALL' ? 0.94 : size === 'LARGE' ? 1.06 : 1;
    const dimensionScale = THREE.MathUtils.clamp(product.dimensions.frameWidthMm / 140, 0.84, 1.16);
    const faceScale = THREE.MathUtils.clamp(pose.faceWidth / Math.max(pose.eyeDistance * 2.2, 1), 0.9, 1.1);
    const modelScale = pose.eyeDistance / loaded.normalizedEyeSpan
      * (calibration?.modelScale ?? 1)
      * sizeScale
      * dimensionScale
      * faceScale;
    const offsetX = calibration?.modelOffsetX ?? 0;
    const offsetY = calibration?.modelOffsetY ?? 0;
    const offsetZ = calibration?.modelOffsetZ ?? 0;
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
    loaded.root.visible = true;
    renderer.resetState();
    renderer.clear();
    renderer.render(scene, camera);
  }, [product]);

  const processFrame = useCallback(() => {
    const video = videoRef.current;
    const cameraCanvas = cameraCanvasRef.current;
    if (!video || !cameraCanvas || video.readyState < 2) {
      animationFrameRef.current = requestAnimationFrame(processFrame);
      return;
    }
    if (cameraCanvas.width !== CANVAS_WIDTH) cameraCanvas.width = CANVAS_WIDTH;
    if (cameraCanvas.height !== CANVAS_HEIGHT) cameraCanvas.height = CANVAS_HEIGHT;
    const context = cameraCanvas.getContext('2d');
    if (!context) {
      animationFrameRef.current = requestAnimationFrame(processFrame);
      return;
    }

    context.save();
    context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    const videoWidth = video.videoWidth || CANVAS_WIDTH;
    const videoHeight = video.videoHeight || CANVAS_HEIGHT;
    const targetAspect = CANVAS_WIDTH / CANVAS_HEIGHT;
    const sourceAspect = videoWidth / videoHeight;
    let sourceX = 0;
    let sourceY = 0;
    let sourceWidth = videoWidth;
    let sourceHeight = videoHeight;
    if (sourceAspect > targetAspect) {
      sourceWidth = videoHeight * targetAspect;
      sourceX = (videoWidth - sourceWidth) / 2;
    } else {
      sourceHeight = videoWidth / targetAspect;
      sourceY = (videoHeight - sourceHeight) / 2;
    }
    context.translate(CANVAS_WIDTH, 0);
    context.scale(-1, 1);
    context.drawImage(video, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    context.restore();

    frameCountRef.current += 1;
    if (frameCountRef.current % 12 === 0) {
      const lightCanvas = lightCanvasRef.current ?? document.createElement('canvas');
      lightCanvas.width = 16;
      lightCanvas.height = 16;
      lightCanvasRef.current = lightCanvas;
      const lightContext = lightCanvas.getContext('2d', { willReadFrequently: true });
      if (lightContext) {
        lightContext.drawImage(cameraCanvas, 0, 0, 16, 16);
        const { data } = lightContext.getImageData(0, 0, 16, 16);
        let luminance = 0;
        for (let index = 0; index < data.length; index += 4) {
          luminance += data[index] * 0.2126 + data[index + 1] * 0.7152 + data[index + 2] * 0.0722;
        }
        setLowLight(luminance / (data.length / 4) < 42);
      }
    }

    const pngCanvas = pngCanvasRef.current;
    const pngContext = pngCanvas?.getContext('2d');
    pngContext?.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    const clearGlbFrame = () => {
      if (loadedGlbRef.current) loadedGlbRef.current.root.visible = false;
      const renderer = rendererRef.current;
      const scene = sceneRef.current;
      const camera = renderCameraRef.current;
      if (renderer && scene && camera) {
        renderer.clear();
        renderer.render(scene, camera);
      }
    };
    const tracker = trackerRef.current;
    if (paused) {
      clearGlbFrame();
    } else if (tracker) {
      try {
        const result = tracker.detectForVideo(video, performance.now());
        const landmarks = result.faceLandmarks[0];
        if (landmarks) {
          const mapPoint = (point: { x: number; y: number }) => ({
            x: (1 - (point.x * videoWidth - sourceX) / sourceWidth) * CANVAS_WIDTH,
            y: ((point.y * videoHeight - sourceY) / sourceHeight) * CANVAS_HEIGHT,
          });
          const pose = derivePose(landmarks, mapPoint);
          setFaceVisible(true);
          setTrackerState('tracking');
          if (assets.mode === 'PNG' && loadedPng) renderPngFrame(pose, assets.asset);
          if (assets.mode === 'GLB' && assetState === 'ready') renderGlbFrame(pose, assets.asset);
          const relativeFrameWidth = (pose.eyeDistance * 2.1) / Math.max(pose.faceWidth, 1);
          setFitLabel(relativeFrameWidth > 0.84 ? 'Good Fit' : relativeFrameWidth < 0.58 ? 'Try Larger' : 'Adjust Fit');
        } else {
          setFaceVisible(false);
          setTrackerState('searching');
          setFitLabel('Align your face');
          clearGlbFrame();
        }
      } catch (error) {
        tracker.close();
        trackerRef.current = null;
        clearGlbFrame();
        setFaceVisible(false);
        setTrackerState('error');
        setTrackerError(error instanceof Error ? error.message : 'Face tracking stopped unexpectedly.');
      }
    }
    animationFrameRef.current = requestAnimationFrame(processFrame);
  }, [
    assetState,
    assets,
    derivePose,
    loadedPng,
    paused,
    renderGlbFrame,
    renderPngFrame,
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

  const retryAsset = () => {
    setAssetError('');
    setAssetRetry((attempt) => attempt + 1);
  };

  const capturePhoto = async () => {
    setPhotoError('');
    setShareNotice('');
    const cameraCanvas = cameraCanvasRef.current;
    const pngCanvas = pngCanvasRef.current;
    const webglCanvas = webglCanvasRef.current;
    if (!cameraCanvas) {
      setPhotoError('Camera preview is not ready.');
      return;
    }
    try {
      const snapshot = document.createElement('canvas');
      snapshot.width = CANVAS_WIDTH;
      snapshot.height = CANVAS_HEIGHT;
      const context = snapshot.getContext('2d');
      if (!context) throw new Error('Snapshot canvas is unavailable.');
      context.drawImage(cameraCanvas, 0, 0);
      if (assets.mode === 'PNG' && pngCanvas) context.drawImage(pngCanvas, 0, 0);
      if (assets.mode === 'GLB' && webglCanvas) context.drawImage(webglCanvas, 0, 0);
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
        file: new File([blob], `${product.frameCode}-virtual-try-on.png`, { type: 'image/png' }),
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
          title: `${product.name} Virtual Try-On`,
          text: `My Virtual Try-On with ${product.name} (${product.frameCode})`,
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
  const assetUrl = selectedAsset?.url ?? '';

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
        <div className="relative mx-auto aspect-[3/4] max-h-[min(68vh,620px)] w-full overflow-hidden rounded-[1.5rem] border border-charcoal-800 bg-charcoal-950 shadow-[0_20px_60px_-32px_rgba(26,23,20,0.75)]">
          <video ref={videoRef} className="pointer-events-none absolute h-px w-px opacity-0" autoPlay playsInline muted />
          <canvas ref={cameraCanvasRef} aria-hidden="true" className="absolute inset-0 h-full w-full" />
          <canvas ref={webglCanvasRef} aria-hidden="true" className={`pointer-events-none absolute inset-0 h-full w-full ${assets.mode === 'GLB' ? '' : 'hidden'}`} />
          <canvas ref={pngCanvasRef} aria-hidden="true" className={`pointer-events-none absolute inset-0 h-full w-full ${assets.mode === 'PNG' ? '' : 'hidden'}`} />

          {cameraState !== 'running' ? (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-charcoal-950/80 px-6 text-center backdrop-blur-sm">
              <div>
                <p className="text-sm text-ivory-100">{cameraStatus}</p>
                {cameraState === 'error' ? (
                  <p role="alert" className="mt-2 text-xs leading-relaxed text-red-200">{cameraError}</p>
                ) : null}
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

          {cameraState === 'running' && (!faceVisible || trackerState === 'error' || lowLight || paused) ? (
            <div className="absolute inset-x-3 bottom-3 z-10 rounded-xl bg-charcoal-950/75 px-3 py-2.5 text-center text-xs text-white backdrop-blur">
              {paused
                ? 'Try-on paused.'
                : trackerState === 'error'
                  ? trackerError || 'Face tracking stopped.'
                  : lowLight
                    ? 'Lighting is low. Move to a brighter area.'
                    : 'Center your face in the camera.'}
              {trackerState === 'error' ? (
                <button type="button" onClick={() => void startCamera(selectedCameraId || undefined)} className="ml-2 underline">
                  Retry
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="mt-2 rounded-xl border border-ivory-300 bg-white px-3 py-2">
          <p className="text-[11px] leading-relaxed text-charcoal-700" role="status" aria-live="polite">
            {assets.mode === 'UNAVAILABLE'
              ? 'No approved Virtual Try-On asset is available for this frame.'
              : assetState === 'loading'
                ? `Loading approved ${assets.mode} asset…`
                : assetState === 'error'
                  ? `Could not load approved asset: ${assetUrl}. ${assetError}`
                  : assetState === 'ready'
                    ? `Approved ${assets.mode} asset ready.`
                    : assets.mode === 'GLB' && cameraState !== 'running'
                      ? 'Approved 3D asset will load when you start the camera.'
                      : 'Preparing approved PNG asset…'}
          </p>
          {assetState === 'error' ? (
            <button type="button" onClick={retryAsset} className="mt-1 text-xs font-semibold text-red-800 underline">
              Retry asset
            </button>
          ) : null}
        </div>

        <div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-ivory-300 bg-white px-3 py-2">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-charcoal-500">Approximate fit</p>
            <p className="truncate text-xs text-charcoal-600">{getFrameSize(product)} frame · guidance only</p>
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
              aria-pressed={item.id === product.id}
              aria-label={`Change frame to ${item.frameCode}, ${item.name}`}
              onClick={() => selectProduct(item)}
              className={`w-[5.25rem] shrink-0 rounded-xl border p-1.5 text-left transition ${
                item.id === product.id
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
              <button type="button" disabled={!faceVisible || assetState !== 'ready'} onClick={() => void capturePhoto()} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-full bg-bronze-700 px-3 text-xs font-semibold text-white disabled:opacity-50">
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

        {cameraError && cameraState !== 'error' ? <p role="alert" className="mt-2 text-xs text-red-800">{cameraError}</p> : null}
        {photoError ? <p role="alert" className="mt-2 text-xs text-red-800">{photoError}</p> : null}
        {shareNotice ? <p role="status" className="mt-2 text-center text-xs text-sage-800">{shareNotice}</p> : null}
      </section>

      <section className="mx-auto mt-3 grid w-full max-w-[360px] gap-3 sm:max-w-[380px] sm:grid-cols-2">
        <div className="rounded-xl border border-ivory-300 bg-white p-3">
          <div className="flex items-center gap-3">
            <img src={getPrimaryImage(product)} alt={`${product.name} catalogue photo`} className="h-14 w-16 shrink-0 rounded-lg border border-ivory-200 bg-ivory-100 object-contain" />
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-bronze-700">{product.frameCode} · {product.frameShape}</p>
              <h2 className="font-display mt-1 truncate text-sm font-semibold text-charcoal-950">{product.name}</h2>
              <p className="mt-1 text-xs font-semibold text-charcoal-900">{formatInr(product.frameOnlyPriceInr)} frame only</p>
            </div>
          </div>
          <p className="mt-2 flex items-start gap-2 text-[10px] leading-relaxed text-charcoal-600">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Only approved VTO assets are rendered. Fit guidance is approximate.
          </p>
        </div>
        {capturedPhoto ? (
          <div className="rounded-xl border border-ivory-300 bg-white p-3">
            <h2 className="font-display text-sm font-semibold text-charcoal-950">Captured preview</h2>
            <img src={capturedPhoto.dataUrl} alt={`Virtual try-on preview with ${product.name}`} className="mt-2 w-full rounded-lg border border-ivory-200" />
            <button type="button" onClick={() => { setCapturedPhoto(null); setPhotoError(''); setShareNotice(''); }} className="mt-2 min-h-9 w-full rounded-full border border-ivory-300 text-xs font-medium text-charcoal-800">
              Retake snapshot
            </button>
          </div>
        ) : null}
      </section>
    </main>
  );
}
