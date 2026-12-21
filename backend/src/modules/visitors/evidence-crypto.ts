import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const marker = Buffer.from('HAT-ID\x01');
export type EvidenceKind = 'face' | 'government-id' | 'gadget-photo';

export function identityDataKey(): Buffer | undefined {
  const encoded = process.env.IDENTITY_DATA_KEY;
  if (!encoded && process.env.NODE_ENV !== 'production') return undefined;
  if (!encoded || !/^[A-Za-z0-9+/]{43}=$/.test(encoded))
    throw new Error('IDENTITY_DATA_KEY must contain a base64-encoded 32-byte key');
  return Buffer.from(encoded, 'base64');
}

export const isEncryptedEvidence = (bytes: Buffer) => bytes.subarray(0, marker.length).equals(marker);

export function sealEvidence(bytes: Buffer, visitId: string, personIndex: number, kind: EvidenceKind, key = identityDataKey()) {
  if (!key) return bytes;
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(JSON.stringify([visitId, personIndex, kind])));
  return Buffer.concat([marker, nonce, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
}

export function openEvidence(bytes: Buffer, visitId: string, personIndex: number, kind: EvidenceKind) {
  if (!isEncryptedEvidence(bytes)) {
    if (process.env.NODE_ENV === 'production') throw new Error('Legacy identity evidence requires encryption migration');
    return bytes;
  }
  const key = identityDataKey();
  if (!key) throw new Error('Identity evidence key unavailable');
  const end = marker.length + 12;
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(marker.length, end));
  decipher.setAAD(Buffer.from(JSON.stringify([visitId, personIndex, kind])));
  decipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([decipher.update(bytes.subarray(end, -16)), decipher.final()]);
}

export function evidenceRow(visitId: string, index: number, { face, governmentId, gadgetPhoto }: { face: Buffer; governmentId: Buffer; gadgetPhoto?: Buffer }) {
  return [visitId, index, sealEvidence(face, visitId, index, 'face'), sealEvidence(governmentId, visitId, index, 'government-id'),
    gadgetPhoto ? sealEvidence(gadgetPhoto, visitId, index, 'gadget-photo') : null];
}
