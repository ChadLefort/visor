import { type FC, type ReactNode, useContext, useState } from 'react';
import {
  Dialog,
  type DialogProps,
  OverlayTriggerStateContext,
  Popover,
  type PopoverProps,
  SelectStateContext,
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

type SelectPopoverProps = Omit<PopoverProps, 'children'> & { title: string; children: ReactNode };

/**
 * A select's list: a popover, or a bottom sheet on a phone. It follows the select's own open state,
 * not that of a dialog the select sits in.
 */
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
