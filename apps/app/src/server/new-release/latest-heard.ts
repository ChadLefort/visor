import { existsSync, readFileSync } from 'node:fs';

import { getLogger } from '@logtape/logtape';
import { isNewerVersion, RELEASE_VERSION } from '@visor/shared/build/build-version';
import { readLatestRelease } from '@visor/shared/build/latest-release';
import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import { tryParseJson } from '@visor/shared/try-parse';
import * as z from 'zod/mini';

const logger = getLogger(['visor', 'new-release', 'latest']);

export const newestOf = (one: string | undefined, other: string | undefined) =>
  one && other && isNewerVersion(other, one) ? other : (one ?? other);

const REUSED_MS = 5 * 60_000;
const RECENT_MS = 6 * 60 * 60_000;

const HeardSchema = z.object({
  version: z.string().check(z.regex(RELEASE_VERSION)),
  at: z.number(),
});

// oxlint-disable-next-line visor/comments -- GitHub answers 60 requests an hour from one address that isn't signed in
/**
 * What GitHub last called the latest release. The answer is reused for a few minutes, so a linked
 * machine that keeps asking for updates can't use up what GitHub allows, and it's kept in a file,
 * because whoever updates starts again before it can say how that went.
 */
export const createLatestHeard = (file: string, download: typeof fetch = fetch) => {
  let heard = existsSync(file)
    ? z.safeParse(HeardSchema, tryParseJson(readFileSync(file, 'utf8'))).data
    : undefined;

  let asking: Promise<string | undefined> | undefined;

  const within = (ms: number) => {
    const age = heard ? Date.now() - heard.at : -1;

    return age >= 0 && age < ms ? heard?.version : undefined;
  };

  const askGithub = async () => {
    const version = await readLatestRelease(download);

    if (!version) return undefined;

    heard = { version, at: Date.now() };

    await writeFileAtomic(file, JSON.stringify(heard)).catch((error: unknown) => {
      logger.warning('The latest version could not be saved: {error}', { error });
    });

    return version;
  };

  return {
    recent: () => within(RECENT_MS),
    ask: async () =>
      within(REUSED_MS) ??
      (asking ??= askGithub().finally(() => {
        asking = undefined;
      })),
  };
};
