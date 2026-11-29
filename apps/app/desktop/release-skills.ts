import { existsSync } from 'node:fs';
import { cp, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

export const REPOSITORY_SKILLS = join(import.meta.dir, 'skills');

export const skillSources = (names: string[], repository: string) =>
  names.map((name) => {
    const source = join(repository, name);

    if (!/^[\w-]+$/.test(name) || !existsSync(join(source, 'SKILL.md'))) {
      throw new Error(`desktop/release.json lists ${name}, which isn't a skill in ${repository}.`);
    }

    return { name, source };
  });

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
