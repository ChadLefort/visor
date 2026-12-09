import { EditorView } from '@codemirror/view';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';

import { ComposerForm } from './ComposerForm';

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

setVimMode(false);

const Fixture = () => {
  const [content, setContent] = useState('');

  useEffect(() => {
    Object.assign(window, { setComposerContent: setContent });
  }, []);

  return (
    <ComposerForm
      content={content}
      onChange={setContent}
      onSubmit={(event) => {
        event.preventDefault();
        document.body.dataset.submitted = content;
      }}
      authenticated
      pending={false}
      sendDisabled={!content}
      label="Message"
      placeholder="Write a message"
      commands={[
        { name: 'help', description: 'Fixture command', argument: 'topic', run: () => {} },
      ]}
    />
  );
};

Object.assign(window, {
  composerInput: {
    state: () => {
      const element = document.querySelector<HTMLElement>('.cm-editor');
      const view = element && EditorView.findFromDOM(element);

      return view
        ? {
            text: view.state.doc.toString(),
            from: view.state.selection.main.from,
            to: view.state.selection.main.to,
          }
        : undefined;
    },
  },
});

const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <ContextMenuProvider>
          <Fixture />
        </ContextMenuProvider>
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
