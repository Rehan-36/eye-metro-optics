import { useEffect, useRef, useState } from 'react';
import { ExternalLink, ImagePlus, LoaderCircle, Trash2, Upload } from 'lucide-react';

type MediaKind = 'image' | 'video' | 'model';
type MediaUploadSource = 'cloudinary' | 'external';
type MediaUploadStatus = 'processing' | 'complete' | 'failed';

interface MediaUploadFieldProps {
  folder: string;
  kind: MediaKind;
  label: string;
  onChange: (url: string, storagePath: string, source?: MediaUploadSource) => void;
  onUploadStatus?: (status: MediaUploadStatus, message?: string) => void;
  onValidationChange?: (valid: boolean, message?: string) => void;
  allowedImageTypes?: readonly string[];
  storagePath: string;
  url: string;
  allowRemove?: boolean;
  allowExternalUrl?: boolean;
  previewVideo?: boolean;
  showEmptyPreview?: boolean;
  required?: boolean;
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const MAX_MODEL_BYTES = 50 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];

function safeFileName(fileName: string): string {
  return fileName.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-|-$/g, '') || 'upload';
}

function resolveHttpUrl(value: string): string | null {
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function MediaUploadField({
  folder,
  kind,
  label,
  onChange,
  onUploadStatus,
  onValidationChange,
  allowedImageTypes,
  storagePath,
  url,
  allowRemove = true,
  allowExternalUrl = false,
  previewVideo = false,
  showEmptyPreview = true,
  required = false,
}: MediaUploadFieldProps) {
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [externalMode, setExternalMode] = useState(allowExternalUrl && kind === 'image');
  const [externalValue, setExternalValue] = useState(url);
  const [localPreview, setLocalPreview] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<XMLHttpRequest | null>(null);
  const localPreviewRef = useRef('');
  const mountedRef = useRef(false);
  const activeImagePreviewRef = useRef('');
  const maxBytes = kind === 'image'
    ? MAX_IMAGE_BYTES
    : kind === 'video' ? MAX_VIDEO_BYTES : MAX_MODEL_BYTES;
  const previewUrl = localPreview || url;
  const displayPreviewUrl = externalMode && kind === 'image'
    ? error ? '' : resolveHttpUrl(externalValue) ?? ''
    : previewUrl;
  activeImagePreviewRef.current = displayPreviewUrl;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      uploadRef.current?.abort();
      if (localPreviewRef.current) URL.revokeObjectURL(localPreviewRef.current);
    };
  }, []);

  useEffect(() => {
    setExternalValue(url);
  }, [url]);

  const uploadFile = async (file: File) => {
    setError('');
    setPreviewError('');
    const isAllowedType = kind === 'image'
      ? (allowedImageTypes ?? IMAGE_TYPES).includes(file.type)
      : kind === 'video'
        ? VIDEO_TYPES.includes(file.type)
        : file.name.toLowerCase().endsWith('.glb')
          && ['model/gltf-binary', 'application/octet-stream', ''].includes(file.type);
    if (!isAllowedType) {
      setError(kind === 'image'
        ? allowedImageTypes?.length === 1 && allowedImageTypes[0] === 'image/png'
          ? 'Choose a PNG image.'
          : 'Choose a JPEG, PNG, WebP, or GIF image.'
        : kind === 'video'
          ? 'Choose an MP4, WebM, or QuickTime video.'
          : 'Choose a valid binary .glb model file.');
      onUploadStatus?.('failed', 'Choose a valid binary .glb model file.');
      return;
    }
    if (file.size > maxBytes) {
      const maximumSize = kind === 'image' ? '10 MB' : kind === 'video' ? '200 MB' : '50 MB';
      setError(`This file is too large. Maximum size: ${maximumSize}.`);
      onUploadStatus?.('failed', `This file is too large. Maximum size: ${maximumSize}.`);
      return;
    }

    try {
      if (kind === 'model') {
        if (file.size < 20) throw new Error('The GLB file is incomplete.');
        const header = new DataView(await file.slice(0, 12).arrayBuffer());
        if (
          header.getUint32(0, true) !== 0x46546c67
          || header.getUint32(4, true) !== 2
          || header.getUint32(8, true) !== file.size
        ) {
          throw new Error('The file is not a valid binary glTF 2.0 (.glb) model.');
        }
      } else if (
        kind === 'image'
        && allowedImageTypes?.length === 1
        && allowedImageTypes[0] === 'image/png'
      ) {
        const signature = new Uint8Array(await file.slice(0, 8).arrayBuffer());
        const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
        if (signature.length !== pngSignature.length
          || signature.some((byte, index) => byte !== pngSignature[index])) {
          throw new Error('The selected file is not a valid PNG image.');
        }
      }
    } catch (validationError) {
      const message = validationError instanceof Error
        ? validationError.message
        : 'The selected file could not be validated.';
      setError(message);
      onUploadStatus?.('failed', message);
      return;
    }

    onValidationChange?.(false, 'Waiting for the uploaded image to be ready.');
    if (localPreviewRef.current) URL.revokeObjectURL(localPreviewRef.current);
    const objectUrl = URL.createObjectURL(file);
    localPreviewRef.current = objectUrl;
    setLocalPreview(objectUrl);
    onUploadStatus?.('processing');
    const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME?.trim();
    const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET?.trim();
    if (!cloudName || !uploadPreset) {
      setError('Cloudinary uploads are not configured. Contact the site administrator.');
      setProgress(null);
      onUploadStatus?.('failed', 'Cloudinary uploads are not configured.');
      return;
    }

    setProgress(0);
    const resourceType = kind === 'model' ? 'raw' : kind;
    const uploadFolder = folder;
    const formData = new FormData();
    formData.append('file', file);
    formData.append('upload_preset', uploadPreset);
    formData.append('folder', uploadFolder);
    formData.append(
      'public_id',
      `${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${kind === 'model' ? safeFileName(file.name) : safeFileName(file.name).replace(/\.[^.]+$/, '')}`,
    );

    const request = new XMLHttpRequest();
    uploadRef.current = request;
    request.open(
      'POST',
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/upload`,
    );
    request.upload.onprogress = (event) => {
      if (mountedRef.current && event.lengthComputable) {
        setProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    request.onload = () => {
      uploadRef.current = null;
      if (!mountedRef.current) return;
      let payload: {
        secure_url?: unknown;
        error?: { message?: unknown };
      } = {};
      try {
        payload = JSON.parse(request.responseText) as typeof payload;
      } catch {
        setError('Cloudinary returned an unreadable upload response.');
        setProgress(null);
        onUploadStatus?.('failed', 'Cloudinary returned an unreadable upload response.');
        return;
      }
      if (request.status < 200 || request.status >= 300 || typeof payload.secure_url !== 'string') {
        const message = typeof payload.error?.message === 'string'
          ? payload.error.message
          : 'The upload failed. Please try again.';
        console.error(`Could not upload ${kind} media to Cloudinary:`, message);
        setError(message);
        setProgress(null);
        onUploadStatus?.('failed', message);
        return;
      }
      const storagePath = `${uploadFolder}/${safeFileName(file.name)}`;
      onChange(payload.secure_url, storagePath, 'cloudinary');
      onUploadStatus?.('complete');
      setProgress(null);
      if (localPreviewRef.current) URL.revokeObjectURL(localPreviewRef.current);
      localPreviewRef.current = '';
      setLocalPreview('');
    };
    request.onerror = () => {
      uploadRef.current = null;
      if (!mountedRef.current) return;
      console.error(`Cloudinary ${kind} upload network error.`);
      setError('The upload could not reach Cloudinary. Check your connection and retry.');
      setProgress(null);
      onUploadStatus?.('failed', 'The upload could not reach Cloudinary.');
    };
    request.onabort = () => {
      uploadRef.current = null;
      if (mountedRef.current) setProgress(null);
    };
    request.send(formData);
  };

  const setExternalUrl = (value: string) => {
    setError('');
    setPreviewError('');
    if (!value.trim()) {
      onChange('', '', 'external');
      onValidationChange?.(!required);
      return;
    }
    const parsedUrl = resolveHttpUrl(value);
    if (!parsedUrl) {
      const message = `Enter a valid HTTP or HTTPS ${kind} URL.`;
      setError(message);
      onValidationChange?.(false, message);
      return;
    }
    onValidationChange?.(false, 'Waiting for the image preview to load.');
    onChange(parsedUrl, '', 'external');
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-[#504D46]">{label}</p>
        {allowExternalUrl ? (
          <button
            className="text-[11px] font-semibold text-[#80643A] hover:underline"
            onClick={() => {
              setExternalMode((current) => !current);
              setExternalValue(url);
              setError('');
            }}
            type="button"
          >
            {externalMode ? 'Upload a file instead' : kind === 'image' ? 'Paste Image URL' : 'Paste external URL'}
          </button>
        ) : null}
      </div>

      {externalMode ? (
        <input
          aria-label={`${label} external URL`}
          className="h-10 w-full rounded-xl border border-[#E4DED5] bg-white px-3 text-sm outline-none focus:border-[#A98550]"
          onChange={(event) => {
            const value = event.target.value;
            setExternalValue(value);
            setExternalUrl(value);
          }}
          placeholder={kind === 'image' ? 'Paste image URL (https://...)' : 'https://...'}
          type="url"
          value={externalValue}
        />
      ) : (
        <>
          <input
            accept={kind === 'image'
              ? allowedImageTypes?.length ? allowedImageTypes.join(',') : 'image/*'
              : kind === 'video' ? 'video/*' : '.glb,model/gltf-binary,application/octet-stream'}
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void uploadFile(file);
              event.target.value = '';
            }}
            ref={inputRef}
            type="file"
          />
          <button
            className="flex min-h-11 w-full min-w-0 flex-wrap items-center justify-center gap-2 rounded-xl border border-dashed border-[#D8D1C6] bg-white px-3 py-2 text-center text-xs font-semibold leading-snug text-[#615D54] transition hover:border-[#A98550] hover:bg-[#FBFAF8] disabled:cursor-wait disabled:opacity-70"
            disabled={progress !== null}
            onClick={() => inputRef.current?.click()}
            type="button"
          >
            {progress !== null ? <LoaderCircle className="h-4 w-4 shrink-0 animate-spin" /> : <Upload className="h-4 w-4 shrink-0" />}
            {progress !== null
              ? `Uploading ${progress}%`
              : `Choose ${kind === 'image' ? 'photo' : kind === 'video' ? 'video' : 'GLB model'} from device`}
          </button>
          <p className="text-[10px] text-[#8D887E]">
            {kind === 'image'
              ? allowedImageTypes?.length === 1 && allowedImageTypes[0] === 'image/png'
                ? 'PNG image with transparency · up to 10 MB'
                : 'JPEG, PNG, WebP or GIF · up to 10 MB'
              : kind === 'video'
                ? 'MP4, WebM or MOV · up to 200 MB'
                : 'Binary GLB model · up to 50 MB'}
          </p>
        </>
      )}

      {progress !== null ? (
        <div
          aria-label="Upload progress"
          aria-valuemax={100}
          aria-valuemin={0}
          aria-valuenow={progress}
          className="h-2 overflow-hidden rounded-full bg-[#ECE7DF]"
          role="progressbar"
        >
          <div className="h-full rounded-full bg-emerald-600 transition-[width]" style={{ width: `${progress}%` }} />
        </div>
      ) : null}

      {displayPreviewUrl ? (
        <div className="relative overflow-hidden rounded-xl border border-[#E8E3DB] bg-[#F5F2ED]">
          {kind === 'image' ? (
            previewError ? (
              <div className="flex min-h-24 flex-col items-center justify-center gap-2 px-4 py-3 text-center text-xs text-rose-700" role="alert">
                <ImagePlus className="h-5 w-5" />
                <span>Image preview unavailable. Check the URL or choose another image.</span>
              </div>
            ) : (
              <img
                alt={`${label} preview`}
                className="max-h-48 w-full object-contain"
                onError={() => {
                  if (activeImagePreviewRef.current !== displayPreviewUrl) return;
                  const message = 'This image URL could not be loaded. Check the link or choose a different image.';
                  setPreviewError(message);
                  onValidationChange?.(false, message);
                }}
                onLoad={() => {
                  if (activeImagePreviewRef.current !== displayPreviewUrl) return;
                  if (localPreviewRef.current === displayPreviewUrl) return;
                  setPreviewError('');
                  onValidationChange?.(true);
                }}
                src={displayPreviewUrl}
              />
            )
          ) : kind === 'video' && (previewVideo || storagePath || localPreview) ? (
            <video className="max-h-52 w-full bg-black" controls preload="metadata" src={displayPreviewUrl} />
          ) : (
            <a className="flex items-center gap-2 p-3 text-xs font-semibold text-[#80643A] hover:underline" href={displayPreviewUrl} rel="noreferrer" target="_blank">
              <ExternalLink className="h-4 w-4" />
              {kind === 'model' ? 'Open GLB model' : 'Open linked video'}
            </a>
          )}
          {url && allowRemove ? (
            <button
              aria-label={`Remove ${label}`}
              className="absolute right-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/95 text-rose-700 shadow"
              onClick={() => {
                onChange('', '');
                setExternalValue('');
                setPreviewError('');
                onValidationChange?.(!required);
                if (localPreviewRef.current) URL.revokeObjectURL(localPreviewRef.current);
                localPreviewRef.current = '';
                setLocalPreview('');
              }}
              type="button"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      ) : showEmptyPreview ? (
        <div className="flex h-20 items-center justify-center rounded-xl border border-[#E8E3DB] bg-white text-[#A59F93]">
          <ImagePlus className="h-6 w-6" />
        </div>
      ) : null}

      {error ? <p className="text-xs text-rose-700" role="alert">{error}</p> : null}
      {previewError ? <p className="text-xs text-rose-700" role="alert">{previewError}</p> : null}
    </div>
  );
}
