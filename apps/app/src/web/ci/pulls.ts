import type { PullRequest } from '@visor/shared/chats/ticket';
import { parsePullUrl } from '@visor/shared/github/github';

/** `repo#12`, short enough for a button; the owner shows when two repositories share a name. */
export const pullLabel = (pull: PullRequest, all: PullRequest[] = [pull]) => {
  const parts = parsePullUrl(pull.url);

  if (!parts) return `#${pull.number}`;

  const shared = all.some((other) => {
    const them = other.url !== pull.url && parsePullUrl(other.url);

    return them && them.repo === parts.repo && them.owner !== parts.owner;
  });

  return `${shared ? `${parts.owner}/` : ''}${parts.repo}#${pull.number}`;
};
