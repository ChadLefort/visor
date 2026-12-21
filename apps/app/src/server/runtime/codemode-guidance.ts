import type { Message } from '@earendil-works/pi-ai';
import { getCurrentTools } from '@earendil-works/pi-ai/utils/transcript';
import { defineExtension, GenerationTask, hook, section } from '@earendil-works/pi-durable';
import type { Extension, PromptInput } from '@earendil-works/pi-durable';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

const formatNames = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

const directOnlyClause = (input: PromptInput) => {
  const callable = new Set(input.agent.callable.map((tool) => tool.name));

  const directOnly = [
    ...new Set(input.agent.tools.map((tool) => tool.name).filter((name) => !callable.has(name))),
  ];

  if (directOnly.length === 0) return '';

  const verb = directOnly.length === 1 ? 'is a direct call only' : 'are direct calls only';

  return `, except ${formatNames(directOnly)}, which ${verb}`;
};

const guidanceFor = (input: PromptInput) =>
  [
    `Codemode scripts can call your tools as \`tools.<name>(args)\` with the same arguments, including bash (it resolves to { output, truncated, exitCode }), read and grep${directOnlyClause(input)}. The codemode section names the tools only scripts can call. Use one when commands depend on each other, when output needs filtering or reshaping (JSON with plain JS instead of jq), to loop over items like gh or jira per pull request or ticket, and to wait or poll (bash with sleep, since scripts have no timers).`,
    'One independent command is a direct call; loops, three or more dependent steps, JSON munging and polling are one codemode script, like:',
    "const prs = JSON.parse((await tools.bash({ command: 'gh pr list --json number,title' })).output);",
    'const checks = await Promise.all(prs.map((pr) => tools.bash({ command: `gh pr checks ${pr.number} --json bucket` })));',
    'return prs.filter((pr, at) => {',
    '  const out = checks[at].output.trimStart();',
    "  return out.startsWith('[') && JSON.parse(out).some((check) => check.bucket === 'fail');",
    '});',
  ].join('\n');

const offersCodemode = (input: PromptInput) =>
  input.agent.tools.some((tool) => tool.name === TOOL_NAMES.codemode);

const BASH_NUDGE =
  'One command per call. For several dependent commands, loops, polling or JSON filtering, use codemode, which can call bash.';

const nudgeBash = (message: Message): Message =>
  message.role === 'system' && message.toolsAdded?.some((tool) => tool.name === TOOL_NAMES.bash)
    ? {
        ...message,
        toolsAdded: message.toolsAdded.map((tool) =>
          tool.name === TOOL_NAMES.bash
            ? { ...tool, description: `${tool.description}\n\n${BASH_NUDGE}` }
            : tool,
        ),
      }
    : message;

// oxlint-disable-next-line visor/comments
// A tool's description is the same in every conversation, so bash learns about codemode per request.
export const codemodeGuidanceExtension = defineExtension({
  name: 'durable.codemode-guidance',
  sections: [
    section('codemode_use', (input) => (offersCodemode(input) ? guidanceFor(input) : undefined)),
  ],
  hooks: [
    hook(GenerationTask, {
      beforeRequest: ({ messages }) =>
        getCurrentTools(messages).some((tool) => tool.name === TOOL_NAMES.codemode)
          ? { messages: messages.map(nudgeBash) }
          : undefined,
    }),
  ],
});

// oxlint-disable-next-line visor/comments -- Pi Durable's own section ignores what the conversation is offered
// Pi Durable adds its section whether or not the conversation is offered codemode.
export const codemodeListing = (extension: Extension): Extension => ({
  ...extension,
  sections: extension.sections?.map((item) => ({
    ...item,
    render: (input, context) => (offersCodemode(input) ? item.render(input, context) : undefined),
  })),
});
