import { EditorView } from '@codemirror/view';
import { getCM } from '@replit/codemirror-vim';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { runShortcut, useCommands } from '@visor/ui/commands/registry';
import { Input } from '@visor/ui/controls/controls';
import { setKeybindings } from '@visor/ui/keys/keymap';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { useVimPreference } from '@visor/ui/vim/preference';
import { PanelLeft } from 'lucide-react';
import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogTrigger,
  ListBox,
  ListBoxItem,
  Menu,
  MenuItem,
  MenuTrigger,
  Modal,
  Popover,
  Tab,
  TabList,
  TabPanel,
  Tabs,
} from 'react-aria-components';
import { createRoot } from 'react-dom/client';
import { useStore } from 'zustand';

import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { preferences } from '~/web/preferences/store';
import { MarkdownEditor } from '~/web/shared/markdown-editor/MarkdownEditor';

import { useLeaderKeys } from './useLeaderKeys';
import { useVimNavigation } from './useVimNavigation';

// Fixture pages leave out tokens.css, so the touch target their rules read is set here.
document.documentElement.style.setProperty('--touch-target', '44px');

setVimMode(true);
Object.assign(window, {
  setVimMode,
  setKeybindings,
  editorInserting: () => {
    const element = document.querySelector<HTMLElement>('.cm-editor');
    const view = element && EditorView.findFromDOM(element);

    return Boolean(view && getCM(view)?.state.vim?.insertMode);
  },
});
window.addEventListener('keydown', (event) => {
  if (!event.defaultPrevented && runShortcut(event)) event.preventDefault();
});

const App = () => {
  const [commands, setCommands] = useState(0);
  const [presses, setPresses] = useState(0);
  const [text, setText] = useState('draft');
  const pending = useLeaderKeys();
  const enabled = useVimPreference();
  const saved = useStore(preferences, (state) => state.vim);

  useVimNavigation();
  useCommands([
    {
      id: 'navigation-fixture',
      label: 'Toggle sidebar',
      icon: PanelLeft,
      keys: 'app.sidebar',
      run: () => setCommands((count) => count + 1),
    },
  ]);

  return (
    <>
      <output id="state">
        {JSON.stringify({ commands, presses, pending: Boolean(pending), enabled, saved })}
      </output>
      <div
        id="layout"
        style={{
          display: 'grid',
          gridTemplateColumns: '180px 400px 180px',
          gridTemplateRows: '250px 250px',
          gap: 12,
        }}
      >
        <aside id="sidebar" style={{ gridRow: '1 / 3' }}>
          <nav {...{ [VIM.list]: true }} aria-label="Sidebar">
            <Button id="side-heading">Sidebar heading</Button>
            <Button id="side-one" {...{ [VIM.item]: true }}>
              First row
            </Button>
            <Button id="disabled-row" {...{ [VIM.item]: true }} isDisabled>
              Disabled row
            </Button>
            <Button id="side-two" {...{ [VIM.item]: true }} aria-current="page">
              Current row
            </Button>
            <Button id="hidden-row" {...{ [VIM.item]: true }} style={{ visibility: 'hidden' }}>
              Hidden row
            </Button>
            <Button id="side-three" {...{ [VIM.item]: true }}>
              Last row
            </Button>
          </nav>
          <nav {...{ [VIM.list]: true }} aria-label="Other sidebar list">
            <Button id="other-row" {...{ [VIM.item]: true }}>
              Other list
            </Button>
          </nav>
        </aside>
        <main id="main-content" tabIndex={-1} style={{ gridRow: '1 / 3', overflowY: 'auto' }}>
          <Button id="action" onPress={() => setPresses((count) => count + 1)}>
            Action
          </Button>
          <a id="link" href="#destination">
            Link
          </a>
          <Input id="input" aria-label="Text" />
          <Input id="plain-input" aria-label="Mapping keys" vim={false} />
          <label>
            <input id="checkbox" type="checkbox" />
            Check
          </label>
          <MenuTrigger>
            <Button id="menu-trigger">Menu</Button>
            <Popover>
              <Menu aria-label="Actions" onAction={() => setPresses((count) => count + 1)}>
                <MenuItem id="first">First action</MenuItem>
                <MenuItem id="second">Second action</MenuItem>
              </Menu>
            </Popover>
          </MenuTrigger>
          <DialogTrigger>
            <Button id="dialog-trigger">Dialog</Button>
            <Modal isDismissable>
              <Dialog aria-label="Confirm">
                {({ close }) => (
                  <>
                    <Button id="confirm" onPress={() => setPresses((count) => count + 1)}>
                      Confirm
                    </Button>
                    <Button onPress={close}>Close</Button>
                    <Input id="dialog-input" aria-label="Dialog text" />
                  </>
                )}
              </Dialog>
            </Modal>
          </DialogTrigger>
          <ListBox aria-label="Choices" selectionMode="multiple">
            <ListBoxItem id="choice-one">First choice</ListBoxItem>
            <ListBoxItem id="choice-two">Second choice</ListBoxItem>
          </ListBox>
          <Tabs aria-label="Tabs">
            <TabList>
              <Tab id="tab-one">First tab</Tab>
              <Tab id="tab-two">Second tab</Tab>
            </TabList>
            <TabPanel id="tab-one">One</TabPanel>
            <TabPanel id="tab-two">Two</TabPanel>
          </Tabs>
          <MarkdownEditor
            compact
            label="Markdown"
            value={text}
            onChange={setText}
            maxLength={1000}
          />
          {/* A page body the tests mark as a pane, like a pull request's feed. */}
          <div id="feed">
            <Button id="feed-button">Feed</Button>
            <div style={{ height: 900 }}>Scrollable content</div>
          </div>
        </main>
        <aside id="upper" style={{ gridColumn: 3, gridRow: 1 }}>
          <Button id="upper-button">Upper pane</Button>
        </aside>
        <aside id="lower" style={{ gridColumn: 3, gridRow: 2 }}>
          <Button id="lower-button">Lower pane</Button>
        </aside>
        <aside hidden>
          <Button>Hidden pane</Button>
        </aside>
      </div>
    </>
  );
};

const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={new QueryClient()}>
        <App />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
