import { execa } from 'execa';

import { PROXY_NAME } from '../provider';

/** One look at an engine; one that doesn't answer is left behind rather than waited on. */
const LOOK_MS = 5_000;

/** How long a choice stands, so a command's many docker calls look once between them. */
const REUSE_MS = 30_000;

type Docker = (args: string[]) => Promise<{ stdout: string; exitCode: number }>;

const look: Docker = async (args) => {
  const { stdout, exitCode } = await execa('docker', args, { reject: false, timeout: LOOK_MS });

  return { stdout: typeof stdout === 'string' ? stdout : '', exitCode: exitCode ?? 1 };
};

/**
 * The Docker context visor's containers belong in: the one whose engine runs its proxy, then one
 * holding the proxy stopped, then the current one while its engine answers, then any whose engine
 * does. Workspace stacks join the proxy's networks, so they all go where it is. An owner who names
 * a context or host in the environment has chosen already, and so has one with a single context.
 */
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

let chosen: { at: number; context: Promise<string | undefined> } | undefined;

/** The environment that points a docker command at visor's context, as `findContext` picks it. */
export const contextEnv = async (): Promise<Record<string, string>> => {
  if (!chosen || Date.now() - chosen.at > REUSE_MS)
    chosen = { at: Date.now(), context: findContext().catch(() => undefined) };

  const context = await chosen.context;

  return context ? { DOCKER_CONTEXT: context } : {};
};
