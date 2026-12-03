import { PULL_REQUEST_URL } from '@visor/shared/github/github';
import type { PullRequest } from '@visor/shared/types';

/** `repo#12`, short enough for a button; the owner shows when two repositories share a name. */
export const pullLabel = (pull: PullRequest, all: PullRequest[] = [pull]) => {
  const [, owner = '', repo = ''] = PULL_REQUEST_URL.exec(pull.url) ?? [];

  const shared = all.some(
    (other) =>
      other.url !== pull.url &&
      PULL_REQUEST_URL.exec(other.url)?.[2] === repo &&
      PULL_REQUEST_URL.exec(other.url)?.[1] !== owner,
  );

  return repo ? `${shared ? `${owner}/` : ''}${repo}#${pull.number}` : `#${pull.number}`;
};
