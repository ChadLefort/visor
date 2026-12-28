import { isNewerVersion, releaseOf } from '@visor/shared/build/build-version';
import type { Updates } from '@visor/shared/build/new-release';
import type { BackendStatus } from '@visor/shared/link/link';

import { packageCommand } from './linux-package';
import { stepNote, stepProgress } from './update-steps';

const versionNote = (build: string | undefined, latest: string | undefined) => {
  const version = releaseOf(build);

  if (!version) return build ? `Test build ${build}` : 'Unknown version';

  if (!latest) return `Visor ${version}`;

  return isNewerVersion(latest, version)
    ? `Visor ${version}, ${latest} is out`
    : `Visor ${version}, the latest`;
};

export const isCurrent = (status: BackendStatus | undefined, latest: string | undefined) => {
  const version = releaseOf(status?.build);

  return Boolean(version && latest && !isNewerVersion(latest, version));
};

const byHand = ({ build, update }: BackendStatus, latest: string | undefined) => {
  const version = releaseOf(build);

  if (!version || !latest || !isNewerVersion(latest, version)) return undefined;

  if (!update) {
    return { how: 'Update it on that computer this once, and later ones can start here' };
  }

  if (update.state !== 'by-hand') return undefined;

  return update.package
    ? { how: 'Update it on that computer', command: packageCommand(update.package, latest) }
    : { how: 'Download it on that computer' };
};

// oxlint-disable-next-line visor/comments -- right after its own update a Visor hasn't asked GitHub yet
/** What GitHub called the latest, and the version to measure others by while that isn't known. */
export type Newest = { latest: string | undefined; reference?: string };

type MachineNote = Omit<Updates['machines'][number], 'url'>;

export const absentNote = (latest: string | undefined, asked: boolean): MachineNote => {
  if (!asked) return { state: 'behind', note: 'Not reachable' };

  const at = { step: 'installing', to: latest } as const;

  return { state: 'updating', note: stepNote(at), progress: stepProgress(at) };
};

export const machineNote = (
  status: BackendStatus,
  { latest, reference = latest }: Newest,
  asked: boolean,
): MachineNote => {
  const { build, update, restarting, error } = status;

  if (error) return { state: 'failed', note: error };

  if (update?.state === 'updating' || (asked && !restarting)) {
    return {
      state: 'updating',
      note: stepNote(update ?? {}),
      progress: stepProgress(update ?? {}),
    };
  }

  if (restarting) return { state: 'updating', note: 'Restarting' };

  const version = versionNote(build, latest);

  if (update?.error) {
    return {
      state: 'failed',
      note: `${version}. Couldn’t update: ${update.error}`,
      progress: stepProgress(update),
    };
  }

  const { how, command } = byHand(status, latest) ?? {};

  if (!releaseOf(build)) return { state: 'skipped', note: version };

  if (isCurrent(status, reference)) return { state: 'updated', note: version, progress: 100 };

  return {
    state: 'behind',
    note: how ? `${version}. ${how}` : version,
    ...(command ? { command } : {}),
  };
};
