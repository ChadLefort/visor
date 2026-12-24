import { lstat } from 'node:fs/promises';
import { join } from 'node:path';

import { WEB_MAC_APP } from '@visor/shared/build/desktop-runtime';
import { isMissing } from '@visor/shared/fs-errors';

import { capture } from '../src/lib/processes/capture';
import { SYSTEM_PATH } from './identity';
import { allowedResourceLink, allowedResourcePath } from './resources';

const refuseExisting = async (app: string) => {
  try {
    await lstat(app);
    throw new Error('Standalone app destination already exists.');
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
};

// A link lists as `l… Visor/bin/libcef.so -> cef/libcef.so`; only CEF's loader links may stay.
const allowedLink = (entry: string) => {
  const link = / (\S+) -> (\S+)$/.exec(entry);

  return (
    entry.startsWith('l') && link !== null && allowedResourceLink(link[1] ?? '', link[2] ?? '')
  );
};

export const materializeReleaseArchive = async (
  archive: string,
  destination: string,
  env: Record<string, string>,
  bundle = WEB_MAC_APP,
) => {
  const app = join(destination, bundle);

  await refuseExisting(app);

  const inspect = async (args: string[]) => {
    const { code, stdout, stderr } = await capture(['/usr/bin/tar', ...args], {
      cwd: destination,
      env: { ...env, PATH: `/opt/homebrew/bin:${SYSTEM_PATH}` },
    });

    if (code !== 0) {
      throw new Error(`Native release archive inspection failed: ${stderr.slice(0, 500)}`);
    }

    return stdout;
  };

  const paths = (await inspect(['-tf', archive])).trimEnd().split('\n');

  if (
    !paths.length ||
    paths.some(
      (path) => !path.startsWith(`${bundle}/`) || !allowedResourcePath(path.replace(/\/$/, '')),
    )
  ) {
    throw new Error('Unsafe native release archive paths.');
  }

  const types = (await inspect(['-tvf', archive])).trimEnd().split('\n');

  const special = types.filter(
    (entry) => !['-', 'd'].includes(entry[0] ?? '') && !allowedLink(entry),
  );

  if (special.length) {
    throw new Error(
      `Native release archive contains links or special files: ${special.slice(0, 10).join('; ')}`,
    );
  }

  await inspect(['-xf', archive, '-C', destination, '--no-same-owner', '--no-same-permissions']);

  return app;
};
