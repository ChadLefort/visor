import { Button } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { Plus } from 'lucide-react';
import { type FC, lazy, Suspense, useState } from 'react';
import { DialogTrigger, type PopoverProps } from 'react-aria-components';

import type { LinkSearchProps } from './LinkSearch';
import { type LinkOffer, listed, offered } from './offer';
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

/** "Link a chat", "Link an event, ticket or project": what the "+ Link" button does. */
const linkTitle = (offer: LinkOffer) => {
  const kinds = listed(
    offered(offer).map(({ one }) => one),
    'or',
  );

  return `Link ${/^[aeiou]/.test(kinds) ? 'an' : 'a'} ${kinds}`;
};

type LinkPickerProps = LinkSearchProps & {
  isDisabled?: boolean;
  /** The button's look where it sits: a chip in a chip row, a header button over a running chat. */
  className: string;
  placement: PopoverProps['placement'];
};

/**
 * The one way to link anything: a dashed "+ Link" that searches whatever its place can link,
 * whether that's a chat's tickets, pull requests, todos and events or an item's chats. It stays open
 * while each row links or unlinks.
 */
export const LinkPicker: FC<LinkPickerProps> = ({
  isDisabled,
  className,
  placement,
  ...search
}) => {
  const { offer } = search;
  const [open, setOpen] = useState(false);
  const title = linkTitle(offer);

  return (
    <DialogTrigger isOpen={open} onOpenChange={setOpen}>
      <Button
        className={`${className} link-picker-trigger`}
        aria-label={title}
        isDisabled={isDisabled}
      >
        <Plus size={14} aria-hidden="true" />
        <span>Link</span>
      </Button>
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
    </DialogTrigger>
  );
};
