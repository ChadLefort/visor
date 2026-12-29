import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { LINK_RUN_EXEC_PATH, LINK_RUN_PATH } from '@visor/shared/link/link';
import { RequestError } from '@visor/shared/responses';
import * as z from 'zod/mini';

import type { FetchBundle } from '~/server/orchestration/run-bundle';
import type { OutsideWork } from '~/server/vm-outside/outside';
import type { VmTickets } from '~/server/vm-tickets/tickets';
import { answerOf } from '~/server/vm-visors/answers';
import type { Guest } from '~/server/vm-visors/guest';
import { GUEST_ASKS_PATH } from '~/server/vm-visors/guest-route';
import { post } from '~/server/vm-visors/start-post';

import { AsksSchema } from './asks';
import type { Ask } from './asks';
import { carriedAs, renameBundled } from './carried';
import { isDropped } from './passed';
import type { Passed, PassedStore } from './passed';
import { standInFor } from './stand-in';

const logger = getLogger(['visor', 'vm-runs']);

const RETRY_MS = 30_000;

const AT_ONCE = 8;

export const UNSENT = 'The Visor outside this VM couldn’t send it.';

type AnswerOptions = {
  store: PassedStore;
  fetchBundle: FetchBundle;
  outside: () => Pick<OutsideWork, 'answer' | 'fetchOutside'>;
  tickets: () => Pick<VmTickets, 'answer'>;
  temp: string;
  retryMs?: number;
};

type BundleAsk = Extract<Ask, { kind: 'bundle' }>;

type TicketAsk = Extract<Ask, { kind: 'ticket' }>;

type Reached = { guest: () => Guest; path: string };

const NOT_PASSED = 'That isn’t work Visor passed into this VM.';

const isFor = (passed: Passed, vm: string, ask: Ask) => {
  if (ask.kind !== 'bundle') return false;

  const { caller, request } = ask.body;
  const work = passed.request;

  if (isDropped(passed) || passed.vm !== vm || work.repository !== request.repository) return false;

  if (standInFor(vm, passed.caller, work.origin).caller.url !== caller) return false;

  return passed.kind === 'exec'
    ? request.exec === true && passed.request.exec === request.run
    : !request.exec &&
        passed.request.carry?.from === request.run &&
        carriedAs(passed.request) === request.branch;
};

const isRefusal = (error: unknown): error is RequestError =>
  error instanceof RequestError && (error.code === 'invalid-request' || error.code === 'not-found');

const unlessAway = (fetching: Promise<boolean>) =>
  fetching.then(
    (sent) => ({ sent }),
    (error: unknown) => {
      if (!isRefusal(error)) throw error;

      return { refused: error.message };
    },
  );

const answerTicket = async ({ tickets }: AnswerOptions, vm: string, { body }: TicketAsk) => {
  try {
    return { answer: await tickets().answer(vm, body) };
  } catch (error) {
    if (isRefusal(error)) return { refused: error.message.slice(0, 2000) };

    logger.warning('Couldn’t do what the VM at {vm} asks for {key}: {error}', {
      vm,
      key: body.key,
      error,
    });

    return { away: 'Visor on the owner’s computer couldn’t do that. Try again later.' };
  }
};

const sendFile = async (guest: Guest, path: string, file: string) =>
  answerOf(await guest.request(`${path}/file`, { method: 'POST', body: Bun.file(file) }));

