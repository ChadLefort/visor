import type { LucideIcon } from 'lucide-react';
import type { FC, ReactNode } from 'react';

type GitEmptyProps = { icon: LucideIcon; title: string; children: ReactNode };

/** A Git tab with nothing to show: what's missing, why, and any way on. */
export const GitEmpty: FC<GitEmptyProps> = ({ icon: Icon, title, children }) => (
  <div className="git-empty">
    <Icon size={16} aria-hidden="true" />
    <div>
      <h3>{title}</h3>
      {children}
    </div>
  </div>
);
