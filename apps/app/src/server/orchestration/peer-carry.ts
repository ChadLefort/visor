import { mkdtemp, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

import type { LinkedRunBundleRequest, LinkedRunRequest } from '@visor/shared/linked-runs';
import { RequestError } from '@visor/shared/responses';

import type { Peer } from './peer-starts';
import { landBundle } from './run-bundle';

const FALLBACK = 'something went wrong on this instance.';

/**
 * What may go back to another instance about an error here: only Visor's own words, and only when
 * they name no folder here, like a project, the clone folder or the owner's home. Anything else
 * becomes `fallback`.
 */
export const plainReason = (
  error: unknown,
  folders: readonly (string | undefined)[] = [],
  fallback = FALLBACK,
) =>
  error instanceof RequestError &&
  ![...folders, homedir()].some((folder) => folder && error.message.includes(folder))
    ? error.message
    : fallback;

/** Saves a run's branch from another instance to `dest`; false when it had nothing to send. */
export type FetchBundle = (
  url: string,
  request: LinkedRunBundleRequest,
  dest: string,
) => Promise<boolean>;

type StartRequest = Extract<LinkedRunRequest, { action: 'start' }>;

/**
 * Brings the branch a moved run carries on from here, from the instance that moved it, as a new
 * branch under its own name. Answers why it couldn't, in plain words, or nothing once it landed.
 */
export const carryBranch = async (
  { fetchBundle, temp }: { fetchBundle: FetchBundle; temp: string },
  caller: Peer,
  request: StartRequest,
  project: string,
): Promise<string | undefined> => {
  const { carry } = request;

  if (!carry) return undefined;

  const folder = await mkdtemp(join(temp, 'visor-run-carry-'));
  const file = join(folder, 'run.bundle');

  const asked: LinkedRunBundleRequest = {
    origin: request.origin,
    run: carry.from,
    repository: request.repository ?? '',
    ...(request.chat ? { chat: true as const } : {}),
  };

  try {
    for (const full of [false, true]) {
      // No commits past the base is nothing to carry: the new run starts the branch afresh.
      if (!(await fetchBundle(caller.url, full ? { ...asked, full } : asked, file)))
        return full ? `${caller.name} sent nothing for ${carry.branch}.` : undefined;

      const landing = await landBundle({
        repository: project,
        file,
        branch: carry.branch,
        local: carry.branch,
      });

      if ('landed' in landing) return undefined;

      if ('refused' in landing) return landing.refused;
    }

    return `${carry.branch} couldn't arrive whole.`;
  } catch (error) {
    // Link errors name the other instance, never a folder here; anything else stays here.
    return `${carry.branch} didn't arrive: ${plainReason(error)}`;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
};
