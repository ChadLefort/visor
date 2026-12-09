import type { Project } from '@visor/shared/projects/projects';
import { keepDeleteKeys } from '@visor/ui/controls/autocomplete-keys';
import { IconButton, Input } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { MessageSquarePlus } from 'lucide-react';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';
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

type PickerItem = { id: string; title: string; detail: string; search: string };

type PickerTrigger = 'icon' | 'button';

type SearchPickerProps = {
  label: string;
  title: string;
  searchLabel: string;
  empty: string;
  items: PickerItem[];
  icon: ReactNode;
  trigger?: PickerTrigger;
  isDisabled?: boolean;
  onSelect: (key: string) => void;
};

type PickerButtonProps = {
  label: string;
  icon: ReactNode;
  trigger: PickerTrigger;
  isDisabled?: boolean;
};

const PickerButton: FC<PickerButtonProps> = ({ label, icon, trigger, isDisabled }) =>
  trigger === 'icon' ? (
    <IconButton label={label} className="aside-heading-action" isDisabled={isDisabled}>
      {icon}
    </IconButton>
  ) : (
    <Button className="button button-approve" isDisabled={isDisabled}>
      {icon}
      {label}
    </Button>
  );

const SearchPicker: FC<SearchPickerProps> = ({
  label,
  title,
  searchLabel,
  empty,
  items,
  icon,
  trigger = 'icon',
  isDisabled,
  onSelect,
}) => {
  const [open, setOpen] = useState(false);
  const { contains } = useFilter({ sensitivity: 'base' });

  return (
    <DialogTrigger isOpen={open} onOpenChange={setOpen}>
      <PickerButton label={label} icon={icon} trigger={trigger} isDisabled={isDisabled} />
      <ResponsivePopover
        title={title}
        className="run-actions-popover link-chat-popover"
        placement="bottom end"
        dialogClassName="picker-dialog"
      >
        <Autocomplete filter={contains}>
          <SearchField className="picker-search field-ring" aria-label={searchLabel} autoFocus>
            <Input noPasswordManager placeholder={searchLabel} onKeyDownCapture={keepDeleteKeys} />
          </SearchField>
          <Menu
            className="run-actions-menu"
            aria-label={title}
            items={items}
            disabledKeys={isDisabled ? items.map((item) => item.id) : []}
            onAction={(key) => {
              if (isDisabled) return;

              setOpen(false);
              onSelect(String(key));
            }}
            renderEmptyState={() => <p className="picker-note">{empty}</p>}
          >
            {(item) => (
              <MenuItem id={item.id} textValue={item.search} className="menu-option-plain">
                <span aria-hidden="true" />
                <Text slot="label">{item.title}</Text>
                {item.detail && <Text slot="description">{item.detail}</Text>}
              </MenuItem>
            )}
          </Menu>
        </Autocomplete>
      </ResponsivePopover>
    </DialogTrigger>
  );
};

type StartChatPickerProps = {
  projects: Project[];
  onStart: (path?: string) => void;
  isDisabled?: boolean;
  allowGeneral?: boolean;
  label?: string;
  trigger?: PickerTrigger;
};

export const StartChatPicker: FC<StartChatPickerProps> = ({
  projects,
  onStart,
  isDisabled,
  allowGeneral = true,
  label = 'Start a chat',
  trigger,
}) => (
  <SearchPicker
    label={label}
    trigger={trigger}
    title="Start a chat in"
    searchLabel="Search projects"
    empty="No project matches."
    isDisabled={isDisabled}
    icon={<MessageSquarePlus size={15} />}
    onSelect={(key) => onStart(key === 'general' ? undefined : key)}
    items={[
      ...(allowGeneral
        ? [{ id: 'general', title: 'Chat', detail: 'General chat', search: 'Chat General chat' }]
        : []),
      ...projects.map((project) => ({
        id: project.path,
        title: project.name,
        detail: project.path,
        search: `${project.name} ${project.path}`,
      })),
    ]}
  />
);
