import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import type { FC, ReactNode } from 'react';

type TodoTipProps = { anchor: HTMLElement | null; open: boolean; children: ReactNode };

export const TodoTip: FC<TodoTipProps> = ({ anchor, open, children }) => (
  <TooltipTrigger isOpen={open}>
    <Tooltip triggerRef={{ current: anchor }}>{children}</Tooltip>
  </TooltipTrigger>
);
