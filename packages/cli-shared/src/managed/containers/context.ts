import { execa } from 'execa';

import { PROXY_NAME } from '../provider';

const LOOK_MS = 5_000;
const REUSE_MS = 30_000;

type Docker = (args: string[]) => Promise<{ stdout: string; exitCode: number }>;

const look: Docker = async (args) => {
  const { stdout, exitCode } = await execa('docker', args, { reject: false, timeout: LOOK_MS });

  return { stdout: typeof stdout === 'string' ? stdout : '', exitCode: exitCode ?? 1 };
};

// Workspace stacks join the proxy's networks, so containers must use its Docker context.
export const findContext = async (docker: Docker = look, env = process.env) => {
  if (env.DOCKER_CONTEXT || env.DOCKER_HOST) return undefined;

  const listed = await docker(['context', 'ls', '--format', '{{.Name}}\t{{.Current}}']);

  const contexts = listed.stdout
    .split('\n')
    .map((line) => line.trim().split('\t'))
    .flatMap(([name, current]) => (name ? [{ name, current: current === 'true' }] : []));

  if (listed.exitCode !== 0 || contexts.length < 2) return undefined;

  const engines = await Promise.all(
    contexts.map(async (context) => {
      const { stdout, exitCode } = await docker([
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

export const createContextEnv = (find = findContext) => {
  let chosen: { at: number; context: Promise<string | undefined> } | undefined;

  return async (): Promise<Record<string, string>> => {
    if (!chosen || Date.now() - chosen.at > REUSE_MS) {
      const next: { at: number; context: Promise<string | undefined> } = {
        at: Date.now(),
        context: find().catch(() => {
          if (chosen === next) chosen = undefined;

          return undefined;
        }),
      };

      chosen = next;
    }

    const context = await chosen.context;

    return context ? { DOCKER_CONTEXT: context } : {};
  };
};

export const contextEnv = createContextEnv();
