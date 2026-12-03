import type { Context } from '@earendil-works/chord/context';
import { StringEnum } from '@earendil-works/pi-ai';
import { defineTool } from '@earendil-works/pi-durable';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { bool, obj, opt, str } from '@earendil-works/pi-schema';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';

import { startChatFor } from '~/server/chats/start-chat-tool';
import type { ChatArgs, StartChat, StartChatOn } from '~/server/chats/start-chat-tool';

import { delegateTo, ROLES } from './subagents/delegation';
import type { AgentSources, DelegateArgs } from './subagents/delegation';
import type { ReadWorkflows } from './transitions';

const DESCRIPTION = `Hand work to another agent, which sees none of this conversation, so write \`prompt\` as a complete brief. A \`subagent\` works inside this conversation and reports back to you; a \`chat\` is its own conversation that runs by itself, and the owner sees it under Chats.
- subagent needs a \`role\`. It shares this worktree and inherits the stage's restrictions and the tools its agent definition allows, but only you report or change the stage, prepare the workspace, ask the owner and start chats, so prepare the workspace first when it needs the worktree or its services. Name one of the agents your instructions list as \`agent\`, or leave it out for a general helper. You wait for its answer; if it ends without one, the result says why. With \`background: true\` this returns at once and its report arrives later as a message, so keep going or end your turn; a stage can't finish until every background subagent has reported. Nested background requests run in the foreground.
- chat works in this conversation's project, linked to its Jira ticket. In a project chat, pass \`workspace: worktree\` for work that edits files, so it doesn't collide with this one, or \`folder\` to read or work in the project checkout. A ticket's chat always gets its own worktree and keeps the ticket's rules: no merging, no pushing the default branch, and no Jira changes except moving its ticket to a status when the owner asks.

Pass \`model\` when the owner wants a particular model; it wins over the agent's own. They name one as @provider/model or @provider/model:level, which is exactly what to pass, or in words, like "have the Reviewer use Opus": pick the matching one, with :level when they name one, from the models your instructions list.`;

const LINKED = `The owner mentions linked Visor instances as @name. A model mentioned without an instance has already switched this conversation. When they mention an instance, Visor starts the chat there as the message is sent and says so in the message, so don't start it again. When they ask in words for work on another instance, start a \`chat\` with \`instance\` from the instances your instructions list: it starts there as a general chat with no project, and its answer comes back here as a report.

To follow up on a chat this conversation started on another instance, like "check how it's getting on", pass its key as \`chat\` instead of \`instance\`: the prompt goes to that chat, which keeps everything it has, and a \`model\` switches its model. Its key is in the report or the result that started it. The owner carries one on by mentioning it, like @tower:2.`;

const PARAMETERS = {
  action: StringEnum(['subagent', 'chat'] as const),
  prompt: str({ minLength: 1, maxLength: MAX_MESSAGE_LENGTH }),
  role: opt(StringEnum(ROLES)),
  agent: opt(str({ minLength: 1, maxLength: 120 })),
  background: opt(bool()),
  workspace: opt(StringEnum(['folder', 'worktree'] as const)),
  model: opt(
    str({
      minLength: 3,
      maxLength: 300,
      description: 'provider/model or provider/model:level, like anthropic/claude-opus-5-5:high.',
    }),
  ),
};

const LINKED_PARAMETERS = {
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
};

type HandOffArgs = Omit<DelegateArgs, 'role' | 'assignment'> &
  ChatArgs & { action: 'subagent' | 'chat'; role?: DelegateArgs['role'] };

const leaveOut = (args: HandOffArgs, names: readonly (keyof HandOffArgs)[], action: string) => {
  const given = names.filter((name) => args[name] !== undefined);

  if (given.length) {
    throw new Error(`Leave out ${given.map((name) => `\`${name}\``).join(', ')} for a ${action}.`);
  }
};

type Run = (
  args: HandOffArgs,
  api: ToolExecutionApi,
  context: Context,
) => ReturnType<ReturnType<typeof delegateTo>>;

const handOff =
  (subagent: ReturnType<typeof delegateTo>, chat: ReturnType<typeof startChatFor>): Run =>
  async (args, api, context) => {
    if (args.action === 'chat') {
      leaveOut(args, ['role', 'agent', 'background'], 'chat');

      return chat(args, api, context);
    }

    leaveOut(args, ['workspace', 'instance', 'chat'], 'subagent');

    const { action: _action, prompt, role, ...rest } = args;

    if (!role) throw new Error('Give the subagent a `role`.');

    return subagent({ ...rest, role, assignment: prompt }, api, context);
  };

// oxlint-disable-next-line visor/comments
/**
 * `hand_off` as a conversation gets it: `local` starts chats on this instance and says nothing of
 * others, for an instance that isn't linked to another; `linked` hands chats to linked instances too.
 */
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
