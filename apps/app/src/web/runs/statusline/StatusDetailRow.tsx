import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

type DetailRowProps = {
  icon: LucideIcon;
  label: string;
  tone?: string;
  /** Colors the icon, like the context gauge's fill. */
  color?: string;
  children: ReactNode;
};

export const DetailRow = ({ icon: Icon, label, tone, color, children }: DetailRowProps) => (
  <div className="status-detail" data-tone={tone}>
    <Icon size={16} aria-hidden="true" style={{ color }} />
    <dt>{label}</dt>
    <dd>{children}</dd>
  </div>
);
