import type { Context } from '@earendil-works/chord/context';
import { StringEnum } from '@earendil-works/pi-ai';
import { defineTool } from '@earendil-works/pi-durable';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { bool, obj, opt, str } from '@earendil-works/pi-schema';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';

import { startChatFor } from '~/server/chats/start-chat-tool';
import type { ChatArgs, StartChat, StartChatOn } from '~/server/chats/start-chat-tool';
import { isCouncilMember } from '~/server/council/access';
import { refuseExtraFields } from '~/server/tools/action-fields';

import { delegateTo, ROLES } from './subagents/delegation';
import type { AgentSources, DelegateArgs } from './subagents/delegation';
import type { ReadWorkflows } from './transitions';

const DESCRIPTION = `Hand work to another agent, which sees none of this conversation, so write \`prompt\` as a complete brief. A \`subagent\` works inside this conversation and reports back to you; a \`chat\` is its own conversation that runs by itself, and the owner sees it under Chats.
- subagent takes \`role\` for a new one (plus optional \`agent\` from your instructions, and \`todo\`, its checklist item's id, never written into the item), or \`resume\` (an existing subagent's id) to continue or steer it with its history—prefer \`resume\` for follow-ups. Finished ones stay listed above the chat until \`tidy_up\`, loaded with tool_search, clears them. It shares this worktree and inherits stage limits and its agent's tools; only you change stages, prepare workspaces, ask the owner or start chats, so prepare first when needed. Runs in the background by default and reports later as a message, so keep going or end your turn; stages wait for background subagents. Pass \`background: false\` only when you must block; nested subagents run in the foreground.
- chat works in this conversation's project, linked to its Jira ticket. In a project chat, pass \`workspace: worktree\` for work that edits files, so it doesn't collide with this one, or \`folder\` to read or work in the project checkout. A ticket's chat always gets its own worktree and keeps the ticket's rules: no merging, no pushing the default branch, and no Jira changes except moving its ticket to a status when the owner asks.

Pass \`model\` when the owner wants a particular model; it wins over the agent's own. They name one as @provider/model or @provider/model:level, which is exactly what to pass, or in words, like "have the Reviewer use Opus": pick the matching one, with :level when they name one, from the models your instructions list.`;

const LINKED = `The owner mentions linked Visor instances as @name. A model mentioned without an instance has already switched this conversation. When they mention an instance, Visor starts the chat there as the message is sent and says so in the message, so don't start it again. When they ask in words for work on another instance, start a \`chat\` with \`instance\` from the instances your instructions list: it starts in that instance's own checkout of this repository, without the changes made here, or with no project when it has none, and its answer comes back here as a report. To only run a command there, like this work's tests, use \`run\` with \`exec\` instead, which takes the files here as they stand. \`instance\` also takes a VM your instructions list, by its name: the chat works on that VM's project and answers the same way.

To follow up on a chat this conversation started on another instance, like "check how it's getting on", pass its key as \`chat\` instead of \`instance\`: the prompt goes to that chat, which keeps everything it has, and a \`model\` switches its model. Its key is in the report or the result that started it. The owner carries one on by mentioning it, like @tower:2.`;

const PARAMETERS = {
  action: StringEnum(['subagent', 'chat'] as const),
  prompt: str({ minLength: 1, maxLength: MAX_MESSAGE_LENGTH }),
  role: opt(StringEnum(ROLES)),
  agent: opt(str({ minLength: 1, maxLength: 120 })),
  resume: opt(str({ minLength: 1, maxLength: 120 })),
  background: opt(bool()),
  todo: opt(str({ minLength: 1, maxLength: 40 })),
  workspace: opt(
    StringEnum(['folder', 'worktree'] as const, {
      description: 'Only for a chat: always `worktree` when it edits files.',
    }),
  ),
  model: opt(
    str({
      minLength: 3,
      maxLength: 300,
      description:
        'provider/model or provider/model:level, from the models your instructions list.',
    }),
  ),
};

const LINKED_PARAMETERS = {
  instance: opt(
    str({
      minLength: 1,
      maxLength: 300,
      description: 'A linked instance or a VM to start the chat on, by name, like tower.',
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
};

const FIELDS = {
  chat: new Set(['prompt', 'workspace', 'model', 'instance', 'chat']),
  subagent: new Set(['prompt', 'role', 'agent', 'resume', 'background', 'todo', 'model']),
  'resumed subagent': new Set(['prompt', 'resume', 'background', 'model']),
};

type HandOffArgs = Omit<DelegateArgs, 'role' | 'assignment'> &
  ChatArgs & { action: 'subagent' | 'chat'; role?: DelegateArgs['role'] };

type Run = (
  args: HandOffArgs,
  api: ToolExecutionApi,
  context: Context,
) => ReturnType<ReturnType<typeof delegateTo>>;

const handOff =
  (subagent: ReturnType<typeof delegateTo>, chat: ReturnType<typeof startChatFor>): Run =>
  async (args, api, context) => {
    if (args.action === 'chat') {
      refuseExtraFields('chat', args, FIELDS);

      return chat(args, api, context);
    }

    if (await isCouncilMember(api, api.conversationId, context)) {
      throw new Error(
        "A council's members don't start subagents. Say in your answer what else needs doing.",
      );
    }

    refuseExtraFields(args.resume ? 'resumed subagent' : 'subagent', args, FIELDS);

    const { action: _action, prompt, ...rest } = args;

    if (!rest.resume && !rest.role) throw new Error('A subagent needs `role`.');

    return subagent({ ...rest, assignment: prompt }, api, context);
  };

export const createHandOffTools = (
  sources: AgentSources,
  start: StartChat,
  startOn: StartChatOn,
  readWorkflows: ReadWorkflows,
) => {
  const subagent = delegateTo(sources);

  const shared = {
    ...toolRegistration('hand_off'),
    replay: 'safe' as const,
  };

  const local = defineTool({
    ...shared,
    description: DESCRIPTION,
    // oxlint-disable-next-line visor/comments
    // Open, so a hand-off to an instance asked for just before the link went gets a clear refusal.
    parameters: obj(PARAMETERS, { open: true }),
    execute: handOff(subagent, startChatFor({ start, startOn: undefined, readWorkflows })),
  });

  const linked = defineTool({
    ...shared,
    description: `${DESCRIPTION}\n\n${LINKED}`,
    parameters: obj({ ...PARAMETERS, ...LINKED_PARAMETERS }),
    execute: handOff(subagent, startChatFor({ start, startOn, readWorkflows })),
  });

  return { local, linked };
};
