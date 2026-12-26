import { createHmac, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { AppError, ERROR_CODES, sanitizeAttachmentFilename } from '@ghr/shared';

export interface SignedUrlParams {
  key: string;
  filename: string;
  contentType: string;
  expiresInSeconds: number;
  reportId: string;
  attachmentId: string;
}

export interface StorageProvider {
  putPrivateObject(key: string, body: Buffer, contentType: string): Promise<void>;
  getSignedDownloadUrl(params: SignedUrlParams): Promise<{ url: string; expiresAt: string }>;
  readLocalObject?(key: string): Promise<Buffer>;
}

export function createAttachmentSignature(
  params: { reportId: string; attachmentId: string; exp: number },
  secret: string,
): string {
  return createHmac('sha256', secret)
    .update(`att:${params.reportId}:${params.attachmentId}:${params.exp}`)
    .digest('base64url');
}

export function verifyAttachmentSignature(
  params: { reportId: string; attachmentId: string; exp: number; sig: string },
  secret: string,
  nowMs = Date.now(),
): boolean {
  if (!Number.isFinite(params.exp) || params.exp * 1000 <= nowMs) {
    return false;
  }
  const expected = createAttachmentSignature(
    { reportId: params.reportId, attachmentId: params.attachmentId, exp: params.exp },
    secret,
  );
  const a = Buffer.from(params.sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

export class S3R2StorageProvider implements StorageProvider {
  private readonly client: S3Client;
  private readonly bucketName: string;

  constructor(config: {
    endpoint: string;
    accessKeyId: string;
    secretAccessKey: string;
    bucketName: string;
  }) {
    this.bucketName = config.bucketName;
    this.client = new S3Client({
      region: 'auto',
      endpoint: config.endpoint,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  }

  async putPrivateObject(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucketName,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async getSignedDownloadUrl(params: SignedUrlParams): Promise<{ url: string; expiresAt: string }> {
    const safeName = sanitizeAttachmentFilename(params.filename).replace(/"/g, '');
    const command = new GetObjectCommand({
      Bucket: this.bucketName,
      Key: params.key,
      ResponseContentType: params.contentType,
      ResponseContentDisposition: `attachment; filename="${safeName}"`,
    });

    const url = await getSignedUrl(this.client, command, {
      expiresIn: params.expiresInSeconds,
    });
    const expiresAt = new Date(Date.now() + params.expiresInSeconds * 1000).toISOString();
    return { url, expiresAt };
  }
}

export class LocalSignedStorageProvider implements StorageProvider {
  private readonly baseDir: string;
  private readonly signingSecret: string;

  constructor(baseDir: string, signingSecret: string) {
    this.baseDir = path.resolve(baseDir);
    this.signingSecret = signingSecret;
  }

  private resolveSafePath(key: string): string {
    if (!key || key.includes('\0') || key.includes('..') || path.isAbsolute(key)) {
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Clave de almacenamiento inválida.');
    }
    const resolved = path.resolve(this.baseDir, key);
    if (!resolved.startsWith(this.baseDir + path.sep)) {
      throw new AppError(
        ERROR_CODES.FORBIDDEN,
        'Ruta de almacenamiento fuera del directorio permitido.',
      );
    }
    return resolved;
  }

  async putPrivateObject(key: string, body: Buffer): Promise<void> {
    const fullPath = this.resolveSafePath(key);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, body);
  }

  getSignedDownloadUrl(params: SignedUrlParams): Promise<{ url: string; expiresAt: string }> {
    const expEpochSec = Math.floor(Date.now() / 1000) + params.expiresInSeconds;
    const sig = createAttachmentSignature(
      { reportId: params.reportId, attachmentId: params.attachmentId, exp: expEpochSec },
      this.signingSecret,
    );
    const url = `/api/v1/reports/${params.reportId}/attachments/${params.attachmentId}/download?exp=${expEpochSec}&sig=${encodeURIComponent(sig)}`;
    return Promise.resolve({
      url,
      expiresAt: new Date(expEpochSec * 1000).toISOString(),
    });
  }

  async readLocalObject(key: string): Promise<Buffer> {
    const fullPath = this.resolveSafePath(key);
    try {
      return await fs.readFile(fullPath);
    } catch {
      throw new AppError(ERROR_CODES.NOT_FOUND, 'Archivo adjunto no encontrado.');
    }
  }
}

export class MemoryStorageProvider implements StorageProvider {
  public readonly objects = new Map<string, { body: Buffer; contentType: string }>();

  putPrivateObject(key: string, body: Buffer, contentType: string): Promise<void> {
    this.objects.set(key, { body: Buffer.from(body), contentType });
    return Promise.resolve();
  }

  getSignedDownloadUrl(params: SignedUrlParams): Promise<{ url: string; expiresAt: string }> {
    const expiresAt = new Date(Date.now() + params.expiresInSeconds * 1000).toISOString();
    return Promise.resolve({
      url: `https://private-storage.local/${encodeURIComponent(params.key)}?exp=${params.expiresInSeconds}`,
      expiresAt,
    });
  }
}
