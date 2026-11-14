import { Bone, lineWidth, range, skeleton, wave } from '@visor/ui/Skeleton';
import type { FC } from 'react';

import { ConversationRowContent } from '@/web/conversation-list/ConversationRowContent';

type SidebarListSkeletonProps = {
  label: string;
  /** The list's heading, which is fixed, so it shows for real. Left out inside a list that has one. */
  heading?: string;
  /** A filter field above the list, as Chats and Tickets have. */
  search?: boolean;
  rows?: number;
};

/** A sidebar list on its way: its heading and filter, then items with a key or date over a title. */
export const SidebarListSkeleton: FC<SidebarListSkeletonProps> = ({
  label,
  heading,
  search = true,
  rows = 4,
}) => (
  <div className="sidebar-list-skeleton" {...skeleton(label)}>
    {heading && (
      <div className="ticket-heading">
        <span className="nav-heading">{heading}</span>
      </div>
    )}
    {search && (
      <div className="search-field">
        <Bone width={17} height={17} className="bone-round" />
        <Bone width="45%" />
      </div>
    )}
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
  </div>
);
