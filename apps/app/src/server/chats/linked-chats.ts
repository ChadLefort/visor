import type { Context } from '@earendil-works/chord/context';
import { defineDoc, defineTask } from '@earendil-works/pi-durable';
import type { RunningTask, TaskRuntime } from '@earendil-works/pi-durable';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import type { LinkedWaiting, Ticket } from '@visor/shared/chats/ticket';
import {
  LINK_CHAT_PATH,
  LinkedChatRequestSchema,
  LinkedChatSchema,
  LinkedReportSchema,
  VmChatRequestSchema,
} from '@visor/shared/link/link';
import type {
  LinkedChat,
  LinkedChatRequest,
  LinkedReport,
  LinkMember,
} from '@visor/shared/link/link';
import { chatPageAt, vmAddress } from '@visor/shared/link/vm-address';
import { parseRequest, RequestError } from '@visor/shared/responses';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import { stableKey } from '~/server/chats/chat-key';
import type { IdleChatWait } from '~/server/chats/read-turn';
import { turnFinished } from '~/server/chats/turn';
import type { ChatTurn } from '~/server/chats/turn';
import { lastAssistantText, pendingQuestion } from '~/server/chats/turn-end';
import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { abortTask } from '~/server/runtime/harness';
import { receivedWord } from '~/server/workflow/owners-word';
import { AGENT_REPORT_ENTRY } from '~/server/workflow/subagents/documents';

import { linkedFromOf } from './linked-from';
import type { LinkedChatsAsk, LinkedFromService } from './linked-from';
import type { RemoteChats } from './remote-chats';
import type { StartChat, StartChatOn } from './start-chat-tool';
import { clip } from './text';

/** The watcher of each chat run here for another instance, by its task id. */
export const LinkedReportsDoc = defineDoc<{ tracked: Record<string, string> }>({
  kind: 'durable.linked-reports',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ tracked: {} }),
});

const POLL_MS = 3000;
const IDLE_POLL_MS = 30_000;
const RETRY_MS = 60_000;

export type LinkedReportInput = {
  chat: string;
  summary: string;
  to: { url: string; key: string };
  vm?: string;
};

type ReportWait = { phase: 'wait'; reported?: string; mark?: string; owed?: true };

const NEEDS: Partial<Record<ChatTurn['status'], string>> = {
  blocked: "It's blocked and needs the owner there.",
  approval: "It's waiting for the owner's approval there.",
  stopped: 'It was stopped there.',
};

const reportOf = ({ status, messages, waits, note }: ChatTurn) => {
  const answer = note ?? lastAssistantText(messages);

  const asked = pendingQuestion(messages)?.question ?? (NEEDS[status] ? undefined : waits);
  const waiting = asked ? `It's waiting for the owner there: ${asked}` : NEEDS[status];

  return clip(
    [answer, waiting].filter(Boolean).join('\n\n') || 'It finished without an answer.',
    MAX_MESSAGE_LENGTH,
  );
};

const stateOf = (turn: ChatTurn) =>
  turn.note
    ? turn.mark
    : turnFinished(turn)
      ? `${turn.status}:${turn.messages.at(-1)?.id ?? ''}${turn.failed ? ':failed' : ''}`
      : undefined;

const WAITS = ':waits';

const WAITING: Partial<Record<ChatTurn['status'], LinkedWaiting>> = {
  approval: 'approval',
  blocked: 'blocked',
  stopped: 'failure',
};

const waitingOf = (turn: ChatTurn): LinkedWaiting | undefined => {
  if (pendingQuestion(turn.messages)) return 'question';

  if (turn.waits && !WAITING[turn.status]) return 'question';

  if (turn.note && turn.status === 'running') return 'blocked';

  return WAITING[turn.status] ?? (turn.failed ? 'failure' : undefined);
};

type ReportDependencies = {
  readTurn: (chat: string, known?: string) => Promise<ChatTurn>;
  waitForIdle: IdleChatWait;
  isVmGone: (vm: string) => Promise<boolean>;
  send: (url: string, report: LinkedReport) => Promise<unknown>;
};

type ReportRuntime = TaskRuntime<LinkedReportInput, ReportWait, string, object>;

const reportOutcomes = (
  send: ReportDependencies['send'],
  { input, state }: RunningTask<LinkedReportInput, ReportWait, string>,
  runtime: ReportRuntime,
  context: Context,
) => {
  const now = runtime.now();

  const retry = () => runtime.sleepUntil(now + RETRY_MS, state.checkpoint, context);

  const finish = (result: string) =>
    runtime.commit(
      () => ({ status: 'terminal', outcome: { status: 'completed', result } }) as const,
      context,
    );

  const sendOr = async <T>(report: LinkedReport, then: () => Promise<T>) => {
    try {
      await send(input.to.url, report);
    } catch (error) {
      // The instance that asked refused it, so retrying can't help.
      if (error instanceof RequestError && error.code !== 'unavailable') {
        return finish('rejected');
      }

      return retry();
    }

    return then();
  };

  return { now, retry, finish, sendOr };
};

