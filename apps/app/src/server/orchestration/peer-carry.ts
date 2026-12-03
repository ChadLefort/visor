import { homedir } from 'node:os';

import type { LinkedRunRequest } from '@visor/shared/link/linked-runs';
import { RequestError } from '@visor/shared/responses';

import type { Peer } from './peer-starts';
import { fetchLanded } from './run-bundle';
import type { FetchBundle } from './run-bundle';

const FALLBACK = 'something went wrong on this instance.';

// oxlint-disable-next-line visor/comments
/**
 * What may go back to another instance about an error here: only Visor's own words, and only when
 * they name no directory here, like a project, the clone directory or the owner's home. Anything else
 * becomes `fallback`.
 */
export const plainReason = (
  error: unknown,
  directories: readonly (string | undefined)[] = [],
  fallback = FALLBACK,
) =>
  error instanceof RequestError &&
  ![...directories, homedir()].some((directory) => directory && error.message.includes(directory))
    ? error.message
    : fallback;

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
      fetchBundle,
      caller.url,
      {
        origin: request.origin,
        run: carry.from,
        repository: request.repository ?? '',
        ...(request.chat ? { chat: true as const } : {}),
      },
      { repository: project, ref: `refs/heads/${carry.branch}`, local: carry.branch, temp },
    );

    if ('unsent' in landing) return `${caller.name} sent nothing for ${carry.branch}.`;

    if ('thin' in landing) return `${carry.branch} couldn't arrive whole.`;

    if ('refused' in landing) return landing.refused;

    // No commits past the base is nothing to carry: the new run starts the branch afresh.
    return undefined;
  } catch (error) {
    // oxlint-disable-next-line visor/comments
    // Link errors name the other instance, never a directory here; anything else stays here.
    return `${carry.branch} didn't arrive: ${plainReason(error)}`;
  }
};
