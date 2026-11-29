import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import {
  AppStorageBucket,
  parseSupabaseStorageRef,
} from '../utils/storageUrlParser';

interface CacheEntry {
  url: string;
  expiresAtMs: number;
}

const SIGNED_URL_TTL_SECONDS = 3600; // 1 hour server TTL
const CLIENT_CACHE_TTL_MS = 45 * 60 * 1000; // refresh 15m before expiry
const signedUrlCache = new Map<string, CacheEntry>();

export async function resolveStorageUrl(rawUrl?: string | null): Promise<string | null> {
  if (!rawUrl) return null;
  const ref = parseSupabaseStorageRef(rawUrl);
  if (!ref) return rawUrl;

  const cacheKey = `${ref.bucket}:${ref.path}`;
  const cached = signedUrlCache.get(cacheKey);
  if (cached && cached.expiresAtMs > Date.now()) {
    return cached.url;
  }

  const { data, error } = await supabase.storage
    .from(ref.bucket)
    .createSignedUrl(ref.path, SIGNED_URL_TTL_SECONDS);

  if (error || !data?.signedUrl) {
    return null;
  }

  signedUrlCache.set(cacheKey, {
    url: data.signedUrl,
    expiresAtMs: Date.now() + CLIENT_CACHE_TTL_MS,
  });
  return data.signedUrl;
}

export function buildCanonicalStorageUrl(
  bucket: AppStorageBucket,
  path: string
): string {
  const baseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, '');
  const cleanPath = path.replace(/^\/+/, '');
  if (baseUrl) {
    return `${baseUrl}/storage/v1/object/authenticated/${bucket}/${cleanPath}`;
  }
  const { data } = supabase.storage.from(bucket).getPublicUrl(cleanPath);
  return data.publicUrl.replace('/storage/v1/object/public/', '/storage/v1/object/authenticated/');
}

export function clearSignedUrlCache(): void {
  signedUrlCache.clear();
}

export function useResolvedStorageUrl(rawUrl?: string | null): string | null {
  const isStorageRef = Boolean(parseSupabaseStorageRef(rawUrl));
  const [resolvedEntry, setResolvedEntry] = useState<{
    rawUrl: string;
    signedUrl: string | null;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!rawUrl || !parseSupabaseStorageRef(rawUrl)) {
      return;
    }

    resolveStorageUrl(rawUrl)
      .then((url) => {
        if (!cancelled) {
          setResolvedEntry({ rawUrl, signedUrl: url });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setResolvedEntry({ rawUrl, signedUrl: null });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [rawUrl]);

  if (!rawUrl) return null;
  if (!isStorageRef) return rawUrl;
  return resolvedEntry && resolvedEntry.rawUrl === rawUrl ? resolvedEntry.signedUrl : null;
}
