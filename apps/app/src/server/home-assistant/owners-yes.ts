import type { Context } from '@earendil-works/chord/context';
import { defineDoc } from '@earendil-works/pi-durable';
import type { ConversationId, EntryRecord, ToolExecutionApi, Tx } from '@earendil-works/pi-durable';
import { SEND_ENTRY, SendEntrySchema } from '@visor/shared/composer/send-notes';
import { parseVoiceMessage } from '@visor/shared/speech/speech';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { requireItem, WORKFLOW_ENTRY } from '~/server/workflow/documents';
import { readWords } from '~/server/workflow/owners-word';

import type { Guarded, ServiceCall } from './guarded';

const ANSWER_WITHIN_MS = 5 * 60_000;
const PAGE = 50;

type Calls = { message: string; calls: string[] };

const HeldCallsDoc = defineDoc<{ held?: Calls & { at: number }; allowed?: Calls }>({
  kind: 'durable.held-home-calls',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({}),
});

const lastMessages = async (tx: Tx, conversationId: ConversationId) => {
  const found: EntryRecord[] = [];
  let page = await tx.scanEntries({ conversationId, order: 'descending' }, PAGE);

  for (;;) {
    found.push(...page.items.filter(({ kind }) => kind === SEND_ENTRY || kind === WORKFLOW_ENTRY));

    if (found.length > 1 || !page.next) return found;

    page = await tx.scanEntries({ conversationId, order: 'descending' }, PAGE, page.next);
  }
};

const spokenIn = (entry: EntryRecord | undefined) =>
  entry?.kind === SEND_ENTRY &&
  SendEntrySchema.parse(entry.data).messages.some(
    ({ text, note }) => note?.spoken === true || parseVoiceMessage(text) !== undefined,
  );

const ask = (guarded: readonly Guarded[]) =>
  `Held, nothing has changed. This reaches ${guarded.map(({ name }) => name).join(' and ')}, and speech is misheard, so Visor waits for the owner's yes. End your turn with one short question that names it, like "Unlock the front door?", and make this same call again once they say yes.`;

export const requireOwnersYes = async (
  api: Pick<ToolExecutionApi, 'commit' | 'now'>,
  owner: ConversationId,
  { domain, service }: ServiceCall,
  findGuarded: () => Promise<Guarded[]>,
  context: Context,
) => {
  const spoken = await api.commit(async (tx) => {
    const { origin } = await requireItem(tx, owner);

    return origin === 'voice' || spokenIn((await lastMessages(tx, owner))[0]);
  }, context);

  if (!spoken) return;

  const guarded = await findGuarded();

  if (!guarded.length) return;

  const call = [`${domain}.${service}`, ...guarded.map(({ id }) => id)].join(' ');

  const answered = await api.commit(async (tx) => {
    const [latest, before] = await lastMessages(tx, owner);
    const word = (await readWords(tx, await requireItem(tx, owner))).owner;
    const doc = await tx.doc(HeldCallsDoc, owner);
    const { held } = doc;
    const now = api.now();
    const message = String(latest?.id);

    if (
      held?.message === String(before?.id) &&
      now - held.at < ANSWER_WITHIN_MS &&
      (spokenIn(latest) || (word?.at ?? 0) >= held.at)
    ) {
      doc.allowed = { message, calls: held.calls };
      delete doc.held;
    }

    const allowed = doc.allowed?.message === message ? doc.allowed.calls : [];

    if (allowed.includes(call)) {
      doc.allowed = { message, calls: allowed.filter((each) => each !== call) };

      return true;
    }

    const asked = doc.held?.message === message ? doc.held.calls : [];

    doc.held = { message, at: now, calls: [...new Set([...asked, call])] };

    return false;
  }, context);

  if (!answered) throw new Error(ask(guarded));
};
