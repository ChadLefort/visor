import type { FC, ReactNode } from 'react';

import { SectionToggle } from '@/web/shared/SectionToggle';

/** Whether a section is folded away, and how to fold or open it. */
export type SectionFold = { collapsed: boolean; listId: string; onToggle: () => void };

type SidebarHeadingProps = {
  label: string;
  count?: number;
  fold: SectionFold;
  className?: string;
  /** Buttons at the heading's end, like New chat. */
  actions?: ReactNode;
};

/** A sidebar list's heading, which folds the list away, with its count and any actions. */
export const SidebarHeading: FC<SidebarHeadingProps> = ({
  label,
  count,
  fold,
  className,
  actions,
}) => (
  <div className={className ? `ticket-heading ${className}` : 'ticket-heading'}>
    <SectionToggle
      label={label}
      count={count}
      collapsed={fold.collapsed}
      controls={fold.listId}
      onToggle={fold.onToggle}
    />
    {actions && <div className="ticket-heading-actions">{actions}</div>}
  </div>
);
