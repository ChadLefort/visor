import { crc32, deflateSync } from 'node:zlib';

const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  const sum = Buffer.alloc(4);

  length.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc32(body));

  return Buffer.concat([length, body, sum]);
};

/** A PNG of noise, which no PNG shrinks well, as a busy page's screenshot doesn't, in base64. */
export const noisyPng = (size: number) => {
  const header = Buffer.alloc(13);
  let seed = 7;

  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);

  const rows = Buffer.alloc(size * (size * 3 + 1));

  for (let index = 0; index < rows.length; index += 1) {
    seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
    rows[index] = index % (size * 3 + 1) === 0 ? 0 : seed >>> 24;
  }

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
};
