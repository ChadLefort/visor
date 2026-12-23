import { getLogger } from '@logtape/logtape';
import type { LinkMember } from '@visor/shared/link/link';
import { RequestError } from '@visor/shared/responses';

import { json, securityHeaders } from '~/lib/http/response.server';
import { repositoryIdentity } from '~/server/git/repository-identity';
import { vmHoldsAnother } from '~/server/orchestration/instance-refusal';
import {
  LinkedRunExecReplySchema,
  LinkedRunReplySchema,
  PENDING_MARK,
} from '~/server/orchestration/linked-runs';
import type {
  LinkedRunBundleRequest,
  LinkedRunExecReply,
  LinkedRunExecRequest,
  LinkedRunReply,
  LinkedRunRequest,
} from '~/server/orchestration/linked-runs';
import { peerRunKey, withPage } from '~/server/orchestration/peer-runs';
import type { FetchBundle } from '~/server/orchestration/run-bundle';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { ensureTask } from '~/server/runtime/harness';
import type { Guest } from '~/server/vm-visors/guest';
import {
  GUEST_COMMANDS_PATH,
  GUEST_RUN_BUNDLES_PATH,
  GUEST_SPLIT_RUNS_PATH,
} from '~/server/vm-visors/guest-route';
import { VM_GONE } from '~/server/vm-visors/passing';
import type { Passing } from '~/server/vm-visors/passing';
import { requireVmModel } from '~/server/vm-visors/require-model';
import { post } from '~/server/vm-visors/start-post';
import { receivedWord } from '~/server/workflow/owners-word';

import { createAskAnswers, UNSENT } from './answer-asks';
import { lookWhileAway, lookWithUnsaid } from './looks';
import { createPassTask, owedRequest, refusalOf, sendOwed } from './pass-task';
import { attemptOf, createPassedStore, waitsToGo } from './passed';
import type { Ended, Owed, Passed, PassedRun, StartExec, StartRun } from './passed';
import { standInFor, startedBy } from './stand-in';

const logger = getLogger(['visor', 'vm-runs']);

export type VmRunsOptions = FeatureContext & {
  passing: () => Passing;
  fetchBundle: FetchBundle;
  temp: string;
  retryMs?: number | undefined;
};

type AfterStart = Exclude<LinkedRunRequest, { action: 'start' }>;

type Parts = {
  store: ReturnType<typeof createPassedStore>;
  passing: () => Passing;
  keep: (id: string, work: Work, vm: string, caller: LinkMember) => Promise<boolean>;
  ensurePassing: (id: string, change: (current: Passed) => void) => Promise<void>;
};

type Work = { kind: 'run'; request: StartRun } | { kind: 'exec'; request: StartExec };

const NOT_THERE = 'That isn’t a run you started in this VM.';

const CANCELLED = { state: 'stopped' as const, mark: 'cancelled' };

const STOPPED_FIRST = 'It was stopped before it started.';

const NO_COMMAND = 'That isn’t a command you sent to this VM.';

const holdsRepository = async (vm: string, repository: string | undefined) =>
  !repository || (await repositoryIdentity(vm)) === repository;

const startRefusal = async (
  { passing }: Parts,
  vm: string,
  repository: string | undefined,
): Promise<string | undefined> => {
  if (!(await passing().holds(vm))) return VM_GONE;

  return (await holdsRepository(vm, repository))
    ? undefined
    : vmHoldsAnother('That VM', repository);
};

const explained = (words: string, { unsent }: Passed) =>
  unsent ? words.replaceAll(UNSENT, () => unsent) : words;

const orRefused = <T>(asked: Promise<T>) =>
  asked.catch((error: unknown) => {
    const refused = refusalOf(error);

    if (refused) return { refused };

    throw error;
  });

const relay = async (
  { passing }: Parts,
  passed: Passed,
  request:
    Pick<AfterStart, 'action' | 'origin'> | Exclude<LinkedRunExecRequest, { action: 'start' }>,
  wakes: boolean,
) => {
  const { vm, kind } = passed;
  const guest = await passing().reach(vm, wakes);
  const { origin, caller } = standInFor(vm, passed.caller, request.origin);

  return post(guest, kind === 'run' ? GUEST_SPLIT_RUNS_PATH : GUEST_COMMANDS_PATH, {
    caller,
    request: { ...request, origin },
  });
};

const settledIn = async ({ store }: Parts, id: string, { open }: Passed) => {
  if (!open) return;

  await store.change(id, (current) => {
    delete current.open;
  });
};

