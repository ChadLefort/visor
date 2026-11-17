import type { InstructionsFile } from '@visor/shared/instructions';

type About = { description: string; placeholder: string };

const GLOBAL: Record<InstructionsFile['name'], About> = {
  'AGENTS.md': {
    description: 'Goes first in every conversation. More specific instructions win.',
    placeholder: 'How you want agents to work, in every project and chat.',
  },
};

/** What a file is for, which doesn't wait on reading it. */
export const aboutInstructions = (name: InstructionsFile['name'], inProject: boolean) =>
  inProject ? PROJECT : GLOBAL[name];

const PROJECT: About = {
  description:
    "The repository's own instructions, in every conversation that works in this project, after yours. Saving changes the file in your checkout, and new worktrees get it once it's committed.",
  placeholder: 'How agents should work in this repository.',
};
