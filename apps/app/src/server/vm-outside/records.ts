import { defineDoc } from '@earendil-works/pi-durable';
import { MAX_VM_HOPS } from '@visor/shared/link/link';
import { RequestError } from '@visor/shared/responses';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { EXEC_KEEP_MS, EXEC_MINUTES_LIMIT } from '~/server/orchestration/linked-runs';
import type { FeatureContext } from '~/server/runtime/feature-context';

export type Work = {
  vm: string;
  origin: string;
  address: string;
  kind: 'chat' | 'run' | 'exec';
  id: string;
  name: string;
  at: number;
  key?: string;
  path?: string;
  carried?: string;
  ended?: true;
};

type WorkRef = Omit<Work, 'name' | 'at' | 'key' | 'path' | 'carried' | 'ended'>;

type Came = { hops: number; at: number };

type OutsideRecord = {
  work: Record<string, Work>;
  came: Record<string, Came>;
  sandboxed: Record<string, number>;
};

const OutsideDoc = defineDoc<OutsideRecord>({
  kind: 'durable.vm-outside',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ work: {}, came: {}, sandboxed: {} }),
});

const KEPT = 300;
const EXEC_GONE_MS = EXEC_KEEP_MS + EXEC_MINUTES_LIMIT * 60_000;

export const MOST_GOING = 1000;

const TOO_MUCH = `This VM has ${MOST_GOING} pieces of work outside it that haven’t ended, which is the most it can. Stop runs there, or delete the chats in this VM that started them.`;
const CAME_MS = 24 * 60 * 60_000;

export const TOO_DEEP =
  'This work has gone from one VM to the next too many times, so it stops here. Ask the owner to carry it on.';

const workId = ({ vm, origin, address, kind, id }: WorkRef) =>
  JSON.stringify([vm, origin, address, kind, id]);

const dropOldest = (came: Record<string, Came>) => {
  const newest = Object.entries(came).toSorted(([, one], [, other]) => other.at - one.at);

  for (const [vm] of newest.slice(KEPT)) delete came[vm];
};

const hasEnded = ({ kind, at, ended }: Work) =>
  ended === true || (kind === 'exec' && Date.now() - at > EXEC_GONE_MS);

const makeRoom = (work: Record<string, Work>, vm: string) => {
  const own = Object.entries(work).filter(([, each]) => each.vm === vm);
  const ended = own.filter(([, each]) => hasEnded(each)).toSorted(([, a], [, b]) => a.at - b.at);

  for (const [id] of ended.slice(0, Math.max(0, own.length - KEPT))) delete work[id];

  if (own.length - ended.length > MOST_GOING) throw new RequestError('invalid-request', TOO_MUCH);
};

export const createOutsideRecords = ({ harness, root, context }: FeatureContext) => {
  let latest: OutsideRecord = { work: {}, came: {}, sandboxed: {} };
  let loading: Promise<void> | undefined;

  const read = async () => {
    latest = (await harness().snapshot(OutsideDoc, root().id, context)) ?? latest;
  };

  const ready = () => {
    loading ??= read().catch((error: unknown) => {
      loading = undefined;

      throw error;
    });

    return loading;
  };

  const change = async (apply: (record: OutsideRecord) => void) => {
    await root().commit(async (tx) => apply(await tx.doc(OutsideDoc, root().id)), context);
    await read();
  };

  const depthOf = (vm: string, now = Date.now()) => {
    const came = latest.came[vm];

    return came && now - came.at < CAME_MS ? came.hops : 0;
  };

  return {
    ready,
    all: (vm: string) => Object.values(latest.work).filter((work) => work.vm === vm),
    isKept: (work: WorkRef) => latest.work[workId(work)] !== undefined,
    keep: async (work: Omit<Work, 'at' | 'ended'>) => {
      await ready();
      await change((record) => {
        const id = workId(work);

        const { ended: _ended, ...known } = record.work[id] ?? {};

        record.work[id] = { ...known, ...work, at: Date.now() };
        makeRoom(record.work, work.vm);
      });
    },
    settle: async (work: WorkRef, ended: boolean) => {
      const id = workId(work);

      if (!latest.work[id] || Boolean(latest.work[id].ended) === ended) return;

      await change((record) => {
        const kept = record.work[id];

        if (kept && ended) kept.ended = true;
        else delete kept?.ended;
      });
    },
    forget: async (chats: readonly string[]) => {
      await ready();

      const isTheirs = ({ origin, ended }: Work) => !ended && chats.includes(origin);

      if (
        !chats.some((chat) => latest.sandboxed[chat] !== undefined) &&
        !Object.values(latest.work).some(isTheirs)
      ) {
        return;
      }

      await change(({ work, sandboxed }) => {
        for (const chat of chats) delete sandboxed[chat];

        for (const each of Object.values(work)) if (isTheirs(each)) each.ended = true;
      });
    },
    note: async (vm: string, hops: number) => {
      if (hops > MAX_VM_HOPS) throw new RequestError('invalid-request', TOO_DEEP);

      await ready();

      if (depthOf(vm) > hops) return;

      await change(({ came }) => {
        came[vm] = { hops, at: Date.now() };
        dropOldest(came);
      });
    },
    hopsFrom: (vm: string) => {
      const hops = 1 + depthOf(vm);

      if (hops > MAX_VM_HOPS) throw new RequestError('invalid-request', TOO_DEEP);

      return hops;
    },
    sandbox: async (chat: string) => {
      await ready();
      await change(({ sandboxed }) => {
        sandboxed[chat] = Date.now();
      });
    },
    isSandboxed: (chat: string) => latest.sandboxed[chat] !== undefined,
  };
};

export type OutsideRecords = ReturnType<typeof createOutsideRecords>;
