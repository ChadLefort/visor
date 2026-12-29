import { statfs } from 'node:fs/promises';

import type { ConversationId } from '@earendil-works/pi-durable';
import type { Backup } from '@visor/shared/profile/backups';
import type {
  StorageChat,
  StorageFiles,
  StoragePart,
  StorageRemoval,
  StorageRemoved,
  StorageView,
} from '@visor/shared/profile/storage';
import { RequestError } from '@visor/shared/responses';

import { readArchiveMarks } from '~/server/archive/archive';
import { sizeOf } from '~/server/backups/contents';
import type { profileDirectories } from '~/server/database/profile-paths';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { visorsRoot } from '~/server/vm-visors/paths';
import { BoardDoc, ItemDoc } from '~/server/workflow/documents';

import type { Measured } from './measure.worker';
import type { StorageRows } from './rows';

type StorageDependencies = FeatureContext & {
  rows: StorageRows | undefined;
  paths: ReturnType<typeof profileDirectories>;
  backups: () => Promise<readonly Pick<Backup, 'size'>[]>;
  removeChat: (key: string) => Promise<unknown>;
};

type ListedChat = { key: string; id: ConversationId; title: string; updatedAt: string };

type Listed = { archived: ListedChat[]; open: ListedChat[] };

const LARGEST = 5;

const WORTH_LISTING = 1024 ** 2;

const sum = (sizes: readonly number[]) => sizes.reduce((total, size) => total + size, 0);

const byChat = (measured: Measured) => {
  const bytes = new Map(measured.chats.map((each) => [each.chat, each.bytes]));
  const images = new Map<number, number>();

  for (const { chat, bytes: size } of measured.images) {
    images.set(chat, (images.get(chat) ?? 0) + size);
  }

  return ({ id }: ListedChat) => ({ bytes: bytes.get(id) ?? 0, screenshots: images.get(id) ?? 0 });
};

const partsOf = (measured: Measured, { archived, open }: Listed): StoragePart[] => {
  const sizeOfChat = byChat(measured);
  const inArchived = sum(archived.map((chat) => sizeOfChat(chat).bytes));
  const screenshots = sum(open.map((chat) => sizeOfChat(chat).screenshots));
  const messages = sum(open.map((chat) => sizeOfChat(chat).bytes)) - screenshots;
  const count = archived.length;

  return [
    {
      id: 'archived',
      name: 'Archived chats',
      about: `${count} ${count === 1 ? 'chat' : 'chats'}, with their screenshots and messages`,
      bytes: inArchived,
      remove: {
        label: 'Remove archived',
        title: count === 1 ? 'Remove 1 archived chat?' : `Remove ${count} archived chats?`,
        body: "They can't be brought back. Their files, worktrees and branches stay on disk, and Usage keeps what they spent.",
      },
    },
    {
      id: 'screenshots',
      name: 'Screenshots',
      about: 'Pictures agents took or you attached, in open chats',
      bytes: screenshots,
      remove: {
        label: 'Remove screenshots',
        title: 'Remove screenshots from open chats?',
        body: "The chats keep their words, but you and the agent can't look at these pictures again.",
      },
    },
    {
      id: 'messages',
      name: 'Messages and tool output',
      about: 'What you, the agent and its tools wrote, in open chats',
      bytes: messages,
    },
    {
      id: 'rest',
      name: 'Everything else',
      about: 'Task records, settings and sign-ins',
      bytes: Math.max(0, measured.used - inArchived - screenshots - messages),
    },
  ];
};

const largestOf = (measured: Measured, open: readonly ListedChat[]): StorageChat[] => {
  const sizeOfChat = byChat(measured);

  return open
    .map((chat) => ({
      key: chat.key,
      title: chat.title,
      updatedAt: chat.updatedAt,
      ...sizeOfChat(chat),
    }))
    .filter(({ bytes }) => bytes >= WORTH_LISTING)
    .toSorted((a, b) => b.bytes - a.bytes)
    .slice(0, LARGEST);
};

