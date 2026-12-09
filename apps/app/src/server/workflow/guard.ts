import { defineExtension, hook, ToolTask } from '@earendil-works/pi-durable';
import type { ToolHookCall } from '@earendil-works/pi-durable';
import {
  hasStages,
  isChat,
  needsOwnerDecision,
  supportsRepository,
} from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { callInfo, TOOL_NAMES, toolInfo, writesFile } from '@visor/shared/tools/tool-catalog';
import type { WorkflowConfig } from '@visor/shared/workflow/workflow-config';
import { jiraHandoff, pushHoldRefusal, stageRefusal } from '@visor/shared/workflow/workflow-policy';

import { councilMemberRule, ownWorktree } from '~/server/council/access';
import type { MemberRule } from '~/server/council/access';

import { pushesCode } from './command-analysis';
import { forbiddenCommand, pushBlock, rerunBlock } from './command-blocks';
import { readOwnedItem } from './documents';
import { itemWorkflow } from './item-workflow';
import { readOnlyRefusal } from './read-only-commands';
import type { ReadWorkflows } from './transitions';

const workingDirectory = (council: MemberRule, workspace: string | undefined) =>
  ownWorktree(council) ?? workspace;

const lookedUpBlock = async (command: string, cwd: string | undefined) =>
  (await rerunBlock(command, cwd)) ?? (await pushBlock(command, cwd));

export const SANDBOXED_TABS =
  'Sandboxed runs cannot access connected user tabs, including inspection.';

export const keepsToWorktree = (item: Pick<Ticket, 'kind'> & { guarded?: boolean }) =>
  hasStages(item) || (isChat(item) && item.guarded === true);

// A subagent has no prepare_workspace, so it hands that to the conversation that delegated to it.
const worktreeBlock = (workspace: string | undefined, subagent: boolean): string | undefined => {
  if (workspace) return undefined;

  return subagent
    ? 'Edits happen in the worktree, which isn’t prepared yet, and only the primary prepares it. Stop here and say in your answer that the work needs a prepared worktree.'
    : 'Call prepare_workspace first; edits happen in the worktree.';
};

const toolEffect = (call: ToolHookCall) => {
  const info = toolInfo(call.name);
  const connectedTab = info?.connectedTab === true;

  const command =
    (info?.role === 'command' || call.name === TOOL_NAMES.run) &&
    typeof call.arguments.command === 'string'
      ? call.arguments.command
      : undefined;

  const editing =
    info?.role === 'write' || info?.role === 'edit' || writesFile(call.name, call.arguments);

  const refused = command === undefined ? undefined : readOnlyRefusal(command);

  const mutating =
    editing ||
    refused !== undefined ||
    (connectedTab && !callInfo(call.name, call.arguments.action).readOnly);

  return { command, connectedTab, mutating, refused };
};

const explained = (block: string, refused: string | undefined) =>
  refused ? `${block} ${refused}` : block;

const stageMutationBlock = (
  item: Pick<Ticket, 'kind' | 'stage' | 'status' | 'lane'>,
  workflow: WorkflowConfig,
  refused: string | undefined,
) => {
  if (needsOwnerDecision(item)) {
    return explained(
      `The ${item.stage} stage is waiting for the owner. Stop here until they answer.`,
      refused,
    );
  }

  if (!supportsRepository(item)) {
    return explained('This task has no repository, so it is read-only.', refused);
  }

  const stageBlock = stageRefusal(item, 'mutate', workflow);

  return stageBlock && explained(stageBlock, refused);
};

export const createGuardExtension = (readWorkflows: ReadWorkflows) =>
  defineExtension({
    name: 'durable.guard',
    hooks: [
      hook(ToolTask, {
        beforeTool: async (call, api, context) => {
          const { owner, item } = await readOwnedItem(api, api.conversationId, context);
          const { command, connectedTab, mutating, refused } = toolEffect(call);
          const subagent = owner !== api.conversationId;

          const outside = (workspace: string | undefined) => {
            const block = worktreeBlock(workspace, subagent);

            return block && explained(block, refused);
          };

          if (connectedTab && item?.sandboxed) return { block: SANDBOXED_TABS };

          // A council's members keep to what their council lets them change, whatever the stage.
          const council =
            subagent && mutating
              ? await councilMemberRule(api, owner, api.conversationId, context)
              : undefined;

          if (council && 'block' in council) return { block: explained(council.block, refused) };

          // Feedback the heartbeat handed over holds pushes until the owner replies, chats included.
          const heldPush = pushHoldRefusal(item, 'push');

          if (heldPush && command && pushesCode(command)) return { block: heldPush };

          if (!item) return undefined;

          // A ticket's chats keep its hard rules and write to its Jira ticket once linked.
          const chat = isChat(item);

          if (!keepsToWorktree(item)) return undefined;

          const workflow = itemWorkflow(await readWorkflows(), item);

          const forbidden =
            command &&
            (forbiddenCommand(
              command,
              chat ? Boolean(item.linkedTicket) : jiraHandoff(item, workflow),
              workflow,
            ) ||
              (await lookedUpBlock(command, workingDirectory(council, item.workspace))));

          if (chat) {
            const block = forbidden || (mutating && outside(item.workspace)) || undefined;

            return block ? { block } : undefined;
          }

          if (forbidden) return { block: forbidden };

          // A council's worker keeps the rules above, while its own worktree, which its council was
          // let start for, isn't held by the stage.
          if (!mutating || council) return undefined;

          const block = stageMutationBlock(item, workflow, refused) || outside(item.workspace);

          return block ? { block } : undefined;
        },
      }),
    ],
  });
