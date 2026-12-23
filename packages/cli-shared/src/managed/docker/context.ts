import { execa } from 'execa';

import { PROXY_NAME } from '../provider';

const LOOK_MS = 5000;
const REUSE_MS = 30_000;

const look = async (args: string[]) => {
  const { stdout, exitCode } = await execa('docker', args, { reject: false, timeout: LOOK_MS });

  return { stdout: typeof stdout === 'string' ? stdout : '', exitCode: exitCode ?? 1 };
};

// oxlint-disable-next-line visor/comments -- each Docker context is its own engine, with its own containers
// The proxy may run in another engine than the current one, and its commands must reach that one.
const findContext = async () => {
  if (process.env.DOCKER_CONTEXT || process.env.DOCKER_HOST) return undefined;

  const listed = await look(['context', 'ls', '--format', '{{.Name}}\t{{.Current}}']);

  const contexts = listed.stdout
    .split('\n')
    .map((line) => line.trim().split('\t'))
    .flatMap(([name, current]) => (name ? [{ name, current: current === 'true' }] : []));

  if (listed.exitCode !== 0 || contexts.length < 2) return undefined;

  const engines = await Promise.all(
    contexts.map(async (context) => {
      const { stdout, exitCode } = await look([
        '--context',
        context.name,
        'ps',
        '--all',
        '--filter',
        `name=^/${PROXY_NAME}$`,
        '--format',
        '{{.State}}',
      ]);

      return { ...context, answers: exitCode === 0, proxy: exitCode === 0 ? stdout.trim() : '' };
    }),
  );

  return (
    engines.find(({ proxy }) => proxy === 'running') ??
    engines.find(({ proxy }) => proxy) ??
    engines.find(({ current, answers }) => current && answers) ??
    engines.find(({ answers }) => answers)
  )?.name;
};

type Chosen = { at: number; context: Promise<string | undefined> };

let chosen: Chosen | undefined;

export const contextEnv = async (): Promise<Record<string, string>> => {
  if (!chosen || Date.now() - chosen.at > REUSE_MS) {
    const next: Chosen = {
      at: Date.now(),
      context: findContext().catch(() => {
        if (chosen === next) chosen = undefined;

        return undefined;
      }),
    };

    chosen = next;
  }

  const context = await chosen.context;

  return context ? { DOCKER_CONTEXT: context } : {};
};
