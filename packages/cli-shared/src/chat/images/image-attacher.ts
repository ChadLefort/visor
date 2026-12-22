import { basename } from 'node:path';

import { IMAGE_PROBLEMS, MAX_IMAGES } from '@visor/shared/images/attachments';

import type { ChatStore } from '../screen/store';
import type { DraftImage } from './draft-image';
import { namedPaths } from './pasted-paths';
import { readClipboard, readImage } from './read-image';

type Source = { name?: string; read: () => Promise<Uint8Array> };

const fileSource = (path: string): Source => ({
  name: basename(path),
  read: async () => {
    const file = Bun.file(path);

    if (!(await file.exists())) throw new Error(`There is no file at ${path}.`);

    return file.bytes();
  },
});

const readSource = async ({ name, read }: Source): Promise<DraftImage> => ({
  id: crypto.randomUUID(),
  name,
  image: await readImage(await read()),
});

export const imageAttacher = (store: ChatStore, draftKey: string) => {
  const attach = async (sources: readonly Source[]) => {
    const { images, changeImages } = store.getState();
    const room = MAX_IMAGES - (images[draftKey]?.length ?? 0);

    if (room <= 0) throw new Error(IMAGE_PROBLEMS.count);

    const read = await Promise.all(sources.slice(0, room).map(readSource));

    changeImages(draftKey, (current) => [...current, ...read].slice(0, MAX_IMAGES));

    if (sources.length > room) throw new Error(IMAGE_PROBLEMS.count);
  };

  const clipboard = () => attach([{ read: readClipboard }]);
  const files = (paths: readonly string[]) => attach(paths.map(fileSource));

  return {
    clipboard,
    files,
    named: async (typed: string) => (typed.trim() ? files(namedPaths(typed)) : clipboard()),
  };
};
