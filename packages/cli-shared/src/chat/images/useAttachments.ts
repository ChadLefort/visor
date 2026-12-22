import { basename } from 'node:path';

import { useApp } from '@visor/cli-shared/app/context';
import { MAX_UPLOADS, TOO_MANY_UPLOADS } from '@visor/shared/composer/uploads';
import { IMAGE_PROBLEMS, MAX_IMAGES } from '@visor/shared/images/attachments';
import { imageType } from '@visor/shared/images/local-images';

import { removeUpload, uploadFile } from '../backend/actions';
import type { ChatBackend } from '../backend/client';
import { useRun } from '../conversation/useRun';
import { joinDrafts, pastedIn } from '../screen/drafts';
import { useChatStore } from '../screen/store';
import type { ChatStore } from '../screen/store';
import { filesOf, imagesOf, NO_ATTACHMENTS } from './attachments';
import type { Attachment } from './attachments';
import { isFile, namedPaths } from './pasted-paths';
import { readClipboard, readImage } from './read-image';

type Picture = { name?: string; read: () => Promise<Uint8Array> };

const localFile = (path: string) => {
  if (!isFile(path)) throw new Error(`There is no file at ${path}.`);

  return Bun.file(path);
};

const pictureAt = (path: string): Picture => ({
  name: basename(path),
  read: async () => localFile(path).bytes(),
});

const readPicture = async ({ name, read }: Picture): Promise<Attachment> => ({
  kind: 'image',
  id: crypto.randomUUID(),
  name,
  image: await readImage(await read()),
});

const allOf = async (work: readonly Promise<unknown>[]) => {
  const failed = (await Promise.allSettled(work)).find(({ status }) => status === 'rejected');

  if (failed?.status === 'rejected') throw failed.reason;
};

const createAttach = (store: ChatStore, chats: ChatBackend, draftKey: string) => {
  const attached = () => store.getState().attachments[draftKey] ?? NO_ATTACHMENTS;

  const pictures = async (found: readonly Picture[]) => {
    const roomLeft = () => Math.max(MAX_IMAGES - imagesOf(attached()).length, 0);
    const room = roomLeft();
    const read = await Promise.all(found.slice(0, room).map(readPicture));
    const added = read.slice(0, roomLeft());

    store.getState().changeAttachments(draftKey, (current) => [...current, ...added]);

    if (found.length > room) throw new Error(IMAGE_PROBLEMS.count);
  };

  const upload = async (path: string) => {
    const { changeUploading, changeAttachments } = store.getState();
    const waiting = { id: crypto.randomUUID(), name: basename(path) };

    changeUploading(draftKey, (current) => [...current, waiting]);

    try {
      const saved = await uploadFile(chats, waiting.name, localFile(path));

      changeAttachments(draftKey, (current) => [...current, { kind: 'file', ...saved }]);
    } finally {
      changeUploading(draftKey, (current) => current.filter(({ id }) => id !== waiting.id));
    }
  };

  const uploads = async (paths: readonly string[]) => {
    const waiting = store.getState().uploading[draftKey]?.length ?? 0;
    const room = Math.max(MAX_UPLOADS - filesOf(attached()).length - waiting, 0);

    await allOf(paths.slice(0, room).map(upload));

    if (paths.length > room) throw new Error(TOO_MANY_UPLOADS);
  };

  const clipboard = () => pictures([{ read: readClipboard }]);

  const paths = (chosen: readonly string[]) => {
    const images = chosen.filter((path) => imageType(path));
    const others = chosen.filter((path) => !imageType(path));

    return allOf([pictures(images.map(pictureAt)), uploads(others)]);
  };

  return {
    clipboard,
    paths,
    named: async (typed: string) => (typed.trim() ? paths(namedPaths(typed)) : clipboard()),
  };
};

export const useAttachments = (draftKey: string) => {
  const { chats } = useApp();
  const store = useChatStore();
  const run = useRun();
  const attach = createAttach(store, chats, draftKey);

  const keep = (kept: (current: readonly Attachment[]) => readonly Attachment[]) => {
    const { attachments, changeAttachments } = store.getState();
    const current = attachments[draftKey] ?? NO_ATTACHMENTS;
    const left = kept(current);

    changeAttachments(draftKey, () => left);

    for (const { id } of filesOf(current.filter((each) => !left.includes(each)))) {
      removeUpload(chats, id).catch(() => undefined);
    }
  };

  const attachPasted = () => {
    const { draft, keepPasted } = store.getState();
    const found = pastedIn(store.getState(), draftKey);

    if (!found) return;

    draft(draftKey, found.rest);
    keepPasted(draftKey);
    run(
      () => attach.paths(found.paths),
      () => draft(draftKey, joinDrafts(store.getState().drafts[draftKey], found.text)),
    );
  };

  return {
    ...attach,
    attachPasted,
    remove: (id: string) => keep((current) => current.filter((each) => each.id !== id)),
    removeLast: () => keep((current) => current.slice(0, -1)),
    clear: () => {
      keep(() => NO_ATTACHMENTS);
      store.getState().clearDraft(draftKey);
    },
  };
};
