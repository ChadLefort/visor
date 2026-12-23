import { machineOf } from '@visor/shared/link/vm-address';

import { json } from '~/lib/http/response.server';
import { repositoryIdentity } from '~/server/git/repository-identity';
import { ItemDoc } from '~/server/workflow/documents';

import { originId, SplitDoc } from './documents';
import type { LinkedRunBundleRequest } from './linked-runs';
import type { PeerRunDependencies } from './peer-runs';
import type { Peer } from './peer-starts';
import { bundleReply } from './run-bundle';

/**
 * The branch a moved run carries its work on with, for the instance it moves to: only that
 * instance may fetch it, and only the branch the move recorded, from this instance's repository.
 */
export const movingBundle = async (
  dependencies: PeerRunDependencies,
  caller: Peer,
  request: LinkedRunBundleRequest,
) => {
  const harness = dependencies.harness();
  const id = await originId(dependencies, request.origin);
  const item = id && (await harness.snapshot(ItemDoc, id, dependencies.context))?.item;
  const split = id && (await harness.snapshot(SplitDoc, id, dependencies.context));
  const run = split && split.runs.find((each) => each.key === request.run);
  const move = run?.move;
  const repository = run?.project ?? (item ? item.sourceRepo : undefined);

  if (!move?.branch || machineOf(move.url) !== caller.url || !repository) {
    return json(404, { error: `That isn't a run moving to ${caller.name}.` });
  }

  if ((await repositoryIdentity(repository)) !== request.repository) {
    return json(409, { error: 'That run works in another repository.' });
  }

  return bundleReply(
    repository,
    `refs/heads/${move.branch}`,
    Boolean(request.full),
    dependencies.temp,
  );
};
