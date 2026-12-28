import { hasStages } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import {
  LINK_CHAT_PATH,
  LINK_CHATS_PATH,
  LINK_REPOSITORY_PATH,
  LINK_RUN_EXEC_PATH,
  LINK_RUN_PATH,
  LinkedChatSchema,
  MAX_ORIGIN_SUMMARY,
} from '@visor/shared/link/link';
import type { FromVmPath, LinkedVm, PassedWord } from '@visor/shared/link/link';
import { itemPage } from '@visor/shared/navigation/web-shell';
import { RequestError } from '@visor/shared/responses';

import { isUnattended } from '~/server/automation/gate';
import type { InstanceRoute } from '~/server/chats/instance-route';
import { parseLinkedChatRequest } from '~/server/chats/linked-chats';
import { parseLinkedChatsAsk } from '~/server/chats/linked-from';
import { isUnrecognized } from '~/server/link/peer-call';
import { LinkedRunExecReplySchema, LinkedRunReplySchema } from '~/server/orchestration/linked-runs';
import type { LinkedRunExecRequest, LinkedRunRequest } from '~/server/orchestration/linked-runs';
import { parseLinkedRunExec } from '~/server/orchestration/peer-exec';
import { parseLinkedRepository, parseLinkedRun } from '~/server/orchestration/peer-runs';

import { placeOf } from './places';
import type { Place } from './places';
import type { OutsideRecords, Work } from './records';
import { TURN_ON } from './route-in-vm';
import type { createSendLimit } from './sends';
import type { OwnerWords } from './words';

export type Call = { id: string; place: string; path: FromVmPath; body: unknown };

export type CallsOptions = {
  offered: (vm: string) => readonly Place[];
  tickets: (keys: string[]) => Promise<Ticket[]>;
  holds: (vm: string, repository: string) => Promise<boolean>;
  asking: (vm: string) => LinkedVm;
  ask: InstanceRoute['ask'];
  records: OutsideRecords;
  words: OwnerWords;
  limit: ReturnType<typeof createSendLimit>;
};

type Target = { vm: string; address: string; offered: boolean };

const refuse = (reason: string) => new RequestError('invalid-request', reason);

const NOT_OFFERED = `This VM can’t use that instance now. ${TURN_ON}`;

const NOT_ITS_WORK = 'That isn’t work this conversation started there.';

const targetOf = ({ offered, records }: CallsOptions, vm: string, place: string): Target => {
  const isAt = (address: string) => placeOf(vm, address) === place;
  const found = offered(vm).find(({ url }) => isAt(url));

  if (found) return { vm, address: found.url, offered: true };

  const known = records.all(vm).find(({ address }) => isAt(address));

  if (!known) throw refuse(NOT_OFFERED);

  return { vm, address: known.address, offered: false };
};

const originIn = async ({ tickets, records }: CallsOptions, vm: string, key: string) => {
  const [chat] = await tickets([key]);

  if (chat?.vm !== vm) throw refuse('That conversation isn’t in this VM.');

  return {
    chat,
    sandboxed: records.isSandboxed(key),
    seen: {
      key,
      summary: chat.summary.slice(0, MAX_ORIGIN_SUMMARY),
      path: itemPage(chat),
    },
  };
};

const startedByAnother = (chat: Ticket) =>
  Boolean(chat.origin ?? chat.linkedFrom ?? chat.runOf) || hasStages(chat);

type KeptWork = Parameters<OutsideRecords['keep']>[0];

type Sending = Pick<Work, 'kind' | 'origin'> & { ids: readonly (string | undefined)[] };

const sentAs = ({ kind, origin, ids }: Sending) =>
  [kind, origin, ...ids.map((id) => id ?? '')].join(' ');

const allowSend = ({ limit }: CallsOptions, { vm, address, offered }: Target, sending: Sending) => {
  if (!offered) throw refuse(NOT_OFFERED);

  const work = sentAs(sending);

  limit.count(vm, `${address} ${work}`);

  return work;
};

const allowWithWord = (
  options: CallsOptions,
  target: Target,
  { word: claimed, ...sending }: Sending & { word: PassedWord | undefined },
) => {
  const work = allowSend(options, target, sending);
  const word = options.words.pass(sending.origin, claimed, { address: target.address, work });

  return { word, hops: word ? 1 : options.records.hopsFrom(target.vm) };
};

const isRefusal = (error: unknown): error is RequestError =>
  error instanceof RequestError &&
  (error.code === 'invalid-request' || error.code === 'not-found') &&
  !isUnrecognized(error);

