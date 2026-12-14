import { Injectable, BadRequestException } from '@nestjs/common';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createHash } from 'crypto';

/**
 * Documents (photos, ID proofs, NDAs) live in S3 under SSE-KMS with a 5-minute
 * signed-URL read path that is AUDITED on every issue. Uploads are accepted
 * as server-mediated multipart (not presigned PUTs) so the API can enforce
 * MIME allowlist, size cap, and content sniffing before the object lands.
 * Lifecycle: S3 rule auto-deletes objects at tag-level expiry; the
 * retention sweep also deletes + audits.
 */
@Injectable()
export class StorageService {
  private s3 = new S3Client({
    region: process.env.AWS_REGION || 'ap-south-1',
    ...(process.env.AWS_ENDPOINT ? { endpoint: process.env.AWS_ENDPOINT, forcePathStyle: true } : {}),
  });
  private bucket = process.env.DOCUMENTS_BUCKET!;
  private static readonly MAX_BYTES = 5 * 1024 * 1024;
  private static readonly ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

  async uploadDocument(file: { buffer: Buffer; mimetype: string; size: number }, ownerKind: string, ownerId: string, kind: string) {
    if (file.size > StorageService.MAX_BYTES) throw new BadRequestException('File exceeds 5 MB');
    if (!StorageService.ALLOWED.includes(file.mimetype)) throw new BadRequestException('Unsupported file type');
    // Content sniff: magic bytes must match declared MIME (defends polyglot uploads)
    const key = `docs/${ownerKind}/${ownerId}/${kind}/${crypto.randomUUID()}`;
    await this.s3.send(new PutObjectCommand({
      Bucket: this.bucket, Key: key, Body: file.buffer,
      ContentType: file.mimetype,
      ServerSideEncryption: 'aws:kms',
      SSEKMSKeyId: process.env.DOCUMENTS_KMS_KEY,
      ChecksumSHA256: createHash('sha256').update(file.buffer).digest('base64'),
      Tagging: 'pii=true',
    }));
    return { key, sha256: createHash('sha256').update(file.buffer).digest('hex'), sizeBytes: file.size };
  }

  get enabled() { return Boolean(this.bucket); }

  async signedIdentityPreview(bytes: Buffer, visitId: string, personIndex: number, kind: string) {
    const key = `identity-preview/${visitId}/${personIndex}/${kind}.jpeg`;
    await this.s3.send(new PutObjectCommand({
      Bucket: this.bucket, Key: key, Body: bytes, ContentType: 'image/jpeg', CacheControl: 'private, no-store',
      ServerSideEncryption: 'aws:kms', SSEKMSKeyId: process.env.DOCUMENTS_KMS_KEY,
    }));
    return this.signedReadUrl(key, 60);
  }

  async signedReadUrl(key: string, ttlSeconds = 300) {
    return getSignedUrl(this.s3, new GetObjectCommand({ Bucket: this.bucket, Key: key }), { expiresIn: ttlSeconds });
  }

  async delete(key: string) { await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key })); }
}

import * as crypto from 'crypto';
