export type Step =
  'daemon code' | 'backups' | 'server bundle' | 'profile' | 'app' | 'listening' | 'control socket';

export type Part =
  | 'login shell'
  | 'migrations'
  | 'services'
  | 'sandbox rules'
  | 'tools'
  | 'Pi Durable'
  | 'chat setup'
  | 'projects'
  | 'link'
  | 'revive'
  | 'api'
  | 'owner check'
  | 'sharing'
  | 'control files';

// oxlint-disable-next-line visor/comments -- how to read the logged gaps, which the code can't show
// The app's parts run one after another, so what they leave out of the step is the rest of its work,
// or other work the event loop ran meanwhile.
const PARTS_OF: Partial<Record<Step | 'before exec' | 'process start', Part[]>> = {
  'before exec': ['login shell'],
  profile: ['migrations'],
  app: [
    'services',
    'sandbox rules',
    'tools',
    'Pi Durable',
    'chat setup',
    'projects',
    'link',
    'revive',
    'api',
  ],
  'control socket': ['owner check', 'sharing', 'control files'],
};

export type StartupTiming = {
  steps: [Step, number][];
  parts: Partial<Record<Part, number>>;
  beforeExec?: number;
  spawned?: number;
  build?: string;
  logged: boolean;
};

const describe = (
  { parts: timed }: StartupTiming,
  name: Step | 'before exec' | 'process start',
  ms: number,
) => {
  const parts = (PARTS_OF[name] ?? []).flatMap((part) => {
    const value = timed[part];

    return value === undefined ? [] : [`${part} ${Math.round(value)} ms`];
  });

  return `${name} ${Math.round(ms)} ms${parts.length ? ` (${parts.join(', ')})` : ''}`;
};

export const startupSummary = (recorded: StartupTiming) => {
  const before = recorded.beforeExec ?? recorded.spawned ?? 0;
  let previous = 0;

  const steps = recorded.steps.map(([name, at]) => {
    const step = describe(recorded, name, at - previous);

    previous = at;

    return step;
  });

  const phases = [
    ...(recorded.beforeExec === undefined ? [] : [describe(recorded, 'before exec', before)]),
    ...(recorded.spawned === undefined ? [] : [describe(recorded, 'process start', before)]),
    ...steps,
  ];

  return {
    total: Math.round(before + previous),
    build: recorded.build ? `, build ${recorded.build}` : '',
    phases: phases.join(', '),
  };
};
