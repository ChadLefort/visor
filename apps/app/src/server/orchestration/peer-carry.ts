import { homedir } from 'node:os';

import type { LinkedRunBundleRequest, LinkedRunRequest } from '@visor/shared/link/linked-runs';
import { RequestError } from '@visor/shared/responses';

import type { Peer } from './peer-starts';
import { fetchLanded } from './run-bundle';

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

export type FetchBundle = (
  url: string,
  request: LinkedRunBundleRequest,
  dest: string,
) => Promise<boolean>;

type StartRequest = Extract<LinkedRunRequest, { action: 'start' }>;

export const carryBranch = async (
  { fetchBundle, temp }: { fetchBundle: FetchBundle; temp: string },
  caller: Peer,
  request: StartRequest,
  project: string,
): Promise<string | undefined> => {
  const { carry } = request;

  if (!carry) return undefined;

  try {
    const landing = await fetchLanded(
      (asked, dest) => fetchBundle(caller.url, asked, dest),
      {
        origin: request.origin,
        run: carry.from,
        repository: request.repository ?? '',
        ...(request.chat ? { chat: true as const } : {}),
      },
      { repository: project, ref: `refs/heads/${carry.branch}`, local: carry.branch, temp },
    );

    // No commits past the base is nothing to carry: the new run starts the branch afresh.
    if ('unsent' in landing) return `${caller.name} sent nothing for ${carry.branch}.`;

    if ('thin' in landing) return `${carry.branch} couldn't arrive whole.`;

    return 'refused' in landing ? landing.refused : undefined;
  } catch (error) {
    // Link errors name the other instance, never a folder here; anything else stays here.
    return `${carry.branch} didn't arrive: ${plainReason(error)}`;
  }
};
