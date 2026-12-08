import { rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { PROFILE_DATABASE } from '@visor/shared/build/desktop-runtime';
import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import { isMissing } from '@visor/shared/fs-errors';
import { readOwnedJson } from '@visor/shared/profile/owned-json.node';
import * as z from 'zod/mini';

import { controlPaths, optionalStat, safeStat } from './control-files';

const FILE = 'startup-error.json';

const StartupErrorSchema = z.object({
  code: z.literal('newer-storage'),
  message: z.string().check(z.maxLength(500)),
  detail: z.string().check(z.maxLength(2000)),
  at: z.number().check(z.nonnegative()),
});

export type StartupErrorRecord = z.infer<typeof StartupErrorSchema>;

export class BackendStartupRefusalError extends Error {
  readonly code: StartupErrorRecord['code'];
  readonly headline: string;
  readonly detail: string;

  constructor(record: StartupErrorRecord) {
    super(`${record.message} ${record.detail}`);
    this.name = 'BackendStartupRefusalError';
    this.code = record.code;
    this.headline = record.message;
    this.detail = record.detail;
  }
}

const errorPaths = async (root: string, create: boolean) => {
  const normalized = resolve(root);

  try {
    const paths = await controlPaths(normalized, join(normalized, PROFILE_DATABASE), create);

    return paths ? { paths, file: join(paths.runtime, FILE) } : undefined;
  } catch {
    return undefined;
  }
};

export const writeStartupError = async (
  root: string,
  error: Omit<StartupErrorRecord, 'at'>,
  now = Date.now,
) => {
  const target = await errorPaths(root, true);

  if (!target) return;

  target.paths.assertCurrent();

  const record: StartupErrorRecord = { ...error, at: now() };

  await writeFileAtomic(target.file, `${JSON.stringify(record)}\n`, 0o600);
};

export const clearStartupError = async (root: string) => {
  const target = await errorPaths(root, false);

  if (!target) return;

  target.paths.assertCurrent();
  await rm(target.file, { force: true }).catch((error: unknown) => {
    if (!isMissing(error)) throw error;
  });
};

export const readStartupError = async (
  root: string,
  sinceMs: number,
): Promise<StartupErrorRecord | undefined> => {
  const target = await errorPaths(root, false);

  if (!target) return undefined;

  try {
    target.paths.assertCurrent();

    const fileStat = await optionalStat(target.file);

    if (!fileStat) return undefined;

    safeStat(fileStat, target.paths.uid, 'file');

    const parsed = StartupErrorSchema.safeParse(
      readOwnedJson(target.file, `${target.file} is unreadable.`, 65_536),
    );

    return parsed.success && parsed.data.at >= sinceMs ? parsed.data : undefined;
  } catch {
    return undefined;
  }
};
