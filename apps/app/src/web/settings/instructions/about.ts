type About = { description: string; placeholder: string };

const GLOBAL: About = {
  description: 'More specific instructions win.',
  placeholder: 'How you want agents to work, in every project and chat.',
};

const PROJECT: About = {
  description: "Saving changes your checkout. New worktrees get it once it's committed.",
  placeholder: 'How agents should work in this repository.',
};

export const aboutInstructions = (inProject: boolean) => (inProject ? PROJECT : GLOBAL);
