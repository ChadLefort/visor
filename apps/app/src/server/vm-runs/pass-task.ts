import { defineTask } from '@earendil-works/pi-durable';
import { RequestError } from '@visor/shared/responses';

import { LinkedRunExecReplySchema, LinkedRunReplySchema } from '~/server/orchestration/linked-runs';
import { movesIn } from '~/server/orchestration/run-report';
import { abortTask } from '~/server/runtime/harness';
import type { Guest } from '~/server/vm-visors/guest';
import { GUEST_COMMANDS_PATH, GUEST_SPLIT_RUNS_PATH } from '~/server/vm-visors/guest-route';
import { VM_GONE } from '~/server/vm-visors/passing';
import type { Passing } from '~/server/vm-visors/passing';
import { post } from '~/server/vm-visors/start-post';
import { passedWord } from '~/server/workflow/owners-word';

import { attemptOf, hasWork, waitsToGo } from './passed';
import type { KeptMessage, Owed, Passed, PassedRun, PassedStore } from './passed';
import { hiddenStart, standInFor, startedBy } from './stand-in';

const RETRY_MS = 30_000;
const TRIES = 20;

type PassOptions = { store: PassedStore; passing: () => Passing; retryMs?: number };

const refused = (reason: string) => new RequestError('invalid-request', reason);

export const refusalOf = (error: unknown) => {
  if (!(error instanceof RequestError)) return undefined;

  if (error.code === 'not-found') return VM_GONE;

  return error.code === 'invalid-request' ? error.message : undefined;
};

const takenBy = (answer: unknown, kind: Passed['kind']) => {
  const reply = (kind === 'run' ? LinkedRunReplySchema : LinkedRunExecReplySchema).safeParse(
    answer,
  );

  if (!reply.success) throw refused('The VM’s Visor answered in a way this one can’t read.');

  if ('refused' in reply.data) throw refused(reply.data.refused);
};

const runRef = ({ run, chat }: PassedRun['request']) => ({
  run,
  ...(chat ? { chat: true as const } : {}),
});

export const owedRequest = ({ kind, request }: Passed, owed: Owed) =>
  kind === 'run'
    ? { origin: request.origin, ...runRef(request), ...owed }
    : { origin: request.origin, exec: request.exec, action: 'stop' as const };

const unlessRefused = <T>(asked: Promise<T>) =>
  asked.catch((error: unknown) => {
    if (!refusalOf(error)) throw error;

    return undefined;
  });

const tellOwed = async (guest: Guest, passed: Passed, owed: Owed) => {
  const { vm, kind, request } = passed;
  const { origin, caller } = standInFor(vm, passed.caller, request.origin);

  takenBy(
    await post(guest, kind === 'run' ? GUEST_SPLIT_RUNS_PATH : GUEST_COMMANDS_PATH, {
      caller,
      request: { ...owedRequest(passed, owed), origin },
    }),
    kind,
  );
};

export const sendOwed = async (store: PassedStore, id: string, reach: () => Promise<Guest>) => {
  const guest = await unlessRefused(reach());
  const passed = await store.read(id);

  if (!passed?.owed) return;

  if (guest) await unlessRefused(tellOwed(guest, passed, passed.owed));

  await store.settleOwed(id, passed.owed);
};

const sendStart = async ({ store, passing }: PassOptions, id: string, passed: Passed) => {
  const { vm, kind, request, at } = passed;

  if (!(await passing().holds(vm))) throw refused(VM_GONE);

  const guest = await passing().prepare(vm, { project: Boolean(request.repository) });
  const { origin, caller } = standInFor(vm, passed.caller, request.origin);

  const wanted = await store.commit((all) => {
    const current = all[id];

    if (!current || current.at !== at || !waitsToGo(current)) return false;

    current.state = 'sending';
    current.reached = true;

    return true;
  });

  if (!wanted) return;

  if (kind === 'run') passing().expect(id, startedBy(passed.caller, request));

  takenBy(
    await post(guest, kind === 'run' ? GUEST_SPLIT_RUNS_PATH : GUEST_COMMANDS_PATH, {
      caller,
      request: kind === 'run' ? hiddenStart(request, origin) : { ...request, origin },
    }),
    kind,
  );

  await store.change(id, (current) => {
    if (current.at !== at || current.state !== 'sending') return;

    current.state = 'sent';
    delete current.stuck;
  });
};

const isQueued = (current: Passed | undefined, at: number, id: string) =>
  current?.at === at && current.state === 'sent' && current.messages.some((each) => each.id === id);

const withoutMessage = (current: Passed, id: string) => {
  current.messages = current.messages.filter((each) => each.id !== id);
};

