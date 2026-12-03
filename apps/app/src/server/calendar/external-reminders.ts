import type { Context } from '@earendil-works/chord/context';
import { defineDoc } from '@earendil-works/pi-durable';
import { ExternalReminderSchema } from '@visor/shared/calendar/calendar';
import type { ExternalReminder, Reminder } from '@visor/shared/calendar/calendar';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';

import { ownerOf } from '~/server/auth/owner';
import type { OwnerPrincipal } from '~/server/auth/principal';
import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import type { FeatureContext } from '~/server/runtime/feature-context';

type StoredExternalReminder = {
  reminder: Reminder;
  at: string;
  owner: OwnerPrincipal;
};

export const ExternalRemindersDoc = defineDoc<{
  reminders: Record<string, StoredExternalReminder>;
}>({
  kind: 'durable.external-reminders',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ reminders: {} }),
});

// Reminders for events this long gone are dropped the next time one is set.
const KEEP_MS = 3 * 86_400_000;

type ExternalRemindersOptions = FeatureContext & {
  owner?: OwnerPrincipal;
  now?: () => number;
};

const readReminders = async (
  options: ExternalRemindersOptions,
  owner = options.owner,
  context = options.context,
) => {
  if (!owner) return {};

  const doc = await options.harness().snapshot(ExternalRemindersDoc, options.root().id, context);

  return Object.fromEntries(
    Object.entries(doc?.reminders ?? {}).flatMap(([id, stored]): [string, Reminder][] =>
      stored.owner.id === owner.id ? [[id, stored.reminder]] : [],
    ),
  );
};

const setReminder = async (
  options: ExternalRemindersOptions,
  input: ExternalReminder,
  owner: OwnerPrincipal | undefined,
  context: Context,
) => {
  const principal = ownerOf(options, 'Sign in to manage calendar reminders.', owner);
  const { id, reminder, at } = parseRequest(ExternalReminderSchema, input);
  const now = options.now?.() ?? Date.now();

  return options.root().commit(async (tx) => {
    const { reminders } = await tx.doc(ExternalRemindersDoc, options.root().id);

    if (reminders[id] && reminders[id].owner.id !== principal.id) {
      throw new WorkflowControlError('invalid-request', 'Calendar event not found.');
    }

    for (const [key, stored] of Object.entries(reminders)) {
      if (now - Date.parse(stored.at) > KEEP_MS) delete reminders[key];
    }

    if (reminder) reminders[id] = { reminder, at, owner: { ...principal } };
    else delete reminders[id];

    return { id, reminder };
  }, context);
};

export const createExternalReminders = (options: ExternalRemindersOptions) => ({
  read: (owner = options.owner, context = options.context) =>
    readReminders(options, owner, context),
  set: (input: ExternalReminder, owner?: OwnerPrincipal, context = options.context) =>
    setReminder(options, input, owner, context),
});

export type ExternalReminders = ReturnType<typeof createExternalReminders>;
