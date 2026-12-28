import { getLogger } from '@logtape/logtape';
import { releaseOf } from '@visor/shared/build/build-version';
import type { NewRelease, Updates } from '@visor/shared/build/new-release';
import { restartOrder } from '@visor/shared/link/backend-restart';
import type { BackendStatus, LinkView } from '@visor/shared/link/link';

import type { BackendRestart } from '~/server/local-backend/restart';

import { updateLinked } from './linked-update';
import type { LinkedMachines } from './linked-update';
import { absentNote, isCurrent, machineNote } from './machine-note';
import { runSummary } from './run-summary';
import type { Updater } from './updater';

const logger = getLogger(['visor', 'new-release', 'group']);

type Step = 'waiting' | 'updating' | { failed: string };

type GroupUpdateOptions = {
  own: Updater | undefined;
  restart: Pick<BackendRestart, 'status'> | undefined;
  build: string | undefined;
  link: LinkedMachines & { view: () => LinkView };
  latest: () => string | undefined;
  findLatest: () => Promise<string | undefined>;
  pause?: (ms: number) => Promise<void>;
};

const groupIn = (view: LinkView) =>
  view.linked ? view : { self: '', members: [{ url: '', name: 'Visor' }] };

export const offeredUpdate = (own: Updater | undefined, link: LinkView): NewRelease['update'] => {
  if (link.linked && link.members.length > 1) return 'all';

  return own && own.status().state !== 'by-hand' ? 'one' : undefined;
};

const thisMachine = ({
  own,
  restart,
  build,
}: Pick<GroupUpdateOptions, 'own' | 'restart' | 'build'>) => {
  const status = (): BackendStatus => ({
    ...(restart?.status() ?? { bootId: '', available: false, restarting: false }),
    build,
    update: own?.status(),
  });

  return {
    status,
    updating: () => {
      const { error, update } = status();

      return !error && update?.state === 'updating';
    },
  };
};

export const createGroupUpdate = ({
  own,
  restart,
  build,
  link,
  latest,
  findLatest,
  pause = Bun.sleep,
}: GroupUpdateOptions) => {
  const steps = new Map<string, Step>();
  let started = false;
  let found: string | undefined;

  const here = thisMachine({ own, restart, build });

  const running = () => started || here.updating();

  const nameOf = (url: string) =>
    groupIn(link.view()).members.find((member) => member.url === url)?.name ?? url;

  const fail = (url: string, failed: string) => {
    steps.set(url, { failed });
    logger.warning('{name} was not updated: {failed}', { name: nameOf(url), failed });
  };

  const updateOne = async (url: string, self: string) => {
    if (url !== self) {
      return updateLinked({ ...link, url, pause, fail: (reason) => fail(url, reason) });
    }

    await own?.update();

    return true;
  };

  const updateAll = async (urls: string[], self: string) => {
    for (const url of urls) steps.set(url, 'waiting');

    for (const [index, url] of urls.entries()) {
      steps.set(url, 'updating');

      if (!(await updateOne(url, self))) {
        for (const left of urls.slice(index + 1)) {
          fail(left, `Not updated, because ${nameOf(url)} didn’t come back`);
        }

        return;
      }

      if (steps.get(url) === 'updating') steps.delete(url);
    }
  };

  const machine = async (url: string, self: string): Promise<Updates['machines'][number]> => {
    const step = steps.get(url);
    const failed = typeof step === 'object' && ({ state: 'failed', note: step.failed } as const);

    if (failed && running()) return { url, ...failed };

    if (step === 'waiting') return { url, state: 'waiting', note: 'Waiting', progress: 0 };

    const status = url === self ? here.status() : await link.peerStatus(url).catch(() => undefined);

    const newest = { latest: found ?? latest(), reference: found ?? latest() ?? releaseOf(build) };

    if (failed && !isCurrent(status, newest.reference)) return { url, ...failed };

    if (!status) return { url, ...absentNote(newest.latest, step === 'updating') };

    return { url, ...machineNote(status, newest, step === 'updating') };
  };

  return {
    view: async (): Promise<Updates> => {
      const { self, members } = groupIn(link.view());

      const machines = await Promise.all(members.map(({ url }) => machine(url, self)));

      return { running: running(), summary: runSummary(members, machines), machines };
    },
    start: () => {
      if (running()) return;

      const { self, members } = groupIn(link.view());

      const order = restartOrder(
        members.map(({ url }) => url),
        self,
      );

      started = true;
      own?.lead(true);
      steps.clear();
      void findLatest().then(
        (version) => {
          found = version;
        },
        () => {},
      );
      void updateAll(order, self).finally(() => {
        started = false;
        own?.lead(false);
      });
    },
  };
};

export type GroupUpdate = ReturnType<typeof createGroupUpdate>;
