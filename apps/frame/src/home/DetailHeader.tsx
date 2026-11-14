import type { ReactNode } from 'react';

import { Icon } from '../ui/Icon';

export const DetailHeader = ({
  title,
  subtitle,
  back = 'Back to Home',
  onBack,
  children,
}: {
  title: string;
  subtitle?: string;
  /** What the back button says, for a screen that doesn't go back to Home. */
  back?: string;
  onBack: () => void;
  children?: ReactNode;
}) => (
  <header className="detail-header">
    <button type="button" className="icon-button" aria-label={back} onClick={onBack}>
      <Icon name="back" />
    </button>
    <div className="detail-title">
      <h1>{title}</h1>
      {subtitle && <span>{subtitle}</span>}
    </div>
    <div className="detail-header-end">{children}</div>
  </header>
);
