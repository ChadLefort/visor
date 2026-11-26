// Uploads Release dSYMs to Sentry (`bun run ios:dsyms <folder>`), using the sentry CLI's own login.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const ORGANIZATION = 'chad-lefort';
const PROJECT = 'visor-ios';

type Say = (line: string) => void;

const sentry = (cli: string, args: string[], env: NodeJS.ProcessEnv) =>
  Bun.spawn([cli, ...args], {
    env: { ...env, SENTRY_ORG: ORGANIZATION, SENTRY_PROJECT: PROJECT },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: 600_000,
  });

export const uploadDsyms = async (
  folder: string,
  env: NodeJS.ProcessEnv = process.env,
  say: Say = console.log,
) => {
  const refuse = (why: string) => {
    say(`Not uploading dSYMs to Sentry: ${why}`);

    return false;
  };

  const cli = Bun.which('sentry', { PATH: env.PATH ?? '' });

  if (!cli) return refuse("the sentry CLI isn't installed.");

  if (!existsSync(folder)) return refuse(`${folder} isn't there.`);

  try {
    if ((await sentry(cli, ['auth', 'status'], env).exited) !== 0)
      return refuse("the sentry CLI isn't signed in (sentry auth login).");

    const upload = sentry(cli, ['debug-files', 'upload', '--type', 'dsym', folder], env);

    const [exitCode, output] = await Promise.all([
      upload.exited,
      new Response(upload.stderr).text(),
    ]);

    if (exitCode !== 0) return refuse(output.trim().split('\n').at(-1) ?? 'it failed.');

    say(`Uploaded dSYMs to Sentry from ${folder}.`);

    return true;
  } catch (error) {
    return refuse(`${error instanceof Error ? error.message : 'it failed'}.`);
  }
};

if (import.meta.main) {
  const folder = process.argv[2];

  if (!folder)
    console.log("Usage: bun run ios:dsyms <the archive's dSYMs folder, or the build products>");
  else await uploadDsyms(resolve(folder));
}
