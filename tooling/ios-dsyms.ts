// Uploads Release dSYMs to Sentry (`bun run ios:dsyms <folder>`), using the sentry CLI's own login.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { sentryCli } from '../apps/app/desktop/sentry-upload';

type Say = (line: string) => void;

export const uploadDsyms = async (
  folder: string,
  env: NodeJS.ProcessEnv = process.env,
  say: Say = console.log,
) => {
  const refuse = (why: string) => {
    say(`Not uploading dSYMs to Sentry: ${why}`);

    return false;
  };

  if (!existsSync(folder)) return refuse(`${folder} isn't there.`);

  try {
    const run = await sentryCli('visor-ios', env, refuse);

    if (!run) return false;

    const { ok, output } = await run(['debug-files', 'upload', '--type', 'dsym', folder]);

    if (!ok) return refuse(output.trim().split('\n').at(-1) ?? 'it failed.');

    say(`Uploaded dSYMs to Sentry from ${folder}.`);

    return true;
  } catch (error) {
    return refuse(`${error instanceof Error ? error.message : 'it failed'}.`);
  }
};

if (import.meta.main) {
  const folder = process.argv[2];

  if (!folder) {
    console.log("Usage: bun run ios:dsyms <the archive's dSYMs folder, or the build products>");
  } else await uploadDsyms(resolve(folder));
}
