import { expect, test } from 'bun:test';

import {
  alignmentPositions,
  byteCapacity,
  describeQr,
  encodeQr,
  errorCodewords,
  formatBits,
  versionBits,
} from './qr';
import { QR_CASES, QR_SPEC, qrText } from './qr-cases';

const sha256 = (text: string) => new Bun.CryptoHasher('sha256').update(text).digest('hex');

test.each(QR_CASES.map((each) => [each.name, each] as const))(
  'encodes %s as the reference encoder and the native frame do',
  (_, each) => {
    const code = encodeQr(qrText(each));

    expect(
      code && { version: code.version, mask: code.mask, digest: sha256(describeQr(code)) },
    ).toEqual(each.shows);
  },
);

test("computes the specification's error correction codewords", () => {
  for (const { data, ecc } of QR_SPEC.errorCorrection) {
    expect(errorCodewords(data, ecc.length)).toEqual([...ecc]);
  }
});

test("writes the specification's format and version bits", () => {
  expect(QR_SPEC.format.map((_, mask) => formatBits(mask).toString(2).padStart(15, '0'))).toEqual([
    ...QR_SPEC.format,
  ]);
  expect(
    Array.from({ length: 34 }, (_, at) =>
      versionBits(at + 7)
        .toString(16)
        .toUpperCase()
        .padStart(5, '0'),
    ).join(' '),
  ).toBe(QR_SPEC.version);
});

test("holds the specification's capacities and places its alignment patterns", () => {
  expect(Array.from({ length: 40 }, (_, at) => byteCapacity(at + 1))).toEqual([
    ...QR_SPEC.capacity,
  ]);

  for (const [version, centers] of QR_SPEC.alignment) {
    expect(alignmentPositions(version)).toEqual([...centers]);
  }
});

test('encodes the largest version quickly', () => {
  const longest = QR_CASES.find(({ name }) => name === 'version 40 full');

  expect(longest).toBeDefined();

  if (!longest) return;

  // Once first, so the JIT's warm-up doesn't count.
  encodeQr(qrText(longest));

  const started = performance.now();

  expect(encodeQr(qrText(longest))?.version).toBe(40);
  expect(performance.now() - started).toBeLessThan(500);
});
