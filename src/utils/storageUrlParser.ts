export type AppStorageBucket = 'food-listing-images' | 'avatars';

export interface SupabaseStorageRef {
  bucket: AppStorageBucket;
  path: string;
}

const STORAGE_OBJECT_PATTERN =
  /\/storage\/v1\/object\/(?:public|sign|authenticated)\/(food-listing-images|avatars)\/([^?]+)/i;

/**
 * Extracts `{ bucket, path }` from canonical Supabase Storage URLs
 * (`/storage/v1/object/public|sign|authenticated/<bucket>/<path>`).
 * Returns null for external URLs (e.g. Unsplash) or local file/blob URIs.
 */
export function parseSupabaseStorageRef(
  rawUrl?: string | null
): SupabaseStorageRef | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const match = trimmed.match(STORAGE_OBJECT_PATTERN);
  if (!match) return null;

  const bucket = match[1] as AppStorageBucket;
  const decodedPath = decodeURIComponent(match[2]).replace(/^\/+/, '');
  if (!decodedPath || decodedPath.includes('..')) return null;

  return { bucket, path: decodedPath };
}
