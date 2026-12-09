import { noop, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { IconButton } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import type { FC, ReactNode } from 'react';
import { DialogTrigger } from 'react-aria-components';

type PickerPopoverProps = {
  label: string;
  icon: ReactNode;
  // oxlint-disable-next-line visor/comments -- gh is slow to answer
  /** The list takes a gh call, so it starts reading as the pointer or focus arrives. */
  prefetch: (client: QueryClient) => Promise<unknown>;
  children: ReactNode;
};

export const PickerPopover: FC<PickerPopoverProps> = ({ label, icon, prefetch, children }) => {
  const client = useQueryClient();
  const start = () => void prefetch(client).catch(noop);

  return (
    <DialogTrigger>
      <IconButton
        label={label}
        className="aside-heading-action"
        onHoverStart={start}
        onFocus={start}
      >
        {icon}
      </IconButton>
      <ResponsivePopover
        title={label}
        className="run-actions-popover"
        placement="bottom end"
        dialogClassName="picker-dialog"
      >
        {children}
      </ResponsivePopover>
    </DialogTrigger>
  );
};
