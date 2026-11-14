import { createHash } from 'node:crypto';

import { defineDoc, defineTask } from '@earendil-works/pi-durable';
import {
  LINK_CHAT_PATH,
  type LinkedChat,
  type LinkedChatRequest,
  LinkedChatRequestSchema,
  LinkedChatSchema,
  type LinkedReport,
  LinkedReportSchema,
  type LinkMember,
} from '@visor/shared/link';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/messages';
import { parseRequest, RequestError, WorkflowControlError } from '@visor/shared/responses';
import type { LinkedWaiting, Ticket } from '@visor/shared/types';

import type { IdleChatWait } from '@/server/chats/read-turn';
import {
  type ChatTurn,
  lastAssistantText,
  pendingQuestion,
  turnFinished,
} from '@/server/chats/turn';
import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import { abortTask } from '@/server/runtime/harness';
import { AGENT_REPORT_ENTRY } from '@/server/workflow/subagents/documents';

import { linkedFromOf, type LinkedFromService } from './linked-from';
import type { RemoteChats } from './remote-chats';
import type { StartChat, StartChatOn } from './start-chat-tool';
import { clip } from './text';

/**
 * The watcher of each chat run here for another instance, by its task id, or `true` from before the
 * id was kept.
 */
export const LinkedReportsDoc = defineDoc<{ tracked: Record<string, true | string> }>({
  kind: 'durable.linked-reports',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ tracked: {} }),
});

const POLL_MS = 3000;

/** How often an idle chat is looked at, once what it said is reported. */
const IDLE_POLL_MS = 30_000;

/** How often an answer tries again to reach the instance that asked, which may be asleep. */
const RETRY_MS = 60_000;

/** A chat here that another linked instance asked for, and the conversation there to report to. */
type LinkedReportInput = {
  chat: string;
  summary: string;
  to: { url: string; key: string };
};

/** The state last reported, so the same one never goes twice. */
type ReportWait = { phase: 'wait'; reported?: string };

const NEEDS: Partial<Record<ChatTurn['status'], string>> = {
  blocked: "It's blocked and needs the owner there.",
  approval: "It's waiting for the owner's approval there.",
  stopped: 'It was stopped there.',
};

// The chat's last answer, and what it's waiting on the owner for there, if anything.
const reportOf = ({ status, messages }: ChatTurn) => {
  const answer = lastAssistantText(messages);

  const question = pendingQuestion(messages);

  const waiting = question
    ? `It's waiting for the owner there: ${question.question}`
    : NEEDS[status];

  return clip(
    [answer, waiting].filter(Boolean).join('\n\n') || 'It finished without an answer.',
    MAX_MESSAGE_LENGTH,
  );
};

// What the chat has to say: once a turn ends, its status and last message, which change with each
// answer and each time it needs the owner.
const stateOf = (turn: ChatTurn) =>
  turnFinished(turn)
    ? `${turn.status}:${turn.messages.at(-1)?.id ?? ''}${turn.failed ? ':failed' : ''}`
    : undefined;

const WAITING: Partial<Record<ChatTurn['status'], LinkedWaiting>> = {
  approval: 'approval',
  blocked: 'blocked',
  stopped: 'failure',
};

// What it waits on the owner for there, so the asking chat's Needs you row can say who's waiting.
const waitingOf = (turn: ChatTurn): LinkedWaiting | undefined => {
  if (pendingQuestion(turn.messages)) return 'question';

  return WAITING[turn.status] ?? (turn.failed ? 'failure' : undefined);
};

type ReportDependencies = {
  readTurn: (chat: string) => Promise<ChatTurn>;
  waitForIdle: IdleChatWait;
  send: (url: string, report: LinkedReport) => Promise<unknown>;
};

/**
 * Watches a chat another linked instance asked for, and sends back each answer and each time it
 * needs the owner. One that can't be reached is tried again until it answers; the other side keeps
 * a report it already has for that state, so a retry never shows twice.
 */
