import { RequestError } from '@visor/shared/responses';
import type { WorkflowOf } from '@visor/shared/workflow/workflow-config';

import { remoteIdentity } from '~/server/git/repository-identity';
import type { GhCommand } from '~/server/github/commands';
import type { TicketGrant, TicketGrants } from '~/server/vm-tickets/grants';
import type { TicketAskOf } from '~/server/vm-tickets/ticket-asks';
import { defaultBranch } from '~/server/workspaces/git-policy';

import { bringBranch } from './bring-branch';
import type { FetchedBranches } from './fetched';
import { pullsOf } from './github-pulls';
import { ownerGit } from './owner-git';
import type { OwnerGit } from './owner-git';
import type { WrittenBranches } from './written';

type PublishOptions = {
  grants: TicketGrants;
  written: WrittenBranches;
  fetched: (grant: TicketGrant, git: OwnerGit) => Promise<FetchedBranches>;
  workflows: () => Promise<WorkflowOf>;
  github: GhCommand;
};

type PublishAsk = TicketAskOf<'publish'>;

const refuse = (message: string) => new RequestError('invalid-request', message);

const GITHUB = 'github.com/';

const requireOrigin = async (git: OwnerGit, repository: string) => {
  const addresses = await git.addresses();

  if (
    !repository.startsWith(GITHUB) ||
    addresses.length !== 2 ||
    addresses.some((address) => remoteIdentity(address) !== repository)
  ) {
    throw refuse(
      'Visor only publishes to the one GitHub repository that origin names on the owner’s computer.',
    );
  }

  return repository.slice(GITHUB.length);
};

// oxlint-disable-next-line visor/comments -- git allows no colon in a branch's name, so this is never one a VM could use
const onGithub = (branch: string) => `github:${branch}`;

export const publishTicket = async (
  options: PublishOptions,
  ask: PublishAsk,
  grant: TicketGrant,
) => {
  const { grants, written } = options;
  const { key, branch, commit, title, body } = ask;
  const git = ownerGit(grant.project);
  const repository = await requireOrigin(git, grant.repository ?? '');
  const { branches } = await options.fetched(grant, git);

  if (branches.get(branch) !== commit) {
    throw refuse(`${branch} isn’t at ${commit.slice(0, 7)} in the VM any more. Publish it again.`);
  }

  const base = ask.base ?? (await defaultBranch(grant.project))?.name;

  if (!base) throw refuse('Visor can’t tell which branch of this repository is the default one.');

  const known = grant.branches.find(({ name }) => name === branch);
  const pulls = pullsOf(options.github, repository);
  const pull = known?.pull ? await pulls.at(known.pull) : await pulls.openFor(branch);

  if (pull && pull.state !== 'OPEN') {
    throw refuse(`${pull.url} isn’t open any more. Publish new work from another branch.`);
  }

  const there = await git.onGithub(branch);

  if (there && !(await written.branchesOf(key)).get(onGithub(branch))?.includes(there)) {
    throw refuse(
      `${branch} on GitHub has commits Visor didn’t put there, so nothing was pushed. Rename your branch, or tell the owner, who can merge the two.`,
    );
  }

  const brought = await bringBranch(git, written, { key, branch, commit });

  const ours = brought && (await written.branchesOf(key)).get(branch)?.includes(commit);

  if (!ours && !known) {
    throw refuse(`The owner already has a branch named ${branch}. Rename yours and publish again.`);
  }

  if (there !== commit) {
    await written.note(key, onGithub(branch), commit);
    await git.push(branch, commit, there);
  }

  const { draft } = (await options.workflows())(grant.workflow).pullRequests;

  const url = pull
    ? await pulls.update(pull, { title, body, base: ask.base })
    : await pulls.open({ title, body: body ?? '', head: branch, base, draft });

  await grants.change(key, (current) => {
    delete current.releasedHold;

    const saved = current.branches.find(({ name }) => name === branch);

    if (saved) Object.assign(saved, { pull: url, ...(brought ? { tip: commit } : {}) });
    else current.branches.push({ name: branch, tip: commit, pull: url });
  });

  return { pull: url, commit };
};
