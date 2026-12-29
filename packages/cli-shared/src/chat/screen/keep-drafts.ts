import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { sharedStatePath } from '@visor/cli-shared/cli/state';
import { FileMentionSchema } from '@visor/shared/code/file-mentions';
import { SentCommentSchema } from '@visor/shared/comment-threads/sent-comments';
import { writeFileAtomicSync } from '@visor/shared/files/write-atomic.node';
import * as z from 'zod/mini';

import { ParentChatSchema } from '../drafts/asides';
import { AttachedSchema } from '../drafts/attached';
import { AttachmentSchema, readyOf } from '../drafts/attachments';
import type { Drafts } from '../drafts/drafts';
import { SetupSchema } from '../drafts/setup';
import type { Setup } from '../drafts/setup';
import { bringSetup, isWritten } from './bring-setup';
import type { ChatState, ChatStore } from './store';

const FOLDER = 'chat-drafts';
const FILE = /^(\d+|left)\.[\w-]+\.json$/;
const SAVE_WAIT = 300;

const readable = <Value>(schema: z.core.$ZodType<Value>) =>
  z._default(
    z.pipe(
      z.record(z.string(), z.unknown()),
      z.transform((entries) =>
        Object.fromEntries(
          Object.entries(entries).flatMap(([key, entry]) => {
            const read = z.safeParse(schema, entry);

            return read.success ? [[key, read.data] as const] : [];
          }),
        ),
      ),
    ),
    {},
  );

const texts = readable(z.string());
const attachments = readable(z.array(AttachmentSchema));

const NO_SETUP: Setup = {};
const UNREADABLE: Setup = { unsure: true };

const KeptSchema = z.object({
  drafts: texts,
  stashes: texts,
  files: readable(z.array(FileMentionSchema)),
  attachments,
  stashedAttachments: attachments,
  attached: readable(AttachedSchema),
  asides: readable(ParentChatSchema),
  setup: z._default(z.catch(SetupSchema, UNREADABLE), NO_SETUP),
  sent: readable(z.array(SentCommentSchema)),
  viewed: z._default(z.catch(z.array(z.string()), []), []),
});

type Kept = Drafts & Pick<ChatState, 'attached' | 'asides' | 'setup' | 'sent' | 'viewed'>;

const filled = <Value extends { length: number }>(values: Record<string, Value>) =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value.length));

const ready = (attachments: Drafts['attachments']) =>
  Object.fromEntries(Object.entries(attachments).map(([key, held]) => [key, readyOf(held)]));

const written = (state: Kept): Kept => {
  const { drafts, stashes, files, attached, asides, sent, viewed } = state;

  return {
    drafts: filled(drafts),
    stashes: filled(stashes),
    files: Object.fromEntries(Object.entries(files).filter(([key]) => drafts[key] || stashes[key])),
    attachments: filled(ready(state.attachments)),
    stashedAttachments: filled(ready(state.stashedAttachments)),
    attached: Object.fromEntries(
      Object.entries(attached).filter(([, { quote, comments }]) => quote || comments.length),
    ),
    asides,
    setup: isWritten(state) ? state.setup : NO_SETUP,
    sent: filled(sent),
    viewed,
  };
};

const isRunning = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
};

const claim = (folder: string, name: string) => {
  const from = join(folder, name);
  const path = join(folder, `${process.pid}.${crypto.randomUUID()}.json`);

  try {
    const { data } = z.safeParse(KeptSchema, JSON.parse(readFileSync(from, 'utf8')));

    if (!data) return [];

    renameSync(from, path);

    return [{ path, kept: data }];
  } catch {
    return [];
  }
};

const leftBehind = (folder: string) =>
  readdirSync(folder).flatMap((name) => {
    const owner = FILE.exec(name)?.[1];

    if (!owner || (owner !== 'left' && isRunning(Number(owner)))) return [];

    return claim(folder, name);
  });

const openFolder = (folder: string) => mkdirSync(folder, { recursive: true, mode: 0o700 });

const draftFile = (folder: string) => {
  const id = crypto.randomUUID();
  const path = join(folder, `${process.pid}.${id}.json`);

  return {
    save: (state: Kept) => {
      const kept = written(state);

      if (!Object.values(kept).some((values) => Object.keys(values).length)) {
        rmSync(path, { force: true });

        return false;
      }

      openFolder(folder);
      writeFileAtomicSync(path, JSON.stringify(kept));

      return true;
    },
    leave: () => renameSync(path, join(folder, `left.${id}.json`)),
  };
};

const takeOver = (store: ChatStore, folder: string, file: ReturnType<typeof draftFile>) => {
  openFolder(folder);

  const found = leftBehind(folder);

  const { restoreDrafts, restoreAttached, restoreAsides, restoreSent, restoreViewed } =
    store.getState();

  for (const { kept } of found) {
    if (isWritten(kept)) bringSetup(store, kept.setup);

    restoreDrafts(kept);
    restoreAttached(kept.attached);
    restoreAsides(kept.asides);
    restoreSent(kept.sent);
    restoreViewed(kept.viewed);
  }

  file.save(store.getState());

  for (const { path } of found) rmSync(path, { force: true });
};

const sameDrafts = (one: Kept, two: Kept) =>
  one.drafts === two.drafts &&
  one.stashes === two.stashes &&
  one.files === two.files &&
  one.attachments === two.attachments &&
  one.stashedAttachments === two.stashedAttachments &&
  one.attached === two.attached &&
  one.asides === two.asides &&
  one.setup === two.setup &&
  one.sent === two.sent &&
  one.viewed === two.viewed;

export const keepDrafts = (store: ChatStore, onTrouble: (error: unknown) => void) => {
  const folder = sharedStatePath(FOLDER);
  const file = draftFile(folder);
  let saving: ReturnType<typeof setTimeout> | undefined;
  let troubled = false;

  const attempt = (work: () => void) => {
    try {
      work();
    } catch (error) {
      if (!troubled) onTrouble(error);

      troubled = true;
    }
  };

  const save = () => {
    saving = undefined;
    attempt(() => file.save(store.getState()));
  };

  attempt(() => takeOver(store, folder, file));

  const unfollow = store.subscribe((state, before) => {
    if (!sameDrafts(state, before)) saving ??= setTimeout(save, SAVE_WAIT);
  });

  const leave = () => {
    unfollow();
    process.off('exit', leave);
    clearTimeout(saving);
    attempt(() => {
      if (file.save(store.getState())) file.leave();
    });
  };

  process.once('exit', leave);

  return leave;
};
