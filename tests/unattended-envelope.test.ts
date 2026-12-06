import { beforeAll, describe, expect, it } from 'vitest';
import {
  type Capture,
  type KeyScope,
  openCapture,
  sealCapture,
} from '../src/unattended/envelope';

const now = Date.parse('2026-12-06T00:00:00.000Z');
const capture: Capture = {
  id: 'synthetic-1',
  lane: 'events',
  kind: 'event',
  sourceId: 'synthetic',
  approval: 'a'.repeat(64),
  fetchedAt: now,
  url: 'https://example.jp/events',
  contentType: 'text/html',
  content: '<p>合成試験</p>',
};
let own: CryptoKeyPair, other: CryptoKeyPair, keys: Map<string, KeyScope>;
beforeAll(async () => {
  own = (await crypto.subtle.generateKey('Ed25519', false, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  other = (await crypto.subtle.generateKey('Ed25519', false, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  keys = new Map([
    [
      'controlled-1',
      {
        key: own.publicKey,
        lane: 'events',
        notBefore: now - 1000,
        notAfter: now + 600_000,
      },
    ],
  ]);
});
describe('isolated collection envelopes', () => {
  it('round trips signed content with an explicit public key scope', async () => {
    expect(
      await openCapture(
        await sealCapture(capture, 'controlled-1', own.privateKey, now),
        keys,
        now + 1,
      ),
    ).toMatchObject({ capture });
  });
  it('rejects a different signature key', async () => {
    const wire = await sealCapture(
      capture,
      'controlled-1',
      other.privateKey,
      now,
    );
    expect(await openCapture(wire, keys, now)).toBeNull();
  });
  it.each(['body', 'bodyHash', 'issuedAt', 'audience', 'signature', 'keyId'])(
    'rejects tampered %s',
    async (field) => {
      const wire = JSON.parse(
        await sealCapture(capture, 'controlled-1', own.privateKey, now),
      );
      wire[field] = field === 'issuedAt' ? now - 1 : String(wire[field]) + 'x';
      expect(await openCapture(JSON.stringify(wire), keys, now)).toBeNull();
    },
  );
  it('rejects expiry boundaries, missing keys and clock drift', async () => {
    const wire = await sealCapture(
      capture,
      'controlled-1',
      own.privateKey,
      now,
    );
    expect(await openCapture(wire, keys, now + 300_000)).toBeNull();
    expect(await openCapture(wire, keys, now - 1)).toBeNull();
    expect(await openCapture(wire, new Map(), now)).toBeNull();
    expect(
      await openCapture(
        wire,
        new Map([
          [
            'controlled-1',
            {
              key: own.publicKey,
              lane: 'events',
              notBefore: now - 1,
              notAfter: now,
            },
          ],
        ]),
        now,
      ),
    ).toBeNull();
  });
  it('rejects a valid signature used against another lane', async () => {
    const wire = await sealCapture(
      { ...capture, lane: 'astronomy', kind: 'research' },
      'controlled-1',
      own.privateKey,
      now,
    );
    expect(await openCapture(wire, keys, now)).toBeNull();
  });
  it('allows a rotated key while rejecting the retired key and stale captures', async () => {
    const rotated = new Map<string, KeyScope>([
      [
        'controlled-2',
        {
          key: other.publicKey,
          lane: 'events',
          notBefore: now,
          notAfter: now + 600_000,
        },
      ],
    ]);
    const old = await sealCapture(capture, 'controlled-1', own.privateKey, now);
    const fresh = await sealCapture(
      capture,
      'controlled-2',
      other.privateKey,
      now,
    );
    const stale = await sealCapture(
      { ...capture, fetchedAt: now - 24 * 60 * 60_000 },
      'controlled-2',
      other.privateKey,
      now,
    );
    expect(await openCapture(old, rotated, now)).toBeNull();
    expect(await openCapture(fresh, rotated, now)).toMatchObject({ capture });
    expect(await openCapture(stale, rotated, now)).toBeNull();
  });
  it('rejects oversized wire and captured UTF-8 payloads', async () => {
    expect(await openCapture('星'.repeat(800_000), keys, now)).toBeNull();
    await expect(
      sealCapture(
        { ...capture, content: '星'.repeat(100_000) },
        'controlled-1',
        own.privateKey,
        now,
      ),
    ).rejects.toThrow('R02_INVALID_CAPTURE');
  });
});
