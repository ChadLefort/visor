import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { CodeComment } from '@visor/shared/code/comments';
import { commentChipLabel } from '@visor/shared/code/review';

import type { DockList, DockRow } from '../dock/dock-list';
import { NOTHING_ATTACHED } from '../drafts/attached';
import { useChat } from '../screen/store';

const oneLine = (text: string) => text.replaceAll(/\s+/g, ' ').trim();

const QUOTE = 'quote';

const commentRow = ({ id }: CodeComment) => `comment:${id}`;

const useRemove = (ids: readonly string[]) => {
  const select = useChat((state) => state.select);

  return (row: string, drop: () => void) => () => {
    const at = ids.indexOf(row);
    const beside = ids[at + 1] ?? ids[at - 1];

    drop();

    if (beside) select('dock', beside);
  };
};

export const useAttachedList = (ticket: Ticket): DockList | undefined => {
  const { key } = ticket;
  const hex = useHex();
  const { quote, comments } = useChat((state) => state.attached[key]) ?? NOTHING_ATTACHED;
  const dropQuote = useChat((state) => state.dropQuote);
  const dropComment = useChat((state) => state.dropComment);
  const edit = useChat((state) => state.edit);

  const ids = [...(quote ? [QUOTE] : []), ...comments.map(commentRow)];
  const remove = useRemove(ids);

  if (!quote && !comments.length) return undefined;

  const quoted = (text: string): DockRow => ({
    id: QUOTE,
    mark: <span fg={hex.primary}>❝</span>,
    cells: [{ text: oneLine(text), color: 'text', lit: true }],
    moves: [
      { key: 'x', label: 'Remove', run: remove(QUOTE, () => dropQuote(key)), button: 'muted' },
    ],
  });

  const commented = (comment: CodeComment): DockRow => {
    const { id, note = '' } = comment;
    const row = commentRow(comment);
    const back = { pane: 'dock' } as const;
    const change = () => edit({ what: 'comment', id, on: comment, to: ticket, back }, note);

    return {
      id: row,
      mark: <span fg={hex.info}>{icons.chat}</span>,
      cells: [
        { text: commentChipLabel(comment).split('/').at(-1) ?? '', color: 'info' },
        { text: oneLine(note), color: 'text', lit: true },
      ],
      moves: [
        { key: 'enter', label: 'Edit', run: change, button: 'blue' },
        { key: 's', label: 'Send review', run: () => edit({ what: 'review', back }) },
        {
          key: 'x',
          label: 'Remove',
          run: remove(row, () => dropComment(key, id)),
          button: 'muted',
        },
      ],
    };
  };

  return {
    id: 'attached',
    title: 'Goes with your next message',
    open: true,
    rows: [...(quote ? [quoted(quote)] : []), ...comments.map(commented)],
  };
};
