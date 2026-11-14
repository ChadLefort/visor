import { Bone, lineWidth, range, skeleton, wave } from '@visor/ui/Skeleton';
import { ChevronRight } from 'lucide-react';
import type { FC } from 'react';

import { ConversationRowContent } from '@/web/conversation-list/ConversationRowContent';

type SidebarListSkeletonProps = {
  label: string;
  /** The list's heading, which is fixed, so it shows for real. Left out inside a list that has one. */
  heading?: string;
  /** Room for the button beside the heading, as Recent's, Tickets' and Projects' new one. */
  action?: boolean;
  /** A filter field above the list, as Chats and Tickets have. */
  search?: boolean;
  rows?: number;
  /** Room for the Show more under a list that shows only its first few, as Needs you does. */
  more?: boolean;
};

/** A sidebar list on its way: its heading and filter, then items with a key or date over a title. */
export const SidebarListSkeleton: FC<SidebarListSkeletonProps> = ({
  label,
  heading,
  action,
  search = true,
  rows = 4,
  more,
}) => (
  <div className="sidebar-list-skeleton" {...skeleton(label)}>
    {heading && (
      // The heading as SectionToggle draws it, open, so the real one lands on it exactly.
      <div className="ticket-heading">
        <span className="nav-heading ticket-heading-toggle" data-expanded={rows > 0 || undefined}>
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
    {rows > 0 && (
      <div className="ticket-list">
        {range(rows).map((row) => (
          <div key={row} className="ticket-item" style={wave(row)}>
            <ConversationRowContent
              header={
                <>
                  <span className="mono">
                    <Bone width={row % 2 ? 90 : 120} />
                  </span>
                </>
              }
              summary={
                <>
                  <Bone width={lineWidth(row + 2)} />
                </>
              }
            />
          </div>
        ))}
      </div>
    )}
    {more && (
      <span className="button button-quiet priority-more">
        <Bone width="6em" />
      </span>
    )}
  </div>
);
