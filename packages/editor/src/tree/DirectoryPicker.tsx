import type { CodeDirectory } from '@visor/shared/code/code';
import { Button } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { ChevronDown } from 'lucide-react';
import { useEffect } from 'react';
import type { FC } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { workspace } from '../workspace/store';
import './assets/directory-picker.css';

type DirectoryPickerProps = {
  directories: CodeDirectory[];
  value: string;
  onChange: (directory: string) => void;
};

export const DirectoryPicker: FC<DirectoryPickerProps> = ({ directories, value, onChange }) => {
  const current = directories.find((directory) => directory.path === value);
  const label = current && `${current.name} · ${current.detail}`;

  // oxlint-disable-next-line visor/comments
  // Kept for the picker's bone while the directories load next time.
  useEffect(() => {
    if (label && workspace.getState().folderLabel !== label) {
      workspace.setState({ folderLabel: label });
    }
  }, [label]);

  return (
    <div className="code-folder-select">
      <MenuTrigger>
        <Button
          className="select-trigger code-folder-trigger"
          aria-label={label ? `Directory: ${label}` : 'Directory'}
        >
          <span className="code-folder-name">{label}</span>
          <ChevronDown size={16} aria-hidden="true" />
        </Button>
        <ResponsivePopover title="Directory" className="popover code-folder-popover">
          <Menu
            aria-label="Directory"
            items={directories}
            selectionMode="single"
            disallowEmptySelection
            selectedKeys={[value]}
            onAction={(key) => {
              if (typeof key === 'string' && key !== value) onChange(key);
            }}
          >
            {(directory) => (
              <MenuItem
                id={directory.path}
                textValue={directory.name}
                className="code-folder-option"
              >
                <Text slot="label">{directory.name}</Text>
                <Text slot="description">{directory.detail}</Text>
              </MenuItem>
            )}
          </Menu>
        </ResponsivePopover>
      </MenuTrigger>
    </div>
  );
};