const startKept = async <T>(
  { records }: CallsOptions,
  work: KeptWork,
  start: () => Promise<T>,
): Promise<T> => {
  await records.keep(work);

  try {
    return await start();
  } catch (error) {
    if (isRefusal(error)) await records.settle(work, true);

    throw error;
  }
};

const askChat = async (options: CallsOptions, target: Target, { id: ask, body }: Call) => {
  const request = parseLinkedChatRequest(body);
  const { vm, address } = target;
  const { chat, seen, sandboxed } = await originIn(options, vm, request.origin.key);
  const id = request.idempotencyKey ?? ask;
  const work = { vm, address, origin: seen.key, kind: 'chat' as const, id };

  const isKnown = options.records
    .all(vm)
    .some(
      ({ kind, origin, key, ...known }) =>
        kind === 'chat' &&
        origin === seen.key &&
        known.address === address &&
        key === request.continue,
    );

  if (request.continue && !isKnown) throw refuse(NOT_ITS_WORK);

  const { word, hops } = allowWithWord(options, target, {
    ...work,
    ids: [id, request.continue],
    word: request.word,
  });

  const guarded = request.guarded || !word || startedByAnother(chat);
  const isHeld = request.repository && (await options.holds(vm, request.repository));

  const passed = {
    idempotencyKey: id,
    prompt: request.prompt,
    origin: seen,
    ...(request.model ? { model: request.model } : {}),
    ...(isHeld ? { repository: request.repository } : {}),
    ...(guarded ? { guarded } : {}),
    ...(sandboxed || request.sandboxed ? { sandboxed: true } : {}),
    ...(word ? { word } : {}),
    ...(request.continue ? { continue: request.continue } : {}),
  };

  const send = async () =>
    LinkedChatSchema.parse(
      await options.ask(address, LINK_CHAT_PATH, passed, { vm: options.asking(vm), hops }),
    );

  if (request.continue) return send();

  const reply = await startKept(options, { ...work, name: seen.summary }, send);

  await options.records.keep({ ...work, name: reply.summary, key: reply.key });

  return reply;
};

const askChats = async (options: CallsOptions, { vm, address }: Target, { body }: Call) => {
  const { origin, keys } = parseLinkedChatsAsk(body);

  await originIn(options, vm, origin);

  const started = new Set(
    options.records
      .all(vm)
      .filter((work) => work.origin === origin && work.address === address)
      .map(({ key }) => key),
  );

  return options.ask(
    address,
    LINK_CHATS_PATH,
    { origin, keys: keys.filter((key) => started.has(key)) },
    { vm: options.asking(vm), hops: 1 },
  );
};

type StartRun = Extract<LinkedRunRequest, { action: 'start' }>;

const startRun = async (
  options: CallsOptions,
  target: Target,
  { word, ...request }: StartRun,
  work: Omit<KeptWork, 'name'>,
) => {
  const { chat, seen, sandboxed } = await originIn(options, target.vm, request.origin);

  if (request.repository && !(await options.holds(target.vm, request.repository))) {
    throw refuse('That repository isn’t one this VM works on.');
  }

  allowSend(options, target, { ...work, ids: [request.run, request.attempt] });

  const isHeard = options.words.isHeard(request.origin, word);
  const hops = isHeard ? 1 : options.records.hopsFrom(target.vm);
  const kept = { ...work, name: request.title };

  const answer = await startKept(options, kept, () =>
    options.ask(
      target.address,
      LINK_RUN_PATH,
      {
        ...request,
        summary: seen.summary,
        path: seen.path,
        guarded: true,
        ...(sandboxed ? { sandboxed: true } : {}),
        ...(isUnattended(chat) ? { unattended: true } : {}),
      },
      { vm: options.asking(target.vm), hops },
    ),
  );

  const reply = LinkedRunReplySchema.parse(answer);

  if ('refused' in reply) await options.records.settle(work, true);
  else {
    await options.records.keep({
      ...kept,
      key: reply.key,
      ...(reply.path ? { path: reply.path } : {}),
    });
  }

  return reply;
};

const RUN_ENDED: ReadonlySet<string> = new Set(['handed-back', 'stopped', 'failed', 'moved']);

type EndRun = Exclude<LinkedRunRequest, { action: 'start' | 'message' }>;

