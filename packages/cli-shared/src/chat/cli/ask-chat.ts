import { API_PATHS, apiPath } from '@visor/shared/api/api-paths';
import { RENAME_CHAT_ERROR, RenameChatSchema } from '@visor/shared/chats/chats';
import { ConversationSnapshotSchema } from '@visor/shared/chats/conversation';
import { conversationDirectory } from '@visor/shared/code/file-mentions';
import { DashboardSchema } from '@visor/shared/home/dashboard';
import type { AgentSettings } from '@visor/shared/models/model-options';
import { OkSchema, RequestError } from '@visor/shared/responses';

import { conversationActions, startChat } from '../backend/actions';
import type { ChatBackend } from '../backend/client';
import { latestChat } from '../sidebar/chat-groups';
import type { ChatPlace } from '../sidebar/place';
import { typedAgent } from './typed-agent';
import type { TypedAgent } from './typed-agent';
import { saysAnything, typedMessage } from './typed-message';
import type { Typed } from './typed-message';

export type ChatRequest = TypedAgent & {
  typed: Typed;
  latest: boolean;
  session?: string;
  name?: string;
};

type AskedChat = { key?: string; after?: string; agent?: AgentSettings };

const NAME_NEEDS_CHAT = 'Add a message to name a new chat.';
const NO_KEY = 'Add the key of a chat after --session.';

export const noChat = (key: string, cause?: unknown) =>
  new Error(`There's no chat ${key}.`, { cause });

const readChat = async (backend: ChatBackend, key: string) => {
  const read = () => backend.get(apiPath('chat', { key }), ConversationSnapshotSchema);

  try {
    return await read();
  } catch (error) {
    if (error instanceof Error && error.cause === 404) throw noChat(key, error);

    if (!(error instanceof RequestError) || error.code !== 'vm-stopped') throw error;

    await backend.post(apiPath('startAgain', { key }), {}, OkSchema);

    return read();
  }
};

const startNew = async (
  backend: ChatBackend,
  { folder }: ChatPlace,
  { typed, name: title, ...wanted }: ChatRequest,
): Promise<AskedChat> => {
  const says = saysAnything(typed);

  if (title && !says) throw new Error(NAME_NEEDS_CHAT);

  const agent = await typedAgent(backend, wanted);

  if (!says) return { agent };

  const { key } = await startChat(backend, {
    ...(await typedMessage(backend, typed, folder)),
    title,
    agent,
    folder,
    mode: 'folder',
    readMentions: true,
  });

  return { key };
};

const goOn = async (
  backend: ChatBackend,
  key: string,
  { typed, name, ...wanted }: ChatRequest,
): Promise<AskedChat> => {
  const says = saysAnything(typed);

  if (!says && !name && wanted.model === undefined && !wanted.thinking) return { key };

  const chat = await readChat(backend, key);
  const agent = await typedAgent(backend, wanted, chat);
  const actions = conversationActions(backend, key);

  const message = says
    ? await typedMessage(backend, typed, conversationDirectory(chat.ticket))
    : undefined;

  if (name) await actions.rename(name);

  if (message) await actions.send({ ...message, agent, requestId: crypto.randomUUID() });
  else if (agent) await actions.settings(agent);

  return { key, after: chat.messages.at(-1)?.id };
};

const checkedName = (name: string | undefined) => {
  if (name === undefined) return undefined;

  const { data } = RenameChatSchema.safeParse({ title: name });

  if (!data) throw new Error(RENAME_CHAT_ERROR);

  return data.title;
};

export const askChat = async (backend: ChatBackend, place: ChatPlace, typed: ChatRequest) => {
  const { session, latest } = typed;
  const request = { ...typed, name: checkedName(typed.name) };

  if (session !== undefined && !session.trim()) throw new Error(NO_KEY);

  const last =
    latest && !session
      ? latestChat(await backend.get(API_PATHS.dashboard, DashboardSchema), place)
      : undefined;

  const key = session ?? last?.key;

  return key ? goOn(backend, key, request) : startNew(backend, place, request);
};
