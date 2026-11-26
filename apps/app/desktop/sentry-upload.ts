import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

const ORGANIZATION = 'chad-lefort';

type Say = (line: string) => void;

type UploadOptions = {
  env: NodeJS.ProcessEnv;
  say?: Say;
};

const run = async (cli: string, args: string[], project: string, { env }: UploadOptions) => {
  const child = Bun.spawn([cli, ...args], {
    env: { ...env, SENTRY_ORG: ORGANIZATION, SENTRY_PROJECT: project },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: 300_000,
  });

  const [exitCode, output] = await Promise.all([child.exited, new Response(child.stderr).text()]);

  return { ok: exitCode === 0, output };
};

const signedInCli = async (options: UploadOptions, what: string) => {
  const say = options.say ?? console.log;
  const cli = Bun.which('sentry', { PATH: options.env.PATH ?? '' });

  if (!cli) {
    say(`Not uploading ${what} to Sentry: the sentry CLI isn't installed.`);

    return undefined;
  }

  if (!(await run(cli, ['auth', 'status'], '', options)).ok) {
    say(`Not uploading ${what} to Sentry: the sentry CLI isn't signed in (sentry auth login).`);

    return undefined;
  }

  return cli;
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
  const cli = await signedInCli(options, 'source maps');

  if (!cli) return false;

  try {
    const project = 'visor-web';

    for (const args of [
      ['sourcemap', 'inject', directory],
      ['sourcemap', 'upload', '--release', release, directory],
    ]) {
      const { ok, output } = await run(cli, args, project, options);

      if (!ok) {
        say(
          `Not uploading source maps to Sentry: sentry ${args.slice(0, 2).join(' ')} failed. ${output.trim().split('\n').at(-1) ?? ''}`,
        );

        return false;
      }
    }

    say(`Uploaded source maps to Sentry for ${release}.`);

    return true;
  } catch (error) {
    say(
      `Not uploading source maps to Sentry: ${error instanceof Error ? error.message : 'it failed'}.`,
    );

    return false;
  }
};
