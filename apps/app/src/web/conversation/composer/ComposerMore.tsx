import { IMAGE_TYPES } from '@visor/shared/images/attachments';
import { IconButton } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { Folder, ImagePlus, Link2, Paperclip, Plus, SquareTerminal } from 'lucide-react';
import { type FC, type RefObject, useRef } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import '@/web/runs/assets/toolbar.css';

type ComposerMoreProps = {
  /** Attaches files, or only images; off without it. */
  attach?: { files: boolean; onAttach: (files: File[]) => void };
  onLink?: () => void;
  /** Where a new chat works, which + names and opens the picker for. */
  folder?: { label: string; onOpen: () => void };
  shell?: { on: boolean; onToggle: () => void };
};

/**
 * A phone composer's +: attaching, linking, a new chat's folder and shell mode, so the row itself
 * keeps to the field and Send.
 */
export const ComposerMore: FC<ComposerMoreProps> = (props) => {
  const input = useRef<HTMLInputElement>(null);
  const { attach } = props;

  if (!Object.values(props).some(Boolean)) return null;

  return (
    <>
      {attach && <AttachInput input={input} {...attach} />}
      <MenuTrigger>
        <IconButton label="Message options" className="composer-more">
          <Plus size={20} />
        </IconButton>
        <ResponsivePopover
          title="Message options"
          className="run-actions-popover composer-more-popover"
          placement="top start"
        >
          <MoreItems {...props} onAttach={() => input.current?.click()} />
        </ResponsivePopover>
      </MenuTrigger>
    </>
  );
};

type MoreItemsProps = ComposerMoreProps & { onAttach: () => void };

const MoreItems: FC<MoreItemsProps> = ({ attach, onAttach, onLink, folder, shell }) => (
  <Menu className="run-actions-menu composer-more-menu" aria-label="Message options">
    {attach && <AttachItem files={attach.files} onAction={onAttach} />}
    {onLink && (
      <MenuItem id="link" textValue="Link a todo, event, ticket or pull request" onAction={onLink}>
        <Link2 size={16} aria-hidden="true" />
        <Text slot="label">Link a todo, event, ticket or pull request</Text>
      </MenuItem>
    )}
    {folder && (
      <MenuItem id="folder" textValue={`Folder: ${folder.label}`} onAction={folder.onOpen}>
        <Folder size={16} aria-hidden="true" />
        <Text slot="label">Folder</Text>
        <Text slot="description" className="composer-more-value">
          {folder.label}
        </Text>
      </MenuItem>
    )}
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
