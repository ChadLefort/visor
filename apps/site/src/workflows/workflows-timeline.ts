import { readingTime, typingTime } from '../motion/typed';

interface Run {
  title: string;
  machine: string;
}

export interface Stage {
  name: string;
  told: string;
  rules?: readonly string[];
  commands?: readonly string[];
  waits?: { ask: string; label: string };
  runs?: readonly Run[];
}

export interface Workflow {
  id: string;
  name: string;
  caption: string;
  stages: readonly Stage[];
}

const CHECKS = ['bun run check', 'bun test'] as const;

const RESEARCH: Stage = {
  name: 'Research',
  told: 'Read the task and the code, then ask about anything unclear.',
  rules: ['Read-only'],
};

const VALIDATE: Stage = {
  name: 'Validate',
  told: 'Run the checks and fix what fails.',
  rules: ['2 checks'],
  commands: CHECKS,
};

const REVIEW: Stage = { name: 'Review', told: 'Read the diff the way a reviewer would.' };

const PUBLISH: Stage = {
  name: 'Publish',
  told: 'Push the branch and open the pull request.',
  rules: ['Needs PR'],
};

const BABYSIT: Stage = { name: 'Babysit', told: 'Fix failing checks until they pass.' };

export const WORKFLOWS: readonly Workflow[] = [
  {
    id: 'quick',
    name: 'Quick fix',
    caption: 'Three stages for a small fix',
    stages: [
      { name: 'Fix', told: 'Make the smallest change that fixes it.' },
      { ...VALIDATE, name: 'Check' },
      PUBLISH,
    ],
  },
  {
    id: 'default',
    name: 'Default',
    caption: 'Eight stages, each on your approval or on Auto',
    stages: [
      RESEARCH,
      { name: 'Branch', told: 'Make a worktree and a branch for the task.' },
      { name: 'Reproduce', told: 'Show the bug before fixing it.', rules: ['Can skip'] },
      { name: 'Implement', told: 'Write the change.' },
      VALIDATE,
      REVIEW,
      PUBLISH,
      BABYSIT,
    ],
  },
  {
    id: 'security',
    name: 'Security',
    caption: 'Your own stages, with a council where it counts',
    stages: [
      { ...RESEARCH, told: 'Find what the change exposes and to whom.' },
      { name: 'Implement', told: 'Follow the team-style skill for the code you touch.' },
      {
        name: 'Audit',
        told: 'Three models look for a way in, then check what they found.',
        rules: ['Council'],
      },
      VALIDATE,
      {
        ...PUBLISH,
        rules: ['Approval', 'Needs PR'],
        waits: { ask: 'Ready to publish?', label: 'Needs approval' },
      },
    ],
  },
  {
    id: 'split',
    name: 'Split it',
    caption: 'Big work splits up, then comes back as one',
    stages: [
      RESEARCH,
      {
        name: 'Split',
        told: 'Plan the parts and who takes each one.',
        waits: { ask: 'Start three runs?', label: 'Waits for Start' },
      },
      {
        name: 'Run',
        told: 'Follow the runs and bring their questions back here.',
        runs: [
          { title: 'API', machine: 'mac-mini' },
          { title: 'Front-end', machine: 'devbox' },
          { title: 'Docs', machine: 'here' },
        ],
      },
      { name: 'Combine', told: 'Stack the branches and settle any conflicts.' },
      VALIDATE,
      REVIEW,
      PUBLISH,
      BABYSIT,
    ],
  },
];

const START = 0.3;
const HOLD = 2.2;
const WAIT = 0.55;
const RUNS = 3.6;

const timeOf = ({ told, commands = [], runs }: Stage) =>
  Math.max(readingTime([told, ...commands].join(' ')), runs ? RUNS : 0);

const columnsOf = (stage: Stage) => (stage.runs ? 2 : 1);

export const columns = ({ stages }: Workflow) =>
  stages.reduce((total, stage) => total + columnsOf(stage), 0);

export const centres = (workflow: Workflow) => {
  const total = columns(workflow);
  let before = 0;

  return workflow.stages.map((stage) => {
    const centre = before + columnsOf(stage) / 2;

    before += columnsOf(stage);

    return (centre / total) * 100;
  });
};

export const finishedAt = ({ stages }: Workflow) =>
  stages.reduce((total, stage) => total + timeOf(stage), START);

const lengthOf = (workflow: Workflow) =>
  Math.max(finishedAt(workflow), typingTime(workflow.caption)) + HOLD;

export const WORKFLOWS_LOOP = WORKFLOWS.reduce((total, workflow) => total + lengthOf(workflow), 0);

export const startOf = (id: string) => {
  const before = WORKFLOWS.slice(
    0,
    WORKFLOWS.findIndex((workflow) => workflow.id === id),
  );

  return before.reduce((total, workflow) => total + lengthOf(workflow), 0);
};

export const playingAt = (t: number) => {
  let start = 0;

  for (const workflow of WORKFLOWS) {
    if (t < start + lengthOf(workflow)) return { workflow, elapsed: t - start };

    start += lengthOf(workflow);
  }

  return { workflow: WORKFLOWS[0], elapsed: 0 };
};

export type StageState = 'waiting' | 'asking' | 'running' | 'done';

export const progressAt = (workflow: Workflow, elapsed: number) => {
  let start = START;
  let current = 0;
  let share = 0;
  let into = 0;

  const states = workflow.stages.map((stage, index): StageState => {
    const time = timeOf(stage);
    const since = elapsed - start;
    const done = since / time;

    start += time;

    if (done < 0) return 'waiting';

    current = index;
    share = Math.min(1, done);
    into = since;

    if (done >= 1) return 'done';

    return stage.waits && done < WAIT ? 'asking' : 'running';
  });

  return { states, current, share, into };
};
