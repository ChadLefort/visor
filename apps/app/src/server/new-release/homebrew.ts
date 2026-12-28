import { existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';

import { isNewerVersion } from '@visor/shared/build/build-version';
import { DEFAULT_APPLICATIONS, MAC_APP } from '@visor/shared/build/desktop-runtime';
import { HOMEBREW_TERMINAL, TERMINAL_PACKAGE } from '@visor/shared/build/terminal-package.node';
import { wholePercents } from '@visor/shared/files/whole-percents';
import { tryParseJson } from '@visor/shared/try-parse';
import * as z from 'zod/mini';

import { capture } from '~/lib/processes/capture';
import { lastWords } from '~/server/vms/last-words';

import type { InstalledAs, UpdateItself } from './install';

const TAP = 'chadlefort/visor';
const APP_CASK = 'visor';
const TERMINAL_PROGRAM = `/${HOMEBREW_TERMINAL.directory}/${TERMINAL_PACKAGE.bun}`;

// oxlint-disable-next-line visor/comments -- after an upgrade, brew may clean up everything it ever installed, and that takes minutes
const UNATTENDED = {
  NONINTERACTIVE: '1',
  HOMEBREW_NO_AUTO_UPDATE: '1',
  HOMEBREW_NO_INSTALL_CLEANUP: '1',
};

const QUICK_MS = 5 * 60_000;
const DOWNLOAD_MS = 60 * 60_000;
const UPGRADE_MS = 15 * 60_000;
const HEAD_MS = 10_000;
const LOOK_EVERY_MS = 500;

const OfferSchema = z.object({
  casks: z.tuple([z.object({ version: z.string(), url: z.string() })]),
});

const homebrew =
  (brew: string) =>
  async (args: string[], timeout = QUICK_MS) => {
    const { ok, stdout, stderr } = await capture([brew, ...args], {
      env: { ...process.env, ...UNATTENDED },
      timeout,
    });

    if (!ok) {
      throw new Error(
        `Homebrew couldn’t ${args[0]} Visor: ${lastWords(stderr) || 'it was stopped.'}`,
      );
    }

    return stdout;
  };

type Watched = {
  url: string;
  cache: string;
  download: typeof fetch;
  onPercent: (percent: number) => void;
};

// oxlint-disable-next-line visor/comments -- how Homebrew 7 names a download in its cache, seen in its download_strategy folder
/**
 * Homebrew says nothing about how far a download is, but the file it writes starts with the hash of
 * its address and ends in `.incomplete`.
 */
const watchDownload = async ({ url, cache, download, onPercent }: Watched) => {
  const size = await download(url, { method: 'HEAD', signal: AbortSignal.timeout(HEAD_MS) }).then(
    ({ headers }) => Number(headers.get('content-length')),
    () => 0,
  );

  const seen = wholePercents(size, onPercent);
  const name = new Bun.CryptoHasher('sha256').update(url).digest('hex');
  const files = new Bun.Glob(`${name}*.incomplete`);

  return setInterval(() => {
    void Array.fromAsync(files.scan({ cwd: join(cache, 'downloads') }))
      .then(async ([file]) => file && seen((await stat(join(cache, 'downloads', file))).size))
      .catch(() => {});
  }, LOOK_EVERY_MS);
};

const upgradeCask = (prefix: string, name: string, download: typeof fetch): UpdateItself => {
  const brew = homebrew(join(prefix, 'bin/brew'));
  const cask = `${TAP}/${name}`;

  return async (version, { report, swap }) => {
    await brew(['update', '--quiet']);

    const info = await brew(['info', '--cask', '--json=v2', cask]);
    const offer = OfferSchema.safeParse(tryParseJson(info)).data?.casks[0];

    if (!offer || isNewerVersion(version, offer.version)) {
      throw new Error(`Homebrew doesn’t have ${version} yet. Try again in a few minutes.`);
    }

    report('downloading');

    const watching = await watchDownload({
      url: offer.url,
      cache: (await brew(['--cache'])).trim(),
      download,
      onPercent: (percent) => report('downloading', percent),
    });

    try {
      await brew(['fetch', '--cask', cask], DOWNLOAD_MS);
    } finally {
      clearInterval(watching);
    }

    swap(async () => {
      await brew(['upgrade', '--cask', cask], UPGRADE_MS);
    });
  };
};

export const fromHomebrew = (
  version: string,
  {
    program,
    prefix = '/opt/homebrew',
    download = fetch,
  }: { program: string; prefix?: string; download?: typeof fetch },
): InstalledAs | undefined => {
  if (program.endsWith(TERMINAL_PROGRAM)) {
    const { cask } = HOMEBREW_TERMINAL;
    const own = program.slice(0, -TERMINAL_PROGRAM.length);

    return existsSync(join(own, 'Caskroom', cask))
      ? {
          command: () => `brew upgrade --cask ${cask} && visor durable start`,
          updateItself: upgradeCask(own, cask, download),
        }
      : undefined;
  }

  return program.startsWith(join(DEFAULT_APPLICATIONS, MAC_APP, 'Contents/')) &&
    existsSync(join(prefix, 'Caskroom', APP_CASK, version))
    ? {
        command: () => `brew upgrade --cask ${APP_CASK}`,
        updateItself: upgradeCask(prefix, APP_CASK, download),
      }
    : undefined;
};
