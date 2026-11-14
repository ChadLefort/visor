import { defineExtension, section } from '@earendil-works/pi-durable';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';

// The Pi coding agent's own rule for code mode, which Pi Durable's copy of code mode leaves out.
const GUIDANCE =
  'Use codemode to batch independent tool calls (Promise.allSettled), chain them, or filter large output, instead of many separate calls.';

/** Nudges the agent toward one code mode script over many separate calls while code mode is on. */
export const codemodeGuidanceExtension = defineExtension({
  name: 'durable.codemode-guidance',
  sections: [
    section('codemode_use', (input) =>
      input.agent.tools.some((tool) => tool.name === TOOL_NAMES.codemode) ? GUIDANCE : undefined,
    ),
  ],
});
