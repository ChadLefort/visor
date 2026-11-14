import type { PullRequest } from '@visor/shared/types';

import type { StoredItem } from './documents';

type Pulls = Pick<StoredItem, 'pullRequest' | 'linkedPulls' | 'results'>;

/**
 * Every pull request a conversation is about, in order and once each: the stacked parts it
 * finished, the ones linked besides, then the one it's on now.
 */
export const pullRequestsOf = (item: Pulls): PullRequest[] => {
  const seen = new Set<string>();
  const pulls: PullRequest[] = [];

  const add = (pull?: PullRequest) => {
    if (!pull || seen.has(pull.url)) return;

    seen.add(pull.url);
    pulls.push({ ...pull });
  };

  for (const result of item.results) add(result.part?.pullRequest);

  for (const pull of item.linkedPulls ?? []) add(pull);

  add(item.pullRequest);

  return pulls;
};

const withoutLinked = (item: Pulls, url: string) => {
  const rest = (item.linkedPulls ?? []).filter((pull) => pull.url !== url);

  if (rest.length) item.linkedPulls = rest;
  else delete item.linkedPulls;
};

/**
 * The agent opened or found `pull`, so the work is on it now; the one it was on stays listed, as
 * when a backend and a front-end part each get their own.
 */
export const switchPull = (item: Pulls, pull: PullRequest) => {
  const before = item.pullRequest;

  if (before?.url === pull.url) return;

  withoutLinked(item, pull.url);

  if (before) item.linkedPulls = [...(item.linkedPulls ?? []), before];

  item.pullRequest = pull;
};

/**
 * The owner linked `pull`. It becomes the current one only when there's none, so a part in another
 * repository never becomes what Publish pushes to.
 */
export const addPull = (item: Pulls, pull: PullRequest) => {
  if (pullRequestsOf(item).some((known) => known.url === pull.url)) return;

  if (!item.pullRequest) item.pullRequest = pull;
  else item.linkedPulls = [...(item.linkedPulls ?? []), pull];
};

/**
 * Takes a linked pull request off. Removing the current one makes the last linked one current;
 * a finished stacked part stays, since it's part of the history.
 */
export const removePull = (item: Pulls, url: string) => {
  if (item.pullRequest?.url !== url) {
    withoutLinked(item, url);

    return;
  }

  const next = item.linkedPulls?.at(-1);

  if (next) {
    withoutLinked(item, next.url);
    item.pullRequest = next;
  } else delete item.pullRequest;
};
