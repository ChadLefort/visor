import type { Capabilities } from '@visor/shared/tools/capabilities';

type Tool = Capabilities['tools'][number];

type Skill = Capabilities['skills'][number];

const tool = (name: string, tokens: number, more: Partial<Tool> = {}): Tool => ({
  name,
  description: `The ${name} tool. It does one thing.`,
  required: false,
  deferred: false,
  tokens,
  ...more,
});

const skill = (name: string, tokens: number, more: Partial<Skill> = {}): Skill => ({
  name,
  description: `Use ${name} for its task.`,
  path: `/fixture/skills/${name}/SKILL.md`,
  manualOnly: false,
  bundled: false,
  tokens,
  ...more,
});

const MERGE_CONFLICT =
  "Rebase the current branch onto its target, or finish a rebase already in progress, resolving every conflict until the rebase completes. Use when asked to rebase a branch, finish a paused rebase, or when the pr-babysit skill's rebase stops on conflicts.";

export const capabilitiesFixture: Capabilities = {
  tools: [
    tool('bash', 180, { description: 'Run a command. It streams output.' }),
    tool('read', 160),
    tool('stage', 200, { required: true }),
    tool('memory', 120),
    tool('screen', 140, { deferred: true }),
    tool('cron', 60, { deferred: true }),
  ],
  skills: [
    skill('merge-conflict', 142, { description: MERGE_CONFLICT, bundled: true }),
    skill('pr-babysit', 30, { bundled: true }),
    skill('unslop', 25),
    skill('bug-hunter', 0, { manualOnly: true }),
  ],
  mcpServers: [
    {
      name: 'grafana',
      description: 'Dashboards and logs',
      transport: 'stdio',
      status: 'connected',
      tools: 42,
    },
    {
      name: 'linear',
      description: '',
      transport: 'http',
      status: 'error',
      tools: 0,
      error: '401 Unauthorized',
    },
    { name: 'context7', description: 'Library docs', transport: 'http', status: 'off', tools: 0 },
  ],
  webKeys: { brave: true, firecrawl: false },
};
