import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import type { FC } from 'react';
import { createRoot } from 'react-dom/client';

import '@visor/ui/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '../browser/assets/code.css';
import '../code-view/assets/diff.css';

import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';

import { draftKey, setDraftDirty } from '../file-editor/drafts';
import { DirectoryTree } from './DirectoryTree';

const client = new QueryClient();

const editable = !location.search.includes('readonly');

const START = ['README.md', 'src/app.ts', 'src/lib/util.ts', 'src/lib/more.ts'];

const Tree: FC = () => {
  const [paths, setPaths] = useState(START);
  const [directories, setDirectories] = useState(['docs']);
  const [opened, setOpened] = useState<string[]>([]);
  const open = (path: string) => setOpened([...opened, path]);

  Object.assign(window, {
    setPaths,
    setDirectories,
    opened,
    dirty: (path: string) => setDraftDirty(draftKey('/repo', path), true),
  });

  return (
    <DirectoryTree
      directory="/repo"
      editable={editable}
      files={paths.map((path) => ({ path }))}
      directories={directories}
      selected={opened.at(-1)}
      onSelect={open}
      onOpen={open}
      onClosed={() => {}}
    />
  );
};

const element = document.createElement('main');

document.body.append(element);
element.style.cssText = 'display:flex;flex-direction:column;width:300px;height:100vh';
createRoot(element).render(
  <QueryClientProvider client={client}>
    <ContextMenuProvider>
      <Tree />
    </ContextMenuProvider>
  </QueryClientProvider>,
);
