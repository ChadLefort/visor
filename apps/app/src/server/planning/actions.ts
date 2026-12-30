import type { Tx } from '@earendil-works/pi-durable';
import type { PlanningSource } from '@visor/shared/todos/planning';

import { ownerOf } from '~/server/auth/owner';
import type { OwnerPrincipal } from '~/server/auth/principal';
import { linkEventConversation } from '~/server/calendar/actions';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { linkTodoConversation } from '~/server/todos/actions';

type PlanningLinkOptions = FeatureContext & {
  owner?: OwnerPrincipal;
};

export const planningLinker =
  (options: PlanningLinkOptions) => (source: PlanningSource, owner?: OwnerPrincipal) => {
    const principal = ownerOf(options, 'Sign in to manage linked context.', owner);
    const root = options.root();

    return (tx: Tx, key: string) =>
      source.kind === 'todo'
        ? linkTodoConversation(tx, root.id, source.id, principal, key)
        : linkEventConversation(tx, root.id, source.id, principal, key);
  };

export type PlanningLinker = ReturnType<typeof planningLinker>;
