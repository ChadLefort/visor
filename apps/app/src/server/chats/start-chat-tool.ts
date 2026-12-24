import type { Context } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { startedChatText } from '@visor/shared/chats/chats';
import { hasStages, isChat, supportsRepository } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { MAX_ORIGIN_SUMMARY } from '@visor/shared/link/link';
import type { LinkedChat, LinkedChatRequest, LinkMember } from '@visor/shared/link/link';
import { parseModelReference } from '@visor/shared/models/model-options';
import type { ModelChoice } from '@visor/shared/models/model-options';
import { itemPage } from '@visor/shared/navigation/web-shell';
import type { WorkflowConfig } from '@visor/shared/workflow/workflow-config';
import { pushHoldRefusal, stageRefusal } from '@visor/shared/workflow/workflow-policy';

import { isUnattended } from '~/server/automation/gate';
import { repositoryIdentity } from '~/server/git/repository-identity';
import { inheritedRuntime } from '~/server/vms/project-runtime';
import type { ItemRuntime } from '~/server/vms/project-runtime';
import { readOwnedItem } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';
import { itemWorkflow } from '~/server/workflow/item-workflow';
import { passedWord, wordsFor } from '~/server/workflow/owners-word';
import type { SaidBy } from '~/server/workflow/owners-word';
import type { ReadWorkflows } from '~/server/workflow/transitions';

import { stableKey } from './chat-key';
import { RemoteChatsDoc } from './remote-chats';

export type ChatLimits = { guarded?: true; sandboxed?: true; unattended?: true };

export type StartedUnder = ChatLimits & Partial<ItemRuntime>;

/**
 * Starts a chat as the app's owner would, marked as started by Visor, on a chosen model if any.
 * `asides` are for the model after the first message, which the page shows without them.
 */
export type StartChat = (
  input: Record<string, unknown> & { asides?: string[]; said?: SaidBy },
  under: StartedUnder,
  model?: ModelChoice,
  key?: string,
) => Promise<Ticket>;

export type StartChatOn = (
  instance: string,
  request: LinkedChatRequest,
) => Promise<LinkedChat & { instance: LinkMember }>;

// A ticket's split-off chat works in its own worktree under the ticket's hard rules, and only once
// the ticket may change code; a task without a repository has nothing to hand off.
const ticketRefusal = (item: StoredItem, workflow: WorkflowConfig) => {
  if (!supportsRepository(item)) return 'A task without a repository cannot start chats.';

  return stageRefusal(item, 'startChat', workflow);
};

// Whether this primary conversation may start a chat now: only one a person started, with no push
// held for the owner, and a ticket only once its stage may change code.
const startRefusal = async (item: StoredItem, readWorkflows: ReadWorkflows) => {
  if (item.origin === 'agent') {
    return 'A chat Visor started cannot start more; ask the owner instead.';
  }

  // A chat it started would work in the project without the review's limits.
  if (item.readOnly) return 'A memory review only reads, so it cannot start chats.';

  // Worktrees share branches, so a new chat could push the fix that's waiting on the owner.
  return (
    pushHoldRefusal(item, 'startChat') ??
    (hasStages(item) ? ticketRefusal(item, itemWorkflow(await readWorkflows(), item)) : undefined)
  );
};

// The Jira ticket the new chat is about: this item's own, or the one it's linked to.
const ticketOf = (item: StoredItem) =>
  item.source === 'jira' && !isChat(item)
    ? { key: item.key, summary: item.summary }
    : item.linkedTicket;

// A ticket's rules and a sandbox stay with the chat wherever it starts, another linked instance
// included. Whether an automatic run is behind it stays here: each instance pauses and caps its own.
export const limitsOf = (item: StoredItem): ChatLimits => ({
  ...(hasStages(item) || item.guarded ? { guarded: true as const } : {}),
  ...(item.sandboxed ? { sandboxed: true as const } : {}),
});

export const inheritedBy = (item: StoredItem): ChatLimits => ({
  ...limitsOf(item),
  ...(isUnattended(item) ? { unattended: true as const } : {}),
});

const startedOutput = (chat: Parameters<typeof startedChatText>[0], where?: string) => ({
  output: [
    { type: 'text' as const, text: [startedChatText(chat), where].filter(Boolean).join(' ') },
  ],
});

const OWN_VM = 'It works in a worktree of its own, which gets its own VM.';

const MODEL_FORMAT =
  'Name the model as provider/model or provider/model:level, like anthropic/claude-opus-5-6:high.';

export const repositoryOf = async (directory?: string) => {
  const repository = directory && (await repositoryIdentity(directory));

  return repository ? { repository } : {};
};

