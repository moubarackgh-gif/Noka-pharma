import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { storage } from './firebase';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB before client-side compression

export const MAX_FIRESTORE_RX_DATA_URL_CHARS = 245_000;
export const MAX_MEDICATION_PHOTO_DATA_URL_CHARS = 175_000;

export function sanitizeStorageFileName(name: string): string {
  const cleaned = name
    .replace(/\.\.+/g, '_')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^[._-]+/, '')
    .slice(0, 120);
  return cleaned || 'ordonnance';
}

export function buildPrivatePrescriptionPath(
  pharmacyId: string,
  patientId: string,
  rxId: string,
  fileName: string
): string {
  const safePharmacy = pharmacyId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safePatient = patientId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeRx = rxId.replace(/[^a-zA-Z0-9_-]/g, '');
  return `prescriptions/${safePharmacy}/${safePatient}/${safeRx}/${sanitizeStorageFileName(fileName)}`;
}

export function validatePrescriptionFile(file: File): string | null {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return 'Formats acceptés : JPG, PNG, WebP ou PDF.';
  }
  if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
    return 'Taille maximale autorisée : 10 Mo.';
  }
  return null;
}

/**
 * Detects when Firebase Storage is unavailable, unprovisioned (HTTP 404 / storage/unknown),
 * unauthorized, or missing rules so callers can safely fall back to private Firestore storage.
 */
export function isStorageUnavailableError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  const combined = `${code} ${msg}`;
  return (
    combined.includes('storage/unknown') ||
    combined.includes('storage/bucket-not-found') ||
    combined.includes('storage/object-not-found') ||
    combined.includes('storage/unauthorized') ||
    combined.includes('storage/unauthenticated') ||
    combined.includes('storage/project-not-found') ||
    combined.includes('storage/retry-limit-exceeded') ||
    combined.includes('not found') ||
    combined.includes('404') ||
    combined.includes('permission') ||
    combined.includes('cors') ||
    combined.includes('failed to fetch') ||
    combined.includes('network')
  );
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Impossible de lire ce fichier sur cet appareil.'));
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.length > 0) {
        resolve(reader.result);
      } else {
        reject(new Error('Fichier vide ou illisible.'));
      }
    };
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('Format d’image non reconnu.'));
    img.onload = () => resolve(img);
    img.src = src;
  });
}

/**
 * Compresses any browser-supported image onto a white-backed JPEG canvas
 * with progressive downscaling and quality reduction until it fits within maxChars.
 */
export async function compressImageToDataUrl(
  file: File,
  options?: {
    maxSide?: number;
    maxChars?: number;
    initialQuality?: number;
  }
): Promise<{ dataUrl: string; mimeType: 'image/jpeg' }> {
  const maxChars = options?.maxChars ?? MAX_FIRESTORE_RX_DATA_URL_CHARS;
  const startSide = options?.maxSide ?? 1100;
  const startQuality = options?.initialQuality ?? 0.78;

  if (!file.type.startsWith('image/')) {
    throw new Error('Veuillez sélectionner une image (JPG, PNG ou WebP).');
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('Image trop volumineuse (max 10 Mo avant compression).');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);
  const naturalW = img.naturalWidth || img.width || 1;
  const naturalH = img.naturalHeight || img.height || 1;

  const sideAttempts = [startSide, Math.round(startSide * 0.8), Math.round(startSide * 0.62), 600, 460, 360];
  const qualityAttempts = [startQuality, 0.66, 0.56, 0.46, 0.38];

  let lastResult = '';
  for (const side of sideAttempts) {
    const scale = Math.min(1, side / Math.max(naturalW, naturalH));
    const width = Math.max(1, Math.round(naturalW * scale));
    const height = Math.max(1, Math.round(naturalH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Compression image indisponible sur cet appareil.');
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    for (const q of qualityAttempts) {
      const candidate = canvas.toDataURL('image/jpeg', q);
      lastResult = candidate;
      if (candidate.length <= maxChars) {
        return { dataUrl: candidate, mimeType: 'image/jpeg' };
      }
    }
  }

  if (lastResult.length <= maxChars) {
    return { dataUrl: lastResult, mimeType: 'image/jpeg' };
  }
  throw new Error('Impossible de compresser suffisamment cette image. Essayez une photo plus nette et cadrée.');
}

/**
 * Reads a small PDF file as a data URL when it fits inside the private Firestore document budget.
 */
export async function readSmallPdfAsDataUrl(
  file: File,
  maxChars = MAX_FIRESTORE_RX_DATA_URL_CHARS
): Promise<string | undefined> {
  if (file.type !== 'application/pdf') return undefined;
  // Base64 inflates size by ~1.34x
  if (file.size * 1.38 > maxChars) return undefined;
  const raw = await readFileAsDataUrl(file);
  return raw.length <= maxChars ? raw : undefined;
}

/**
 * Uploads a medical prescription file strictly to private Firebase Storage.
 * Never makes the object public; authorized readers request a temporary download URL on demand.
 */
export async function uploadPrivatePrescription(params: {
  pharmacyId: string;
  patientId: string;
  rxId: string;
  file: File;
}): Promise<{
  storagePath: string;
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
}> {
  const err = validatePrescriptionFile(params.file);
  if (err) throw new Error(err);

  const safeName = sanitizeStorageFileName(params.file.name);
  const storagePath = buildPrivatePrescriptionPath(
    params.pharmacyId,
    params.patientId,
    params.rxId,
    safeName
  );
  const objectRef = ref(storage, storagePath);

  await uploadBytes(objectRef, params.file, {
    contentType: params.file.type,
    customMetadata: {
      patientId: params.patientId,
      pharmacyId: params.pharmacyId,
      rxId: params.rxId,
      visibility: 'private',
    },
  });

  return {
    storagePath,
    fileName: safeName,
    mimeType: params.file.type as 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf',
  };
}

/**
 * Fetches an authenticated download URL for an authorized patient/pharmacy/admin viewer.
 */
export async function getAuthorizedPrescriptionUrl(storagePath: string): Promise<string> {
  if (!storagePath.startsWith('prescriptions/')) {
    throw new Error('Chemin de document médical invalide.');
  }
  return getDownloadURL(ref(storage, storagePath));
}