const readFiles = async ({
  paths,
  backups,
}: Pick<StorageDependencies, 'paths' | 'backups'>): Promise<StorageFiles[]> => {
  const held = async (...at: string[]) =>
    sum(await Promise.all(at.map((path) => sizeOf(path).catch(() => 0))));

  const files = await Promise.all([
    backups().then((made) => ({
      id: 'backups',
      name: 'Backups',
      about: 'They share space with your data, so the disk holds less than this',
      bytes: sum(made.map(({ size }) => size)),
    })),
    held(paths.voice).then((bytes) => ({
      id: 'voice',
      name: 'Voice',
      about: 'Speech models, voices and recordings',
      bytes,
    })),
    held(visorsRoot(paths.root)).then((bytes) => ({
      id: 'vm-visors',
      name: 'Visor for VMs',
      about: "The copy each project's VM installs",
      bytes,
    })),
    held(paths.copilotServer).then((bytes) => ({
      id: 'copilot',
      name: 'Copilot language server',
      about: 'Suggests code in the editor',
      bytes,
    })),
    held(paths.framePhotos).then((bytes) => ({
      id: 'frame-photos',
      name: 'Frame photos',
      about: 'Copies of the photos the frame shows',
      bytes,
    })),
    held(paths.uploads, paths.generatedImages).then((bytes) => ({
      id: 'uploads',
      name: 'Uploads and generated images',
      about: 'They go when their chat is removed',
      bytes,
    })),
    held(paths.backendLog, `${paths.backendLog}.1`).then((bytes) => ({
      id: 'logs',
      name: 'Logs',
      about: 'What Visor did, for tracking down problems',
      bytes,
    })),
  ]);

  return files.filter(({ bytes }) => bytes > 0).toSorted((a, b) => b.bytes - a.bytes);
};

export const createStorageService = ({
  root,
  context,
  rows,
  paths,
  backups,
  removeChat,
}: StorageDependencies) => {
  const stored = () => {
    if (rows) return rows;

    throw new RequestError('invalid-request', "This Visor doesn't keep its chats on disk.");
  };

  const readListed = () =>
    root().commit(async (tx) => {
      const { tickets } = await tx.doc(BoardDoc, root().id);
      const marks = await readArchiveMarks(tx, root().id);
      const listed: Listed = { archived: [], open: [] };

      for (const [key, id] of Object.entries(tickets)) {
        const { item } = await tx.doc(ItemDoc, id);

        if (item) {
          listed[marks[key] ? 'archived' : 'open'].push({
            key,
            id,
            title: item.summary,
            updatedAt: item.updatedAt,
          });
        }
      }

      return listed;
    }, context);

  const view = async (): Promise<StorageView> => {
    const [measured, listed, files, disk] = await Promise.all([
      stored().measure(),
      readListed(),
      readFiles({ paths, backups }),
      statfs(paths.root),
    ]);

    return {
      used: measured.used,
      spare: measured.spare,
      diskFree: disk.bavail * disk.bsize,
      parts: partsOf(measured, listed),
      largest: largestOf(measured, listed.open),
      files,
    };
  };

  const removals: Record<StorageRemoval, () => Promise<string[]>> = {
    archived: async () => {
      const kept: string[] = [];

      for (const { key, title } of (await readListed()).archived) {
        await removeChat(key).catch((error: unknown) => {
          kept.push(`${title}: ${error instanceof Error ? error.message : String(error)}`);
        });
      }

      return kept;
    },
    screenshots: async () => {
      const [{ images }, { open }] = await Promise.all([stored().measure(), readListed()]);
      const chats = new Set<number>(open.map(({ id }) => id));

      await stored().removeImages(images.filter(({ chat }) => chats.has(chat)));

      return [];
    },
  };

  return {
    view,
    remove: async (part: StorageRemoval): Promise<StorageRemoved> => {
      const kept = await removals[part]();

      return { view: await view(), kept };
    },
  };
};

export type StorageService = ReturnType<typeof createStorageService>;
