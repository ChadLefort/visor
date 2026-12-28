import { randomBytes } from 'node:crypto';
import { readdir, rm } from 'node:fs/promises';
import { basename, dirname } from 'node:path';

import { isMissing } from '@visor/shared/fs-errors';
import type { Vm } from '@visor/shared/vms/vm-protocol';

import { readPrivateFile, writePrivateFile } from '~/server/files/private-files';
import type { listVms } from '~/server/vms/vm-cli';

import { vmPasswordPath } from './paths';

export const hasPassword = (profile: string, { name }: Vm) =>
  Bun.file(vmPasswordPath(profile, name)).exists();

export const passwordOf = async (vm: Vm, profile: string) => {
  const path = vmPasswordPath(profile, vm.name);
  const uid = process.getuid?.() ?? 0;

  try {
    return await readPrivateFile(path, uid);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }

  const password = randomBytes(32).toString('hex');

  await writePrivateFile(path, uid, password);

  return password;
};

// oxlint-disable-next-line visor/comments -- listing the passwords before the VMs keeps the password of a VM made in between
export const forgetGonePasswords = async (profile: string, vms: typeof listVms) => {
  const directory = dirname(vmPasswordPath(profile, 'any'));

  const files = await readdir(directory).catch((error: unknown) => {
    if (isMissing(error)) return [];

    throw error;
  });

  const known = await vms(undefined, { whole: true });
  const kept = new Set(known.map(({ name }) => basename(vmPasswordPath(profile, name))));

  for (const file of files) {
    const path = vmPasswordPath(profile, basename(file, '.password'));

    if (basename(path) === file && !kept.has(file)) await rm(path, { force: true });
  }
};
