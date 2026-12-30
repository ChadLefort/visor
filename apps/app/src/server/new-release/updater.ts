import { existsSync } from 'node:fs';

import { getLogger } from '@logtape/logtape';
import { isNewerVersion } from '@visor/shared/build/build-version';
import type { OwnUpdate } from '@visor/shared/link/link';

import type { BackendRestart } from '~/server/local-backend/restart';

import type { Install, InstalledAs } from './install';

const logger = getLogger(['visor', 'new-release', 'update']);

const ERROR_LENGTH = 1000;

// oxlint-disable-next-line visor/comments -- a process stays in the folder it started in even after an install replaces it, so Visor leaves first and comes back to the new one
const fromOutside =
  (install: Install): Install =>
  async () => {
    const folder = process.cwd();

    process.chdir('/');

    try {
      await install();
    } finally {
      if (existsSync(folder)) process.chdir(folder);
    }
  };

type UpdaterOptions = {
  version: string;
  installed: InstalledAs;
  restart: Pick<BackendRestart, 'status' | 'swap'>;
  findLatest: () => Promise<string | undefined>;
  failed?: string;
};

export const createUpdater = ({
  version,
  installed,
  restart,
  findLatest,
  failed,
}: UpdaterOptions) => {
  let failure = failed;
  let at: Pick<OwnUpdate, 'step' | 'percent'> = failed ? { step: 'installing' } : {};
  let latest: string | undefined;
  let running: Promise<void> | undefined;
  let leading = false;
  const able = () => installed.updateItself !== undefined && restart.status().available;

  const update = async () => {
    const found = await findLatest().catch(() => undefined);

    if (!found) {
      throw new Error('GitHub didn’t say which Visor is the latest. Try again later.');
    }

    if (!isNewerVersion(found, version)) return false;

    latest = found;

    if (!installed.updateItself || !able()) return false;

    let swapping = false;

    await installed.updateItself(found, {
      report: (step, percent) => {
        at = { step, percent };
      },
      swap: (install) => {
        at = { step: 'installing' };
        restart.swap(fromOutside(install));
        swapping = true;
      },
    });

    return swapping;
  };

  const run = async () => {
    failure = undefined;
    at = { step: 'checking' };

    try {
      if (await update()) return;
    } catch (error) {
      failure = (error instanceof Error ? error.message : String(error)).slice(0, ERROR_LENGTH);
      logger.warning('Visor could not update itself: {failure}', { failure });
    }

    running = undefined;
  };

  return {
    status: (): OwnUpdate => ({
      state: running ? 'updating' : able() ? 'ready' : 'by-hand',
      ...(latest ? { to: latest } : {}),
      ...at,
      ...(installed.package ? { package: installed.package } : {}),
      ...(failure ? { error: failure } : {}),
    }),
    update: () => (running ??= run()),
    leads: () => leading,
    lead: (on: boolean) => {
      leading = on;
    },
  };
};

export type Updater = ReturnType<typeof createUpdater>;

export const updateStatus = (updater: Pick<Updater, 'status'> | undefined): OwnUpdate =>
  updater?.status() ?? { state: 'by-hand' };
