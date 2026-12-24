import { getLogger } from '@logtape/logtape';
import { readBoundedJson } from '@visor/shared/bounded-body';
import { isNewerVersion, RELEASE_VERSION, releaseOf } from '@visor/shared/build/build-version';
import type { NewRelease } from '@visor/shared/build/new-release';
import { GITHUB, LATEST_RELEASE_API } from '@visor/shared/site';
import * as z from 'zod/mini';

import type { SettingsRepository } from '~/server/settings/repository';

import { homebrewUpgrade } from './homebrew';

const logger = getLogger(['visor', 'new-release']);

const DAY_MS = 86_400_000;
const ANSWER = { limit: 1_000_000, deadline: 10_000 };

const LatestSchema = z.object({
  tag_name: z.string().check(z.startsWith('v')),
  draft: z.literal(false),
  prerelease: z.literal(false),
});

export type ReleaseSource = {
  version: string;
  command?: string;
  after: Promise<unknown>;
  download: typeof fetch;
};

export const releaseSource = (
  { build, inVm }: { build: string | undefined; inVm: boolean },
  after: Promise<unknown>,
): ReleaseSource | undefined => {
  const version = releaseOf(build);

  if (!version || inVm) return undefined;

  return { version, command: homebrewUpgrade(version), after, download: fetch };
};

const readLatest = async (download: typeof fetch, closing: AbortSignal) => {
  const signal = AbortSignal.any([closing, AbortSignal.timeout(ANSWER.deadline)]);

  const response = await download(LATEST_RELEASE_API, {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'Visor' },
    signal,
  });

  if (!response.ok) return undefined;

  const answer = await readBoundedJson(response.body, { ...ANSWER, signal });
  const version = LatestSchema.safeParse(answer).data?.tag_name.slice(1);

  return version && RELEASE_VERSION.test(version) ? version : undefined;
};

const describe = (latest: string, command: string | undefined): NewRelease => ({
  title: `Version ${latest} is out`,
  url: `${GITHUB}/releases/tag/v${latest}`,
  ...(command ? { command } : {}),
});

export const createReleaseCheck = (
  settings: Pick<SettingsRepository, 'read' | 'watch'>,
  source: ReleaseSource | undefined,
) => {
  const watchers = new Set<() => void>();
  const closing = new AbortController();
  let wanted = false;
  let asked = false;
  let latest: string | undefined;
  let stopWatching = () => {};
  let timer: ReturnType<typeof setInterval> | undefined;

  const tell = () => {
    for (const watcher of watchers) watcher();
  };

  const ask = async ({ download }: ReleaseSource) => {
    if (!wanted || asked) return;

    asked = true;

    try {
      latest = (await readLatest(download, closing.signal)) ?? latest;
      tell();
    } catch (error) {
      logger.debug('GitHub did not say which Visor is the latest: {error}', { error });
    }
  };

  const followSettings = async (from: ReleaseSource) => {
    await from.after;

    const { settings: saved } = await settings.read();

    if (closing.signal.aborted) return;

    const follow = async ({ releaseCheck }: typeof saved) => {
      const next = releaseCheck !== false;

      if (next === wanted) return;

      wanted = next;
      tell();
      await ask(from);
    };

    stopWatching = settings.watch((values) => void follow(values));
    timer = setInterval(() => {
      asked = false;

      return ask(from);
    }, DAY_MS);
    timer.unref();
    await follow(saved);
  };

  return {
    start: async () => {
      if (!source) return;

      await followSettings(source).catch((error: unknown) => {
        logger.warning('Visor could not start looking for new versions: {error}', { error });
      });
    },
    current: () =>
      source && wanted && latest && isNewerVersion(latest, source.version)
        ? describe(latest, source.command)
        : undefined,
    watch: (watcher: () => void) => {
      watchers.add(watcher);

      return () => watchers.delete(watcher);
    },
    close: () => {
      closing.abort();
      clearInterval(timer);
      stopWatching();
    },
  };
};

export type ReleaseCheck = ReturnType<typeof createReleaseCheck>;