// Where the conversation is on this instance, for a chat on another to link back to.
export const originOf = (item: StoredItem) => ({
  key: item.key,
  summary: item.summary.slice(0, MAX_ORIGIN_SUMMARY),
  path: itemPage({ ...item, repository: item.sourceRepo ?? item.repository }),
});

const unknownChat = (chats: readonly { name: string; key: string; summary: string }[]) =>
  chats.length
    ? `This conversation didn't start that chat. Its chats on other instances: ${chats.map(({ name, key, summary }) => `${name} "${summary}" (${key})`).join('; ')}.`
    : "This conversation hasn't started a chat on another instance.";

const NOT_LINKED =
  "This instance isn't linked to another one now, so it can't hand a chat to one. Link it in Settings, Instances first, or start the chat here.";

export type ChatArgs = {
  prompt: string;
  workspace?: 'folder' | 'worktree';
  instance?: string;
  chat?: string;
  model?: string;
};

export type StartChatDependencies = {
  start: StartChat;
  /** Missing while this instance isn't linked to another. */
  startOn: StartChatOn | undefined;
  readWorkflows: ReadWorkflows;
};

const carryOn = async (
  startOn: StartChatOn,
  remote: Omit<LinkedChatRequest, 'continue'>,
  key: string,
  api: ToolExecutionApi,
  context: Context,
) => {
  const { chats = [] } = (await api.snapshot(RemoteChatsDoc, api.conversationId, context)) ?? {};
  const found = chats.find((chat) => chat.key === key);

  if (!found) throw new Error(unknownChat(chats));

  const request = { ...remote, continue: found.key };

  return startedOutput({ ...(await startOn(found.url, request)), continued: true });
};

const PRIMARY_ONLY_CHAT =
  'Only the primary starts chats. End your turn and say in your answer what the chat should do.';

const primaryItem = async (
  api: ToolExecutionApi,
  readWorkflows: ReadWorkflows,
  context: Context,
) => {
  const { owner, item } = await readOwnedItem(api, api.conversationId, context);

  if (owner !== api.conversationId) throw new Error(PRIMARY_ONLY_CHAT);

  if (!item) throw new Error('Only the primary agent can start a chat.');

  const refused = await startRefusal(item, readWorkflows);

  if (refused) throw new Error(refused);

  return item;
};

const modelNamed = (name: string | undefined) => {
  const model = name === undefined ? undefined : parseModelReference(name);

  if (name !== undefined && !model) throw new Error(MODEL_FORMAT);

  return model;
};

export const startChatFor =
  ({ start, startOn, readWorkflows }: StartChatDependencies) =>
  async (args: ChatArgs, api: ToolExecutionApi, context: Context) => {
    const item = await primaryItem(api, readWorkflows, context);
    const model = modelNamed(args.model);

    // A call the model made while this instance was still linked to another.
    if ((args.chat || args.instance) && !startOn) throw new Error(NOT_LINKED);

    // oxlint-disable-next-line visor/comments
    // Keyed on the harness's task for the call, since providers may leave call ids empty or reuse
    // them, so a rerun after a crash finds the chat it started rather than a second.
    const key = stableKey('chat', [String(api.conversationId), String(api.taskId)]);

    const { owner: word } = await wordsFor(api, context);

    const remote = {
      idempotencyKey: key,
      prompt: args.prompt,
      ...(word ? { word: passedWord(word) } : {}),
      ...(model ? { model } : {}),
      ...limitsOf(item),
      ...(await repositoryOf(item.sourceRepo)),
      origin: originOf(item),
    };

    if (args.chat && startOn) {
      return carryOn(startOn, remote, args.chat, api, context);
    }

    if (args.instance && startOn) {
      return startedOutput(await startOn(args.instance, remote));
    }

    const runtime = inheritedRuntime(item, item.sourceRepo);
    const ownVm = runtime.workspaceRuntime !== undefined && !runtime.vm;
    const mode = hasStages(item) || ownVm ? 'worktree' : (args.workspace ?? 'folder');

    if (mode === 'worktree' && !item.sourceRepo) {
      throw new Error('A worktree needs a project; start the chat in `folder` mode.');
    }

    const ticket = ticketOf(item);

    const chat = await start(
      {
        content: args.prompt,
        mode,
        ...(word ? { said: word } : {}),
        ...(item.sourceRepo ? { folder: item.sourceRepo } : {}),
        ...(ticket ? { links: { linkedTicket: ticket } } : {}),
      },
      { ...inheritedBy(item), ...runtime },
      model,
      key,
    );

    return startedOutput(chat, ownVm ? OWN_VM : undefined);
  };
