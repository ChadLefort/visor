import { getLogger } from '@logtape/logtape';
import { isNewerVersion, releaseOf } from '@visor/shared/build/build-version';
import { readLatestRelease } from '@visor/shared/build/latest-release';
import type { NewRelease } from '@visor/shared/build/new-release';
import { GITHUB } from '@visor/shared/site';

import type { SettingsRepository } from '~/server/settings/repository';

import type { InstalledAs } from './install';
import { installedAs } from './installed-as';

const logger = getLogger(['visor', 'new-release']);

const DAY_MS = 86_400_000;

export type ReleaseSource = {
  version: string;
  installed: InstalledAs;
  failedUpdate?: string;
  after: Promise<unknown>;
  download: typeof fetch;
};

export const releaseSource = (
  {
    build,
    inVm,
    failedUpdate,
  }: { build: string | undefined; inVm: boolean; failedUpdate?: string },
  after: Promise<unknown>,
): ReleaseSource | undefined => {
  const version = releaseOf(build);

  if (!version || inVm) return undefined;

  const installed = installedAs(version);

  return {
    version,
    installed,
    failedUpdate: failedUpdate ?? installed.takeFailure?.(),
    after,
    download: fetch,
  };
};

const describe = (
  latest: string,
  { command }: InstalledAs,
  update: NewRelease['update'],
): NewRelease => ({
  title: `Version ${latest} is out`,
  url: `${GITHUB}/releases/tag/v${latest}`,
  ...(command ? { command: command(latest) } : {}),
  ...(update ? { update } : {}),
});

export const createReleaseCheck = (
  settings: Pick<SettingsRepository, 'read' | 'watch'>,
  source: ReleaseSource | undefined,
  offeredUpdate: () => NewRelease['update'] = () => undefined,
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
      latest = (await readLatestRelease(download, closing.signal)) ?? latest;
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
      void ask(from);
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
        ? describe(latest, source.installed, offeredUpdate())
        : undefined,
    latest: () => (wanted ? latest : undefined),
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