export const createLinkedReportTask = ({ readTurn, waitForIdle, send }: ReportDependencies) =>
  defineTask<LinkedReportInput, ReportWait, string>({
    name: 'durable.linked-report',
    version: 1,
    initial: () => ({ phase: 'wait' }),
    phases: {
      wait: async (task, runtime, context) => {
        const { chat, summary, to } = task.input;
        const { checkpoint } = task.state;

        const now = runtime.now();

        const finish = (result: string) =>
          runtime.commit(
            () => ({ status: 'terminal', outcome: { status: 'completed', result } }) as const,
            context,
          );

        // Sends the report, then goes on; an instance that's away is tried again later.
        const sendOr = async <T>(report: LinkedReport, then: () => Promise<T>) => {
          try {
            await send(to.url, report);
          } catch (error) {
            // The instance that asked refused it, so retrying can't help.
            if (error instanceof RequestError && error.code !== 'unavailable')
              return finish('rejected');

            return runtime.sleepUntil(now + RETRY_MS, checkpoint, context);
          }

          return then();
        };

        const turn = await readTurn(chat).catch((error: unknown) =>
          error instanceof RequestError && error.code === 'not-found' ? null : undefined,
        );

        // Removed here: the conversation that asked hears it's gone, so nothing there waits on it,
        // then there's nothing left to report. Any other failure looks again later.
        if (turn === null)
          return sendOr(
            {
              origin: to.key,
              chat: { key: chat, summary },
              state: 'removed',
              report: '',
              removed: true,
            },
            () => finish('removed'),
          );

        if (!turn) return runtime.sleepUntil(now + RETRY_MS, checkpoint, context);

        const state = stateOf(turn);

        // While it works, wait for it to settle without committing meanwhile, then look again
        // shortly.
        if (!state) {
          const idle = await waitForIdle(chat, IDLE_POLL_MS, context);

          return runtime.sleepUntil(runtime.now() + (idle ? POLL_MS : 0), checkpoint, context);
        }

        // Nothing new since it last answered: look now and then for its next turn.
        if (state === checkpoint.reported)
          return runtime.sleepUntil(now + IDLE_POLL_MS, checkpoint, context);

        const waiting = waitingOf(turn);

        return sendOr(
          {
            origin: to.key,
            chat: { key: chat, summary },
            state,
            report: reportOf(turn),
            ...(waiting ? { waiting } : {}),
          },
          () => runtime.sleepUntil(now + POLL_MS, { phase: 'wait', reported: state }, context),
        );
      },
    },
    abort: abortTask,
  });

export type LinkedReportTask = ReturnType<typeof createLinkedReportTask>;

/** What the link service does for linked chats: who's calling, who's named, and calling them. */
type LinkAccess = {
  caller: (headers: Headers) => LinkMember | undefined;
  other: (name: string) => LinkMember | undefined;
  ask: (url: string, path: typeof LINK_CHAT_PATH, body: unknown) => Promise<unknown>;
};

/** A report the conversation reads like a background subagent's. */
type LinkedReportMessage = {
  content: string;
  requestId: string;
  entry: { kind: typeof AGENT_REPORT_ENTRY; data: { agent: string; name: string } };
};

type LinkedChatsOptions = {
  link: () => LinkAccess;
  start: StartChat;
  /** This instance's project that is a repository, by its origin remote, if it has one. */
  projectFor: (repository: string) => Promise<string | undefined>;
  /** Watches a chat started here for another instance, to report back when it's done. */
  track: (input: LinkedReportInput) => Promise<void>;
  deliver: (key: string, message: LinkedReportMessage) => Promise<void>;
  /** The chats this instance runs for others: marked with where each came from, and carried on. */
  from: LinkedFromService;
  /** The chats this instance's conversations started on others. */
  remote: Pick<RemoteChats, 'record' | 'note'>;
};

