import { Injectable } from '@nestjs/common';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createHash } from 'crypto';
import { assertIdentityJpeg } from '../visitors/identity-evidence';

// Government ID and face images use private, short-lived reads.
@Injectable()
export class StorageService {
  private s3 = new S3Client({
    region: process.env.AWS_REGION || 'ap-south-1',
    ...(process.env.AWS_ENDPOINT ? { endpoint: process.env.AWS_ENDPOINT, forcePathStyle: true } : {}),
  });
  private bucket = process.env.DOCUMENTS_BUCKET!;

  onModuleDestroy() {
    this.s3.destroy();
  }
  async putIdentity(key: string, bytes: Buffer) {
    this.assertIdentityKey(key);
    assertIdentityJpeg(bytes);
    const checksum = createHash('sha256').update(bytes).digest();
    await this.s3.send(new PutObjectCommand({
      Bucket: this.bucket, Key: key, Body: bytes, ContentType: 'image/jpeg', CacheControl: 'private, no-store',
      ServerSideEncryption: 'aws:kms', SSEKMSKeyId: process.env.DOCUMENTS_KMS_KEY,
      ChecksumSHA256: checksum.toString('base64'),
    }), { abortSignal: AbortSignal.timeout(20_000) });
    return checksum.toString('hex');
  }

  get enabled() { return Boolean(this.bucket); }

  async signedReadUrl(key: string, ttlSeconds = 300) {
    this.assertIdentityKey(key);
    return getSignedUrl(this.s3, new GetObjectCommand({ Bucket: this.bucket, Key: key }), { expiresIn: ttlSeconds });
  }

  async delete(key: string) {
    this.assertIdentityKey(key);
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  private assertIdentityKey(key: string) {
    if (!/^identity\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jpeg$/.test(key)) {
      throw new Error('Invalid identity object key');
    }
  }
}

import * as crypto from 'crypto';
