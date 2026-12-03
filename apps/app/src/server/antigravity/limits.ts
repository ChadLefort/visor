import type { Context } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import type { ToolRequest, TurnLimits } from '@visor/antigravity/turn';
import { toolInfo } from '@visor/shared/tools/tool-catalog';

import type { ReadSettings } from '~/server/settings/repository';
import { readOwnedItem } from '~/server/workflow/documents';
import { readOnlyRefusal } from '~/server/workflow/read-only-commands';
import { stageReadOnly } from '~/server/workflow/subagents/delegation';

import { visorTool } from './messages';

const CHANGES_FILES = new Set(['edit', 'delete', 'move']);

const NO_FILES = "This chat's tools don't change files.";
const NO_COMMANDS = "This chat's tools don't run commands.";
const UNSEEN_COMMAND = "Visor can't see that command, so it can't tell whether it only reads.";

const UNKNOWN = "Visor can't tell what that tool does, so this chat's limits don't let it run.";

const noteOf = (files: boolean, commands: boolean) => {
  const allowed = [
    files ? 'change files' : 'read files',
    commands ? (files ? 'run commands' : 'run commands that only read') : undefined,
  ].filter(Boolean);

  return `Visor limits what you may do in this chat: you may ${allowed.join(' and ')}, and use Visor's tools. It refuses anything else you ask to run, so put what should change in your answer.`;
};

// oxlint-disable-next-line visor/comments
// agy's own shell tool names its command `CommandLine`.
const commandOf = (input: ToolRequest['input']) =>
  [input?.command, input?.CommandLine].find((value) => typeof value === 'string');

export const chatReadOnly =
  (settings: ReadSettings) => async (api: ToolExecutionApi, context: Context) => {
    const { item } = await readOwnedItem(api, api.conversationId, context);

    return Boolean(item?.readOnly) || (await stageReadOnly(item, { settings }));
  };

export const turnLimits = (
  callable: readonly { name: string }[],
  readOnly = false,
): TurnLimits | undefined => {
  const names = new Set(callable.map(({ name }) => name));
  const roles = new Set(callable.map(({ name }) => toolInfo(name)?.role));
  const files = !readOnly && (roles.has('edit') || roles.has('write'));
  const commands = roles.has('command');

  if (files && commands) return undefined;

  const refusal = ({ kind, title, input }: ToolRequest) => {
    if (kind && CHANGES_FILES.has(kind)) return files ? undefined : NO_FILES;

    if (kind === 'execute') {
      const command = commandOf(input);

      if (!commands) return NO_COMMANDS;

      if (!command) return UNSEEN_COMMAND;

      return files ? undefined : readOnlyRefusal(command);
    }

    const tool = visorTool(title);

    return tool && names.has(tool) ? undefined : UNKNOWN;
  };

  return { note: noteOf(files, commands), refusal };
};
