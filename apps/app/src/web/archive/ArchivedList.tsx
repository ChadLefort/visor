import { useInfiniteQuery } from '@tanstack/react-query';
import { type Ticket } from '@visor/shared/types';
import { Button, IconButton } from '@visor/ui/controls';
import { displayTime } from '@visor/ui/display-time';
import { toast } from '@visor/ui/toast';
import { ArchiveRestore } from 'lucide-react';
import { type FC, useEffect } from 'react';

import { ConversationList } from '@/web/conversation-list/ConversationList';
import { mutateWithRetry } from '@/web/shared/mutate-with-retry';
import { SectionToggle } from '@/web/shared/SectionToggle';
import { LocalRow } from '@/web/tickets/PriorityList';

import { archivedListOptions, useArchiveConversations } from './archive';
import './assets/archive.css';

const Unarchive: FC<{ item: Ticket }> = ({ item }) => {
  const archive = useArchiveConversations();

  return (
    <span className="row-trailing" title={`Archived ${displayTime(item.archivedAt ?? '')}`}>
      <IconButton
        label={`Unarchive ${item.summary}`}
        isDisabled={archive.isPending}
        onPress={() =>
          mutateWithRetry(
            archive.mutate,
            [{ key: item.key, archived: false }],
            `Couldn't unarchive ${item.summary}`,
          )
        }
      >
        <ArchiveRestore size={17} aria-hidden="true" />
      </IconButton>
    </span>
  );
};

/** Whether a section is folded away, and how to fold or open it. */
export type SectionFold = { collapsed: boolean; listId: string; onToggle: () => void };

type ArchivedListProps = {
  /** How many there are, from the dashboard, which the heading shows before any is read. */
  count: number;
  fold: SectionFold;
  /** Tickets only, for the Board. */
  kind?: 'tickets';
  selected: string;
  onSelect: (key: string) => void;
};

/**
 * Archived conversations, folded away until opened, then read 50 at a time: Show more after the
 * last row reads the next 50, and goes once there are no more.
 */
export const ArchivedList: FC<ArchivedListProps> = ({ count, fold, kind, selected, onSelect }) => {
  const { collapsed, listId, onToggle } = fold;
  const list = useInfiniteQuery({ ...archivedListOptions(kind), enabled: !collapsed && count > 0 });
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];

  // The first page failing leaves the section empty, so the toast says so and offers it again.
  const failed = list.isError && !list.data ? list.error : undefined;
  const { refetch } = list;

  useEffect(() => {
    if (failed)
      toast.error("Couldn't read archived conversations", {
        id: 'archived-list',
        error: failed,
        retry: () => void refetch(),
      });
  }, [failed, refetch]);

  const showMore = () => {
    void list.fetchNextPage().then((result) => {
      if (result.isFetchNextPageError)
        toast.error("Couldn't show more archived conversations", {
          error: result.error,
          retry: showMore,
        });
    });
  };

  if (!count) return null;

  return (
    <>
      <div className="ticket-heading">
        <SectionToggle
          label="Archived"
          count={count}
          collapsed={collapsed}
          controls={listId}
          onToggle={onToggle}
        />
      </div>
      <ConversationList
        id={listId}
        className="ticket-list priority-list"
        aria-label={kind ? 'Archived tickets' : 'Archived conversations'}
        hidden={collapsed}
        selected={selected}
      >
        {/* The rows wait until it's opened, since the list only grows. */}
        {!collapsed &&
          items.map((item) => (
            <LocalRow
              key={item.key}
              item={item}
              selected={selected}
              onSelect={onSelect}
              trailing={<Unarchive item={item} />}
            />
          ))}
      </ConversationList>
      {!collapsed && list.hasNextPage && (
        <Button
          className="button button-quiet archived-more"
          isDisabled={list.isFetchingNextPage}
          onPress={showMore}
        >
          Show more
        </Button>
      )}
    </>
  );
};
