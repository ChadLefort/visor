import type { ReactNode } from 'react';

import { Icon } from '../ui/Icon';

export const DetailHeader = ({
  title,
  subtitle,
  mark,
  back = 'Back to Home',
  onBack,
  children,
}: {
  title: string;
  subtitle?: string;
  /** What stands before the title, like the badge of the instance a chat is on. */
  mark?: ReactNode;
  /** What the back button says, for a screen that doesn't go back to Home. */
  back?: string;
  onBack: () => void;
  children?: ReactNode;
}) => (
  <header className="detail-header">
    <button type="button" className="icon-button" aria-label={back} onClick={onBack}>
      <Icon name="back" />
    </button>
    {mark}
    <div className="detail-title">
      <h1>{title}</h1>
      {subtitle && <span>{subtitle}</span>}
    </div>
    <div className="detail-header-end">{children}</div>
  </header>
);
