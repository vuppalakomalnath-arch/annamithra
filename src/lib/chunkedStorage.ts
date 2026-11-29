export interface AsyncStorageBackend {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const DEFAULT_CHUNK_SIZE = 1800;

function sanitizeSecureKey(rawKey: string): string {
  // expo-secure-store restricts keys to [a-zA-Z0-9._-]
  return rawKey.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export function createChunkedSecureStorageAdapter(
  secureBackend: AsyncStorageBackend,
  legacyBackend?: AsyncStorageBackend,
  chunkSize = DEFAULT_CHUNK_SIZE
): AsyncStorageBackend {
  const getChunkKeys = (baseKey: string, count: number) =>
    Array.from({ length: count }, (_, i) => `${baseKey}__chunk_${i}`);

  const clearChunks = async (baseKey: string) => {
    const countRaw = await secureBackend.getItem(`${baseKey}__chunks`);
    const prevCount = countRaw ? parseInt(countRaw, 10) : 0;
    if (Number.isFinite(prevCount) && prevCount > 0) {
      await Promise.all(
        getChunkKeys(baseKey, prevCount).map((k) =>
          secureBackend.removeItem(k).catch(() => {})
        )
      );
    }
    await secureBackend.removeItem(`${baseKey}__chunks`).catch(() => {});
  };

  return {
    async getItem(key: string): Promise<string | null> {
      const baseKey = sanitizeSecureKey(key);
      const countRaw = await secureBackend.getItem(`${baseKey}__chunks`);

      if (countRaw) {
        const count = parseInt(countRaw, 10);
        if (!Number.isFinite(count) || count <= 0) return null;
        const parts = await Promise.all(
          getChunkKeys(baseKey, count).map((k) => secureBackend.getItem(k))
        );
        if (parts.some((p) => p === null)) return null;
        return parts.join('');
      }

      const direct = await secureBackend.getItem(baseKey);
      if (direct !== null) return direct;

      // Migrate legacy unencrypted AsyncStorage session seamlessly if present
      if (legacyBackend) {
        const legacyValue = await legacyBackend.getItem(key);
        if (legacyValue !== null) {
          await this.setItem(key, legacyValue);
          await legacyBackend.removeItem(key).catch(() => {});
          return legacyValue;
        }
      }

      return null;
    },

    async setItem(key: string, value: string): Promise<void> {
      const baseKey = sanitizeSecureKey(key);
      await clearChunks(baseKey);

      if (value.length <= chunkSize) {
        await secureBackend.setItem(baseKey, value);
      } else {
        await secureBackend.removeItem(baseKey).catch(() => {});
        const chunks: string[] = [];
        for (let i = 0; i < value.length; i += chunkSize) {
          chunks.push(value.slice(i, i + chunkSize));
        }
        await Promise.all(
          chunks.map((chunk, idx) =>
            secureBackend.setItem(`${baseKey}__chunk_${idx}`, chunk)
          )
        );
        await secureBackend.setItem(`${baseKey}__chunks`, String(chunks.length));
      }

      if (legacyBackend) {
        await legacyBackend.removeItem(key).catch(() => {});
      }
    },

    async removeItem(key: string): Promise<void> {
      const baseKey = sanitizeSecureKey(key);
      await clearChunks(baseKey);
      await secureBackend.removeItem(baseKey).catch(() => {});
      if (legacyBackend) {
        await legacyBackend.removeItem(key).catch(() => {});
      }
    },
  };
}
