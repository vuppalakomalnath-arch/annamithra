export interface StorageObjectEntry {
  name: string;
  id?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface StorageBucketApi {
  list(
    path?: string,
    options?: { limit?: number; offset?: number }
  ): Promise<{ data: StorageObjectEntry[] | null; error: { message?: string } | null }>;
  remove(
    paths: string[]
  ): Promise<{ data?: unknown; error: { message?: string } | null }>;
}

export interface StorageClientLike {
  from(bucket: string): StorageBucketApi;
}

export const USER_OWNED_STORAGE_BUCKETS = [
  'food-listing-images',
  'avatars',
] as const;

async function collectBucketPaths(
  bucketApi: StorageBucketApi,
  folderPath: string
): Promise<string[]> {
  const collected: string[] = [];
  const limit = 100;
  let offset = 0;

  while (true) {
    const { data, error } = await bucketApi.list(folderPath, { limit, offset });
    if (error) {
      throw new Error(
        'Unable to clean up uploaded files before account deletion. Your account has not been deleted—please try again.'
      );
    }

    const entries = data || [];
    for (const entry of entries) {
      if (!entry?.name || entry.name === '.' || entry.name === '..') continue;
      const fullPath = `${folderPath}/${entry.name}`;
      const isNestedFolder = entry.id === null && !entry.metadata;
      if (isNestedFolder) {
        const nested = await collectBucketPaths(bucketApi, fullPath);
        collected.push(...nested);
      } else {
        collected.push(fullPath);
      }
    }

    if (entries.length < limit) break;
    offset += limit;
  }

  return collected;
}

/**
 * Deletes every Storage object owned by `userId` via the authenticated Storage API
 * prior to `delete_my_account()`. Throws cleanly on partial or transient failures so
 * database/Auth deletion never strands orphaned private files without retry access.
 */
export async function purgeUserStorageObjects(
  userId: string,
  storageClient: StorageClientLike
): Promise<number> {
  const cleanUserId = userId.trim();
  if (!cleanUserId) {
    throw new Error('Authentication required before deleting storage objects.');
  }

  let deletedCount = 0;

  for (const bucket of USER_OWNED_STORAGE_BUCKETS) {
    const bucketApi = storageClient.from(bucket);
    const paths = await collectBucketPaths(bucketApi, cleanUserId);

    for (let i = 0; i < paths.length; i += 100) {
      const batch = paths.slice(i, i + 100);
      const { error } = await bucketApi.remove(batch);
      if (error) {
        throw new Error(
          'Unable to clean up uploaded files before account deletion. Your account has not been deleted—please try again.'
        );
      }
      deletedCount += batch.length;
    }
  }

  return deletedCount;
}
