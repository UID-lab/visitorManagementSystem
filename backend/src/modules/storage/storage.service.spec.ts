import { PutObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import { StorageService } from './storage.service';

it('stores a private encrypted identity preview and signs only its short read', async () => {
  const keys = ['AWS_ENDPOINT', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'DOCUMENTS_BUCKET', 'DOCUMENTS_KMS_KEY'] as const;
  const previous = keys.map(key => process.env[key]);
  Object.assign(process.env, {
    AWS_ENDPOINT: 'http://127.0.0.1:4566', AWS_ACCESS_KEY_ID: 'fixture-key', AWS_SECRET_ACCESS_KEY: 'fixture-secret',
    DOCUMENTS_BUCKET: 'private-documents', DOCUMENTS_KMS_KEY: 'fixture-kms-key',
  });
  try {
    const storage = new StorageService();
    const client = (storage as unknown as { s3: S3Client }).s3;
    const put = jest.spyOn(client, 'send').mockImplementation(async () => ({}));
    const url = new URL(await storage.signedIdentityPreview(Buffer.from('fixture'), 'test-visit', 0, 'face'));
    expect(put).toHaveBeenCalledTimes(1);
    const command = put.mock.calls[0][0] as PutObjectCommand;
    expect(command.input).toMatchObject({
      Key: 'identity-preview/test-visit/0/face.jpeg', Bucket: 'private-documents',
      ServerSideEncryption: 'aws:kms', SSEKMSKeyId: 'fixture-kms-key', CacheControl: 'private, no-store',
    });
    expect(command.input.ACL).toBeUndefined();
    expect(url.pathname).toBe('/private-documents/identity-preview/test-visit/0/face.jpeg');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('60');
    expect(url.searchParams.has('X-Amz-Signature')).toBe(true);
  } finally {
    keys.forEach((key, index) => {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    });
  }
});
