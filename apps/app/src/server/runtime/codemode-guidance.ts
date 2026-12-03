import type { Message } from '@earendil-works/pi-ai';
import { getCurrentTools } from '@earendil-works/pi-ai/utils/transcript';
import { renderToolSample } from '@earendil-works/pi-codemode/declarations';
import { defineExtension, GenerationTask, hook, section } from '@earendil-works/pi-durable';
import type { Extension, PromptInput } from '@earendil-works/pi-durable';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

const GUIDANCE = [
  'Scripts can call every tool, including bash (it resolves to { output, truncated, exitCode }), read and grep. Use one when commands depend on each other, when output needs filtering or reshaping (JSON with plain JS instead of jq), to loop over items like gh or jira per pull request or ticket, and to wait or poll (bash with sleep, since scripts have no timers).',
  'One independent command is a direct call; loops, three or more dependent steps, JSON munging and polling are one script, like:',
  "const prs = JSON.parse((await tools.bash({ command: 'gh pr list --json number,title' })).output);",
  'const checks = await Promise.all(prs.map((pr) => tools.bash({ command: `gh pr checks ${pr.number} --json state` })));',
  "return prs.filter((pr, at) => JSON.parse(checks[at].output).some((check) => check.state === 'FAILURE'));",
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
  sections: [section('codemode_use', (input) => (offersCodemode(input) ? GUIDANCE : undefined))],
  hooks: [
    hook(GenerationTask, {
      beforeRequest: ({ messages }) =>
        getCurrentTools(messages).some((tool) => tool.name === TOOL_NAMES.codemode)
          ? { messages: messages.map(nudgeBash) }
          : undefined,
    }),
  ],
});

const BASH_HEADING = `### \`${TOOL_NAMES.bash}\``;

// oxlint-disable-next-line visor/comments
// Pi Durable fills its listing cheapest tool first, which leaves bash out of most conversations.
const withBash = (listing: string | undefined, input: PromptInput) => {
  const bash = input.agent.callable.find((tool) => tool.name === TOOL_NAMES.bash);

  if (!listing || !bash || listing.includes(BASH_HEADING)) return listing;

  const sample = renderToolSample({
    name: bash.name,
    description: bash.description,
    inputSchema: { ...bash.parameters },
    outputSchema: { ...(bash.structuredOutputSchema ?? { type: 'string' }) },
  });

  return `${listing}\n\n${BASH_HEADING}\n${sample.trim()}`;
};

// oxlint-disable-next-line visor/comments
// Pi Durable renders code mode's section of script-callable tools whether or not codemode is offered.
export const codemodeListing = (extension: Extension): Extension => ({
  ...extension,
  sections: extension.sections?.map((item) => ({
    ...item,
    render: async (input, context) =>
      offersCodemode(input) ? withBash(await item.render(input, context), input) : undefined,
  })),
});
