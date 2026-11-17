import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Button } from '@visor/ui/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Square } from 'lucide-react';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { setVimMode } from '@/web/keys/vim-preference';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import { runHeaderProps } from '@/web/runs/header-pane';
import { MarkdownEditor } from '@/web/shared/markdown-editor/MarkdownEditor';

import { useLeaderKeys } from './useLeaderKeys';
import { usePaneJump } from './usePaneJump';
import { useVimNavigation } from './useVimNavigation';

setVimMode(true);

// A test switches Vim off partway through with this.
Object.assign(window, { setVimMode });

const Details = () => {
  const jump = usePaneJump({ leader: 'leader.go-details', icon: Square });

  return (
    <aside id="details" aria-label="Run details" {...jump}>
      <nav {...{ [VIM.list]: 'controls' }}>
        <Button>Evidence</Button>
        <Button>Files</Button>
        <Button>History</Button>
      </nav>
    </aside>
  );
};

// The Space w keys the app's areas register, apart from the details panel's.
const usePaneJumps = () => ({
  rail: usePaneJump({ leader: 'leader.go-rail', icon: Square }),
  sidebar: usePaneJump({ leader: 'leader.go-sidebar', icon: Square }),
  topBar: usePaneJump({ leader: 'leader.go-top-bar', icon: Square }),
  runHeader: usePaneJump({ leader: 'leader.go-run-header', icon: Square }),
  toolbar: usePaneJump({ leader: 'leader.go-conversation-toolbar', icon: Square }),
  conversation: usePaneJump({ leader: 'leader.go-conversation', icon: Square }),
  composer: usePaneJump({ leader: 'leader.go-composer', icon: Square }),
});

// The app's frame as panes see it: the rail, the sidebar's search row and lists, the top bar, and a
// conversation's header rows, transcript, Todos, Agents, composer and details panel.
const App = () => {
  const [details, setDetails] = useState(false);
  const [message, setMessage] = useState('');
  const jumps = usePaneJumps();

  // As in the app, the leader keys are heard before Vim navigation's, so l in Space w l isn't a motion.
  useLeaderKeys();
  useVimNavigation();

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '276px 1fr', height: 860 }}>
      <aside id="sidebar" style={{ display: 'grid', gridTemplateColumns: '56px 220px' }}>
        <div
          id="rail"
          {...{ [VIM.pane]: true, [VIM.controls]: true }}
          {...jumps.rail}
          style={{ display: 'flex', flexDirection: 'column' }}
        >
          <Button>Chat</Button>
          <Button>Projects</Button>
          <Button>Development</Button>
          <a href="#settings" style={{ marginTop: 'auto' }}>
            Settings
          </a>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div
            id="instance"
            {...{ [VIM.pane]: true, [VIM.controls]: true }}
            style={{ display: 'flex' }}
          >
            <Button>Instance</Button>
            <input aria-label="Search chats" />
            <Button>Filter</Button>
          </div>
          {/* The lists run the sidebar's height, as they do in the app. */}
          <div {...{ [VIM.pane]: 'sidebar-lists' }} {...jumps.sidebar} style={{ flex: 1 }}>
            <nav {...{ [VIM.list]: true }} aria-label="Chats">
              <Button {...{ [VIM.item]: true }} aria-current="page">
                Chat one
              </Button>
              <Button {...{ [VIM.item]: true }}>Chat two</Button>
            </nav>
          </div>
        </div>
      </aside>
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <header
          id="topbar"
          {...{ [VIM.pane]: true, [VIM.controls]: true }}
          {...jumps.topBar}
          style={{ display: 'flex' }}
        >
          <strong>Development</strong>
          <Button>Active runs</Button>
          <Button>Need you</Button>
          <Button>Notifications</Button>
          <Button>Sign out</Button>
        </header>
        <main
          id="main-content"
          tabIndex={-1}
          style={{
            display: 'grid',
            gridTemplateColumns: details ? '1fr 260px' : '1fr',
            flex: 1,
          }}
        >
          <section style={{ display: 'flex', flexDirection: 'column' }}>
            <header {...runHeaderProps} {...jumps.runHeader} style={{ display: 'flex' }}>
              <h1>Fixture run</h1>
              <a href="#jira">PROJ-1</a>
              <Button>Status</Button>
              <a href="#pull">PR #12</a>
              <Button>Approved</Button>
              <Button>Checks</Button>
            </header>
            <section {...runHeaderProps} {...jumps.runHeader} style={{ display: 'flex' }}>
              <Button>Research</Button>
              <Button>Plan</Button>
              <Button>Build</Button>
            </section>
            <div id="toolbar" {...runHeaderProps} {...jumps.toolbar} style={{ display: 'flex' }}>
              <Button id="details-toggle" onPress={() => setDetails(!details)}>
                Details
              </Button>
              <Button>Diff</Button>
            </div>
            <div id="conversation" {...{ [VIM.pane]: true }} {...jumps.conversation}>
              <div
                id="timeline"
                {...{ [VIM.scroll]: true }}
                role="region"
                aria-label="Conversation messages"
                tabIndex={0}
                style={{ height: 300, overflowY: 'auto' }}
              >
                <p style={{ height: 900 }}>Messages</p>
              </div>
            </div>
            <div id="todos" {...{ [VIM.pane]: true }}>
              <Button>Checklist</Button>
            </div>
            <div id="agents" {...{ [VIM.pane]: true }}>
              <Button>Agents</Button>
            </div>
            <div id="composer" {...{ [VIM.pane]: true }} {...jumps.composer}>
              <MarkdownEditor
                compact
                label="Message"
                value={message}
                onChange={setMessage}
                maxLength={1000}
              />
            </div>
          </section>
          {details && <Details />}
        </main>
      </div>
    </div>
  );
};

const root = document.getElementById('root');

if (root)
  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={new QueryClient()}>
        <App />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
