import { useNavigationSheet } from '@visor/ui/responsive/navigation-sheet';
import type { FC, RefObject } from 'react';

import { codeGrid, FILE_TREE_ID } from './file-tree';

type CodeSidebarProps = {
  children?: React.ReactNode;
  ref?: RefObject<HTMLDivElement | null>;
};

export const CodeSidebar: FC<CodeSidebarProps> = ({ children, ref }) => (
  <div ref={ref} id={FILE_TREE_ID} className="diff-file-tree-pane code-tree-pane">
    {children}
  </div>
);

export const CodeNavigationToolbar: FC = () => (
  <div className="code-toolbar">{useNavigationSheet()}</div>
);

type CodeNavigationStateProps = { children: React.ReactNode };

export const CodeNavigationState: FC<CodeNavigationStateProps> = ({ children }) => (
  <div ref={codeGrid} className="diff-content code-content code-navigation-state">
    <CodeSidebar />
    <span />
    <div className="code-file-pane" data-code-file-pane>
      {children}
    </div>
  </div>
);
