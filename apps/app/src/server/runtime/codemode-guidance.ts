import { defineExtension, section } from '@earendil-works/pi-durable';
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
