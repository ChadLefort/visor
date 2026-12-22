import { MARK_RESOLVED, pathsOffers } from '@visor/shared/git/change-offers';
import { shortCommit } from '@visor/shared/git/commit-ids';
import type { GIT_SIDES, GitAction, GitFileChange, GitStatus } from '@visor/shared/git/git';

export type ChangedFile = {
  id: string;
  side: (typeof GIT_SIDES)[number];
  file: GitFileChange;
};

export const filesOn = (status: GitStatus, side: ChangedFile['side']): ChangedFile[] =>
  status[side].map((file) => ({ id: `${side}:${file.path}`, side, file }));

const changedFiles = (status: GitStatus) => [
  ...filesOn(status, 'staged'),
  ...filesOn(status, 'unstaged'),
];

export const chosenFile = (status: GitStatus, id?: string) => {
  const files = changedFiles(status);

  return files.find((file) => file.id === id) ?? files[0];
};

export const fileBeside = (status: GitStatus, { id, side }: ChangedFile) => {
  const files = filesOn(status, side);
  const at = files.findIndex((file) => file.id === id);

  return files[at + 1] ?? files[at - 1];
};

export const movesFiles = (kind: GitAction['kind']) => kind === 'stage' || kind === 'unstage';

export const stageLabel = ({ side, file }: ChangedFile) => {
  if (file.change === 'conflicted') return MARK_RESOLVED;

  return pathsOffers(side, [file.path]).stage.label;
};

export const cleanNote = ({ head }: GitStatus) =>
  `No changes. This checkout matches its last commit${head ? ` ${shortCommit(head)}` : ''}.`;