const relayRun = async (
  parts: Parts,
  id: string,
  passed: Passed,
  request: Pick<AfterStart, 'action' | 'origin'>,
  wakes: boolean,
): Promise<LinkedRunReply> => {
  const reply = LinkedRunReplySchema.parse(await orRefused(relay(parts, passed, request, wakes)));

  if ('refused' in reply) {
    await settledIn(parts, id, passed);

    return { refused: explained(reply.refused, passed) };
  }

  if (reply.look && !reply.look.mark.startsWith(PENDING_MARK)) await settledIn(parts, id, passed);

  return { ...reply, key: id };
};

const lookRun = async (
  parts: Parts,
  id: string,
  passed: PassedRun,
  { origin, run, chat }: Pick<LinkedRunRequest, 'origin' | 'run' | 'chat'>,
): Promise<LinkedRunReply> => {
  const { state, note } = passed;

  if (state === 'stopped') return { key: id, look: CANCELLED };

  if (waitsToGo(passed)) {
    const away = passed.stuck || !parts.passing().isReady(passed.vm);

    return {
      key: id,
      look: {
        state: 'working',
        mark: `${PENDING_MARK}vm`,
        ...(away ? { note: 'Waiting for its VM.' } : {}),
      },
    };
  }

  if (state === 'failed') return { refused: note ?? NOT_THERE };

  const asked = { action: 'look' as const, origin, run, ...(chat ? { chat } : {}) };

  try {
    const reply = await relayRun(parts, id, passed, asked, false);

    if ('refused' in reply || !reply.look || reply.look.mark.startsWith(PENDING_MARK)) return reply;

    return { ...reply, look: await lookWithUnsaid(parts.store, id, reply.look) };
  } catch (error) {
    const isStopped = error instanceof RequestError && error.code === 'vm-stopped';
    const look = await lookWhileAway(parts.store, id, isStopped ? error.message : undefined);

    if (!look) throw error;

    return { key: id, look };
  }
};

const startRun = async (
  parts: Parts,
  id: string,
  vm: string,
  caller: LinkMember,
  request: StartRun,
): Promise<LinkedRunReply> => {
  await parts.store.prune();

  const known = await parts.store.read(id);

  if (known?.kind !== 'run' || known.request.attempt !== request.attempt) {
    const refused = await orRefused(
      (async () => {
        requireVmModel(request.model);

        return startRefusal(parts, vm, request.repository);
      })(),
    );

    if (refused) return typeof refused === 'string' ? { refused } : refused;

    if (!(await parts.keep(id, { kind: 'run', request }, vm, caller))) {
      return { key: id, look: CANCELLED };
    }
  }

  const kept = await parts.store.read(id);

  return kept?.kind === 'run' ? lookRun(parts, id, kept, request) : { refused: NOT_THERE };
};

const wasSent = ({ state }: Passed) => state === 'sending' || state === 'sent';

const askOwed = async <T>(parts: Parts, id: string, owed: Owed, ask: () => Promise<T>) => {
  const keepAsking = () => parts.ensurePassing(id, () => {});

  const reply = await ask().catch(async (error: unknown) => {
    await keepAsking();

    throw error;
  });

  if ((await parts.store.read(id))?.task) await keepAsking();
  else await parts.store.settleOwed(id, owed);

  return reply;
};

const endRun = async (
  parts: Parts,
  id: string,
  passed: Passed,
  request: Extract<LinkedRunRequest, { action: 'stop' | 'release' }>,
): Promise<LinkedRunReply> => {
  const remove = request.action === 'release' && Boolean(request.remove);
  const { was, owed } = await parts.store.end(id, request.action, remove);

  if (request.action === 'release') parts.passing().expect(id, { origin: 'agent' });

  const over = { key: id, ...(remove ? { removed: true as const } : {}) };

  if (!owed) return over;

  const reply = await askOwed(parts, id, owed, () =>
    relayRun(parts, id, passed, owedRequest(passed, owed), true),
  );

  return 'refused' in reply && (was !== 'sent' || reply.refused === VM_GONE) ? over : reply;
};

const messageRun = async (
  parts: Parts,
  id: string,
  { state, note }: Passed,
  request: Extract<LinkedRunRequest, { action: 'message' }>,
): Promise<LinkedRunReply> => {
  if (state === 'failed') return { refused: note ?? NOT_THERE };

  if (state === 'stopped') return { refused: STOPPED_FIRST };

  const { id: message = crypto.randomUUID(), word } = request;

  await parts.ensurePassing(id, (current) => {
    if (current.unsaid?.seen) delete current.unsaid;

    if (current.messages.some((each) => each.id === message)) return;

    current.messages.push({
      id: message,
      message: request.message,
      ...(word ? { word: receivedWord(word) } : {}),
    });
  });

  return { key: id };
};

