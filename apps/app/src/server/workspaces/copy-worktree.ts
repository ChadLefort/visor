import { basename, dirname } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { RequestError } from '@visor/shared/responses';

import { captureGit } from '~/server/processes/git';
import { lossIn, unsavedWork } from '~/server/repositories/unsaved';
import { vmHere, worktreesOf } from '~/server/runtime/vm-folder';

const logger = getLogger(['visor', 'workspaces']);

type Place = { sourceRepo?: string | undefined; workspace?: string | undefined };

const inCopy = ({ sourceRepo, workspace }: Place) =>
  vmHere()?.copy && sourceRepo && workspace && dirname(workspace) === worktreesOf(sourceRepo)
    ? { sourceRepo, workspace }
    : undefined;

export const requireSavedCopy = async (place: Place) => {
  const copy = inCopy(place);

  if (!copy) return;

  const unsaved = (await unsavedWork(copy.sourceRepo, [])).find(
    ({ path }) => path === copy.workspace,
  );

  const lost = unsaved && lossIn(unsaved);

  if (lost) throw new RequestError('invalid-request', lost);
};

export const removeFromCopy = async (place: Place) => {
  const copy = inCopy(place);

  if (!copy) return;

  const args = ['-C', copy.sourceRepo, 'worktree', 'remove', '--', copy.workspace];
  const removed = await captureGit(args, { stderr: 'pipe' });

  if (!removed.ok) {
    logger.warning('Git kept the worktree {name}: {error}', {
      name: basename(copy.workspace),
      error: removed.stderr,
    });
  }
};
