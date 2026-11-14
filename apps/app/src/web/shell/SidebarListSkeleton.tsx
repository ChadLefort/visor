import { Bone, lineWidth, range, skeleton, wave } from '@visor/ui/Skeleton';
import { ChevronRight } from 'lucide-react';
import type { FC } from 'react';

import { ConversationRowContent } from '@/web/conversation-list/ConversationRowContent';

type SkeletonRowsProps = {
  rows: number;
  /** The list's classes, for a list that carries more than the sidebar's own, like Needs you's. */
  className?: string;
  /** Announces the rows as loading, for rows that stand on their own under a real list. */
  label?: string;
};

/** A sidebar list's rows on their way: a key or date beside a title, as the rows are laid out. */
export const SkeletonRows: FC<SkeletonRowsProps> = ({ rows, className = 'ticket-list', label }) => (
  <div className={className} {...(label ? skeleton(label) : {})}>
    {range(rows).map((row) => (
      <div key={row} className="ticket-item" style={wave(row)}>
        <ConversationRowContent
          header={
            <span className="mono">
              <Bone width={row % 2 ? 90 : 120} />
            </span>
          }
          summary={<Bone width={lineWidth(row + 2)} />}
        />
      </div>
    ))}
  </div>
);

/** A quiet button under a list, like Show more, whose words aren't known yet. */
export const SkeletonMore = () => (
  <span className="button button-quiet priority-more">
    <Bone width="6em" />
  </span>
);

type SidebarListSkeletonProps = {
  label: string;
  /** The list's heading, which is fixed, so it shows for real. Left out inside a list that has one. */
  heading?: string;
  /** Room for the button beside the heading, as Recent's, Tickets' and Projects' new one. */
  action?: boolean;
  /** Whether the heading shows its list open; it is while there are rows to show. */
  open?: boolean;
  /** A filter field above the list, as Chats and Tickets have. */
  search?: boolean;
  rows?: number;
  /** The room the list took when it last showed, which the rows keep to, empty space and all. */
  height?: number;
};

/** A sidebar list on its way: its heading and filter, then items with a key or date over a title. */
export const SidebarListSkeleton: FC<SidebarListSkeletonProps> = ({
  label,
  heading,
  action,
  search = true,
  rows = 4,
  open,
  height,
}) => (
  <div className="sidebar-list-skeleton" {...skeleton(label)}>
    {heading && (
      // The heading as SectionToggle draws it, so the real one lands on it exactly.
      <div className="ticket-heading">
        <span
          className="nav-heading ticket-heading-toggle"
          data-expanded={(open ?? rows > 0) || undefined}
        >
          <ChevronRight size={14} className="ticket-heading-chevron" aria-hidden="true" />
          {heading}
        </span>
        {action && (
          <div className="ticket-heading-actions">
            <span className="ticket-refresh" />
          </div>
        )}
      </div>
    )}
    {search && (
      <div className="search-field">
        <Bone width={17} height={17} className="bone-round" />
        <Bone width="45%" />
      </div>
    )}
    {height === undefined ? (
      rows > 0 && <SkeletonRows rows={rows} />
    ) : (
      <div className="sidebar-skeleton-room" style={{ height }}>
        {rows > 0 && <SkeletonRows rows={rows} />}
      </div>
    )}
  </div>
);
