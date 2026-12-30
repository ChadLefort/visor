import { defineDoc } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import {
  ALL_PROJECTS_MEMORY,
  entriesOf,
  joinEntries,
  MemoryBudgetSchema,
  MemoryEntryChangeSchema,
  MemoryIdSchema,
  memoryLimits,
} from '@visor/shared/agents/memory';
import { RequestError } from '@visor/shared/responses';
import * as z from 'zod/mini';

import { holderOf } from '~/server/chats/projects';
import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { createSerial } from '~/server/runtime/serialize';
import type { ReadSettings } from '~/server/settings/repository';

import { MemoryDoc } from './documents';
import { withChange } from './entry-change';
import type { MemoryExtensionOptions } from './extension';
import { createMemoryRules } from './files';

const logger = getLogger(['visor', 'memory', 'given']);

export const GivenMemoriesSchema = z.object({
  memories: z.array(
    z.object({
      id: MemoryIdSchema,
      on: z.boolean(),
      text: z.string(),
      outdated: z.array(z.string()),
      folders: z.optional(z.array(z.string())),
      budget: z.optional(MemoryBudgetSchema),
    }),
  ),
  applied: z.array(z.string()),
});

export type GivenMemories = z.infer<typeof GivenMemoriesSchema>;

export type GivenMemory = GivenMemories['memories'][number];

export const WaitingChangeSchema = z.object({
  key: z.string().check(z.minLength(1), z.maxLength(100)),
  change: MemoryEntryChangeSchema,
});

export type WaitingChange = z.infer<typeof WaitingChangeSchema>;

type GivenState = { memories: GivenMemory[]; waiting: WaitingChange[] };

const GivenMemoryDoc = defineDoc<GivenState>({
  kind: 'durable.given-memory',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ memories: [], waiting: [] }),
});

const PERSONAL = ['user', 'memory'];

const SENT_AT_ONCE = 20;

const entriesIn = ({ memories, waiting }: GivenState, id: string) =>
  waiting
    .filter(({ change }) => change.id === id)
    .reduce(
      (entries, { change }) => withChange(entries, change),
      entriesOf(memories.find((memory) => memory.id === id)?.text ?? ''),
    );

const createTelling = (read: () => Promise<GivenState>) => {
  const listeners = new Set<(waiting: WaitingChange[]) => void>();
  const inTurn = createSerial();

  const tell = () => {
    void inTurn(async () => {
      if (!listeners.size) return;

      const waiting = (await read()).waiting.slice(0, SENT_AT_ONCE);

      for (const listener of listeners) listener(waiting);
    }).catch((error: unknown) => {
      logger.warning('Couldn’t read the memory changes waiting for the owner: {error}', { error });
    });
  };

  return {
    tell,
    watch: (listener: (waiting: WaitingChange[]) => void) => {
      listeners.add(listener);
      tell();

      return () => {
        listeners.delete(listener);
      };
    },
  };
};

type AgentOptions = Pick<FeatureContext, 'root' | 'context'> & {
  settings: ReadSettings;
  read: () => Promise<GivenState>;
  tell: () => void;
};

const agentMemory = ({
  root,
  context,
  settings,
  read,
  tell,
}: AgentOptions): Omit<MemoryExtensionOptions, 'root'> => {
  const { checkFits, name, limit, checkEntry } = createMemoryRules(async () =>
    memoryLimits(
      await settings(),
      (await read()).memories.map(({ id, budget }) => ({
        path: id,
        ...(budget === undefined ? {} : { memoryBudget: budget }),
      })),
    ),
  );

  return {
    files: {
      name,
      limit,
      checkEntry,
      read: async (id) => {
        const state = await read();

        return id === 'soul'
          ? (state.memories.find((memory) => memory.id === id)?.text ?? '')
          : joinEntries(entriesIn(state, id));
      },
      change: async (id, decide) => {
        const most = await limit(id);

        const text = await root().commit(async (tx) => {
          const state = await tx.doc(GivenMemoryDoc, root().id);

          if (!state.memories.some((memory) => memory.id === id)) {
            throw new RequestError('invalid-request', 'This VM wasn’t given that memory.');
          }

          const entries = entriesIn(state, id);
          const { entry, text: added } = decide(entries);

          const change = {
            id,
            ...(entry === undefined ? {} : { entry }),
            ...(added === undefined ? {} : { text: added }),
          };

          const current = joinEntries(entries);
          const next = joinEntries(withChange(entries, change));

          checkFits(id, { next: next.length, current: current.length, limit: most });

          if (next !== current) state.waiting.push({ key: crypto.randomUUID(), change });

          return next;
        }, context);

        tell();

        return text;
      },
    },
    projectOf: async (reader, conversation, places, at) => {
      const given = await reader.snapshot(GivenMemoryDoc, conversation, at);

      return holderOf(
        (given?.memories ?? []).flatMap(({ id, folders }) =>
          folders ? [{ path: id, folders }] : [],
        ),
        places,
      );
    },
  };
};

export const createGivenMemory = ({
  harness,
  root,
  context,
  settings,
}: FeatureContext & { settings: ReadSettings }) => {
  const read = async (): Promise<GivenState> =>
    (await harness().snapshot(GivenMemoryDoc, root().id, context)) ?? { memories: [], waiting: [] };

  const { tell, watch } = createTelling(read);

  return {
    agent: agentMemory({ root, context, settings, read, tell }),
    keep: async ({ memories, applied }: GivenMemories) => {
      const on = new Set(memories.flatMap(({ id, on }) => (on ? [id] : [])));
      const known = [...PERSONAL, ALL_PROJECTS_MEMORY, ...memories.map(({ id }) => id)];
      const at = new Date().toISOString();

      await root().commit(async (tx) => {
        const given = await tx.doc(GivenMemoryDoc, root().id);
        const state = await tx.doc(MemoryDoc, root().id);

        given.memories = memories;
        given.waiting = given.waiting.filter(({ key }) => !applied.includes(key));
        state.disabled = [...new Set(known)].filter((id) => !on.has(id));
        state.verdicts = Object.fromEntries(
          memories.map(({ id, outdated }) => [
            id,
            Object.fromEntries(
              outdated.map((hash) => [hash, { verdict: 'outdated' as const, at }]),
            ),
          ]),
        );
      }, context);

      tell();
    },
    watch,
  };
};

export type GivenMemoryStore = ReturnType<typeof createGivenMemory>;
