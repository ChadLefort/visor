import { CHECK_STATE } from '@visor/shared/ci/checks';
import { linkTitle } from '@visor/shared/link-picker/offer';
import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { ChevronDown, Link2, Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button, Focusable } from 'react-aria-components';

import { CiStatusIcon } from '~/web/github/CiStatusIcon';
import { LinkPopover } from '~/web/link-picker/LinkPicker';

import type { LinkedItem, LinkedItems } from './linked-items';
import { LinkedRows } from './LinkedRows';
import { useItemMenu } from './useItemMenu';
import './assets/linked.css';

const named = (words: (string | undefined)[], joint: string) => words.filter(Boolean).join(joint);

const Mark: FC<{ item: LinkedItem }> = ({ item }) => {
  const { title, statusLabel, stage, icon, open } = item;
  const menu = useItemMenu(item);

  if (!open) return null;

  return (
    <span className="linked-mark" {...menu}>
      <TooltipTrigger>
        <Focusable>
          {open({
            className: 'linked-part',
            'aria-label': named([title, statusLabel], ', '),
            'data-stage': stage,
            children: icon,
          })}
        </Focusable>
        <Tooltip placement="bottom">{named([`Open ${title}`, statusLabel], ' · ')}</Tooltip>
      </TooltipTrigger>
    </span>
  );
};

type PartProps = { label: string; hint?: string; children: ReactNode; onPress: () => void };

const Part: FC<PartProps & { isExpanded?: boolean }> = ({
  label,
  hint = label,
  isExpanded,
  children,
  onPress,
}) => (
  <TooltipTrigger>
    <Button
      className="linked-part"
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={isExpanded}
      onPress={onPress}
    >
      {children}
    </Button>
    <Tooltip placement="bottom">{hint}</Tooltip>
  </TooltipTrigger>
);

type LinkedMenuProps = Pick<LinkedItems, 'menu' | 'picker'> & {
  onLeave: () => void;
  onPick: () => void;
};

const LinkedMenu: FC<LinkedMenuProps> = ({ menu, picker, onLeave, onPick }) => (
  <div className="linked-menu">
    {menu.map(({ title, items }) => (
      <section key={title} className="linked-group">
        <h3>{title}</h3>
        <LinkedRows items={items} label={title} onLeave={onLeave} />
      </section>
    ))}
    {picker && (
      <Button className="linked-row-open linked-more" onPress={onPick}>
        <span className="linked-row-icon">
          <Plus size={16} aria-hidden="true" />
        </span>
        Link something…
      </Button>
    )}
  </div>
);

type OverlayProps = { isExpanded: boolean; showMenu: () => void };

const Parts: FC<{ items: LinkedItems } & OverlayProps> = ({
  items: { ticket, pull, checks, menu, count },
  ...overlay
}) => {
  const first = (ticket ?? pull) ? undefined : menu[0]?.items[0];

  return (
    <>
      <Part
        label="Everything linked"
        hint="Everything linked to this conversation"
        isExpanded={overlay.isExpanded}
        onPress={overlay.showMenu}
      >
        <Link2 size={15} aria-hidden="true" />
      </Part>
      {ticket && <Mark item={ticket} />}
      {pull && <Mark item={pull} />}
      {checks && (
        <Part label={`Checks, ${CHECK_STATE[checks.state].label}`} onPress={checks.open}>
          <CiStatusIcon state={checks.state} />
        </Part>
      )}
      {first && (
        <Button className="linked-part linked-first" onPress={overlay.showMenu}>
          <span>{first.title}</span>
        </Button>
      )}
      <Part label={`${count} linked`} isExpanded={overlay.isExpanded} onPress={overlay.showMenu}>
        <span className="linked-count">{count}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </Part>
    </>
  );
};

export const LinkedPill: FC<{ items: LinkedItems }> = ({ items }) => {
  const { checks, menu, count, picker } = items;
  const pill = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<'menu' | 'picker'>();
  const isExpanded = open === 'menu';
  const close = () => setOpen(undefined);

  if (!count && !picker) return null;

  const closing = (isOpen: boolean) => {
    if (!isOpen) close();
  };

  return (
    <>
      <div
        ref={pill}
        className="linked-pill"
        role="group"
        aria-label="Linked"
        data-open={open !== undefined || undefined}
        data-empty={!count || undefined}
      >
        {count > 0 ? (
          <Parts items={items} isExpanded={isExpanded} showMenu={() => setOpen('menu')} />
        ) : (
          picker && (
            <Part label={linkTitle(picker.offer)} onPress={() => setOpen('picker')}>
              <Plus size={14} aria-hidden="true" />
              Link
            </Part>
          )
        )}
      </div>
      <ResponsivePopover
        title="Linked"
        className="run-actions-popover linked-popover"
        placement="bottom start"
        dialogClassName="picker-dialog"
        triggerRef={pill}
        isOpen={isExpanded}
        onOpenChange={closing}
      >
        <LinkedMenu menu={menu} picker={picker} onLeave={close} onPick={() => setOpen('picker')} />
      </ResponsivePopover>
      {picker && (
        <LinkPopover
          title={linkTitle(picker.offer)}
          placement="bottom start"
          triggerRef={pill}
          isOpen={open === 'picker'}
          onOpenChange={closing}
          search={picker}
        />
      )}
      {checks?.dialog}
    </>
  );
};
