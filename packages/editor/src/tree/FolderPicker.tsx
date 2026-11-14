import type { CodeFolder } from '@visor/shared/code/code';
import { Button } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import './assets/folder-picker.css';

type FolderPickerProps = {
  folders: CodeFolder[];
  value: string;
  onChange: (folder: string) => void;
};

export const FolderPicker: FC<FolderPickerProps> = ({ folders, value, onChange }) => {
  const current = folders.find((folder) => folder.path === value);

  return (
    <div className="code-folder-select">
      <MenuTrigger>
        <Button
          className="select-trigger code-folder-trigger"
          aria-label={current ? `Folder: ${current.name} · ${current.detail}` : 'Folder'}
        >
          <span className="code-folder-name">
            {current && `${current.name} · ${current.detail}`}
          </span>
          <ChevronDown size={16} aria-hidden="true" />
        </Button>
        <ResponsivePopover title="Folder" className="popover code-folder-popover">
          <Menu
            aria-label="Folder"
            items={folders}
            selectionMode="single"
            disallowEmptySelection
            selectedKeys={[value]}
            onAction={(key) => {
              if (typeof key === 'string' && key !== value) onChange(key);
            }}
          >
            {(folder) => (
              <MenuItem id={folder.path} textValue={folder.name} className="code-folder-option">
                <Text slot="label">{folder.name}</Text>
                <Text slot="description">{folder.detail}</Text>
              </MenuItem>
            )}
          </Menu>
        </ResponsivePopover>
      </MenuTrigger>
    </div>
  );
};
