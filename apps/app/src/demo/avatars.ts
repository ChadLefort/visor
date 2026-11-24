import { deflateSync } from 'node:zlib';

import { createMemorySecretRows } from '@/server/database/secret-rows';
import { hashOf } from '@/server/git/avatar-keys';
import { createMemoryAvatarRows } from '@/server/git/avatar-rows';
import type { RemoteImage } from '@/server/images/remote-image';

const SECRET = 'demo-avatar-secret';

// GitHub accounts, with made-up ids, for the demo's authors: Chell and Doug have pictures and Cave
// has none, so the Git panel shows both a picture and a monogram. Their commits keep their emails,
// so the demo history's ids stay what the web's and the iPhone's tests name.
const ACCOUNTS = {
  'chell.johnson@aperture.example': 'u5001',
  'doug.rattmann@aperture.example': 'u5002',
};

const SIZE = 64;

// Each account's background; its face is the same colour lightened.
const BACKGROUNDS = [
  [52, 95, 141],
  [41, 125, 84],
  [158, 98, 38],
  [112, 70, 148],
  [38, 128, 128],
  [150, 130, 40],
  [150, 56, 56],
  [46, 120, 150],
] as const;

const lighten = (channel: number) => Math.round(channel + (255 - channel) * 0.78);

const chunk = (type: string, data: Uint8Array) => {
  const named = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(12 + data.length);

  out.writeUInt32BE(data.length, 0);
  named.copy(out, 4);
  out.writeUInt32BE(Bun.hash.crc32(named), 8 + data.length);

  return out;
};

// A head and shoulders on a plain background, as an 8-bit RGB PNG.
const facePng = (account: number) => {
  const background = BACKGROUNDS[account % BACKGROUNDS.length] ?? BACKGROUNDS[0];
  const face = background.map(lighten);
  const row = 1 + SIZE * 3;
  const pixels = Buffer.alloc(SIZE * row);

  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const head = (x - 32) ** 2 + (y - 25) ** 2 <= 11 ** 2;
      const shoulders = ((x - 32) / 22) ** 2 + ((y - 64) / 23) ** 2 <= 1;
      const color = head || shoulders ? face : background;

      pixels.set(color, y * row + 1 + x * 3);
    }

  const header = Buffer.alloc(13);

  header.writeUInt32BE(SIZE, 0);
  header.writeUInt32BE(SIZE, 4);
  header.set([8, 2, 0, 0, 0], 8);

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', new Uint8Array()),
  ]);
};

/**
 * The Git panel's author pictures for the demo, which never reaches GitHub: what GitHub would have
 * said about its authors, a secret to hash their emails under, and a drawn face for any account on
 * GitHub's avatar host, the same colour for the same account.
 */
export const demoGitAvatars = () => ({
  secret: createMemorySecretRows({ 'git-avatars': SECRET })('git-avatars'),
  rows: createMemoryAvatarRows(
    Object.entries(ACCOUNTS).map(([email, key]) => ({
      emailHash: hashOf(SECRET, email),
      key,
      checkedAt: new Date(),
    })),
  ),
  loadImage: async (url: string): Promise<RemoteImage> => ({
    bytes: await new Response(
      facePng(Number(/\d+/.exec(new URL(url).pathname)?.[0] ?? 0)),
    ).arrayBuffer(),
    type: 'image/png',
  }),
});
