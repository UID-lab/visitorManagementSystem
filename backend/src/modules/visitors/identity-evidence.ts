import { UnprocessableEntityException } from '@nestjs/common';
import type { CreateVisitInput } from './visit.dto';

export function decodeIdentityImage(value: string) {
  const encoded = value.slice('data:image/jpeg;base64,'.length);
  const bytes = Buffer.from(encoded, 'base64');
  assertIdentityJpeg(bytes);
  return bytes;
}

export function assertIdentityJpeg(bytes: Buffer) {
  if (bytes.length < 20 || bytes.length > 64_000 ||
      !bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) ||
      !bytes.subarray(-2).equals(Buffer.from('ffd9', 'hex'))) {
    throw new UnprocessableEntityException('Upload a valid JPEG image no larger than 64 KB');
  }
}

export function decodeIdentityEvidence(input: CreateVisitInput) {
  const evidence = input.identityEvidence ?? [];
  if (input.source === 'PRE_REG') {
    if (evidence.length) throw new UnprocessableEntityException('Identity images are accepted only for walk-ins');
    return [];
  }
  const persons = (input.companions?.length ?? 0) + 1;
  if (evidence.length !== persons || (input.noOfPersons !== undefined && input.noOfPersons !== persons)) {
    throw new UnprocessableEntityException({
      code: 'IDENTITY_EVIDENCE_REQUIRED',
      message: 'Capture a face photo and government ID for each walk-in visitor',
    });
  }
  return evidence.map(person => ({ face: decodeIdentityImage(person.face), governmentId: decodeIdentityImage(person.governmentId) }));
}
