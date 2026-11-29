export interface SignedUrlCacheEntry {
  url: string;
  expiresAtMs: number;
}

export class SignedUrlCacheStore {
  private readonly store = new Map<string, SignedUrlCacheEntry>();

  getValid(key: string, nowMs = Date.now()): string | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAtMs <= nowMs) {
      this.store.delete(key);
      return null;
    }
    return entry.url;
  }

  set(key: string, url: string, ttlMs: number, nowMs = Date.now()): void {
    this.store.set(key, {
      url,
      expiresAtMs: nowMs + ttlMs,
    });
  }

  clear(): void {
    this.store.clear();
  }
}