const sendMessage = async (
  { store, passing }: PassOptions,
  id: string,
  { vm, caller: asker, request, at }: PassedRun,
  { id: message, word, message: text }: KeptMessage,
) => {
  const guest = await passing().reach(vm, true);

  if (!isQueued(await store.read(id), at, message)) return;

  const { origin, caller } = standInFor(vm, asker, request.origin);

  takenBy(
    await post(guest, GUEST_SPLIT_RUNS_PATH, {
      caller,
      request: {
        origin,
        ...runRef(request),
        action: 'message',
        id: message,
        message: text,
        ...(word ? { word: passedWord(word) } : {}),
      },
    }),
    'run',
  );

  await store.change(id, (current) => {
    if (current.at !== at) return;

    withoutMessage(current, message);
    delete current.stuck;
  });
};

const sendNext = async (options: PassOptions, id: string, passed: Passed) => {
  const [message] = passed.messages;

  if (passed.owed) {
    return sendOwed(options.store, id, () => options.passing().reach(passed.vm, waitsToGo(passed)));
  }

  if (passed.state !== 'sent') return sendStart(options, id, passed);

  if (passed.kind === 'run' && message) await sendMessage(options, id, passed, message);

  return undefined;
};

const loseMessage = (current: Passed, { id, message }: KeptMessage, reason: string) => {
  const before = current.unsaid?.seen ? undefined : current.unsaid?.note;
  const note = `A message to it didn’t go in: ${reason}`;
  const moves = movesIn(message);

  withoutMessage(current, id);
  current.unsaid = {
    id,
    note: (before && before !== note ? `${before} ${note}` : note).slice(0, 1500),
  };

  if (moves.length) current.unheard = [...(current.unheard ?? []), ...moves].slice(-5);
};

const noteStuck = async ({ store }: PassOptions, id: string, { at, stuck }: Passed) => {
  if (stuck) return;

  await store.change(id, (current) => {
    if (current.at === at) current.stuck = true;
  });
};

const giveUp = (
  { store }: PassOptions,
  id: string,
  { at, messages }: Passed,
  { reason, refused: wasRefused }: { reason: string; refused: boolean },
) =>
  store.change(id, (current) => {
    const [message] = messages;

    if (current.at !== at) return;

    delete current.stuck;

    if (current.state === 'sent') {
      if (message && isQueued(current, at, message.id)) loseMessage(current, message, reason);
    } else if (waitsToGo(current)) {
      if (current.state === 'sending' && !wasRefused) {
        const attempt = attemptOf(current);

        current.owed = { action: 'stop', ...(attempt ? { attempt } : {}) };
      }

      if (wasRefused) delete current.reached;

      current.state = 'failed';
      current.note = reason;
      delete current.open;
    }
  });

export const createPassTask = (options: PassOptions) =>
  defineTask<{ id: string }, { phase: 'pass'; tries: number; passed: number }, string>({
    name: 'durable.vm-pass',
    version: 1,
    initial: () => ({ phase: 'pass', tries: 0, passed: 0 }),
    phases: {
      pass: async ({ input: { id }, state: { checkpoint } }, runtime, context) => {
        const { store, retryMs = RETRY_MS } = options;
        const passed = await store.read(id);
        const tries = checkpoint.tries + 1;

        let restsOwed = false;

        const again = () =>
          runtime.sleepUntil(runtime.now() + retryMs, { ...checkpoint, tries }, context);

        if (passed && hasWork(passed)) {
          const failure = await sendNext(options, id, passed).then(
            () => undefined,
            (error: unknown) => ({ error }),
          );

          const refusal = failure && refusalOf(failure.error);

          if (failure && !refusal && tries < TRIES) {
            await noteStuck(options, id, passed);

            return again();
          }

          if (failure) {
            const { error } = failure;
            const reason = error instanceof RequestError ? error.message : 'Its VM didn’t answer.';

            await giveUp(options, id, passed, {
              reason: refusal ?? reason,
              refused: Boolean(refusal),
            });

            restsOwed = !refusal;
          }
        }

        return runtime.commit(async (tx) => {
          const current = (await store.inTx(tx))[id];

          if (current && (restsOwed ? waitsToGo(current) : hasWork(current))) {
            return {
              status: 'running',
              checkpoint: { phase: 'pass', tries: 0, passed: checkpoint.passed + 1 },
            } as const;
          }

          if (current) delete current.task;

          return {
            status: 'terminal',
            outcome: { status: 'completed', result: 'passed' },
          } as const;
        }, context);
      },
    },
    abort: abortTask,
  });
