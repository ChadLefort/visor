import type { InstructionsFile } from '@visor/shared/agents/instructions';

type About = { description: string; placeholder: string };

const GLOBAL: Record<InstructionsFile['name'], About> = {
  'AGENTS.md': {
    description: 'Goes first in every conversation. More specific instructions win.',
    placeholder: 'How you want agents to work, in every project and chat.',
  },
};

export const aboutInstructions = (name: InstructionsFile['name'], inProject: boolean) =>
  inProject ? PROJECT : GLOBAL[name];

const PROJECT: About = {
  description:
    "The repository's own instructions, read after yours in this project's conversations. Saving changes your checkout, and new worktrees get it once it's committed.",
  placeholder: 'How agents should work in this repository.',
};
