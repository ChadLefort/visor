import { StringEnum } from '@earendil-works/pi-ai';
import { defineTool } from '@earendil-works/pi-durable';
import { obj, opt, str } from '@earendil-works/pi-schema';
import { startedChatText } from '@visor/shared/chats';
import type { LinkedChat, LinkedChatRequest, LinkMember } from '@visor/shared/link';
import { parseModelToken } from '@visor/shared/mentions';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/messages';
import { toolRegistration } from '@visor/shared/tool-catalog';
import {
  hasStages,
  isChat,
  type ModelChoice,
  supportsRepository,
  type Ticket,
  TICKET_KINDS,
} from '@visor/shared/types';
import type { WorkflowConfig } from '@visor/shared/workflow-config';
import { pushHoldRefusal, stageRefusal } from '@visor/shared/workflow-policy';

import { isUnattended } from '@/server/automation/gate';
import { readOwnedItem, type StoredItem } from '@/server/workflow/documents';
import { PRIMARY_ONLY } from '@/server/workflow/primary-only';

import { RemoteChatsDoc } from './remote-chats';
import { repositoryIdentity } from './repository-identity';

/**
 * The limits a chat Visor starts carries over: `guarded` keeps a ticket's rules, and `sandboxed` keeps
 * a sandboxed chat's work in the sandbox.
 */
export type ChatLimits = { guarded?: true; sandboxed?: true; unattended?: true };

/** Starts a chat as the app's owner would, marked as started by Visor, on a chosen model if any. */
export type StartChat = (
  input: Record<string, unknown>,
  limits: ChatLimits,
  model?: ModelChoice,
  key?: string,
) => Promise<Ticket>;

