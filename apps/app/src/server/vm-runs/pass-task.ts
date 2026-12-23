import { defineTask } from '@earendil-works/pi-durable';
import { RequestError } from '@visor/shared/responses';

import { LinkedRunExecReplySchema, LinkedRunReplySchema } from '~/server/orchestration/linked-runs';
import { movesIn } from '~/server/orchestration/run-report';
import { abortTask } from '~/server/runtime/harness';
import { GUEST_COMMANDS_PATH, GUEST_SPLIT_RUNS_PATH } from '~/server/vm-visors/guest-route';
import { VM_GONE } from '~/server/vm-visors/passing';
import type { Passing } from '~/server/vm-visors/passing';
import { post } from '~/server/vm-visors/start-post';
import { passedWord } from '~/server/workflow/owners-word';

import { waitsToGo } from './passed';
import type { KeptMessage, Passed, PassedExec, PassedRun, PassedStore } from './passed';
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

const refOf = ({ kind, request }: Pick<PassedRun, 'kind' | 'request'> | PassedExec) =>
  kind === 'run'
    ? { run: request.run, ...(request.chat ? { chat: true } : {}) }
    : { exec: request.exec };

const sendStart = async ({ store, passing }: PassOptions, id: string, passed: Passed) => {
  const { vm, kind, request, at } = passed;

  if (!(await passing().holds(vm))) throw refused(VM_GONE);

  const guest = await passing().prepare(vm, { project: Boolean(request.repository) });
  const { origin, caller } = standInFor(vm, passed.caller, request.origin);

  const wanted = await store.commit((all) => {
    const current = all[id];

    if (!current || current.at !== at || !waitsToGo(current)) return false;

    current.state = 'sending';

    return true;
  });

  if (!wanted) return;

  if (kind === 'run') passing().expect(id, startedBy(passed.caller, request));

  const send = (sent: object) =>
    post(guest, kind === 'run' ? GUEST_SPLIT_RUNS_PATH : GUEST_COMMANDS_PATH, {
      caller,
      request: sent,
    });

  takenBy(await send(kind === 'run' ? hiddenStart(request, origin) : { ...request, origin }), kind);

  const goesOn = await store.commit((all) => {
    const current = all[id];

    if (current?.at !== at || current.state !== 'sending') return false;

    current.state = 'sent';

    return true;
  });

  if (!goesOn) await send({ action: 'stop', origin, ...refOf(passed) });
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
  const ref = { origin, ...refOf({ kind: 'run', request }) };

  const send = (sent: object) =>
    post(guest, GUEST_SPLIT_RUNS_PATH, { caller, request: { ...ref, ...sent } });

  takenBy(
    await send({
      action: 'message',
      id: message,
      message: text,
      ...(word ? { word: passedWord(word) } : {}),
    }),
    'run',
  );

  const goesOn = await store.commit((all) => {
    const current = all[id];

    if (current?.at !== at) return true;

    const queued = isQueued(current, at, message);

    withoutMessage(current, message);

    return queued;
  });

  if (!goesOn) await send({ action: 'stop' });
};

const sendNext = async (options: PassOptions, id: string, passed: Passed) => {
  const [message] = passed.messages;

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

const giveUp = ({ store }: PassOptions, id: string, { at, messages }: Passed, reason: string) =>
  store.change(id, (current) => {
    const [message] = messages;

    if (current.at !== at) return;

    if (current.state === 'sent') {
      if (message && isQueued(current, at, message.id)) loseMessage(current, message, reason);
    } else if (waitsToGo(current)) {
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

        if (passed && waitsToGo(passed)) {
          const failure = await sendNext(options, id, passed).then(
            () => undefined,
            (error: unknown) => ({ error }),
          );

          const refusal = failure && refusalOf(failure.error);

          if (failure && !refusal && tries < TRIES) {
            return runtime.sleepUntil(runtime.now() + retryMs, { ...checkpoint, tries }, context);
          }

          if (failure) {
            const { error } = failure;
            const reason = error instanceof RequestError ? error.message : 'Its VM didn’t answer.';

            await giveUp(options, id, passed, refusal ?? reason);
          }
        }

        return runtime.commit(async (tx) => {
          const current = (await store.inTx(tx))[id];

          if (current && waitsToGo(current)) {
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
