import { PutObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import { StorageService } from './storage.service';

it('archives validated evidence under a private random key and signs only its short read', async () => {
  const keys = ['AWS_ENDPOINT', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'DOCUMENTS_BUCKET', 'DOCUMENTS_KMS_KEY'] as const;
  const previous = keys.map(key => process.env[key]);
  Object.assign(process.env, {
    AWS_ENDPOINT: 'http://127.0.0.1:4566', AWS_ACCESS_KEY_ID: 'fixture-key', AWS_SECRET_ACCESS_KEY: 'fixture-secret',
    DOCUMENTS_BUCKET: 'private-documents', DOCUMENTS_KMS_KEY: 'fixture-kms-key',
  });
  let storage: StorageService | undefined;
  try {
    storage = new StorageService();
    const client = (storage as unknown as { s3: S3Client }).s3;
    const put = jest.spyOn(client, 'send').mockImplementation(async () => ({}));
    const key = 'identity/9b0b6b76-2d89-4b80-8e4d-9a66692f7931.jpeg';
    await expect(storage.putIdentity(key, Buffer.from('invalid'))).rejects.toThrow('valid JPEG');
    expect(await storage.putIdentity(key, Buffer.from('ffd8ff' + '00'.repeat(15) + 'ffd9', 'hex'))).toMatch(/^[0-9a-f]{64}$/);
    const url = new URL(await storage.signedReadUrl(key, 60));
    expect(put).toHaveBeenCalledTimes(1);
    const command = put.mock.calls[0][0] as PutObjectCommand;
    expect(command.input).toMatchObject({
      Key: key, Bucket: 'private-documents',
      ServerSideEncryption: 'aws:kms', SSEKMSKeyId: 'fixture-kms-key', CacheControl: 'private, no-store',
    });
    expect(command.input.ACL).toBeUndefined();
    expect(url.pathname).toBe('/private-documents/' + key);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('60');
    expect(url.searchParams.has('X-Amz-Signature')).toBe(true);
  } finally {
    storage?.onModuleDestroy();
    keys.forEach((key, index) => {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    });
  }
});
