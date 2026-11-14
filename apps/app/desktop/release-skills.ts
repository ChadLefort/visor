import { existsSync } from 'node:fs';
import { cp, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

/** The generic skills Visor ships, kept in the repository. */
export const REPOSITORY_SKILLS = join(import.meta.dir, 'skills');

/**
 * Where each skill a release lists comes from, in the repository's own folder. Fails before the
 * long build when one isn't there.
 */
export const skillSources = (names: string[], repository: string) =>
  names.map((name) => {
    const source = join(repository, name);

    if (!/^[\w-]+$/.test(name) || !existsSync(join(source, 'SKILL.md')))
      throw new Error(`desktop/release.json lists ${name}, which isn't a skill in ${repository}.`);

    return { name, source };
  });

/**
 * Copies each skill whole into the app, for setup to install into the user's folder; links are
 * followed, and Git and macOS clutter left behind.
 */
export const bundleSkills = async (
  sources: { name: string; source: string }[],
  destination: string,
) => {
  await mkdir(destination, { recursive: true });

  await Promise.all(
    sources.map(({ name, source }) =>
      cp(source, join(destination, name), {
        recursive: true,
        dereference: true,
        filter: (path) => !/(?:^|\/)(?:\.git|node_modules|\.DS_Store)(?:\/|$)/.test(path),
      }),
    ),
  );
};
