import type { InstructionsFile } from '@visor/shared/agents/instructions';

type About = { description: string; placeholder: string };

const GLOBAL: Record<InstructionsFile['name'], About> = {
  'AGENTS.md': {
    description: 'More specific instructions win.',
    placeholder: 'How you want agents to work, in every project and chat.',
  },
};

export const aboutInstructions = (name: InstructionsFile['name'], inProject: boolean) =>
  inProject ? PROJECT : GLOBAL[name];

const PROJECT: About = {
  description: "Saving changes your checkout. New worktrees get it once it's committed.",
  placeholder: 'How agents should work in this repository.',
};
