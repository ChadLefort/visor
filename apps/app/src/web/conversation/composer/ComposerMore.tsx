import { IMAGE_TYPES } from '@visor/shared/images/attachments';
import { IconButton } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { ImagePlus, Paperclip, Plus, SquareTerminal } from 'lucide-react';
import { type FC, Fragment, type RefObject, useRef, useState } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import type { ComposerPicker } from './composer-pickers';
import '@/web/runs/assets/toolbar.css';

type ComposerMoreProps = {
  /** Attaches files, or only images; off without it. */
  attach?: { files: boolean; onAttach: (files: File[]) => void };
  pickers: ComposerPicker[];
  shell?: { on: boolean; onToggle: () => void };
};

/**
 * A phone composer's +: attaching, the page's pickers, like linking, and shell mode, so the row
 * itself keeps to the field and Send.
 */
export const ComposerMore: FC<ComposerMoreProps> = (props) => {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<string>();
  const { attach, pickers, shell } = props;

  if (!attach && !pickers.length && !shell) return null;

  return (
    <>
      {attach && <AttachInput input={input} {...attach} />}
      {pickers.map(({ id, sheet }) => (
        <Fragment key={id}>
          {sheet({
            isOpen: open === id,
            onOpenChange: (opening) => setOpen(opening ? id : undefined),
          })}
        </Fragment>
      ))}
      <MenuTrigger>
        <IconButton label="Message options" className="composer-more">
          <Plus size={20} />
        </IconButton>
        <ResponsivePopover
          title="Message options"
          className="run-actions-popover composer-more-popover"
          placement="top start"
        >
          <MoreItems {...props} onAttach={() => input.current?.click()} onPick={setOpen} />
        </ResponsivePopover>
      </MenuTrigger>
    </>
  );
};

type MoreItemsProps = ComposerMoreProps & { onAttach: () => void; onPick: (id: string) => void };

const MoreItems: FC<MoreItemsProps> = ({ attach, onAttach, pickers, onPick, shell }) => (
  <Menu className="run-actions-menu composer-more-menu" aria-label="Message options">
    {attach && <AttachItem files={attach.files} onAction={onAttach} />}
    {pickers.map(({ id, label, icon: Icon, value }) => (
      <MenuItem
        key={id}
        id={id}
        textValue={value ? `${label}: ${value}` : label}
        onAction={() => onPick(id)}
      >
        <Icon size={16} aria-hidden="true" />
        <Text slot="label">{label}</Text>
        {value && (
          <Text slot="description" className="composer-more-value">
            {value}
          </Text>
        )}
      </MenuItem>
    ))}
    {shell && (
      <MenuItem id="shell" textValue="Shell mode" onAction={shell.onToggle}>
        <SquareTerminal size={16} aria-hidden="true" />
        <Text slot="label">Shell mode</Text>
        <Text slot="description" className="composer-more-value">
          {shell.on ? 'On' : 'Off'}
        </Text>
      </MenuItem>
    )}
  </Menu>
);

type AttachItemProps = { files: boolean; onAction: () => void };

const AttachItem: FC<AttachItemProps> = ({ files, onAction }) => {
  const label = files ? 'Attach files' : 'Attach images';
  const Icon = files ? Paperclip : ImagePlus;

  return (
    <MenuItem id="attach" textValue={label} onAction={onAction}>
      <Icon size={16} aria-hidden="true" />
      <Text slot="label">{label}</Text>
    </MenuItem>
  );
};

type AttachInputProps = NonNullable<ComposerMoreProps['attach']> & {
  input: RefObject<HTMLInputElement | null>;
};

// The system's file picker, which + opens; it stays mounted as the menu closes.
const AttachInput: FC<AttachInputProps> = ({ input, files, onAttach }) => (
  <input
    ref={input}
    type="file"
    hidden
    multiple
    accept={files ? undefined : IMAGE_TYPES.join(',')}
    onChange={(event) => {
      onAttach(Array.from(event.currentTarget.files ?? []));
      event.currentTarget.value = '';
    }}
  />
);
