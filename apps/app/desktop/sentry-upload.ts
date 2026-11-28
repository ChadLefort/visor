import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

const ORGANIZATION = 'chad-lefort';

type Say = (line: string) => void;

type UploadOptions = {
  env: NodeJS.ProcessEnv;
  say?: Say;
};

/**
 * The sentry CLI pointed at one of the organization's projects, once it's installed and signed in
 * with its own login; otherwise `refuse` hears why not.
 */
export const sentryCli = async (
  project: string,
  env: NodeJS.ProcessEnv,
  refuse: (why: string) => void,
) => {
  const cli = Bun.which('sentry', { PATH: env.PATH ?? '' });

  if (!cli) return refuse("the sentry CLI isn't installed.");

  const run = async (args: string[]) => {
    const child = Bun.spawn([cli, ...args], {
      env: { ...env, SENTRY_ORG: ORGANIZATION, SENTRY_PROJECT: project },
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
      timeout: 600_000,
    });

    const [exitCode, output] = await Promise.all([child.exited, new Response(child.stderr).text()]);

    return { ok: exitCode === 0, output };
  };

  if (!(await run(['auth', 'status'])).ok)
    return refuse("the sentry CLI isn't signed in (sentry auth login).");

  return run;
};

export const removeSourceMaps = async (directory: string) => {
  for (const entry of await readdir(directory, { recursive: true }))
    if (entry.endsWith('.map')) await rm(join(directory, entry), { force: true });
};

export const uploadSourceMaps = async (
  directory: string,
  release: string,
  options: UploadOptions,
) => {
  const say = options.say ?? console.log;

  const refuse = (why: string) => {
    say(`Not uploading source maps to Sentry: ${why}`);

    return false;
  };

  try {
    const run = await sentryCli('visor-web', options.env, refuse);

    if (!run) return false;

    for (const args of [
      ['sourcemap', 'inject', directory],
      ['sourcemap', 'upload', '--release', release, directory],
    ]) {
      const { ok, output } = await run(args);

      if (!ok)
        return refuse(
          `sentry ${args.slice(0, 2).join(' ')} failed. ${output.trim().split('\n').at(-1) ?? ''}`,
        );
    }

    say(`Uploaded source maps to Sentry for ${release}.`);

    return true;
  } catch (error) {
    return refuse(`${error instanceof Error ? error.message : 'it failed'}.`);
  }
};
