import { useContext, useState } from 'react';
import type { FC, ReactNode } from 'react';
import {
  Dialog,
  OverlayTriggerStateContext,
  Popover,
  SelectStateContext,
} from 'react-aria-components';
import type { DialogProps, PopoverProps } from 'react-aria-components';

import { BottomSheet } from '../bottom-sheet/BottomSheet';
import { useIsMobile } from './useIsMobile';

type ResponsivePopoverProps = Omit<PopoverProps, 'children'> & {
  title: string;
  describedBy?: string;
} & (
    | { dialogClassName?: never; children: ReactNode }
    | { dialogClassName: string; children: DialogProps['children'] }
  );

export const ResponsivePopover: FC<ResponsivePopoverProps> = ({
  title,
  describedBy,
  children,
  dialogClassName,
  ...props
}) => {
  const isMobile = useIsMobile();
  const trigger = useContext(OverlayTriggerStateContext);
  const [localOpen, setLocalOpen] = useState(props.defaultOpen ?? false);

  if (!isMobile) {
    return (
      <Popover {...props}>
        {dialogClassName !== undefined ? (
          <Dialog className={dialogClassName} aria-label={title} aria-describedby={describedBy}>
            {children}
          </Dialog>
        ) : (
          children
        )}
      </Popover>
    );
  }

  const isOpen = props.isOpen ?? trigger?.isOpen ?? localOpen;

  const onOpenChange = (open: boolean) => {
    setLocalOpen(open);
    trigger?.setOpen(open);
    props.onOpenChange?.(open);
  };

  return (
    <BottomSheet
      title={title}
      describedBy={describedBy}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      contentClassName={dialogClassName}
    >
      {children}
    </BottomSheet>
  );
};

type SelectPopoverProps = Omit<PopoverProps, 'children'> & { title: string; children: ReactNode };

// Read SelectStateContext directly so an enclosing dialog's open state doesn't hijack the sheet.
export const ResponsiveSelectPopover: FC<SelectPopoverProps> = ({ title, children, ...props }) => {
  const isMobile = useIsMobile();
  const select = useContext(SelectStateContext);

  if (!isMobile || !select) return <Popover {...props}>{children}</Popover>;

  return (
    <BottomSheet title={title} isOpen={select.isOpen} onOpenChange={(open) => select.setOpen(open)}>
      {children}
    </BottomSheet>
  );
};
