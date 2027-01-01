import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { use } from 'react';
import type { FC, ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { PageActionsSlot, PageBarSlot, PageTitleSlot } from './page-bar-slot';
import './assets/page-bar.css';

type PageBarProps = {
  title: string;
  titleId?: string;
  children?: ReactNode;
  actions?: ReactNode;
};

export const PageBar: FC<PageBarProps> = ({ title, titleId, children, actions }) => {
  const slot = use(PageBarSlot);

  const bar = (
    <div
      className="page-bar"
      role="toolbar"
      aria-label={`${title} controls`}
      {...{ [VIM.pane]: true, [VIM.controls]: true }}
    >
      {children}
      {actions && <div className="page-bar-actions">{actions}</div>}
    </div>
  );

  return (
    <>
      {titleId && (
        <h1 id={titleId} className="sr-only">
          {title}
        </h1>
      )}
      {slot ? createPortal(bar, slot) : bar}
    </>
  );
};

export const PageTitle: FC<{ children: ReactNode }> = ({ children }) => {
  const slot = use(PageTitleSlot);

  return slot ? createPortal(children, slot) : children;
};

export const PageActions: FC<{ children: ReactNode }> = ({ children }) => {
  const slot = use(PageActionsSlot);

  return slot && createPortal(children, slot);
};
