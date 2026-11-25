import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Harness } from '@earendil-works/pi-durable';
import type { PermissionAnswerSchema } from '@visor/shared/agent-turn';
import type * as z from 'zod/mini';

import { chooseAccess, readAccess } from '@/server/antigravity/access';
import type { Antigravity } from '@/server/antigravity/antigravity';
import { createShellActions } from '@/server/conversation-shell/actions';
import type { ShellTask } from '@/server/conversation-shell/task';
import type { ReadSettings } from '@/server/settings/repository';
import { expandSkillCommand } from '@/server/skills/catalog';
import type { Engine } from '@/server/workflow/engine';
import { createSubagents } from '@/server/workflow/subagents/subagents';
import { applyWorkflowMention } from '@/server/workflow/workflow-mention';

const context = BACKGROUND_CONTEXT;

type ConversationActionDependencies = {
  antigravity: Pick<Antigravity, 'answer' | 'modes'>;
  engine: Engine;
  harness: Harness;
  readSettings: ReadSettings;
  shellTask: ShellTask;
};

export const createConversationActions = (core: ConversationActionDependencies) => {
  const { engine, readSettings } = core;

  return {
    message: async (...[key, content, ...rest]: Parameters<typeof engine.reply>) =>
      engine.reply(key, expandSkillCommand(content, (await readSettings()).skillsRoot), ...rest),
    /** Acts on a workflow the owner's message names, and gives what its note says about it. */
    workflowMention: (key: string, text: string) =>
      applyWorkflowMention({ engine, harness: core.harness, readSettings, context }, key, text),
    ...createShellActions({
      harness: core.harness,
      conversationFor: engine.conversationFor,
      task: core.shellTask,
      context,
    }),
    addTodo: engine.addTodo,
    warmServices: engine.warmServices,
    ...createSubagents({
      harness: core.harness,
      conversationFor: engine.conversationFor,
      context,
    }),
    approve: engine.approve,
    setMode: engine.setMode,
    /** The owner's answer to a question the chat's agent asked; false when nothing waits on it. */
    answerPermission: async (
      key: string,
      { id, optionId }: z.infer<typeof PermissionAnswerSchema>,
    ) => core.antigravity.answer(String((await engine.conversationFor(key)).id), id, optionId),
    access: async (key: string) => {
      const conversation = await engine.conversationFor(key);

      const modes = await core.antigravity.modes();

      return conversation.commit((tx) => readAccess(tx, conversation.id, modes), context);
    },
    setAccess: async (key: string, mode: string) => {
      const conversation = await engine.conversationFor(key);

      const modes = await core.antigravity.modes();

      await conversation.commit((tx) => chooseAccess(tx, conversation.id, modes, mode), context);
    },
    stop: engine.stop,
    compact: engine.compact,
    withdraw: engine.withdraw,
    sendNow: engine.sendNow,
    sendAllNow: engine.sendAllNow,
  };
};
