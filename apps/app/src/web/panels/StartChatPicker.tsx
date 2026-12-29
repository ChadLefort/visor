import type { Project } from '@visor/shared/projects/projects';
import { keepDeleteKeys } from '@visor/ui/controls/autocomplete-keys';
import { Input } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { MessageSquarePlus } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import {
  Autocomplete,
  Button,
  DialogTrigger,
  Menu,
  MenuItem,
  SearchField,
  Text,
  useFilter,
} from 'react-aria-components';

import '~/web/runs/assets/toolbar.css';

const GENERAL = { id: 'general', title: 'Chat', detail: 'General chat' };

type StartChatPickerProps = {
  projects: Project[];
  onStart: (path?: string) => void;
  isDisabled?: boolean;
};

export const StartChatPicker: FC<StartChatPickerProps> = ({ projects, onStart, isDisabled }) => {
  const [open, setOpen] = useState(false);
  const { contains } = useFilter({ sensitivity: 'base' });

  const items = [
    GENERAL,
    ...projects.map(({ path, name }) => ({ id: path, title: name, detail: path })),
  ];

  return (
    <DialogTrigger isOpen={open} onOpenChange={setOpen}>
      <Button className="button button-approve" isDisabled={isDisabled}>
        <MessageSquarePlus size={15} />
        Do with an agent
      </Button>
      <ResponsivePopover
        title="Start a chat in"
        className="run-actions-popover link-chat-popover"
        placement="bottom end"
        dialogClassName="picker-dialog"
      >
        <Autocomplete filter={contains}>
          <SearchField className="picker-search field-ring" aria-label="Search projects" autoFocus>
            <Input
              noPasswordManager
              placeholder="Search projects"
              onKeyDownCapture={keepDeleteKeys}
            />
          </SearchField>
          <Menu
            className="run-actions-menu"
            aria-label="Start a chat in"
            items={items}
            disabledKeys={isDisabled ? items.map((item) => item.id) : []}
            onAction={(key) => {
              setOpen(false);
              onStart(key === GENERAL.id ? undefined : String(key));
            }}
            renderEmptyState={() => <p className="picker-note">No project matches.</p>}
          >
            {({ id, title, detail }) => (
              <MenuItem id={id} textValue={`${title} ${detail}`} className="menu-option-plain">
                <span aria-hidden="true" />
                <Text slot="label">{title}</Text>
                <Text slot="description">{detail}</Text>
              </MenuItem>
            )}
          </Menu>
        </Autocomplete>
      </ResponsivePopover>
    </DialogTrigger>
  );
};
