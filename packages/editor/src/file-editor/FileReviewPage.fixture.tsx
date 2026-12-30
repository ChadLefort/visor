import { EditorView } from '@codemirror/view';
import { useEffect, useState } from 'react';

import { editorSettings } from '../settings/store';
import { EditorPage } from './editor-host.fixture';
import type { EditorPageProps } from './editor-host.fixture';

import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '../browser/assets/code.css';

import { CodeFile } from '../browser/CodeFile';
import { openTab } from '../tabs/code-tabs';
import { EditorTabs } from '../tabs/EditorTabs';

const asked = new URLSearchParams(location.search);
const DIRECTORY = '/repo';

editorSettings.setState({ inApp: !asked.has('read-only') });

const openView = () => {
  const editor = document.querySelector<HTMLElement>('.cm-editor');

  return editor ? EditorView.findFromDOM(editor) : null;
};

Object.assign(window, {
  documentText: () => openView()?.state.doc.toString(),
});

const Review = ({ children }: Pick<EditorPageProps, 'children'>) => {
  const [file, setFile] = useState<string | undefined>('src/app.ts');

  Object.assign(window, { showFile: setFile });

  useEffect(() => {
    if (file) {
      openTab(DIRECTORY, file);
    }
  }, [file]);

  return (
    <div className="code-file-pane" style={{ width: '100%' }} data-code-file-pane>
      <EditorTabs
        directory={DIRECTORY}
        file={file}
        onOpen={setFile}
        onClosed={setFile}
        onReveal={() => {}}
      />
      {file && <CodeFile directory={DIRECTORY} path={file} editor autoFocus />}
      {children}
    </div>
  );
};

export const FileReviewPage = ({ client, host, children }: EditorPageProps) => (
  <EditorPage client={client} host={host}>
    <Review>{children}</Review>
  </EditorPage>
);
