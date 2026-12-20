import { evidenceRow, openEvidence, sealEvidence } from './evidence-crypto';

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const previous = { NODE_ENV: process.env.NODE_ENV, IDENTITY_DATA_KEY: process.env.IDENTITY_DATA_KEY };

afterEach(() => {
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

it('encrypts each proof with a unique nonce and restores only the matching visit, person and kind', () => {
  process.env.IDENTITY_DATA_KEY = Buffer.alloc(32, 5).toString('base64');
  const [, , face, id] = evidenceRow('visit-1', 2, { face: jpeg, governmentId: jpeg }) as [string, number, Buffer, Buffer, Buffer | null];
  expect(face).not.toEqual(jpeg);
  expect(face).not.toEqual(id);
  expect(sealEvidence(jpeg, 'visit-1', 2, 'face')).not.toEqual(face);
  expect(openEvidence(face, 'visit-1', 2, 'face')).toEqual(jpeg);
  expect(openEvidence(id, 'visit-1', 2, 'government-id')).toEqual(jpeg);
  const [, , , , gadget] = evidenceRow('visit-1', 3, { face: jpeg, governmentId: jpeg, gadgetPhoto: jpeg }) as [string, number, Buffer, Buffer, Buffer | null];
  expect(gadget).not.toBeNull();
  expect(openEvidence(gadget!, 'visit-1', 3, 'gadget-photo')).toEqual(jpeg);
  expect(() => openEvidence(face, 'visit-1', 1, 'face')).toThrow();
  expect(() => openEvidence(face, 'visit-2', 2, 'face')).toThrow();
  expect(() => openEvidence(face, 'visit-1', 2, 'government-id')).toThrow();
});

it('reads legacy photos locally and rejects them in production', () => {
  delete process.env.IDENTITY_DATA_KEY;
  expect(openEvidence(jpeg, 'visit-1', 0, 'face')).toEqual(jpeg);
  process.env.NODE_ENV = 'production';
  expect(() => openEvidence(jpeg, 'visit-1', 0, 'face')).toThrow('requires encryption migration');
  expect(() => sealEvidence(jpeg, 'visit-1', 0, 'face')).toThrow('IDENTITY_DATA_KEY');
});
