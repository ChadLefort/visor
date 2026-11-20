import { IMAGE_TYPES } from '@visor/shared/images/attachments';
import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';
import { IconButton } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { Bot, ChevronRight, ImagePlus, Link2, Paperclip, Plus, SquareTerminal } from 'lucide-react';
import { type FC, type RefObject, useRef } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { AccountLimitsContent } from '@/web/runs/statusline/AccountLimits';
import '@/web/runs/assets/toolbar.css';

export type ComposerUsage = { usage?: ProviderUsageSnapshot; unavailableReason: string };

type ComposerMoreProps = {
  /** Attaches files, or only images; off without it. */
  attach?: { files: boolean; onAttach: (files: File[]) => void };
  onLink?: () => void;
  shell?: { on: boolean; onToggle: () => void };
  model?: { name: string; detail?: string; onOpen: () => void };
  usage?: ComposerUsage;
};

/**
 * A phone composer's +: attaching, linking, shell mode and the model, with the account's usage at
 * its foot, so the row itself keeps to the field and Send.
 */
export const ComposerMore: FC<ComposerMoreProps> = (props) => {
  const input = useRef<HTMLInputElement>(null);
  const { attach, usage } = props;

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
          {usage && (
            <div
              className="limits-dialog composer-more-usage"
              role="group"
              aria-label="Account usage"
            >
              <AccountLimitsContent {...usage} />
            </div>
          )}
        </ResponsivePopover>
      </MenuTrigger>
    </>
  );
};

type MoreItemsProps = ComposerMoreProps & { onAttach: () => void };

const MoreItems: FC<MoreItemsProps> = ({ attach, onAttach, onLink, shell, model }) => (
  <Menu className="run-actions-menu composer-more-menu" aria-label="Message options">
    {attach && <AttachItem files={attach.files} onAction={onAttach} />}
    {onLink && (
      <MenuItem id="link" textValue="Link a todo, event, ticket or pull request" onAction={onLink}>
        <Link2 size={16} aria-hidden="true" />
        <Text slot="label">Link a todo, event, ticket or pull request</Text>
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
    {model && <ModelItem {...model} />}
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

const ModelItem: FC<NonNullable<ComposerMoreProps['model']>> = ({ name, detail, onOpen }) => (
  <MenuItem
    id="model"
    textValue={`Model: ${name}`}
    aria-label={`Model: ${name}${detail ? `, ${detail}` : ''}`}
    onAction={onOpen}
  >
    <Bot size={16} aria-hidden="true" />
    <Text slot="label" className="composer-more-model">
      {name}
    </Text>
    {detail && (
      <Text slot="description" className="composer-more-value">
        {detail}
      </Text>
    )}
    <ChevronRight size={16} aria-hidden="true" />
  </MenuItem>
);
