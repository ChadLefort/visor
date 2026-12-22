import type { GitAction, GitGraphRow, GitPill, GitStatus } from './git';
import { branchRemote, defaultRemote } from './remotes';

export type GraphOffer = {
  id: string;
  label: string;
  title: string;
  action: GitAction;
  danger?: true;
};

const checkingOut = (ref: string, label: string): GraphOffer => ({
  id: 'checkout',
  label,
  title: `Check out ${ref}`,
  action: { kind: 'checkout', ref },
});

const intoCurrent = ({ branch }: GitStatus, ref: string, label: string): GraphOffer[] => {
  if (!branch || branch === ref) return [];

  return [
    {
      id: 'merge',
      label: `Merge into ${branch}`,
      title: `Merge ${label} into ${branch}`,
      action: { kind: 'merge', branch: ref, into: branch },
    },
    {
      id: 'rebase',
      label: `Rebase ${branch} onto ${label}`,
      title: `Rebase ${branch} onto ${label}`,
      action: { kind: 'rebase', onto: ref },
    },
  ];
};

export const branchAt = (ref: string) => ({
  title: `New branch at ${ref}`,
  naming: (name: string): GitAction => ({ kind: 'branch-create', name, at: ref }),
});

const RESETS = [
  ['soft', 'Soft, keeping changes staged'],
  ['mixed', 'Mixed, keeping changes unstaged'],
  ['hard', 'Hard, dropping changes'],
] as const;

export const commitOffers = (row: GitGraphRow, status: GitStatus) => {
  const { id, short, own } = row;
  const { branch } = status;
  const here = branch ?? 'HEAD';

  const picking: GraphOffer[] =
    branch && !own
      ? [
          {
            id: 'cherry-pick',
            label: `Cherry-pick onto ${branch}`,
            title: `Cherry-pick ${short} onto ${branch}`,
            action: { kind: 'cherry-pick', commits: [id], onto: branch },
          },
        ]
      : [];

  return {
    checkout: checkingOut(id, 'Check out this commit'),
    changes: [
      ...intoCurrent(status, id, short),
      ...picking,
      {
        id: 'revert',
        label: 'Revert this commit',
        title: `Revert ${short}`,
        action: { kind: 'revert', commit: id },
      } satisfies GraphOffer,
    ],
    reset: {
      label: `Reset ${here} to here`,
      modes: RESETS.map(([mode, label]): GraphOffer => ({
        id: `reset-${mode}`,
        label,
        title: `Reset ${here} to ${short}`,
        action: { kind: 'reset', to: id, mode },
        ...(mode === 'hard' ? { danger: true } : {}),
      })),
    },
  };
};

const branchOffers = ({ name, current }: GitPill, status: GitStatus): GraphOffer[] => {
  const remote = current ? branchRemote(status) : defaultRemote(status.remotes);

  const pushing: GraphOffer[] = remote
    ? [
        {
          id: 'push',
          label: `Push to ${remote}`,
          title: `Push ${name} to ${remote}`,
          action: { kind: 'push', branch: name, remote, force: false },
        },
      ]
    : [];

  return current
    ? pushing
    : [
        ...pushing,
        {
          id: 'delete',
          label: 'Delete branch',
          title: `Delete ${name}`,
          action: { kind: 'branch-delete', name },
          danger: true,
        },
      ];
};

export const pillOffers = (pill: GitPill, status: GitStatus) => ({
  checkout: pill.current ? undefined : checkingOut(pill.name, 'Check out'),
  names: pill.kind !== 'remote',
  changes: [
    ...(pill.kind === 'tag' ? [] : intoCurrent(status, pill.name, pill.name)),
    ...(pill.kind === 'branch' ? branchOffers(pill, status) : []),
  ],
});
