import { defineExtension, section } from '@earendil-works/pi-durable';
import type { Extension, PromptInput } from '@earendil-works/pi-durable';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

// The Pi coding agent's rule for code mode, which Pi Durable's copy leaves out, with the cases
// models pass over most.
const GUIDANCE = [
  'Scripts can call every tool, including bash (it resolves to { output, truncated, exitCode }), read and grep. Use one when commands depend on each other, when output needs filtering or reshaping (JSON with plain JS instead of jq), to loop over items like gh or jira per pull request or ticket, and to wait or poll (bash with sleep, since scripts have no timers). For example:',
  '- Reading several files, or searching and then reading what the search found: one script, not a call per file.',
  "- Several lookups you'd otherwise make one after another, like a few tickets, pull requests or pages.",
  '- Output you only need part of: filter it in the script and return just that.',
  'A single shell command, edit or report stays a direct call.',
].join('\n');

const offersCodemode = (input: PromptInput) =>
  input.agent.tools.some((tool) => tool.name === TOOL_NAMES.codemode);

export const codemodeGuidanceExtension = defineExtension({
  name: 'durable.codemode-guidance',
  sections: [section('codemode_use', (input) => (offersCodemode(input) ? GUIDANCE : undefined))],
});

// oxlint-disable-next-line visor/comments
// Pi Durable renders code mode's section of script-callable tools whether or not codemode is offered.
export const withCodemodeOnly = (extension: Extension): Extension => ({
  ...extension,
  sections: extension.sections?.map((item) => ({
    ...item,
    render: (input, context) => (offersCodemode(input) ? item.render(input, context) : undefined),
  })),
});
