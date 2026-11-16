import type { SetupTool, ToolCheck } from '@visor/shared/setup';

// Visor works without these; each only turns on its own part of the app.
export const OPTIONAL_TOOLS: Partial<Record<SetupTool, string>> = {
  gh: 'Optional. Without it Visor leaves out its GitHub page: pull requests, checks and reviews.',
  jira: 'Optional. Only Jira tickets need it; chats, projects and local tasks work without it.',
};

const toolReady = (check: ToolCheck) => check.installed && check.signedIn !== false;

/** The tools Visor needs and how many of them are ready, leaving the optional ones out. */
export const neededTools = (checks: readonly ToolCheck[]) => {
  const needed = checks.filter((check) => !OPTIONAL_TOOLS[check.tool]);

  return { total: needed.length, ready: needed.filter(toolReady).length };
};

/** Whether gh is installed and signed in, which GitHub's step and the Ready summary go by. */
export const ghReady = (checks: readonly ToolCheck[]) =>
  checks.some((check) => check.tool === 'gh' && toolReady(check));
