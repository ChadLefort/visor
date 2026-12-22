import type { ToolCheck } from '@visor/shared/setup/setup';
import { SETUP_TOOL_COPY } from '@visor/shared/setup/tool-copy';

const toolReady = (check: ToolCheck) => check.installed && check.signedIn !== false;

export const neededTools = (checks: readonly ToolCheck[]) => {
  const needed = checks.filter((check) => !SETUP_TOOL_COPY[check.tool].optional);

  return { total: needed.length, ready: needed.filter(toolReady).length };
};