const goneReport = (checkpoint: ReportWait, vmGone: boolean) => ({
  state: 'removed',
  report: vmGone
    ? 'This chat is gone, because its VM was deleted.'
    : 'This chat is gone, because it was removed.',
  removed: true as const,
  ...(checkpoint.owed || !checkpoint.reported ? { owed: true as const } : {}),
});

export const createLinkedReportTask = ({
  readTurn,
  waitForIdle,
  isVmGone,
  send,
}: ReportDependencies) =>
  defineTask<LinkedReportInput, ReportWait, string>({
    name: 'durable.linked-report',
    version: 1,
    initial: () => ({ phase: 'wait' }),
    phases: {
      wait: async (task, runtime, context) => {
        const { chat, summary, to, vm } = task.input;
        const from = { origin: to.key, chat: { key: chat, summary }, ...(vm ? { vm } : {}) };
        const { checkpoint } = task.state;
        const { now, retry, finish, sendOr } = reportOutcomes(send, task, runtime, context);

        const turn = await readTurn(chat, checkpoint.mark).catch((error: unknown) =>
          error instanceof RequestError && error.code === 'not-found' ? null : undefined,
        );

        if (turn === null) {
          const vmGone = vm !== undefined && (await isVmGone(vm));

          return sendOr({ ...from, ...goneReport(checkpoint, vmGone) }, () => finish('removed'));
        }

        if (!turn) return retry();

        const { mark } = turn;

        if (mark && mark === checkpoint.mark) {
          return runtime.sleepUntil(now + IDLE_POLL_MS, checkpoint, context);
        }

        const settled = stateOf(turn);

        if (!settled) {
          const idle = await waitForIdle(chat, IDLE_POLL_MS, context);

          return runtime.sleepUntil(
            runtime.now() + (idle ? POLL_MS : 0),
            { ...checkpoint, owed: true },
            context,
          );
        }

        const state = `${settled}${turn.waits ? WAITS : ''}`;

        const next: ReportWait = {
          phase: 'wait',
          reported: state,
          ...(mark ? { mark } : {}),
          ...(turn.owes ? { owed: true } : {}),
        };

        if (state === checkpoint.reported) {
          return runtime.sleepUntil(now + IDLE_POLL_MS, next, context);
        }

        const waiting = waitingOf(turn);

        return sendOr(
          {
            ...from,
            state,
            report:
              checkpoint.reported === `${settled}${WAITS}`
                ? 'It no longer waits for the owner there.'
                : reportOf(turn),
            ...(waiting ? { waiting } : {}),
            ...(turn.heard && !turn.note ? { heard: turn.heard } : {}),
          },
          () => runtime.sleepUntil(now + POLL_MS, next, context),
        );
      },
    },
    abort: abortTask,
  });

export type LinkedReportTask = ReturnType<typeof createLinkedReportTask>;

type LinkAccess = {
  other: (url: string) => LinkMember | undefined;
  named: (name: string) => LinkMember;
  ask: (url: string, path: typeof LINK_CHAT_PATH, body: unknown) => Promise<unknown>;
};

/**
 * A report the conversation reads like a background subagent's. Only one that `wake`s it starts a
 * turn; the rest join its context quietly.
 */
type LinkedReportMessage = {
  content: string;
  requestId: string;
  entry: { kind: typeof AGENT_REPORT_ENTRY; data: { agent: string; name: string } };
  wake: boolean;
};

export type LinkedChatsOptions = {
  link: () => LinkAccess;
  start: StartChat;
  projectFor: (repository: string) => Promise<string | undefined>;
  track: (input: LinkedReportInput) => Promise<void>;
  deliver: (key: string, message: LinkedReportMessage) => Promise<void>;
  from: LinkedFromService;
  remote: Pick<RemoteChats, 'record' | 'note'>;
};

export const handOffKey = (caller: LinkMember, request: LinkedChatRequest) =>
  request.idempotencyKey
    ? stableKey('chat', [caller.url, request.origin.key, request.idempotencyKey])
    : undefined;

const briefFrom = (caller: LinkMember, { origin }: LinkedChatRequest) =>
  `${caller.name} handed you this from "${origin.summary}"${caller.url && ` (${caller.url}${origin.path})`}. Your last answer is shown there to the owner as it is, under this instance's name, so answer the request itself. Don't add a summary of it or a note to that conversation.`;

const names = (list: readonly string[]) =>
  list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : (list[0] ?? '');

const wakeNote = (round: readonly string[]) =>
  [
    round.length > 1
      ? `The reports from ${names(round)} are all in.`
      : 'No other chat this conversation handed off is still working.',
    "The owner reads each report as it is, under its instance's name with its own link, so don't restate, summarize, introduce or link to one.",
    round.length > 1
      ? 'Reply only to add something across them, like where they disagree, or to do what the owner asked you to do with them, or to say what went wrong.'
      : 'Reply only to do what the owner asked you to do with it, to take a follow-up it needs, or to say what went wrong.',
    `Otherwise call ${TOOL_NAMES.nothing_to_add} and write nothing.`,
  ].join(' ');

