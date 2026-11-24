import { Button } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { Plus } from 'lucide-react';
import { type FC, lazy, Suspense } from 'react';
import { DialogTrigger, type PopoverProps } from 'react-aria-components';

import type { LinkSearchProps } from './LinkSearch';
import { linkTitle } from './offer';
import '@/web/runs/assets/toolbar.css';
import './assets/link-picker.css';

// As tall as the app's menus get (`.popover`), or the room the window has, whichever is less. React
// Aria writes the room as the popover's own max-height, so a cap in CSS alone would lose to it.
const MENU_HEIGHT = 400;

// The search and what it reads load when the picker first opens, which keeps them out of the
// first page load.
const LinkSearch = lazy(() =>
  import('./LinkSearch').then((module) => ({ default: module.LinkSearch })),
);

type LinkPickerProps = LinkSearchProps & {
  isDisabled?: boolean;
  className: string;
  placement: PopoverProps['placement'];
};

/** A dashed "+ Link" that searches whatever its place can link, and stays open while each row links or unlinks. */
export const LinkPicker: FC<LinkPickerProps> = ({
  isDisabled,
  className,
  placement,
  ...search
}) => {
  const title = linkTitle(search.offer);

  return (
    <DialogTrigger>
      <Button
        className={`${className} link-picker-trigger`}
        aria-label={title}
        isDisabled={isDisabled}
      >
        <Plus size={14} aria-hidden="true" />
        <span>Link</span>
      </Button>
      <LinkPopover title={title} placement={placement} search={search} />
    </DialogTrigger>
  );
};

type LinkPopoverProps = Pick<LinkPickerProps, 'placement'> & {
  title: string;
  search: LinkSearchProps;
};

const LinkPopover: FC<LinkPopoverProps> = ({ title, placement, search }) => (
  <ResponsivePopover
    title={title}
    className="run-actions-popover link-picker-popover"
    placement={placement}
    maxHeight={MENU_HEIGHT}
    dialogClassName="picker-dialog"
  >
    <Suspense fallback={<p className="picker-note">Searching…</p>}>
      <LinkSearch {...search} />
    </Suspense>
  </ResponsivePopover>
);

type LinkSheetProps = LinkSearchProps & { isOpen: boolean; onOpenChange: (open: boolean) => void };

export const LinkSheet: FC<LinkSheetProps> = ({ isOpen, onOpenChange, ...search }) => (
  <DialogTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
    <LinkPopover title={linkTitle(search.offer)} placement="top" search={search} />
  </DialogTrigger>
);
