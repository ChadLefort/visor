import { hashOf } from '@/server/git/avatar-keys';
import { createMemoryAvatarRows } from '@/server/git/avatar-rows';
import type { RemoteImage } from '@/server/images/remote-image';

// GitHub accounts, with made-up ids, for the demo's authors: Chell and Doug have pictures and Cave
// has none, so the Git panel shows both a picture and a monogram. Their commits keep their emails,
// so the demo history's ids stay what the web's and the iPhone's tests name.
const ACCOUNTS = {
  'chell.johnson@aperture.example': 'u5001',
  'doug.rattmann@aperture.example': 'u5002',
};

/** What GitHub would have said about the demo's authors, as the Git panel keeps it. */
export const demoAvatarRows = () =>
  createMemoryAvatarRows(
    Object.entries(ACCOUNTS).map(([email, key]) => ({
      emailHash: hashOf(email),
      key,
      checkedAt: new Date(),
    })),
  );

const HUES = [210, 150, 30, 280, 175, 50, 0, 190];

/**
 * A drawn face for any account on GitHub's avatar host, which the demo never reaches: the same
 * colour for the same account.
 */
export const demoAvatarImage = async (url: string): Promise<RemoteImage> => {
  const hue = HUES[Number(/\d+/.exec(new URL(url).pathname)?.[0] ?? 0) % HUES.length];

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="hsl(${hue} 45% 38%)"/><circle cx="32" cy="25" r="11" fill="hsl(${hue} 60% 88%)"/><path d="M10 64c2-17 12-23 22-23s20 6 22 23z" fill="hsl(${hue} 60% 88%)"/></svg>`;

  return { bytes: await new Response(svg).arrayBuffer(), type: 'image/svg+xml' };
};
