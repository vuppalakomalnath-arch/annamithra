const JPEG_SOI_0 = 0xff;
const JPEG_SOI_1 = 0xd8;

// Markers stripped for privacy (EXIF/GPS/XMP, ICC/extended tags, Adobe/IPTC, comments)
const STRIPPED_JPEG_MARKERS = new Set<number>([
  0xe1, // APP1 (EXIF / XMP / GPS)
  0xe2, // APP2
  0xec, // APP12
  0xed, // APP13 (IPTC / Photoshop)
  0xee, // APP14
  0xfe, // COM (Comment)
]);

const SENSITIVE_PNG_CHUNKS = new Set<string>(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function writeUint32LE(bytes: Uint8Array, offset: number, val: number): void {
  bytes[offset] = val & 0xff;
  bytes[offset + 1] = (val >>> 8) & 0xff;
  bytes[offset + 2] = (val >>> 16) & 0xff;
  bytes[offset + 3] = (val >>> 24) & 0xff;
}

function concatChunks(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

function asciiAt(bytes: Uint8Array, offset: number, len = 4): string {
  let s = '';
  for (let i = 0; i < len; i++) {
    s += String.fromCharCode(bytes[offset + i]);
  }
  return s;
}

export function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 4 || bytes[0] !== JPEG_SOI_0 || bytes[1] !== JPEG_SOI_1) {
    throw new Error('Invalid JPEG file signature.');
  }

  const out: Uint8Array[] = [bytes.subarray(0, 2)];
  let pos = 2;

  while (pos < bytes.length) {
    if (bytes[pos] !== 0xff) {
      // Entropy-coded remainder after SOS if reached
      out.push(bytes.subarray(pos));
      break;
    }

    while (pos < bytes.length && bytes[pos] === 0xff) {
      pos++;
    }
    if (pos >= bytes.length) break;

    const marker = bytes[pos];
    pos++;

    // EOI or standalone markers (RST0..7, TEM)
    if (marker === 0xd9) {
      out.push(new Uint8Array([0xff, 0xd9]));
      break;
    }
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      out.push(new Uint8Array([0xff, marker]));
      continue;
    }

    // SOS (Start of Scan): copy SOS header + entire entropy stream through EOI verbatim
    if (marker === 0xda) {
      out.push(new Uint8Array([0xff, 0xda]));
      out.push(bytes.subarray(pos));
      break;
    }

    if (pos + 2 > bytes.length) {
      throw new Error('Truncated JPEG segment.');
    }
    const segLen = readUint16BE(bytes, pos);
    if (segLen < 2 || pos + segLen > bytes.length) {
      throw new Error('Malformed JPEG segment length.');
    }

    if (!STRIPPED_JPEG_MARKERS.has(marker)) {
      out.push(new Uint8Array([0xff, marker]));
      out.push(bytes.subarray(pos, pos + segLen));
    }

    pos += segLen;
  }

  return concatChunks(out);
}

export function stripPngMetadata(bytes: Uint8Array): Uint8Array {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 8 || !sig.every((b, i) => bytes[i] === b)) {
    throw new Error('Invalid PNG file signature.');
  }

  const out: Uint8Array[] = [bytes.subarray(0, 8)];
  let pos = 8;

  while (pos + 8 <= bytes.length) {
    const length = readUint32BE(bytes, pos);
    const chunkType = asciiAt(bytes, pos + 4, 4);
    const totalChunkSize = 12 + length;
    if (pos + totalChunkSize > bytes.length) {
      throw new Error('Malformed PNG chunk.');
    }

    if (!SENSITIVE_PNG_CHUNKS.has(chunkType)) {
      out.push(bytes.subarray(pos, pos + totalChunkSize));
    }

    pos += totalChunkSize;
    if (chunkType === 'IEND') break;
  }

  return concatChunks(out);
}

export function stripWebpMetadata(bytes: Uint8Array): Uint8Array {
  if (
    bytes.length < 12 ||
    asciiAt(bytes, 0, 4) !== 'RIFF' ||
    asciiAt(bytes, 8, 4) !== 'WEBP'
  ) {
    throw new Error('Invalid WebP file signature.');
  }

  const bodyChunks: Uint8Array[] = [];
  let pos = 12;

  while (pos + 8 <= bytes.length) {
    const fourCC = asciiAt(bytes, pos, 4);
    const chunkSize = readUint32LE(bytes, pos + 4);
    const paddedSize = chunkSize + (chunkSize % 2);
    const totalChunkSize = 8 + paddedSize;

    if (pos + 8 + chunkSize > bytes.length) {
      throw new Error('Malformed WebP chunk.');
    }

    const slice = bytes.subarray(pos, Math.min(bytes.length, pos + totalChunkSize));

    if (fourCC !== 'EXIF' && fourCC !== 'XMP ') {
      const copy = new Uint8Array(slice);
      // Clear EXIF (0x08) and XMP (0x04) feature flags in VP8X header if present
      if (fourCC === 'VP8X' && copy.length >= 12) {
        copy[8] = copy[8] & ~(0x04 | 0x08);
      }
      bodyChunks.push(copy);
    }

    pos += totalChunkSize;
  }

  const body = concatChunks(bodyChunks);
  const result = new Uint8Array(12 + body.length);
  result.set(bytes.subarray(0, 12), 0);
  writeUint32LE(result, 4, 4 + body.length);
  result.set(body, 12);
  return result;
}

export function hasSensitiveImageMetadata(bytes: Uint8Array, mimeType: string): boolean {
  const normalized = mimeType.toLowerCase().trim();

  if (normalized === 'image/jpeg' || normalized === 'image/jpg') {
    if (bytes.length < 4 || bytes[0] !== JPEG_SOI_0 || bytes[1] !== JPEG_SOI_1) {
      return false;
    }
    let pos = 2;
    while (pos < bytes.length) {
      if (bytes[pos] !== 0xff) break;
      while (pos < bytes.length && bytes[pos] === 0xff) pos++;
      if (pos >= bytes.length) break;
      const marker = bytes[pos++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
        continue;
      }
      if (STRIPPED_JPEG_MARKERS.has(marker)) return true;
      if (pos + 2 > bytes.length) break;
      pos += readUint16BE(bytes, pos);
    }
    return false;
  }

  if (normalized === 'image/png') {
    let pos = 8;
    while (pos + 8 <= bytes.length) {
      const len = readUint32BE(bytes, pos);
      const chunkType = asciiAt(bytes, pos + 4, 4);
      if (SENSITIVE_PNG_CHUNKS.has(chunkType)) return true;
      const step = 12 + len;
      if (pos + step > bytes.length) break;
      pos += step;
      if (chunkType === 'IEND') break;
    }
    return false;
  }

  if (normalized === 'image/webp') {
    let pos = 12;
    while (pos + 8 <= bytes.length) {
      const fourCC = asciiAt(bytes, pos, 4);
      const size = readUint32LE(bytes, pos + 4);
      if (fourCC === 'EXIF' || fourCC === 'XMP ') return true;
      pos += 8 + size + (size % 2);
    }
    return false;
  }

  return false;
}

export function stripImageMetadata(bytes: Uint8Array, mimeType: string): Uint8Array {
  const normalized = mimeType.toLowerCase().trim();
  if (normalized === 'image/jpeg' || normalized === 'image/jpg') {
    return stripJpegMetadata(bytes);
  }
  if (normalized === 'image/png') {
    return stripPngMetadata(bytes);
  }
  if (normalized === 'image/webp') {
    return stripWebpMetadata(bytes);
  }
  throw new Error('Only JPEG, PNG, and WebP images are permitted.');
}
