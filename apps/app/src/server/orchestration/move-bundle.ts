import type { LinkedRunBundleRequest } from '@visor/shared/link/linked-runs';

import { json } from '~/lib/http/response.server';
import { repositoryIdentity } from '~/server/chats/repository-identity';
import { BoardDoc, ItemDoc, ticketId } from '~/server/workflow/documents';

import { SplitDoc } from './documents';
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
  const board = await harness.snapshot(BoardDoc, dependencies.root().id, dependencies.context);
  const id = ticketId(board, request.origin);
  const item = id && (await harness.snapshot(ItemDoc, id, dependencies.context))?.item;
  const split = id && (await harness.snapshot(SplitDoc, id, dependencies.context));
  const run = split && split.runs.find((each) => each.key === request.run);
  const move = run?.move;
  const repository = run?.project ?? (item ? item.sourceRepo : undefined);

  if (!move?.branch || move.url !== caller.url || !repository) {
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
