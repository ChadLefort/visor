import { basename } from 'node:path';

import { useApp } from '@visor/cli-shared/app/context';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { imageType } from '@visor/shared/images/local-images';

import { removeUpload, uploadFile } from '../backend/actions';
import type { ChatBackend } from '../backend/client';
import { attachmentRoom, filesOf, NO_ATTACHMENTS } from '../drafts/attachments';
import type { Attachment, DraftAttachment } from '../drafts/attachments';
import { holdsAttachment, joinDrafts, pastedIn } from '../drafts/drafts';
import { useChatStore } from '../screen/store';
import type { ChatStore } from '../screen/store';
import { isFile, namedPaths } from './pasted-paths';
import { readClipboard, readImage } from './read-image';

type Source = { name?: string; read: () => Promise<Attachment> };

const localFile = (path: string) => {
  if (!isFile(path)) throw new Error(`There is no file at ${path}.`);

  return Bun.file(path);
};

const picture = (read: () => Promise<Uint8Array>, name?: string): Source => ({
  name,
  read: async () => ({
    kind: 'image',
    id: crypto.randomUUID(),
    name,
    image: await readImage(await read()),
  }),
});

const allOf = async (work: readonly Promise<unknown>[]) => {
  const failed = (await Promise.allSettled(work)).find(({ status }) => status === 'rejected');

  if (failed?.status === 'rejected') throw failed.reason;
};

const removeFiles = (chats: ChatBackend, dropped: readonly DraftAttachment[]) => {
  for (const { id } of filesOf(dropped)) removeUpload(chats, id).catch(() => undefined);
};

const createAttach = (store: ChatStore, chats: ChatBackend, draftKey: string) => {
  const bring = async ({ name, read }: Source, becomes: Attachment['kind']) => {
    const { changeAttachments, settleAttachment } = store.getState();
    const id = crypto.randomUUID();
    const isWanted = () => holdsAttachment(store.getState(), draftKey, id);

    changeAttachments(draftKey, (current) => [...current, { kind: 'waiting', becomes, id, name }]);

    try {
      const ready = await read();

      if (isWanted()) settleAttachment(draftKey, id, ready);
      else removeFiles(chats, [ready]);
    } catch (error) {
      if (!isWanted()) return;

      settleAttachment(draftKey, id);

      throw error;
    }
  };

  const add = async (sources: readonly Source[], kind: Attachment['kind']) => {
    const held = store.getState().attachments[draftKey] ?? NO_ATTACHMENTS;
    const { left, problem } = attachmentRoom(held, kind);

    await allOf(sources.slice(0, Math.max(left, 0)).map((source) => bring(source, kind)));

    if (sources.length > left) throw new Error(problem);
  };

  const pictureAt = (path: string) => picture(async () => localFile(path).bytes(), basename(path));

  const upload = (path: string): Source => {
    const name = basename(path);

    return {
      name,
      read: async () => ({ kind: 'file', ...(await uploadFile(chats, name, localFile(path))) }),
    };
  };

  const clipboard = () => add([picture(readClipboard)], 'image');

  const paths = (chosen: readonly string[]) => {
    const images = chosen.filter((path) => imageType(path));
    const others = chosen.filter((path) => !imageType(path));

    return allOf([add(images.map(pictureAt), 'image'), add(others.map(upload), 'file')]);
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

  const keep = (kept: (current: readonly DraftAttachment[]) => readonly DraftAttachment[]) => {
    const { attachments, changeAttachments } = store.getState();
    const current = attachments[draftKey] ?? NO_ATTACHMENTS;
    const left = kept(current);

    changeAttachments(draftKey, () => left);
    removeFiles(
      chats,
      current.filter((each) => !left.includes(each)),
    );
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
