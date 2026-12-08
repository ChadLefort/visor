import { expect, test } from 'bun:test';

import { encodeQr } from './qr';
import type { QrCode } from './qr';
import { QR_CASES, qrText } from './qr-cases';

const sha256 = (text: string) => new Bun.CryptoHasher('sha256').update(text).digest('hex');

const describeQr = (code: QrCode) =>
  Array.from({ length: code.size }, (_, y) =>
    code.dark
      .slice(y * code.size, (y + 1) * code.size)
      .map((dark) => (dark ? '1' : '0'))
      .join(''),
  ).join('\n');

test.each(QR_CASES.map((each) => [each.name, each] as const))(
  'encodes %s as the reference encoder and the native frame do',
  (_, each) => {
    const code = encodeQr(qrText(each));

    expect(
      code && { version: code.version, mask: code.mask, digest: sha256(describeQr(code)) },
    ).toEqual(each.shows);
  },
);
