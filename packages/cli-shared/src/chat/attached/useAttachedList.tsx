import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { CodeComment } from '@visor/shared/code/comments';
import { commentChipLabel } from '@visor/shared/code/review';

import type { DockList, DockRow } from '../dock/dock-list';
import { useChat } from '../screen/store';
import { NOTHING_ATTACHED } from './attached';

const oneLine = (text: string) => text.replaceAll(/\s+/g, ' ').trim();

export const useAttachedList = (key: string): DockList | undefined => {
  const hex = useHex();
  const { quote, comments } = useChat((state) => state.attached[key]) ?? NOTHING_ATTACHED;
  const dropQuote = useChat((state) => state.dropQuote);
  const dropComment = useChat((state) => state.dropComment);
  const edit = useChat((state) => state.edit);

  if (!quote && !comments.length) return undefined;

  const quoted = (text: string): DockRow => {
    const remove = () => dropQuote(key);

    return {
      id: 'quote',
      mark: <span fg={hex.primary}>❝</span>,
      cells: [{ text: oneLine(text), color: 'text', lit: true }],
      buttons: [{ label: 'Remove', run: remove }],
      keys: { x: remove },
      tips: [{ key: 'x', label: 'Remove', run: remove }],
    };
  };

  const commented = (comment: CodeComment): DockRow => {
    const { id, note = '' } = comment;
    const change = () => edit({ what: 'comment', id, on: comment }, note);
    const remove = () => dropComment(key, id);

    return {
      id: `comment:${id}`,
      mark: <span fg={hex.info}>{icons.chat}</span>,
      cells: [
        { text: commentChipLabel(comment).split('/').at(-1) ?? '', color: 'info' },
        { text: oneLine(note), color: 'text', lit: true },
      ],
      buttons: [
        { label: 'Edit', color: 'blue', run: change },
        { label: 'Remove', run: remove },
      ],
      open: change,
      keys: { x: remove },
      tips: [
        { key: 'enter', label: 'Edit', run: change },
        { key: 'x', label: 'Remove', run: remove },
      ],
    };
  };

  return {
    id: 'attached',
    title: 'Goes with your next message',
    open: true,
    tips: [],
    rows: [...(quote ? [quoted(quote)] : []), ...comments.map(commented)],
  };
};
