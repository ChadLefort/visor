import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Conversation } from '@earendil-works/pi-durable';
import type { LocalTaskInput } from '@visor/shared/tasks/local-tasks';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { FIXTURE_OWNER } from '~/server/runtime/application.fixture';

import { addLocalTask } from './actions';

/** A local task as Start in a project stores one, before it runs. */
export const storeLocalTask = (
  app: { root: Conversation },
  input: LocalTaskInput,
  owner: OwnerPrincipal = FIXTURE_OWNER,
) => app.root.commit((tx) => addLocalTask(tx, app.root.id, input, owner), BACKGROUND_CONTEXT);
