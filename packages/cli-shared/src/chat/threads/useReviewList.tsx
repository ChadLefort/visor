import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationDirectory } from '@visor/shared/code/file-mentions';
import { reviewFiles } from '@visor/shared/comment-threads/open-threads';
import type { ReviewFile } from '@visor/shared/comment-threads/open-threads';

import type { DockList } from '../dock/dock-list';
import { OPENS } from '../dock/dock-list';
import { useChat } from '../screen/store';
import { useThreads } from './useThreads';

const openThreads = (count: number) => `${count} open ${count === 1 ? 'thread' : 'threads'}`;

export const useReviewList = (ticket: Ticket, scope: string): DockList | undefined => {
  const hex = useHex();
  const openDiff = useChat((state) => state.openDiff);
  const comments = useThreads(conversationDirectory(ticket));
  const files = reviewFiles(ticket.key, comments);

  if (!files.length) return undefined;

  const open = ({ id, file }: ReviewFile) => {
    const sent = comments.sent.find(({ comment }) => comment.id === id)?.comment;

    openDiff({ scope: sent?.scope ?? scope, commit: sent?.commit, path: file, card: id });
  };

  return {
    id: 'review',
    title: 'Review',
    detail: openThreads(files.reduce((sum, { threads }) => sum + threads, 0)),
    open: true,
    rows: files.map((review) => ({
      id: `review:${review.file}`,
      mark: <span fg={hex.info}>{icons.chat}</span>,
      cells: [{ text: `${review.file}:${review.line}`, color: 'text', lit: true }],
      end: [
        { text: openThreads(review.threads), color: 'muted' },
        { ...OPENS, text: ` ${OPENS.text}` },
      ],
      moves: [{ key: 'enter', label: 'Open', run: () => open(review) }],
    })),
  };
};