const lookOrEnd = async (
  options: CallsOptions,
  { vm, address }: Target,
  request: EndRun,
  work: Omit<KeptWork, 'name'>,
) => {
  const answer = await options.ask(address, LINK_RUN_PATH, request, {
    vm: options.asking(vm),
    hops: 1,
  });

  const reply = LinkedRunReplySchema.safeParse(answer).data;

  if (!reply || 'refused' in reply) return answer;

  if (request.action !== 'look') {
    await options.records.settle(work, true);

    if (request.action === 'release') {
      const { kind, origin, id } = work;

      options.limit.startAfresh(vm, `${address} ${sentAs({ kind, origin, ids: [id, ''] })}`);
    }
  } else if (reply.look) await options.records.settle(work, RUN_ENDED.has(reply.look.state));

  return answer;
};

const askRun = async (options: CallsOptions, target: Target, { id: ask, body }: Call) => {
  const request = parseLinkedRun(body);
  const { vm, address } = target;

  const work = { vm, address, origin: request.origin, kind: 'run' as const, id: request.run };

  if (request.action === 'start') {
    const carried = request.carry?.from;

    return startRun(options, target, request, { ...work, ...(carried ? { carried } : {}) });
  }

  if (!options.records.isKept(work)) throw refuse(NOT_ITS_WORK);

  if (request.action !== 'message') return lookOrEnd(options, target, request, work);

  await originIn(options, vm, request.origin);

  const { word: claimed, ...message } = request;
  const id = request.id ?? ask;

  const { word, hops } = allowWithWord(options, target, {
    ...work,
    ids: [request.run, request.attempt, id],
    word: claimed,
  });

  await options.records.settle(work, false);

  return options.ask(
    address,
    LINK_RUN_PATH,
    { ...message, id, ...(word ? { word } : {}) },
    { vm: options.asking(vm), hops },
  );
};

const askExec = async (options: CallsOptions, target: Target, request: LinkedRunExecRequest) => {
  const { vm, address } = target;

  const work = { vm, address, origin: request.origin, kind: 'exec' as const, id: request.exec };

  const from = { vm: options.asking(vm), hops: 1 };

  if (request.action !== 'start') {
    if (!options.records.isKept(work)) throw refuse(NOT_ITS_WORK);

    const answer = await options.ask(address, LINK_RUN_EXEC_PATH, request, from);
    const reply = LinkedRunExecReplySchema.safeParse(answer).data;

    if (reply && 'state' in reply && reply.state !== 'working') {
      await options.records.settle(work, true);
    }

    return answer;
  }

  const { sandboxed } = await originIn(options, vm, request.origin);

  if (sandboxed) throw refuse('A sandboxed conversation can’t run commands outside its VM.');

  if (!(await options.holds(vm, request.repository))) {
    throw refuse('That repository isn’t one this VM works on.');
  }

  allowSend(options, target, { ...work, ids: [request.exec] });

  const hops = options.records.hopsFrom(vm);

  return startKept(options, { ...work, name: 'A command' }, () =>
    options.ask(address, LINK_RUN_EXEC_PATH, request, { ...from, hops }),
  );
};

const askRepository = async (options: CallsOptions, target: Target, { body }: Call) => {
  const request = parseLinkedRepository(body);

  if (!target.offered) throw refuse(NOT_OFFERED);

  if (!(await options.holds(target.vm, request.repository))) {
    throw refuse('That repository isn’t one this VM works on.');
  }

  return options.ask(target.address, LINK_REPOSITORY_PATH, request, {
    vm: options.asking(target.vm),
    hops: 1,
  });
};

const answerTo = (options: CallsOptions, target: Target, call: Call) => {
  if (call.path === LINK_CHAT_PATH) return askChat(options, target, call);

  if (call.path === LINK_CHATS_PATH) return askChats(options, target, call);

  if (call.path === LINK_RUN_PATH) return askRun(options, target, call);

  return call.path === LINK_RUN_EXEC_PATH
    ? askExec(options, target, parseLinkedRunExec(call.body))
    : askRepository(options, target, call);
};

const ANSWERS_REFUSED: ReadonlySet<FromVmPath> = new Set([LINK_RUN_PATH, LINK_RUN_EXEC_PATH]);

export const answerCall = async (options: CallsOptions, vm: string, call: Call) => {
  try {
    await options.records.ready();

    return { answer: await answerTo(options, targetOf(options, vm, call.place), call) };
  } catch (error) {
    if (!isRefusal(error)) {
      return {
        away:
          error instanceof RequestError
            ? error.message
            : 'The Visor outside this VM couldn’t ask it.',
      };
    }

    const refused = error.message.slice(0, 2000);

    return ANSWERS_REFUSED.has(call.path) ? { answer: { refused } } : { refused };
  }
};