const callOffRun = async (
  parts: Parts,
  id: string,
  request: Extract<AfterStart, { action: 'stop' | 'release' }>,
): Promise<LinkedRunReply> => {
  if (!(await parts.store.callOff(id, request.attempt))) return actOnRun(parts, id, request);

  return {
    key: id,
    ...(request.action === 'release' && request.remove ? { removed: true as const } : {}),
  };
};

const actOnRun = async (parts: Parts, id: string, request: AfterStart): Promise<LinkedRunReply> => {
  const passed = await parts.store.read(id);
  const ends = request.action === 'stop' || request.action === 'release';

  if (ends && request.attempt && request.attempt !== (passed && attemptOf(passed))) {
    return callOffRun(parts, id, request);
  }

  if (passed?.kind !== 'run') return { refused: NOT_THERE };

  if (request.action === 'look') return lookRun(parts, id, passed, request);

  if (request.action === 'message') return messageRun(parts, id, passed, request);

  if (request.attempt !== passed.request.attempt) return { key: id };

  return endRun(parts, id, passed, request);
};

const relayExec = async (
  parts: Parts,
  id: string,
  passed: Passed,
  request: Exclude<LinkedRunExecRequest, { action: 'start' }>,
  wakes: boolean,
): Promise<LinkedRunExecReply> => {
  const reply = LinkedRunExecReplySchema.parse(
    await orRefused(relay(parts, passed, request, wakes)),
  );

  if (!('state' in reply) || reply.state !== 'working') await settledIn(parts, id, passed);

  if ('refused' in reply) return { refused: explained(reply.refused, passed) };

  return reply.state === 'failed' ? { ...reply, note: explained(reply.note, passed) } : reply;
};

const startExec = async (
  parts: Parts,
  id: string,
  vm: string,
  caller: LinkMember,
  request: StartExec,
): Promise<LinkedRunExecReply> => {
  await parts.store.prune();

  if (!(await parts.store.read(id))) {
    const refused = await startRefusal(parts, vm, request.repository);

    if (refused) return { refused };

    if (!(await parts.keep(id, { kind: 'exec', request }, vm, caller))) {
      return { state: 'failed', note: STOPPED_FIRST };
    }
  }

  return { state: 'working' };
};

const actOnExec = async (
  parts: Parts,
  id: string,
  request: Exclude<LinkedRunExecRequest, { action: 'start' }>,
): Promise<LinkedRunExecReply> => {
  const { was, owed }: Ended = request.action === 'stop' ? await parts.store.end(id, 'stop') : {};

  const passed = await parts.store.read(id);

  if (!passed) {
    return request.action === 'stop' && !(await parts.store.callOff(id))
      ? actOnExec(parts, id, request)
      : { refused: NO_COMMAND };
  }

  const ask = () => relayExec(parts, id, passed, request, request.action === 'stop');
  const reply = owed && (await askOwed(parts, id, owed, ask));

  if (reply && was === 'sent') return reply;

  if (passed.state === 'stopped') {
    return { state: 'failed', note: STOPPED_FIRST };
  }

  if (passed.state === 'failed') return { refused: passed.note ?? NO_COMMAND };

  return waitsToGo(passed) && request.action === 'look' ? { state: 'working' } : ask();
};

const owedBefore = (earlier: Passed | undefined): Owed | undefined => {
  if (earlier?.owed) return { ...earlier.owed };

  if (earlier?.state !== 'sending') return undefined;

  const attempt = attemptOf(earlier);

  return { action: 'stop', ...(attempt ? { attempt } : {}) };
};

const createParts = (options: VmRunsOptions) => {
  const { passing, retryMs } = options;
  const store = createPassedStore(options);
  const task = createPassTask({ store, passing, ...(retryMs ? { retryMs } : {}) });

  const parts: Parts = {
    store,
    passing,
    keep: (id, work, vm, { url, name }) =>
      store.commit(async (passed, tx) => {
        if (await store.isCalledOff(tx, id, attemptOf(work))) return false;

        const earlier = passed[id];
        const owed = owedBefore(earlier);
        const task_ = (await ensureTask(tx, earlier?.task, task, { id })) ?? earlier?.task;

        passed[id] = {
          ...work,
          vm,
          caller: { url, name },
          at: Date.now(),
          state: 'kept',
          open: true,
          messages: [],
          ...(owed ? { owed } : {}),
          ...(task_ ? { task: task_ } : {}),
        };

        return true;
      }),
    ensurePassing: (id, change) =>
      store.commit(async (passed, tx) => {
        const current = passed[id];

        if (!current) return;

        const started = await ensureTask(tx, current.task, task, { id });

        if (started) current.task = started;

        change(current);
      }),
  };

  return { task, parts };
};

