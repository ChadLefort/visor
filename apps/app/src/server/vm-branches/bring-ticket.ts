import { MAX_CHAT_LINKS } from '@visor/shared/chats/chats';
import { DEFAULT_BRANCHES } from '@visor/shared/git/default-branch';
import { BRANCH_NAME, branchBelongsTo } from '@visor/shared/github/github';
import { RequestError } from '@visor/shared/responses';
import { isTicketKey } from '@visor/shared/tasks/local-tasks';

import type { TicketGrant } from '~/server/vm-tickets/grants';
import { defaultBranch } from '~/server/workspaces/git-policy';

import { bringBranch } from './bring-branch';
import type { FetchedBranches } from './fetched';
import { ownerGit } from './owner-git';
import type { OwnerGit } from './owner-git';
import type { WrittenBranches } from './written';

type BringOptions = {
  written: WrittenBranches;
  fetched: (grant: TicketGrant, git: OwnerGit) => Promise<FetchedBranches>;
  branchInVm: (key: string) => Promise<string | undefined>;
};

const NAMES = new Intl.ListFormat('en', { type: 'conjunction' });

export const bringTicket = async (options: BringOptions, key: string, grant: TicketGrant) => {
  const { written } = options;
  const git = ownerGit(grant.project);
  const { remote, branches } = await options.fetched(grant, git);
  const claimed = await options.branchInVm(key);
  const base = (await defaultBranch(grant.project))?.name.toLowerCase();

  const mayBring = (name: string) =>
    BRANCH_NAME.test(name) &&
    ![...DEFAULT_BRANCHES, 'head', base].includes(name.toLowerCase()) &&
    (isTicketKey(key) ? branchBelongsTo(name, key) : name === claimed);

  const known = [...(await written.branchesOf(key)).keys()];
  const names = new Set([...known, ...branches.keys()].filter(mayBring));
  const left: string[] = [];

  for (const branch of [...names].slice(0, MAX_CHAT_LINKS)) {
    const commit = branches.get(branch);

    if (commit && !(await bringBranch(git, written, { key, branch, commit }))) {
      left.push(`${remote}/${branch}`);
    }
  }

  if (left.length) {
    throw new RequestError(
      'stale',
      `You changed the same branch here, so Visor left yours alone. The VM’s commits are in ${NAMES.format(left)}.`,
    );
  }
};
