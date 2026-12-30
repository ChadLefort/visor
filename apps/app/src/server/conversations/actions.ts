import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Harness } from '@earendil-works/pi-durable';
import type { PermissionAnswerSchema } from '@visor/shared/agents/agent-turn';
import type { SendNote } from '@visor/shared/composer/send-notes';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import type * as z from 'zod/mini';

import type { Antigravity } from '~/server/antigravity/antigravity';
import { createShellActions } from '~/server/conversation-shell/actions';
import type { ShellTask } from '~/server/conversation-shell/task';
import type { ReadSettings } from '~/server/settings/repository';
import { expandSkillCommand } from '~/server/skills/catalog';
import type { Engine } from '~/server/workflow/engine';
import { createSubagents } from '~/server/workflow/subagents/subagents';
import { applyWorkflowMention } from '~/server/workflow/workflow-mention';

const context = BACKGROUND_CONTEXT;

type ConversationActionDependencies = {
  antigravity: Pick<Antigravity, 'answer'>;
  engine: Engine;
  harness: Harness;
  readSettings: ReadSettings;
  shellTask: ShellTask;
};

export const createConversationActions = (core: ConversationActionDependencies) => {
  const { engine, readSettings } = core;

  return {
    message: async (
      key: string,
      content: string,
      whenBusy: 'steer' | 'followUp',
      requestId: string,
      images?: ImageAttachment[],
      note?: SendNote,
    ) =>
      engine.reply(key, {
        content: await expandSkillCommand(content, (await readSettings()).skillsRoot),
        whenBusy,
        requestId,
        images,
        note,
      }),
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
      readSettings,
      context,
    }),
    approve: engine.approve,
    setMode: engine.setMode,
    answerPermission: async (
      key: string,
      { id, optionId }: z.infer<typeof PermissionAnswerSchema>,
    ) => core.antigravity.answer(String((await engine.conversationFor(key)).id), id, optionId),
    stop: engine.stop,
    compact: engine.compact,
    withdraw: engine.withdraw,
    sendNow: engine.sendNow,
    sendAllNow: engine.sendAllNow,
  };
};
