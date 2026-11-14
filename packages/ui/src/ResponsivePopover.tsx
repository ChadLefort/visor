import { type FC, type ReactNode, useContext, useState } from 'react';
import {
  Dialog,
  type DialogProps,
  OverlayTriggerStateContext,
  Popover,
  type PopoverProps,
} from 'react-aria-components';

import { BottomSheet } from './bottom-sheet/BottomSheet';
import { useIsMobile } from './useIsMobile';

type ResponsivePopoverProps = Omit<PopoverProps, 'children'> & {
  title: string;
  /** Ids of what describes the dialog, like a warning at its top. */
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
