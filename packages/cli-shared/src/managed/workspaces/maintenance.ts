import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  ownsProcess,
  ProcessOwnerSchema,
  readProcessOwner,
} from '@visor/cli-shared/process/process-owner';
import type { ProcessOwner } from '@visor/cli-shared/process/process-owner';
import type { Result } from '@visor/cli-shared/result';
import { isMissing } from '@visor/shared/fs-errors';

type WorkspaceMaintenanceRelease = () => Promise<void>;

type ActiveRecord = {
  path: string;
  record: ProcessOwner;
};

export const getWorkspaceStateDirectory = (cwd: string) => {
  const workspaceHash = createHash('sha256').update(resolve(cwd)).digest('hex').slice(0, 16);

  return join(tmpdir(), 'visor', 'nx-workspaces', workspaceHash);
};

const readProcessRecord = async (path: string): Promise<ProcessOwner | null> => {
  try {
    const record = ProcessOwnerSchema.safeParse(JSON.parse(await readFile(path, 'utf8')));

    return record.success ? record.data : null;
  } catch {
    return null;
  }
};

const getActiveRecords = async (directory: string): Promise<ActiveRecord[]> => {
  let files: string[];

  try {
    files = await readdir(directory);
  } catch (error) {
    if (isMissing(error)) return [];

    throw error;
  }

  const records = await Promise.all(
    files.map(async (file): Promise<ActiveRecord | null> => {
      const path = join(directory, file);
      const record = await readProcessRecord(path);

      if (record && (await ownsProcess(record))) return { path, record };

      await unlink(path).catch(() => undefined);

      return null;
    }),
  );

  return records.filter((record): record is ActiveRecord => record !== null);
};

const createMarker = async (directory: string) => {
  const path = join(directory, `${process.pid}-${randomUUID()}.json`);
  const record = await readProcessOwner(process.pid);

  await writeFile(path, JSON.stringify(record), { flag: 'wx' });

  return path;
};

const releaseMarker = async (path: string) => {
  await unlink(path).catch(() => undefined);
};

// oxlint-disable-next-line visor/comments
// The temp directory is shared on Linux, and what's kept here decides what a command runs, so the
// base has to be this user's own, with no one else able to write to it.
const ownStateBase = async () => {
  const base = join(tmpdir(), 'visor');

  await mkdir(base, { recursive: true, mode: 0o700 });

  const info = await lstat(base);

  if (!info.isDirectory() || info.uid !== process.getuid?.() || info.mode & 0o022) {
    throw new Error(
      `${base} belongs to someone else or others can write to it, so visor won't use it.`,
    );
  }
};

const prepareStateDirectories = async (cwd: string) => {
  await ownStateBase();

  const stateDirectory = getWorkspaceStateDirectory(cwd);
  const profilesDirectory = join(stateDirectory, 'profiles');
  const maintenanceDirectory = join(stateDirectory, 'maintenance');

  await Promise.all([
    mkdir(profilesDirectory, { recursive: true }),
    mkdir(maintenanceDirectory, { recursive: true }),
  ]);

  return { profilesDirectory, maintenanceDirectory };
};

export const acquireWorkspaceProfile = async (
  cwd: string,
): Promise<Result<WorkspaceMaintenanceRelease>> => {
  const { profilesDirectory, maintenanceDirectory } = await prepareStateDirectories(cwd);

  const initialMaintenance = await getActiveRecords(maintenanceDirectory);

  if (initialMaintenance.length > 0) {
    return {
      ok: false,
      error: 'Workspace maintenance is in progress. Wait for the fresh install to finish.',
    };
  }

  const markerPath = await createMarker(profilesDirectory);
  const confirmedMaintenance = await getActiveRecords(maintenanceDirectory);

  if (confirmedMaintenance.length > 0) {
    await releaseMarker(markerPath);

    return {
      ok: false,
      error: 'Workspace maintenance started before the profile. Try again when it finishes.',
    };
  }

  return { ok: true, data: () => releaseMarker(markerPath) };
};

export const acquireWorkspaceMaintenance = async (
  cwd: string,
): Promise<Result<WorkspaceMaintenanceRelease>> => {
  const { profilesDirectory, maintenanceDirectory } = await prepareStateDirectories(cwd);

  const initialMaintenance = await getActiveRecords(maintenanceDirectory);

  if (initialMaintenance.length > 0) {
    const owner = initialMaintenance[0].record.pid;

    return { ok: false, error: `Workspace maintenance is already in progress (PID ${owner}).` };
  }

  const markerPath = await createMarker(maintenanceDirectory);
  const confirmedMaintenance = await getActiveRecords(maintenanceDirectory);
  const competitors = confirmedMaintenance.filter(({ path }) => path !== markerPath);

  if (competitors.length > 0) {
    await releaseMarker(markerPath);

    return { ok: false, error: 'Workspace maintenance is already in progress.' };
  }

  const activeProfiles = await getActiveRecords(profilesDirectory);

  if (activeProfiles.length > 0) {
    await releaseMarker(markerPath);

    const profileList = activeProfiles.map(({ record }) => `PID ${record.pid}`).join(', ');

    return {
      ok: false,
      error: `Cannot maintain the workspace while dev profiles are running (${profileList}). Stop them before a fresh install.`,
    };
  }

  return { ok: true, data: () => releaseMarker(markerPath) };
};
