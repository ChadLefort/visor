import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import type { FC, ReactNode, RefObject } from 'react';

type TodoTipProps = { anchor: RefObject<HTMLElement | null>; open: boolean; children: ReactNode };

export const TodoTip: FC<TodoTipProps> = ({ anchor, open, children }) =>
  open ? (
    <TooltipTrigger isOpen>
      <Tooltip triggerRef={anchor}>{children}</Tooltip>
    </TooltipTrigger>
  ) : null;