const goneMessage = (
  caller: LinkMember,
  { chat, report }: LinkedReport,
  round: readonly string[] | undefined,
) => {
  const summary = chat.summary.replaceAll(/\s+/g, ' ');
  const lead = `The chat you handed ${caller.name}, "${summary}", is gone, so no answer comes from it.`;

  return `${round ? `${lead} ${wakeNote(round)}` : lead}\n\n${report || 'This chat is gone.'}`;
};

// The first paragraph is for the model; the transcript shows the rest under the instance's name.
// The last report of those the conversation waits on wakes its agent, with what to do about it.
const reportMessage = (
  caller: LinkMember,
  linkedReport: LinkedReport,
  round: readonly string[] | undefined,
): LinkedReportMessage => {
  const { chat, state, report, removed } = linkedReport;
  const agent = `${caller.url}/chat/${chat.key}`;
  const url = chatPageAt(caller.url, chat.key);
  const summary = chat.summary.replaceAll(/\s+/g, ' ');
  const lead = `The chat you handed ${caller.name}, "${summary}" (${url}), reports below.`;

  return {
    content: removed
      ? goneMessage(caller, linkedReport, round)
      : `${round ? `${lead} ${wakeNote(round)}` : lead}\n\n${report}\n\n[Open it on ${caller.name}](${url})`,
    requestId: `linked-report:${agent}:${state}`,
    entry: { kind: AGENT_REPORT_ENTRY, data: { agent, name: caller.name } },
    wake: Boolean(round),
  };
};

const startOnWith =
  (link: () => LinkAccess, remote: LinkedChatsOptions['remote']): StartChatOn =>
  async (name, request) => {
    const instance = link().named(name);

    const chat = LinkedChatSchema.safeParse(
      await link().ask(instance.url, LINK_CHAT_PATH, request),
    );

    if (!chat.success) {
      throw new RequestError(
        'unavailable',
        `${instance.name} didn't ${request.continue ? 'carry on' : 'start'} the chat.`,
      );
    }

    await remote.record(
      request.origin.key,
      { url: instance.url, name: instance.name, ...chat.data },
      Boolean(request.continue),
    );

    return { ...chat.data, instance };
  };

export const parseLinkedChatRequest = (input: unknown) =>
  parseRequest(
    LinkedChatRequestSchema,
    input,
    'Send a prompt and the conversation to report back to.',
  );

export const parseVmChatRequest = (input: unknown) =>
  parseRequest(VmChatRequestSchema, input, 'Send the VM and the chat to start in it.');

export const parseLinkedReport = (input: unknown) =>
  parseRequest(LinkedReportSchema, input, 'Send the chat and its report.');

const chatForWith =
  ({
    start,
    projectFor,
    track,
    from,
  }: Pick<LinkedChatsOptions, 'start' | 'projectFor' | 'track' | 'from'>) =>
  async (caller: LinkMember, request: LinkedChatRequest): Promise<LinkedChat> => {
    const { continue: carried } = request;

    if (carried) {
      const chat = await from.carryOn(caller, { ...request, continue: carried });

      await track({
        chat: chat.key,
        summary: chat.summary,
        to: { url: caller.url, key: request.origin.key },
      });

      return chat;
    }

    const directory = request.repository ? await projectFor(request.repository) : undefined;

    const chat: Ticket = await start(
      {
        content: request.prompt,
        asides: [briefFrom(caller, request)],
        mode: 'folder',
        ...(directory ? { folder: directory } : {}),
        ...(request.word ? { said: receivedWord(request.word) } : {}),
      },
      {
        ...(request.guarded ? { guarded: true } : {}),
        ...(request.sandboxed ? { sandboxed: true } : {}),
      },
      request.model,
      handOffKey(caller, request),
    );

    await from.mark(chat.key, linkedFromOf(caller, request));
    await track({
      chat: chat.key,
      summary: chat.summary,
      to: { url: caller.url, key: request.origin.key },
    });

    return { key: chat.key, summary: chat.summary };
  };

export const createLinkedChats = ({
  link,
  start,
  projectFor,
  track,
  deliver,
  from,
  remote,
}: LinkedChatsOptions) => {
  const startOn = startOnWith(link, remote);
  const chatFor = chatForWith({ start, projectFor, track, from });

  const chatsFor = async (caller: LinkMember, asked: LinkedChatsAsk) => ({
    chats: await from.states(caller, asked),
  });

  const reportFor = async (machine: LinkMember, report: LinkedReport) => {
    const vm = report.vm && link().other(vmAddress({ folder: report.vm, machine: machine.url }));
    const caller = vm || machine;
    const { round, tells } = await remote.note(caller, report);

    if (tells) await deliver(report.origin, reportMessage(caller, report, round));

    return { reported: true };
  };

  return { startOn, chatFor, chatsFor, reportFor };
};

export type LinkedChats = ReturnType<typeof createLinkedChats>;
