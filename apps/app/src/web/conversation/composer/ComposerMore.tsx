import { IconButton } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { Paperclip, Plus, SquareTerminal } from 'lucide-react';
import { Fragment, useRef, useState } from 'react';
import type { FC, RefObject } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import type { ComposerPicker } from './composer-pickers';
import '~/web/runs/assets/toolbar.css';

type ComposerMoreProps = {
  onAttach?: (files: File[]) => void;
  pickers: ComposerPicker[];
  shell?: { on: boolean; onToggle: () => void };
};

export const ComposerMore: FC<ComposerMoreProps> = (props) => {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<string>();
  const { onAttach, pickers, shell } = props;

  if (!onAttach && !pickers.length && !shell) return null;

  return (
    <>
      {onAttach && <AttachInput input={input} onAttach={onAttach} />}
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
          <MoreItems
            pickers={pickers}
            shell={shell}
            onAttach={onAttach && (() => input.current?.click())}
            onPick={setOpen}
          />
        </ResponsivePopover>
      </MenuTrigger>
    </>
  );
};

type MoreItemsProps = Pick<ComposerMoreProps, 'pickers' | 'shell'> & {
  onAttach?: () => void;
  onPick: (id: string) => void;
};

const MoreItems: FC<MoreItemsProps> = ({ onAttach, pickers, onPick, shell }) => (
  <Menu className="run-actions-menu composer-more-menu" aria-label="Message options">
    {onAttach && (
      <MenuItem id="attach" textValue="Attach files" onAction={onAttach}>
        <Paperclip size={16} aria-hidden="true" />
        <Text slot="label">Attach files</Text>
      </MenuItem>
    )}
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

type AttachInputProps = {
  onAttach: (files: File[]) => void;
  input: RefObject<HTMLInputElement | null>;
};

const AttachInput: FC<AttachInputProps> = ({ input, onAttach }) => (
  <input
    ref={input}
    type="file"
    hidden
    multiple
    onChange={(event) => {
      onAttach(Array.from(event.currentTarget.files ?? []));
      event.currentTarget.value = '';
    }}
  />
);
