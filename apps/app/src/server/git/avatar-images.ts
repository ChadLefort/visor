import { mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { fetchImage, type RemoteImage } from '@/server/images/remote-image';

import { sourceOf } from './avatar-keys';
import { REFRESH_MS } from './avatar-rows';

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

// How long a picture GitHub couldn't give is left alone, serving the old one or none meanwhile.
const RETRY_MS = 10 * 60 * 1000;
const MAX_HELD = 1000;

const cachedImage = async (folder: string, key: string) => {
  for (const [type, extension] of Object.entries(EXTENSIONS)) {
    const saved = Bun.file(join(folder, `${key}.${extension}`));

    if (await saved.exists())
      return { image: { bytes: await saved.arrayBuffer(), type }, savedAt: saved.lastModified };
  }

  return undefined;
};

const saveImage = async (folder: string, key: string, { bytes, type }: RemoteImage) => {
  const extension = EXTENSIONS[type];
  const path = join(folder, `${key}.${extension}`);
  const partial = `${path}.${crypto.randomUUID()}.part`;

  await mkdir(folder, { recursive: true, mode: 0o700 });
  await Bun.write(partial, bytes);
  await rename(partial, path);

  // A picture that changed type leaves its old file behind, which would be served first.
  await Promise.all(
    Object.values(EXTENSIONS)
      .filter((other) => other !== extension)
      .map((other) => rm(join(folder, `${key}.${other}`), { force: true })),
  );
};

export type AvatarImageDependencies = {
  /** Where the pictures it served are kept, so GitHub's isn't asked again for a week. */
  folder: string;
  /** Fetches a picture from GitHub's avatar host; the demo serves its own. */
  loadImage?: (url: string, signal: AbortSignal) => Promise<RemoteImage | undefined>;
};

/** Pictures' bytes: kept in a folder for a week, and fetched from GitHub the first time. */
export const createAvatarImages = ({ folder, loadImage = fetchImage }: AvatarImageDependencies) => {
  const loading = new Map<string, Promise<RemoteImage | undefined>>();
  // Pictures GitHub just failed to give, until when, so a stale one or a missing key doesn't wait
  // on GitHub with every request.
  const held = new Map<string, number>();

  const load = async (key: string) => {
    const saved = await cachedImage(folder, key);

    if (saved && Date.now() - saved.savedAt < REFRESH_MS) return saved.image;

    if ((held.get(key) ?? 0) > Date.now()) return saved?.image;

    const fetched = await loadImage(sourceOf(key), AbortSignal.timeout(10_000));

    if (fetched && EXTENSIONS[fetched.type]) {
      await saveImage(folder, key, fetched);
      held.delete(key);

      return fetched;
    }

    if (held.size >= MAX_HELD) held.clear();

    held.set(key, Date.now() + RETRY_MS);

    return saved?.image;
  };

  // A page of rows asks for the same picture many times at once.
  return (key: string) => {
    const under = loading.get(key) ?? load(key).finally(() => loading.delete(key));

    loading.set(key, under);

    return under;
  };
};
