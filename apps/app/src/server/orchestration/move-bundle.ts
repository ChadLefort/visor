import type { LinkedRunBundleRequest } from '@visor/shared/linked-runs';

import { json } from '@/lib/http/response.server';
import { repositoryIdentity } from '@/server/chats/repository-identity';
import { BoardDoc, ticketId } from '@/server/workflow/documents';

import { readStored } from './documents';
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
  const board = await dependencies
    .harness()
    .snapshot(BoardDoc, dependencies.root().id, dependencies.context);

  const id = ticketId(board, request.origin);
  const { item, runs } = id ? await readStored(dependencies, id) : { item: undefined, runs: [] };
  const run = runs.find((each) => each.key === request.run);
  const move = run?.move;
  const repository = run?.project ?? item?.sourceRepo;

  if (!move?.branch || move.url !== caller.url || !repository)
    return json(404, { error: `That isn't a run moving to ${caller.name}.` });

  if ((await repositoryIdentity(repository)) !== request.repository)
    return json(409, { error: 'That run works in another repository.' });

  return bundleReply(repository, move.branch, Boolean(request.full), dependencies.temp);
};
