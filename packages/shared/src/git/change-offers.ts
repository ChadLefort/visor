import type { GIT_SIDES, GitAction, GitStatus } from './git';

type GitSide = (typeof GIT_SIDES)[number];

type ChangeOffer = { label: string; action: GitAction };

export const SIDE_NAMES: Record<GitSide, string> = { unstaged: 'Unstaged', staged: 'Staged' };

export const MARK_RESOLVED = 'Mark resolved';

export const fileCount = (count: number) => `${count} ${count === 1 ? 'file' : 'files'}`;

const STAGES = {
  unstaged: { kind: 'stage', verb: 'Stage' },
  staged: { kind: 'unstage', verb: 'Unstage' },
} as const;

type Selection = Extract<GitAction, { kind: 'stage' }>['selection'];

const stageOffer = (side: GitSide, selection: Selection, what?: string): ChangeOffer => {
  const { kind, verb } = STAGES[side];

  return { label: what ? `${verb} ${what}` : verb, action: { kind, selection } };
};

type SideOffers = { stage: ChangeOffer; discard?: ChangeOffer };

export const pathsOffers = (side: GitSide, paths: string[], what?: string): SideOffers => {
  const selection = { paths };

  return {
    stage: stageOffer(side, selection, what),
    discard:
      side === 'unstaged'
        ? {
            label: what ? `Discard ${what}` : 'Discard changes',
            action: { kind: 'discard', selection },
          }
        : undefined,
  };
};

type ChangePlace = {
  status?: Pick<GitStatus, 'staged' | 'unstaged'>;
  path: string;
  side: GitSide;
};

export const changeOffers = ({ status, path, side }: ChangePlace) => {
  const change = status?.unstaged.find((file) => file.path === path)?.change;
  const staged = Boolean(status?.staged.some((file) => file.path === path));
  const conflicted = change === 'conflicted';
  const untracked = change === 'untracked';
  const { stage, discard } = pathsOffers(side, [path], 'file');

  return {
    choosesSide: !conflicted && (!untracked || staged),
    empty:
      untracked && side === 'unstaged'
        ? 'This untracked file is empty.'
        : `Nothing ${side} in this file.`,
    file: {
      stage: conflicted ? { ...stage, label: MARK_RESOLVED } : stage,
      discard: untracked ? discard : undefined,
    },
    hunk: (hunk: string): SideOffers | undefined => {
      if (conflicted) return undefined;

      const selection = { path, hunk };

      return {
        stage: stageOffer(side, selection, 'hunk'),
        discard:
          side === 'unstaged' && !untracked
            ? { label: 'Discard hunk', action: { kind: 'discard', selection } }
            : undefined,
      };
    },
  };
};
