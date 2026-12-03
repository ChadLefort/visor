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

const AGENT_DESKTOP =
  'Operate desktop applications on macOS, Windows and Linux through native accessibility trees, using the agent-desktop CLI. Use when an AI agent must see or act on a desktop GUI: click buttons, fill forms, read UI state, navigate menus, toggle checkboxes, scroll, drag, type text, press shortcuts, take screenshots, manage windows, use the clipboard, launch or close apps, read notifications.';

/**
 * Every kind of row the three lists show: tools sent with every chat and loaded on demand, for every
 * chat or a scope of them, one Visor keeps on; skills Visor carries and the owner's own, one kept
 * from agents; and MCP servers connected, broken and connecting, which the demo has none of.
 */
export const capabilitiesFixture: Capabilities = {
  tools: [
    tool('bash', 180, { description: 'Run a command. It streams output.' }),
    tool('read', 160),
    tool('stage_report', 200, { required: true }),
    tool('memory', 120),
    tool('screen_open', 140, { deferred: true }),
    tool('cron_list', 60, { deferred: true }),
  ],
  skills: [
    skill('agent-desktop', 142, { description: AGENT_DESKTOP, bundled: true }),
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