const sendOutside = async (
  { outside, temp }: AnswerOptions,
  vm: string,
  ask: BundleAsk,
  { guest, path }: Reached,
) => {
  const fetchInto = await outside().fetchOutside(vm, ask.body);

  if (!fetchInto) return post(guest(), path, { refused: NOT_PASSED });

  const directory = await mkdtemp(join(temp, 'visor-run-ask-'));
  const file = join(directory, 'run.bundle');

  try {
    const fetched = await unlessAway(fetchInto(file));

    if ('refused' in fetched) return await post(guest(), path, { refused: fetched.refused });

    return fetched.sent
      ? await sendFile(guest(), path, file)
      : await post(guest(), path, { empty: true });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

const sendBundle = async (
  { store, fetchBundle, temp }: AnswerOptions,
  [id, passed]: [string, Passed],
  ask: BundleAsk,
  { guest, path }: Reached,
) => {
  const refuse = async (reason: string) => {
    await store.change(id, (current) => {
      current.unsent = reason;
    });
    await post(guest(), path, { refused: UNSENT });
  };

  const directory = await mkdtemp(join(temp, 'visor-run-ask-'));
  const file = join(directory, 'run.bundle');
  const carry = passed.kind === 'run' ? passed.request.carry : undefined;

  try {
    const { branch: _neutral, ...asked } = ask.body.request;
    const request = { ...asked, origin: passed.request.origin };

    const fetched = await unlessAway(fetchBundle(passed.caller.url, request, file));

    if ('refused' in fetched) return await refuse(fetched.refused);

    if (!fetched.sent) return await post(guest(), path, { empty: true });

    const renamed = join(directory, 'renamed.bundle');

    if (
      passed.kind === 'run' &&
      carry &&
      !(await renameBundled(file, carry.branch, carriedAs(passed.request), renamed))
    ) {
      return await refuse("The bundle holds something other than the run's branch.");
    }

    return await sendFile(guest(), path, carry ? renamed : file);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

type Lane = 'work' | 'ends';

type Line = {
  guest: Guest;
  taken: Set<string>;
  busy: Record<Lane, Set<string>>;
  more: boolean;
  reads: number;
  heard: number;
};

const EndSchema = z.object({ action: z.enum(['stop', 'release']) });

const laneOf = (ask: Ask): Lane =>
  ask.kind === 'call' &&
  (ask.body.path === LINK_RUN_PATH || ask.body.path === LINK_RUN_EXEC_PATH) &&
  EndSchema.safeParse(ask.body.body).success
    ? 'ends'
    : 'work';

const isClosed = (error: unknown) => error instanceof RequestError && error.code === 'not-found';

export const createAskAnswers = (options: AnswerOptions) => {
  const { store, retryMs = RETRY_MS } = options;
  const lines = new Map<string, Line>();

  const send = async (vm: string, line: Line, ask: Ask, found?: [string, Passed]) => {
    const reached = { guest: () => line.guest, path: `${GUEST_ASKS_PATH}/${ask.id}` };

    try {
      if (ask.kind === 'call') {
        const answer = await options.outside().answer(vm, { id: ask.id, ...ask.body });

        await post(line.guest, reached.path, answer);
      } else if (ask.kind === 'ticket') {
        await post(line.guest, reached.path, await answerTicket(options, vm, ask));
      } else if (found) await sendBundle(options, found, ask, reached);
      else await sendOutside(options, vm, ask, reached);
    } catch (error) {
      if (isClosed(error)) return;

      logger.warning('Couldn’t send work into the VM at {vm} yet: {error}', { vm, error });
      setTimeout(() => {
        line.taken.delete(ask.id);
        read(vm, line);
      }, retryMs).unref();
    }
  };

  const askedBy = async ({ guest }: Line) => {
    const { asks } = z.parse(AsksSchema, await answerOf(await guest.request(GUEST_ASKS_PATH)));

    return { asks, passed: Object.entries(await store.all()) };
  };

  const take = (vm: string, line: Line, { asks, passed }: Awaited<ReturnType<typeof askedBy>>) => {
    line.more = false;

    for (const id of line.taken) if (!asks.some((ask) => ask.id === id)) line.taken.delete(id);

    for (const ask of asks) {
      if (line.taken.has(ask.id)) continue;

      const found = passed.find(([, each]) => isFor(each, vm, ask));
      const work = found?.[0] ?? (ask.kind === 'ticket' ? ask.body.key : ask.id);

      const busy = line.busy[laneOf(ask)];

      if (busy.size >= AT_ONCE || busy.has(work)) {
        line.more = true;
        continue;
      }

      line.taken.add(ask.id);
      busy.add(work);

      void send(vm, line, ask, found).finally(() => {
        busy.delete(work);

        if (line.more) read(vm, line);
      });
    }
  };

  const read = (vm: string, line: Line) => {
    line.reads += 1;

    const turn = line.reads;

    askedBy(line)
      .then((asked) => {
        if (turn < line.heard) return;

        line.heard = turn;
        take(vm, line, asked);
      })
      .catch((error: unknown) => {
        logger.info('Couldn’t read what the VM at {vm} asks for: {error}', { vm, error });
      });
  };

  return (vm: string, guest: Guest) => {
    const line = lines.get(vm) ?? {
      guest,
      taken: new Set(),
      busy: { work: new Set(), ends: new Set() },
      more: false,
      reads: 0,
      heard: 0,
    };

    line.guest = guest;
    lines.set(vm, line);
    read(vm, line);
  };
};
