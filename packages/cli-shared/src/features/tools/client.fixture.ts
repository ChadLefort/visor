import type { PackageStatus } from '../packages/packages';
import type { Port } from '../ports/ports';
import type { ToolsClient } from './client';

const offline = async () => ({ ok: false as const, error: 'This fixture changes nothing.' });

export const noTools: ToolsClient = {
  ports: async () => [],
  freePort: offline,
  fresh: offline,
  packages: async () => [],
  packageDetail: async () => ({
    metadata: { npmUrl: 'https://npm.test' },
    releases: [],
    versions: [],
  }),
  upgrade: async () => ({ ok: false, output: 'This fixture changes nothing.' }),
};

export const portFixture = (port: number, changes: Partial<Port> = {}): Port => ({
  port,
  pid: port * 10,
  process: 'node',
  detail: '',
  command: `serve-${port}`,
  startedAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
  folder: '/work/login-path/apps/web',
  checkout: 'login-path',
  ...changes,
});

type ToolsAnswers = { ports?: Port[]; packages?: PackageStatus[]; client?: Partial<ToolsClient> };

export const toolsFixture = ({ ports = [], packages = [], client }: ToolsAnswers) => {
  const freed: number[] = [];
  const upgraded: string[] = [];

  const tools: ToolsClient = {
    ...noTools,
    ports: async () => ports.filter(({ port }) => !freed.includes(port)),
    freePort: async (_matchers, { port }) => {
      freed.push(port);

      return { ok: true, data: undefined };
    },
    packages: async () => packages,
    packageDetail: async () => ({
      metadata: { npmUrl: 'https://npm.test/left-pad', githubRepo: 'aperture/left-pad' },
      releases: [
        {
          tagName: 'v2.0.0',
          name: 'Two',
          body: 'Pads faster.',
          publishedAt: '2026-11-05T12:00:00Z',
          url: 'https://github.test/two',
        },
      ],
      versions: ['2.0.0', '1.4.0'],
    }),
    upgrade: async (name, version) => {
      upgraded.push(`${name}@${version}`);

      return { ok: true, output: '' };
    },
    ...client,
  };

  return { tools, freed, upgraded };
};
