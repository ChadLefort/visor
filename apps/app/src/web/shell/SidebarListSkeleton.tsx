import { Bone, lineWidth, range, skeleton, wave } from '@visor/ui/feedback/Skeleton';
import { ChevronRight } from 'lucide-react';
import type { FC } from 'react';

import { ConversationRowContent } from '~/web/conversation-list/ConversationRowContent';

type SkeletonRowsProps = {
  rows: number;
  className?: string;
  label?: string;
};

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

export const SkeletonMore = () => (
  <span className="button button-quiet priority-more">
    <Bone width="6em" />
  </span>
);

type SidebarListSkeletonProps = {
  label: string;
  heading?: string;
  action?: boolean;
  open?: boolean;
  search?: boolean;
  rows?: number;
  height?: number;
};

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
      <div className="ticket-heading" data-list-heading>
        <span
          className="nav-heading ticket-heading-toggle"
          data-list-toggle
          data-expanded={(open ?? rows > 0) || undefined}
        >
          <ChevronRight size={14} className="ticket-heading-chevron" aria-hidden="true" />
          {heading}
        </span>
        {action && (
          <div className="ticket-heading-actions" data-list-actions>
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
