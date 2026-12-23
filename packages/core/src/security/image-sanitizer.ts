import { createHash } from 'node:crypto';
import {
  type AllowedImageMimeType,
  AppError,
  ERROR_CODES,
  REPORT_ATTACHMENT_MAX_BYTES,
  sanitizeAttachmentFilename,
} from '@ghr/shared';
import sharp from 'sharp';

export function detectImageMimeType(buffer: Buffer): AllowedImageMimeType | null {
  if (buffer.byteLength < 12) {
    return null;
  }

  // JPEG SOI marker: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP RIFF container signature: "RIFF"...."WEBP"
  const riff = buffer.subarray(0, 4).toString('ascii');
  const webp = buffer.subarray(8, 12).toString('ascii');
  if (riff === 'RIFF' && webp === 'WEBP') {
    return 'image/webp';
  }

  return null;
}

const MIME_TO_EXT: Record<AllowedImageMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export interface SanitizedImageResult {
  buffer: Buffer;
  mimeType: AllowedImageMimeType;
  extension: string;
  sizeBytes: number;
  sha256Hash: string;
  sanitizedFilename: string;
}

export async function sanitizeReportImage(input: {
  buffer: Buffer;
  originalFilename: string;
}): Promise<SanitizedImageResult> {
  if (input.buffer.byteLength === 0) {
    throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'El archivo adjunto está vacío.');
  }
  if (input.buffer.byteLength > REPORT_ATTACHMENT_MAX_BYTES) {
    throw new AppError(
      ERROR_CODES.VALIDATION_ERROR,
      'La imagen supera el tamaño máximo permitido de 4 MB.',
    );
  }

  const detectedMime = detectImageMimeType(input.buffer);
  if (!detectedMime) {
    throw new AppError(
      ERROR_CODES.VALIDATION_ERROR,
      'Formato de archivo no permitido. Solo se aceptan imágenes JPEG, PNG o WebP reales.',
    );
  }

  let outputBuffer: Buffer;
  try {
    // Re-encoding without .withMetadata() strips all EXIF/GPS/XMP tags and neutralizes polyglot payloads.
    let pipeline = sharp(input.buffer, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize(2400, 2400, { fit: 'inside', withoutEnlargement: true });

    if (detectedMime === 'image/jpeg') {
      pipeline = pipeline.jpeg({ quality: 82, mozjpeg: true });
    } else if (detectedMime === 'image/png') {
      pipeline = pipeline.png({ compressionLevel: 9 });
    } else {
      pipeline = pipeline.webp({ quality: 82 });
    }

    outputBuffer = await pipeline.toBuffer();
  } catch {
    throw new AppError(
      ERROR_CODES.VALIDATION_ERROR,
      'La imagen está dañada o no pudo procesarse de forma segura.',
    );
  }

  if (outputBuffer.byteLength === 0 || outputBuffer.byteLength > REPORT_ATTACHMENT_MAX_BYTES) {
    throw new AppError(
      ERROR_CODES.VALIDATION_ERROR,
      'La imagen procesada supera el límite permitido de 4 MB.',
    );
  }

  const extension = MIME_TO_EXT[detectedMime];
  const baseSafe = sanitizeAttachmentFilename(input.originalFilename);
  const dotIdx = baseSafe.lastIndexOf('.');
  const stem = (dotIdx > 0 ? baseSafe.slice(0, dotIdx) : baseSafe).slice(0, 100) || 'adjunto';
  const sanitizedFilename = `${stem}.${extension}`;

  return {
    buffer: outputBuffer,
    mimeType: detectedMime,
    extension,
    sizeBytes: outputBuffer.byteLength,
    sha256Hash: createHash('sha256').update(outputBuffer).digest('hex'),
    sanitizedFilename,
  };
}
