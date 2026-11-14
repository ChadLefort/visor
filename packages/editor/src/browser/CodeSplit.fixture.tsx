import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { setAutosaveMode } from '../file-editor/autosave-mode';
import { createTestEditorHost, FixturePreferences } from '../file-editor/editor-host.fixture';
import { EditorHostContext } from '../host';
import { editorSettings } from '../settings/store';

import '@visor/ui/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import './assets/code.css';

import { runShortcut, useRegisteredCommands } from '@visor/ui/commands/registry';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';

import { EditorDialogs } from '../file-editor/EditorDialogs';
import { openTab } from '../tabs/code-tabs';
import { EditorTabs } from '../tabs/EditorTabs';
import { focusCodePane } from './code-split';
import { CodePanes } from './CodePanes';
import { useCodePanes } from './useCodePanes';
import { useSplitKeys } from './useSplitKeys';

const asked = new URLSearchParams(location.search);

editorSettings.setState({ inApp: !asked.has('read-only') });
Object.assign(window, { setAutosaveMode });

const FOLDER = '/repo';

const FILES = [
  'src/a.ts',
  'src/b.ts',
  'src/a.test.ts',
  'package.json',
  'bun.lock',
  'Makefile',
  'README.md',
  'src/page.html',
  'src/calls.ts',
];

const client = new QueryClient();

window.addEventListener('keydown', (event) => {
  if (!event.defaultPrevented && runShortcut(event)) event.preventDefault();
});

const editorHost = createTestEditorHost();

// Tests type once the editor's commands are registered.
const CommandsReady = () => {
  const ready = useRegisteredCommands().length > 0;

  return ready ? <div hidden data-commands-ready /> : null;
};

// The Code view's own wiring around the panes, without its router or file tree.
const App = () => {
  const [first, setFirst] = useState<{ file?: string; line?: number }>({ file: 'src/a.ts' });
  const root = useRef<HTMLElement>(null);

  const panes = useCodePanes({
    folder: FOLDER,
    linked: first.file,
    first: first.file,
    isMobile: asked.has('phone'),
    terminal: 'code-0123456789abcdef',
    docked: false,
    closeDocked: () => {},
    showFirst: (file, line) => setFirst({ file, line }),
    focusEditor: (pane) => focusCodePane(root.current, pane),
  });

  const onKeyDownCapture = useSplitKeys({
    split: panes.split,
    moveTo: panes.moveTo,
    focusTree: () => Object.assign(window, { wentToTree: true }),
    focusCode: () => focusCodePane(root.current),
  });

  useEffect(() => {
    if (first.file) openTab(FOLDER, first.file);
  }, [first.file]);

  const showFile = panes.showFile;

  useEffect(() => {
    editorHost.navigation.connect({
      files: () => FILES,
      open: (path, line) => {
        if (FILES.includes(path)) showFile(path, line);

        return FILES.includes(path);
      },
    });
  });

  return (
    <section
      ref={root}
      className="code-file-pane"
      style={{ width: '100%' }}
      {...{ [VIM.scope]: true }}
      onKeyDownCapture={onKeyDownCapture}
      data-code-file-pane
    >
      <EditorTabs
        folder={FOLDER}
        file={panes.focusedFile}
        beside={panes.besideFile}
        onOpen={panes.showFile}
        onClosed={panes.showFile}
        onReveal={() => {}}
      />
      <CodePanes
        folder={FOLDER}
        truncated={false}
        file={first.file}
        line={first.line}
        inCode
        panes={panes}
      />
      <EditorDialogs />
      <CommandsReady />
    </section>
  );
};

const element = document.body.appendChild(document.createElement('main'));

element.style.cssText = 'display:flex;height:100vh';

createRoot(element).render(
  <FixturePreferences enabled={(asked.get('vim') ?? 'on') === 'on'}>
    <QueryClientProvider client={client}>
      <EditorHostContext value={editorHost}>
        <ContextMenuProvider>
          <App />
        </ContextMenuProvider>
      </EditorHostContext>
    </QueryClientProvider>
  </FixturePreferences>,
);
