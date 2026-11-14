import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { setAutosaveMode } from '@visor/editor/file-editor/autosave-mode';
import { EditorHostContext } from '@visor/editor/host';
import { editorSettings } from '@visor/editor/settings/store';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';

import { editorHost, preloadEditorHost } from './editor-host';

import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@visor/editor/testing/browser/assets/code.css';

import { focusCodePane } from '@visor/editor/testing/browser/code-split.ts';
import { CodePanes } from '@visor/editor/testing/browser/CodePanes.tsx';
import { useCodePanes } from '@visor/editor/testing/browser/useCodePanes.ts';
import { useSplitKeys } from '@visor/editor/testing/browser/useSplitKeys.ts';
import { EditorDialogs } from '@visor/editor/testing/file-editor/EditorDialogs.tsx';
import { openTab } from '@visor/editor/testing/tabs/code-tabs.ts';
import { EditorTabs } from '@visor/editor/testing/tabs/EditorTabs.tsx';
import { runShortcut, useRegisteredCommands } from '@visor/ui/commands/registry';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';

import { setVimMode } from '@/web/keys/vim-preference';
import { LeaderKeys } from '@/web/vim/LeaderKeys';

const asked = new URLSearchParams(location.search);

setVimMode((asked.get('vim') ?? 'on') === 'on');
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
      <LeaderKeys />
    </section>
  );
};

const element = document.body.appendChild(document.createElement('main'));

element.style.cssText = 'display:flex;height:100vh';
// As the Code route does, so comments never wait.
await preloadEditorHost();
createRoot(element).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <EditorHostContext value={editorHost}>
        <ContextMenuProvider>
          <App />
        </ContextMenuProvider>
      </EditorHostContext>
    </QueryClientProvider>
  </PreferencesProvider>,
);
