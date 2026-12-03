import type { Tx } from '@earendil-works/pi-durable';
import { parseRequest } from '@visor/shared/responses';
import { PlanningSourceSchema } from '@visor/shared/todos/planning';
import type { PlanningSource } from '@visor/shared/todos/planning';

import { ownerOf } from '~/server/auth/owner';
import type { OwnerPrincipal } from '~/server/auth/principal';
import { linkEventConversation } from '~/server/calendar/actions';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { linkTodoConversation } from '~/server/todos/actions';

type PlanningActionOptions = FeatureContext & {
  owner?: OwnerPrincipal;
};

/**
 * Links a chat to its todo or event inside the commit that admits it, so the link exists exactly
 * when the chat does. A missing source or a full link list stops admission.
 */
const linkAdmittedChat = (
  options: PlanningActionOptions,
  input: PlanningSource,
  owner: OwnerPrincipal | undefined,
) => {
  const source = parseRequest(PlanningSourceSchema, input);
  const principal = ownerOf(options, 'Sign in to manage linked context.', owner);
  const root = options.root();

  return (tx: Tx, key: string) =>
    source.kind === 'todo'
      ? linkTodoConversation(tx, root.id, source.id, principal, key)
      : linkEventConversation(tx, root.id, source.id, principal, key);
};

export const createPlanningActions = (options: PlanningActionOptions) => ({
  linkAdmittedChat: (source: PlanningSource, owner?: OwnerPrincipal) =>
    linkAdmittedChat(options, source, owner),
});

export type PlanningActions = ReturnType<typeof createPlanningActions>;
