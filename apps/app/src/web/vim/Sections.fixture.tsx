import { Button, IconButton } from '@visor/ui/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Pin } from 'lucide-react';
import type { FC } from 'react';
import {
  GridList,
  GridListItem,
  ListBox,
  ListBoxItem,
  Menu,
  MenuItem,
  MenuTrigger,
  Popover,
} from 'react-aria-components';
import { createRoot } from 'react-dom/client';

import { setVimMode } from '~/web/keys/vim-preference';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { SectionToggle } from '~/web/shared/SectionToggle';

import { useVimNavigation } from './useVimNavigation';

setVimMode(true);

type RowsProps = { id: string; label: string; rows: string[]; hidden?: boolean };

// Like the sidebar's conversation lists: picking with the arrows, so j and k must only move focus.
const Rows: FC<RowsProps> = ({ id, label, rows, hidden }) => (
  <GridList
    id={id}
    aria-label={label}
    hidden={hidden}
    selectionMode="multiple"
    selectionBehavior="replace"
    disallowTypeAhead
  >
    {rows.map((row) => (
      <GridListItem key={row} id={row} textValue={row} {...{ [VIM.item]: true }}>
        {row}
        <IconButton label={`Pin ${row}`}>
          <Pin size={14} aria-hidden="true" />
        </IconButton>
      </GridListItem>
    ))}
  </GridList>
);

const Heading: FC<{ label: string; controls: string; collapsed?: boolean }> = ({
  label,
  controls,
  collapsed = false,
}) => <SectionToggle label={label} collapsed={collapsed} controls={controls} onToggle={() => {}} />;

const App = () => {
  useVimNavigation();

  return (
    <>
      {/* Needs you and the lists below are apart, as in the real sidebar, but one pane. */}
      <aside id="sidebar">
        <div {...{ [VIM.pane]: 'sidebar-lists' }}>
          <Heading label="Needs you" controls="needs" />
          <Rows id="needs" label="Needs you" rows={['Needs one', 'Needs two']} />
          <Button {...{ [VIM.stop]: true }}>Show 2 more</Button>
        </div>
        <div {...{ [VIM.pane]: 'sidebar-lists' }}>
          <Heading label="Tickets" controls="tickets" />
          <Rows id="tickets" label="Tickets" rows={['Ticket one', 'Ticket two']} />
          <Heading label="Snoozed" controls="snoozed" collapsed />
          <Rows id="snoozed" label="Snoozed" rows={['Snoozed one']} hidden />
          <Heading label="Assigned" controls="assigned" />
          <ListBox id="assigned" aria-label="Assigned">
            <ListBoxItem id="assigned-one">Assigned one</ListBoxItem>
            <ListBoxItem id="assigned-two">Assigned two</ListBoxItem>
          </ListBox>
        </div>
      </aside>
      <main id="main-content" tabIndex={-1}>
        <div {...{ [VIM.pane]: true }}>
          <Rows id="first-pane" label="First pane" rows={['First one', 'First two']} />
        </div>
        <div {...{ [VIM.pane]: true }}>
          <Rows id="second-pane" label="Second pane" rows={['Second one', 'Second two']} />
        </div>
        <input id="input" aria-label="Text" />
        <MenuTrigger>
          <Button id="menu-trigger">Menu</Button>
          <Popover>
            <Menu aria-label="Actions">
              <MenuItem id="first">First action</MenuItem>
              <MenuItem id="second">Second action</MenuItem>
            </Menu>
          </Popover>
        </MenuTrigger>
      </main>
    </>
  );
};

const root = document.getElementById('root');

if (root)
  createRoot(root).render(
    <PreferencesProvider>
      <App />
    </PreferencesProvider>,
  );
