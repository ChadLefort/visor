import type { SetupTool } from './setup';

export const LINK_CLI = 'Use in Terminal and add its skill';

export const SETUP_TOOL_COPY: Readonly<
  Record<SetupTool, { name: string; purpose: string; optional?: string }>
> = {
  git: { name: 'Git', purpose: 'Branches and worktrees.' },
  gh: {
    name: 'GitHub CLI',
    purpose: 'Pull requests, checks and reviews.',
    optional: 'Optional. Without it Visor leaves out its GitHub page.',
  },
  visor: { name: 'visor', purpose: 'Worktrees, dependencies and dev servers.' },
};