const bundleFrom = async (
  { store, passing }: Parts,
  vm: string,
  caller: LinkMember,
  request: LinkedRunBundleRequest,
) => {
  const stand = standInFor(vm, caller, request.origin);
  const asked = { ...request, origin: stand.origin };
  const passed = await store.read(peerRunKey(stand.caller, asked));

  if (passed?.kind !== 'run' || request.exec) return json(404, { error: NOT_THERE });

  const got = await orRefused(
    passing()
      .reach(vm, false)
      .then((guest) =>
        guest.request(GUEST_RUN_BUNDLES_PATH, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ caller: stand.caller, request: asked }),
        }),
      ),
  );

  if ('refused' in got) return json(404, { error: got.refused });

  return new Response(got.body, {
    status: got.status,
    headers: {
      ...securityHeaders(),
      'Content-Type': got.headers.get('Content-Type') ?? 'application/octet-stream',
    },
  });
};

const owedIn = async (store: Parts['store'], vm: string) =>
  Object.entries(await store.all()).flatMap(([id, each]) =>
    each.vm === vm && each.owed ? [id] : [],
  );

const handOwed = (store: Parts['store'], id: string, vm: string, guest: Guest) => {
  const { promise: handed, resolve } = Promise.withResolvers<void>();

  const request: Guest['request'] = (path, init) => {
    const answer = guest.request(path, init);

    resolve();

    return answer;
  };

  sendOwed(store, id, async () => ({ ...guest, request }))
    .catch((error: unknown) => {
      logger.warning('Couldn’t stop work in the VM at {vm} yet: {error}', { vm, error });
    })
    .finally(resolve);

  return handed;
};

export const createVmRuns = (options: VmRunsOptions) => {
  const { task, parts } = createParts(options);
  const { store, passing } = parts;
  const heardAsks = createAskAnswers({ ...options, store });

  return {
    task,
    heardAsks,
    runFor: async (caller: LinkMember, vm: string, request: LinkedRunRequest) => {
      const stand = standInFor(vm, caller, request.origin);
      const id = peerRunKey(stand.caller, { ...request, origin: stand.origin });

      return withPage(
        await (request.action === 'start'
          ? startRun(parts, id, vm, caller, request)
          : actOnRun(parts, id, request)),
        request,
      );
    },
    execFor: (caller: LinkMember, vm: string, request: LinkedRunExecRequest) => {
      const id = `${standInFor(vm, caller, request.origin).origin} ${request.exec}`;

      return request.action === 'start'
        ? startExec(parts, id, vm, caller, request)
        : actOnExec(parts, id, request);
    },
    bundleFor: (caller: LinkMember, vm: string, request: LinkedRunBundleRequest) =>
      bundleFrom(parts, vm, caller, request),
    repositoryFor: async (vm: string, { repository }: { repository: string }) => ({
      has: (await passing().holds(vm)) && (await holdsRepository(vm, repository)),
      canClone: false,
    }),
    working: async () =>
      Object.values(await store.all()).flatMap(({ vm, open, state, owed }) =>
        owed || (open && state === 'sent') ? [vm] : [],
      ),
    opened: async (vm: string, guest: Guest) => {
      await Promise.all((await owedIn(store, vm)).map((id) => handOwed(store, id, vm, guest)));
    },
    gone: async (vm: string) => {
      try {
        for (const id of await owedIn(store, vm)) {
          const owed = (await store.read(id))?.owed;

          if (owed) await store.settleOwed(id, owed);
        }
      } catch (error) {
        logger.warning('Couldn’t drop what the VM at {vm} was owed: {error}', { vm, error });
      }
    },
    resume: async () => {
      for (const [id, passed] of Object.entries(await store.all())) {
        if (passed.kind === 'run' && wasSent(passed)) {
          passing().expect(id, startedBy(passed.caller, passed.request));
        }
      }
    },
  };
};

export type VmRuns = ReturnType<typeof createVmRuns>;
