import { openQuestion, outsidePrompt } from '@visor/shared/agents/ask-question';
import { API_PATHS } from '@visor/shared/api/api-paths';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { isIdleChat, TICKET_STATUS_LABELS } from '@visor/shared/chats/ticket';
import { lastAssistantText, turnFinished, turnMessages } from '@visor/shared/chats/turn';
import { conversationsOf, DashboardSchema } from '@visor/shared/home/dashboard';

import type { ChatBackend } from '../backend/client';
import { followConversation } from '../backend/live';
import type { Connection } from '../backend/live';
import { noChat } from './ask-chat';

type Asked = { key: string; after?: string };

export type Reply = { text?: string; problem?: string };

const STOPPED = 'It was stopped.';
const NO_REPLY = 'The model ended without writing a reply.';

const waitingFor = ({ messages, permission }: ConversationSnapshot) => {
  const question = openQuestion(messages);

  return question ? outsidePrompt(question).question : permission?.title;
};

const problemOf = (snapshot: ConversationSnapshot) => {
  const { ticket } = snapshot;
  const asked = waitingFor(snapshot);

  if (ticket.failure) return ticket.failure.message;

  if (asked) return `It's waiting for your answer: ${asked}`;

  if (ticket.status === 'blocked') return ticket.blocker ?? `${TICKET_STATUS_LABELS.blocked}.`;

  return ticket.status === 'stopped' || (isIdleChat(ticket) && !ticket.completion)
    ? STOPPED
    : undefined;
};

// oxlint-disable-next-line visor/comments -- the server leaves these statuses alone while it answers
// A completed ticket, or one that needs approval, keeps that status while the agent answers.
const isAnswering = ({ responseActivity, permission }: ConversationSnapshot) =>
  Boolean(responseActivity) && !permission;

const isFinished = (snapshot: ConversationSnapshot, after?: string) => {
  const { ticket, messages } = snapshot;

  if (isAnswering(snapshot)) return false;

  return ticket.failure
    ? ticket.status !== 'running'
    : turnFinished({ status: ticket.status, messages }, after);
};

const readReply = (snapshot: ConversationSnapshot, after?: string): Reply => {
  const text = lastAssistantText(turnMessages(snapshot, after));

  return { text, problem: problemOf(snapshot) ?? (text ? undefined : NO_REPLY) };
};

const startOf = async (backend: ChatBackend, key: string) => {
  const dashboard = await backend.get(API_PATHS.dashboard, DashboardSchema).catch(() => undefined);

  return conversationsOf(dashboard).find((ticket) => ticket.key === key)?.starting;
};

export const waitForReply = (
  backend: ChatBackend,
  { key, after }: Asked,
  onTrouble: (error: string) => void,
) =>
  new Promise<Reply>((resolve, reject) => {
    let told: string | undefined;

    const finish = (reply: Reply) => {
      stop();
      resolve(reply);
    };

    const onConnection = async ({ error, gone, vmStopped }: Connection) => {
      if (gone) {
        stop();
        reject(noChat(key));
      } else if (vmStopped) {
        finish({ problem: error });
      } else if (error) {
        const starting = await startOf(backend, key);

        if (starting?.error) finish({ problem: starting.error });
        else if (!starting && error !== told) onTrouble(error);
      }

      told = error;
    };

    const stop = followConversation(backend, key, {
      publish: (snapshot) => {
        if (isFinished(snapshot, after)) finish(readReply(snapshot, after));
      },
      connection: (connection) => void onConnection(connection),
    });
  });
