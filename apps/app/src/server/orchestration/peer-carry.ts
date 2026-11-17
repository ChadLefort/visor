import { homedir } from 'node:os';

import type { LinkedRunBundleRequest, LinkedRunRequest } from '@visor/shared/linked-runs';
import { RequestError } from '@visor/shared/responses';

import type { Peer } from './remote-runs';
import { fetchThenLand } from './run-bundle';

/** What an error here reads as elsewhere when its own words can't go. */
export const WENT_WRONG = 'something went wrong on this instance.';

/**
 * What may go back to another instance about an error here: only Visor's own words, and only when
 * they name no folder here, like a project, the clone folder or the owner's home. Anything else
 * becomes `fallback`.
 */
export const plainReason = (
  error: unknown,
  folders: readonly (string | undefined)[] = [],
  fallback = WENT_WRONG,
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

  const asked: LinkedRunBundleRequest = {
    origin: request.origin,
    run: carry.from,
    repository: request.repository ?? '',
    ...(request.chat ? { chat: true as const } : {}),
  };

  try {
    const landing = await fetchThenLand(
      temp,
      'visor-run-carry-',
      (full, file) => fetchBundle(caller.url, full ? { ...asked, full } : asked, file),
      { repository: project, branch: carry.branch, local: carry.branch },
    );

    // No commits past the base is nothing to carry: the new run starts the branch afresh.
    if ('nothing' in landing) return `${caller.name} sent nothing for ${carry.branch}.`;

    if ('thin' in landing) return `${carry.branch} couldn't arrive whole.`;

    return 'refused' in landing ? landing.refused : undefined;
  } catch (error) {
    // Link errors name the other instance, never a folder here; anything else stays here.
    return `${carry.branch} didn't arrive: ${plainReason(error)}`;
  }
};