// Keep the existing chat UUID shape while deriving one identity for each remote hand-off.
const handOffKey = (caller: LinkMember, request: LinkedChatRequest) => {
  if (!request.idempotencyKey) return undefined;

  const hash = createHash('sha256')
    .update(JSON.stringify([caller.url, request.origin.key, request.idempotencyKey]))
    .digest();

  hash[6] = (hash.readUInt8(6) & 0x0f) | 0x40;
  hash[8] = (hash.readUInt8(8) & 0x3f) | 0x80;

  const id = hash.subarray(0, 16).toString('hex');

  return `chat-${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
};

// The chat's first message: the brief, then where it came from and where its answer goes.
const briefFrom = (caller: LinkMember, { prompt, origin }: LinkedChatRequest) =>
  `${prompt}\n\n${caller.name} handed you this from "${origin.summary}" (${caller.url}${origin.path}). Your last answer goes back there as a report, so end with what that conversation needs to know.`;

// The first paragraph is for the model; the transcript shows the rest under the instance's name.
const reportMessage = (caller: LinkMember, { chat, state, report }: LinkedReport) => {
  const url = `${caller.url}/chat/${chat.key}`;

  return {
    content: `The chat you handed ${caller.name}, "${chat.summary}" (${url}), reports:\n\n${report}\n\n[Open it on ${caller.name}](${url})`,
    requestId: `linked-report:${url}:${state}`,
    entry: { kind: AGENT_REPORT_ENTRY, data: { agent: url, name: caller.name } },
  } as const;
};

// Asks the instance an agent or a mention names to start the chat, or carry one on, and keeps it
// with the conversation that asked.
const startOnWith =
  (link: () => LinkAccess, remote: LinkedChatsOptions['remote']): StartChatOn =>
  async (name, request) => {
    const instance = link().other(name);

    if (!instance)
      throw new WorkflowControlError(
        'invalid-request',
        `${name} isn't a linked instance. Link it in Settings, Instances first.`,
      );

    const chat = LinkedChatSchema.safeParse(
      await link().ask(instance.url, LINK_CHAT_PATH, request),
    );

    if (!chat.success)
      throw new WorkflowControlError(
        'unavailable',
        `${instance.name} didn't ${request.continue ? 'carry on' : 'start'} the chat.`,
      );

    await remote.record(request.origin.key, {
      url: instance.url,
      name: instance.name,
      ...chat.data,
    });

    return { ...chat.data, instance };
  };

/**
 * Chats one linked instance's agent hands another: started there as a general chat that keeps the
 * asking conversation's limits, and reported back when its first turn is done.
 */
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

  /**
   * Starts a chat another linked instance's agent asked for, or carries on one it started before;
   * undefined for an unknown caller.
   */
  const chatFor = async (headers: Headers, input: unknown): Promise<LinkedChat | undefined> => {
    const caller = link().caller(headers);

    if (!caller) return undefined;

    const request = parseRequest(
      LinkedChatRequestSchema,
      input,
      'Send a prompt and the conversation to report back to.',
    );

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

    // In this instance's checkout of the same repository when it has one, else a general chat.
    const folder = request.repository ? await projectFor(request.repository) : undefined;

    const chat: Ticket = await start(
      { content: briefFrom(caller, request), mode: 'folder', ...(folder ? { folder } : {}) },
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

  /** How the chats a linked instance's conversation started here are; undefined for an unknown caller. */
  const chatsFor = async (headers: Headers, input: unknown) => {
    const caller = link().caller(headers);

    return caller ? { chats: await from.states(caller, input) } : undefined;
  };

  /** Puts a linked instance's report into the conversation that asked; undefined for an unknown caller. */
  const reportFor = async (headers: Headers, input: unknown) => {
    const caller = link().caller(headers);

    if (!caller) return undefined;

    const report = parseRequest(LinkedReportSchema, input, 'Send the chat and its report.');

    await remote.note(caller, report);

    // A chat that's gone there only clears what waited on it; the conversation has nothing to read.
    if (!report.removed) await deliver(report.origin, reportMessage(caller, report));

    return { reported: true };
  };

  return { startOn, chatFor, chatsFor, reportFor };
};