/** Starts a chat on another linked instance, which reports back to `request.origin`. */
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
const startRefusal = async (item: StoredItem, readWorkflow: () => Promise<WorkflowConfig>) => {
  if (item.origin === 'agent')
    return 'A chat Visor started cannot start more; ask the owner instead.';

  // Worktrees share branches, so a new chat could push the fix that's waiting on the owner.
  return (
    pushHoldRefusal(item, 'startChat') ??
    (hasStages(item) ? ticketRefusal(item, await readWorkflow()) : undefined)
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

/** What a chat started here takes on: its starter's limits, and whether an automatic run is behind it. */
export const inheritedBy = (item: StoredItem): ChatLimits => ({
  ...limitsOf(item),
  ...(isUnattended(item) ? { unattended: true as const } : {}),
});

const startedOutput = (chat: Parameters<typeof startedChatText>[0]) => ({
  output: [{ type: 'text' as const, text: startedChatText(chat) }],
});

const MODEL_FORMAT =
  'Name the model as provider/model or provider/model:level, like anthropic/claude-opus-5-5:high.';

/** The repository a conversation works in, for another instance to find its own checkout of. */
export const repositoryOf = async (folder?: string) => {
  const repository = folder && (await repositoryIdentity(folder));

  return repository ? { repository } : {};
};

// Where the conversation is on this instance, for a chat on another to link back to.
export const originOf = (item: StoredItem) => ({
  key: item.key,
  summary: item.summary.slice(0, 300),
  path: TICKET_KINDS[item.kind].route.replace('$key', item.key),
});

// Which chats it can carry on, so the agent can pick the right one.
const unknownChat = (chats: readonly { name: string; key: string; summary: string }[]) =>
  chats.length
    ? `This conversation didn't start that chat. Its chats on other instances: ${chats.map(({ name, key, summary }) => `${name} "${summary}" (${key})`).join('; ')}.`
    : "This conversation hasn't started a chat on another instance.";

export const createStartChatTool = (
  start: StartChat,
  startOn: StartChatOn,
  readWorkflow: () => Promise<WorkflowConfig>,
) =>
  defineTool({
    ...toolRegistration('start_chat'),
    description:
      "Start a separate chat for a piece of work better done on its own than in this conversation. It begins with your prompt and runs by itself, in this one's project and linked to its Jira ticket; the owner sees it under Chats. The new chat sees none of this conversation, so write the prompt as a complete brief. In a project chat, use worktree for work that edits files, so it doesn't collide with this one, or folder to read or work in the project checkout. A ticket's chat always gets its own worktree and keeps the ticket's rules: no merging, no pushing the default branch, and no Jira changes except moving its ticket to a status when the owner asks.\n\nThe owner mentions linked Visor instances as @name and models as @provider/model or @provider/model:level. A model mentioned without an instance has already switched this conversation. When the owner mentions an instance, Visor starts the chat there as the message is sent and says so in the message, so don't start it again. When they ask in words for work on another instance, pass `instance`, and `model` if they name one, from the instances and models your instructions list: the chat starts there as a general chat with no project, on that instance's default model otherwise, and its answer comes back here as a report.\n\nTo follow up on a chat this conversation started on another instance, like \"check how it's getting on\", pass its key as `chat` instead of `instance`, as you would message a subagent: the prompt goes to that chat, which keeps everything it has, and a `model` switches its model. Its key is in the report or the result that started it. The owner carries one on by mentioning it, like @tower:2.",
    parameters: obj({
      prompt: str({ minLength: 1, maxLength: MAX_MESSAGE_LENGTH }),
      workspace: opt(StringEnum(['folder', 'worktree'] as const)),
      instance: opt(
        str({
          minLength: 1,
          maxLength: 300,
          description: 'A linked instance to start the chat on, by name, like tower.',
        }),
      ),
      chat: opt(
        str({
          minLength: 1,
          maxLength: 200,
          description:
            'A chat this conversation started on another instance, by its key, to carry on there.',
        }),
      ),
      model: opt(
        str({
          minLength: 3,
          maxLength: 300,
          description:
            'provider/model or provider/model:level, like anthropic/claude-opus-5-5:high.',
        }),
      ),
    }),
    // A rerun after a crash would start a second chat; the model sees the call was cut off.
    replay: 'unsafe',
    execute: async (args, api, context) => {
      const { owner, item } = await readOwnedItem(api, api.conversationId, context);

      if (owner !== api.conversationId) throw new Error(PRIMARY_ONLY.start_chat);

      if (!item) throw new Error('Only the primary agent can start a chat.');

      const refused = await startRefusal(item, readWorkflow);

      if (refused) throw new Error(refused);

      const staged = hasStages(item);

      const model = args.model === undefined ? undefined : parseModelToken(args.model);

      if (args.model !== undefined && !model) throw new Error(MODEL_FORMAT);

      const remote = {
        prompt: args.prompt,
        ...(model ? { model } : {}),
        ...limitsOf(item),
        ...(await repositoryOf(item.sourceRepo)),
        origin: originOf(item),
      };

      if (args.chat) {
        const { chats = [] } =
          (await api.snapshot(RemoteChatsDoc, api.conversationId, context)) ?? {};

        const found = chats.find((chat) => chat.key === args.chat);

        if (!found) throw new Error(unknownChat(chats));

        const chat = await startOn(found.url, { ...remote, continue: found.key });

        return startedOutput({ ...chat, continued: true });
      }

      if (args.instance) return startedOutput(await startOn(args.instance, remote));

      const mode = staged ? 'worktree' : (args.workspace ?? 'folder');

      if (mode === 'worktree' && !item.sourceRepo)
        throw new Error('A worktree needs a project; start the chat in folder mode.');

      const ticket = ticketOf(item);

      const chat = await start(
        {
          content: args.prompt,
          mode,
          ...(item.sourceRepo ? { folder: item.sourceRepo } : {}),
          ...(ticket ? { links: { linkedTicket: ticket } } : {}),
        },
        inheritedBy(item),
        model,
      );

      return startedOutput(chat);
    },
  });
