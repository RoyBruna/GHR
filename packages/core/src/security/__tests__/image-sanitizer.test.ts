import { ERROR_CODES } from '@ghr/shared';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { detectImageMimeType, sanitizeReportImage } from '../image-sanitizer';

describe('Image sanitizer & magic-byte validation', () => {
  it('rejects non-image payloads disguised with .jpg extension (SVG, PE/EXE, HTML)', async () => {
    const fakeSvg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    expect(detectImageMimeType(fakeSvg)).toBeNull();
    await expect(
      sanitizeReportImage({ buffer: fakeSvg, originalFilename: 'dano.jpg' }),
    ).rejects.toMatchObject({ code: ERROR_CODES.VALIDATION_ERROR });

    const fakeExe = Buffer.from([
      0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0xff,
    ]);
    await expect(
      sanitizeReportImage({ buffer: fakeExe, originalFilename: 'foto.png' }),
    ).rejects.toMatchObject({ code: ERROR_CODES.VALIDATION_ERROR });
  });

  it('re-encodes valid JPEG/PNG images and strips all EXIF metadata', async () => {
    const jpegWithExif = await sharp({
      create: { width: 32, height: 32, channels: 3, background: { r: 30, g: 58, b: 95 } },
    })
      .withExif({
        IFD0: { ImageDescription: 'GPS-SECRET-METADATA' },
      })
      .jpeg()
      .toBuffer();

    const sanitized = await sanitizeReportImage({
      buffer: jpegWithExif,
      originalFilename: '../../foto habitacion.JPEG',
    });

    expect(sanitized.mimeType).toBe('image/jpeg');
    expect(sanitized.sanitizedFilename).toBe('foto habitacion.jpg');
    expect(sanitized.sha256Hash).toHaveLength(64);
    expect(sanitized.buffer.toString('latin1')).not.toContain('GPS-SECRET-METADATA');

    const meta = await sharp(sanitized.buffer).metadata();
    expect(meta.exif).toBeUndefined();
  });
});
