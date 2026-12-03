import type { Message } from '@earendil-works/pi-ai';
import { defineExtension, GenerationTask, hook } from '@earendil-works/pi-durable';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

const FIRST: readonly string[] = [
  TOOL_NAMES.codemode,
  TOOL_NAMES.read,
  TOOL_NAMES.grep,
  TOOL_NAMES.find_files,
  TOOL_NAMES.edit,
  TOOL_NAMES.write,
  TOOL_NAMES.bash,
  TOOL_NAMES.screen,
  TOOL_NAMES.web_search,
  TOOL_NAMES.web_fetch,
  TOOL_NAMES.create_artifact,
  TOOL_NAMES.memory,
  TOOL_NAMES.prepare_workspace,
  TOOL_NAMES.list_services,
  TOOL_NAMES.stage_report,
  TOOL_NAMES.return_to_stage,
  TOOL_NAMES.link,
  TOOL_NAMES.comment,
  TOOL_NAMES.ask_question,
  TOOL_NAMES.suggest_replies,
  TOOL_NAMES.checklist,
  TOOL_NAMES.delegate,
  TOOL_NAMES.start_chat,
];

const LAST: readonly string[] = [TOOL_NAMES.tool_search];

const rank = (name: string) => {
  const first = FIRST.indexOf(name);

  if (first !== -1) return first;

  const last = LAST.indexOf(name);

  return last === -1 ? FIRST.length : FIRST.length + 1 + last;
};

const ordered = (message: Message): Message =>
  message.role === 'system' && message.toolsAdded
    ? { ...message, toolsAdded: message.toolsAdded.toSorted((a, b) => rank(a.name) - rank(b.name)) }
    : message;

// oxlint-disable-next-line visor/comments
// Pi Durable offers tools in the order their extensions install, which scatters related tools. Each
// system message is sorted on its own, so tools loaded later still follow the ones offered first.
export const toolOrderExtension = defineExtension({
  name: 'durable.tool-order',
  hooks: [
    hook(GenerationTask, {
      beforeRequest: ({ messages }) => ({ messages: messages.map(ordered) }),
    }),
  ],
});
