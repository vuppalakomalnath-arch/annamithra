import * as ImagePicker from 'expo-image-picker';
import { supabase } from './supabase';
import { buildCanonicalStorageUrl } from './storageUrls';
import { validateImageUploadInput } from '../utils/uploadValidation';
import {
  hasSensitiveImageMetadata,
  stripImageMetadata,
} from '../utils/imageMetadata';

export { validateImageUploadInput };

export interface UploadResult {
  url: string;
  path: string;
}

async function blobToUint8Array(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result));
      } else {
        reject(new Error('Failed to read image bytes.'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('Image read error.'));
    reader.readAsArrayBuffer(blob);
  });
}

async function stripMetadataViaWebCanvas(
  blob: Blob,
  contentType: string
): Promise<Uint8Array | null> {
  if (
    typeof document === 'undefined' ||
    typeof createImageBitmap !== 'function'
  ) {
    return null;
  }

  try {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();

    const targetMime =
      contentType === 'image/png' || contentType === 'image/webp'
        ? contentType
        : 'image/jpeg';

    const reencoded: Blob | null = await new Promise((resolve) =>
      canvas.toBlob(resolve, targetMime, 0.85)
    );
    if (!reencoded) return null;
    return await blobToUint8Array(reencoded);
  } catch {
    return null;
  }
}

export const pickListingImage = async (): Promise<string | null> => {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    throw new Error('Permission to access device media library was denied.');
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [4, 3],
    quality: 0.8,
    exif: false,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  return result.assets[0].uri;
};

export const uploadListingImage = async (
  uri: string,
  userId: string
): Promise<UploadResult> => {
  const response = await fetch(uri);
  const blob = await response.blob();

  const { ext, contentType } = validateImageUploadInput({
    userId,
    mimeType: blob.type,
    sizeBytes: blob.size,
    uri,
  });

  const webStripped = await stripMetadataViaWebCanvas(blob, contentType);
  const rawBytes = webStripped ?? (await blobToUint8Array(blob));
  const cleanedBytes = stripImageMetadata(rawBytes, contentType);

  if (hasSensitiveImageMetadata(cleanedBytes, contentType)) {
    throw new Error('Unable to strip sensitive metadata from image.');
  }

  const randomSuffix = Math.random()
    .toString(36)
    .slice(2, 10)
    .replace(/[^a-z0-9]/g, '0');
  const fileName = `${userId.trim()}/${Date.now()}_${randomSuffix}.${ext}`;

  const uploadBody =
    typeof Blob !== 'undefined'
      ? new Blob([cleanedBytes.buffer.slice(
          cleanedBytes.byteOffset,
          cleanedBytes.byteOffset + cleanedBytes.byteLength
        ) as ArrayBuffer], { type: contentType })
      : cleanedBytes;

  const { data, error } = await supabase.storage
    .from('food-listing-images')
    .upload(fileName, uploadBody, {
      contentType,
      upsert: false,
    });

  if (error) {
    throw error;
  }

  return {
    url: buildCanonicalStorageUrl('food-listing-images', data.path),
    path: data.path,
  };
};
