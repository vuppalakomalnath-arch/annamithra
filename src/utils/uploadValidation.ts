const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MiB
const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const validateImageUploadInput = (params: {
  userId: string;
  mimeType?: string | null;
  sizeBytes?: number | null;
  uri?: string | null;
}): { ext: string; contentType: string } => {
  if (!UUID_REGEX.test((params.userId || '').trim())) {
    throw new Error('Invalid user identifier for storage upload.');
  }

  const rawMime = (params.mimeType || '').split(';')[0].trim().toLowerCase();
  if (rawMime === 'image/svg+xml' || (rawMime && !ALLOWED_MIME_TO_EXT[rawMime])) {
    throw new Error('Only JPEG, PNG, and WebP images are permitted.');
  }

  let ext = rawMime ? ALLOWED_MIME_TO_EXT[rawMime] : '';
  if (!ext && params.uri && !params.uri.startsWith('data:') && !params.uri.startsWith('blob:')) {
    const match = params.uri.match(/\.([a-zA-Z0-9]+)(?:[?#]|$)/);
    const candidateExt = match?.[1]?.toLowerCase() ?? '';
    if (candidateExt === 'jpeg' || candidateExt === 'jpg') ext = 'jpg';
    else if (candidateExt === 'png' || candidateExt === 'webp') ext = candidateExt;
  }

  if (!ext) {
    throw new Error('Only JPEG, PNG, and WebP images are permitted.');
  }

  if (typeof params.sizeBytes === 'number' && params.sizeBytes > MAX_IMAGE_BYTES) {
    throw new Error('Image size must be 5 MB or smaller.');
  }

  const contentType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
  return { ext, contentType };
};
