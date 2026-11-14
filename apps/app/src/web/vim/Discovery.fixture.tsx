import { Button } from '@visor/ui/controls';
import {
  Dialog,
  DialogTrigger,
  ListBox,
  ListBoxItem,
  Modal,
  Tab,
  TabList,
  TabPanel,
  Tabs,
} from 'react-aria-components';
import { createRoot } from 'react-dom/client';

import { setVimMode } from '@/web/keys/vim-preference';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';

import { useVimNavigation } from './useVimNavigation';

setVimMode(true);

const row = { display: 'flex', gap: 8 } as const;

// A page with no Vim markup but one opt-out: its panes come from its structure.
const Page = () => {
  useVimNavigation();

  return (
    <main id="main-content" tabIndex={-1} style={{ display: 'grid', gap: 16, padding: 16 }}>
      <header style={row}>
        <h1>Page</h1>
        <Button id="header-one">Header one</Button>
        <Button id="header-two">Header two</Button>
      </header>
      <nav aria-label="Sections" style={row}>
        <a href="#left">Left link</a>
        <a href="#right">Right link</a>
      </nav>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <section id="left">
          <h2>Left</h2>
          <Button id="left-button">Left button</Button>
        </section>
        <section id="right">
          <h2>Right</h2>
          <ul>
            {/* A card's header is part of the section, not a pane. */}
            <li>
              <header>
                <Button id="card-button">Card button</Button>
              </header>
            </li>
          </ul>
        </section>
      </div>
      <div data-vim-pane="off">
        <div role="toolbar" aria-label="Folded toolbar">
          <Button id="folded">Folded</Button>
        </div>
      </div>
      <Tabs>
        <TabList aria-label="Views">
          <Tab id="one">One</Tab>
          <Tab id="two">Two</Tab>
          <Tab id="three">Three</Tab>
        </TabList>
        <TabPanel id="one">First view</TabPanel>
        <TabPanel id="two">Second view</TabPanel>
        <TabPanel id="three">Third view</TabPanel>
      </Tabs>
      <footer style={row}>
        <DialogTrigger>
          <Button id="open-dialog">Open dialog</Button>
          <Modal>
            <Dialog aria-label="Picker">
              <header style={row}>
                <Button id="dialog-header">Dialog header</Button>
              </header>
              <ListBox aria-label="Results" selectionMode="single">
                <ListBoxItem id="first">First result</ListBoxItem>
                <ListBoxItem id="second">Second result</ListBoxItem>
              </ListBox>
              <footer>
                <Button id="dialog-footer">Dialog footer</Button>
              </footer>
            </Dialog>
          </Modal>
        </DialogTrigger>
      </footer>
    </main>
  );
};

const root = document.getElementById('root');

if (root)
  createRoot(root).render(
    <PreferencesProvider>
      <Page />
    </PreferencesProvider>,
  );
