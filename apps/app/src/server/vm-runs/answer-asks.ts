import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { RequestError } from '@visor/shared/responses';
import * as z from 'zod/mini';

import type { FetchBundle } from '~/server/orchestration/run-bundle';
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
  temp: string;
  retryMs?: number;
};

const NOT_PASSED = 'That isn’t work Visor passed into this VM.';

const isFor = (passed: Passed, vm: string, { body: { caller, request } }: Ask) => {
  const work = passed.request;

  if (isDropped(passed) || passed.vm !== vm || work.repository !== request.repository) return false;

  if (standInFor(vm, passed.caller, work.origin).caller.url !== caller) return false;

  return passed.kind === 'exec'
    ? request.exec === true && passed.request.exec === request.run
    : !request.exec &&
        passed.request.carry?.from === request.run &&
        carriedAs(passed.request) === request.branch;
};

const isAway = (error: unknown) =>
  !(error instanceof RequestError) ||
  (error.code !== 'invalid-request' && error.code !== 'not-found');

const sendBundle = async (
  { store, fetchBundle, temp }: AnswerOptions,
  [id, passed]: [string, Passed],
  ask: Ask,
  { guest, path }: { guest: () => Guest; path: string },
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

    const fetched = await fetchBundle(passed.caller.url, request, file).then(
      (sent) => ({ sent }),
      (error: unknown) => {
        if (isAway(error)) throw error;

        return { refused: error instanceof Error ? error.message : UNSENT };
      },
    );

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

    const body = Bun.file(carry ? renamed : file);

    return await answerOf(await guest().request(`${path}/file`, { method: 'POST', body }));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

type Line = { guest: Guest; taken: Set<string>; busy: Set<string>; more: boolean };

const isClosed = (error: unknown) => error instanceof RequestError && error.code === 'not-found';

export const createAskAnswers = (options: AnswerOptions) => {
  const { store, retryMs = RETRY_MS } = options;
  const lines = new Map<string, Line>();

  const send = async (vm: string, line: Line, ask: Ask, found?: [string, Passed]) => {
    const path = `${GUEST_ASKS_PATH}/${ask.id}`;

    try {
      if (found) await sendBundle(options, found, ask, { guest: () => line.guest, path });
      else await post(line.guest, path, { refused: NOT_PASSED });
    } catch (error) {
      if (isClosed(error)) return;

      logger.warning('Couldn’t send work into the VM at {vm} yet: {error}', { vm, error });
      setTimeout(() => {
        line.taken.delete(ask.id);
        read(vm, line);
      }, retryMs).unref();
    }
  };

  const heard = async (vm: string, line: Line) => {
    const answer = await answerOf(await line.guest.request(GUEST_ASKS_PATH));
    const { asks } = z.parse(AsksSchema, answer);
    const passed = Object.entries(await store.all());

    line.more = false;

    for (const ask of asks) {
      if (line.taken.has(ask.id)) continue;

      const found = passed.find(([, each]) => isFor(each, vm, ask));
      const work = found?.[0] ?? ask.id;

      if (line.busy.size >= AT_ONCE || line.busy.has(work)) {
        line.more = true;
        continue;
      }

      line.taken.add(ask.id);
      line.busy.add(work);

      void send(vm, line, ask, found).finally(() => {
        line.busy.delete(work);

        if (line.more) read(vm, line);
      });
    }
  };

  const read = (vm: string, line: Line) => {
    heard(vm, line).catch((error: unknown) => {
      logger.info('Couldn’t read what the VM at {vm} asks for: {error}', { vm, error });
    });
  };

  return (vm: string, guest: Guest) => {
    const line = lines.get(vm) ?? { guest, taken: new Set(), busy: new Set(), more: false };

    line.guest = guest;
    lines.set(vm, line);
    read(vm, line);
  };
};
