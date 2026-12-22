import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { PendingMessage } from '@visor/shared/chats/transcript';

import type { ConversationActions } from '../backend/actions';
import { useRun } from '../backend/useRun';
import type { DockList, DockRow } from '../dock/dock-list';
import { imageCount } from '../drafts/attachments';
import { useTakeBack } from './useTakeBack';

const SAYS_WHEN = 80;

const WHEN: Record<PendingMessage['mode'], string> = {
  steer: 'After the current step',
  followUp: 'After this turn',
};

const wordsOf = ({ text, images }: PendingMessage) =>
  [text.replaceAll(/\s+/g, ' ').trim(), images ? imageCount(images) : '']
    .filter(Boolean)
    .join(' · ');

export const useQueueList = (
  key: string,
  pending: readonly PendingMessage[],
  actions: ConversationActions,
  width: number,
): DockList | undefined => {
  const hex = useHex();
  const run = useRun();
  const takeBack = useTakeBack(key, actions);

  if (!pending.length) return undefined;

  const sendAll =
    pending.length > 1
      ? () => run(() => actions.sendAllNow(pending.map(({ id }) => id)))
      : undefined;

  const rows = pending.map((message): DockRow => {
    const { id, mode } = message;

    return {
      id: `queue:${id}`,
      mark: <span fg={hex.muted}>{icons.clock}</span>,
      cells: [
        { text: wordsOf(message), color: 'text', lit: true },
        ...(width >= SAYS_WHEN ? [{ text: WHEN[mode], color: 'muted' as const }] : []),
      ],
      moves: [
        {
          key: 'enter',
          label: 'Send now',
          run: () => run(() => actions.sendNow(id)),
          button: 'blue',
        },
        { key: 'x', label: 'Take back', run: () => takeBack(id), button: 'muted' },
        ...(sendAll ? [{ key: 'a', label: 'Send all now', run: sendAll }] : []),
      ],
    };
  });

  return { id: 'queue', open: true, rows };
};
