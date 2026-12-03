import { cssVars } from '@visor/shared/appearance/css-vars';
import { keyLabel, useKeybindings } from '@visor/ui/keys/keymap';
import { Suspense, useRef, useState } from 'react';
import type { FC, ReactNode } from 'react';

import { TreeResize } from '../code-view/TreeResize';
import { useEditorHost } from '../host';
import { terminalClosed, terminalOpened } from '../run/terminal-typing';
import { isViewTab } from '../tabs/view-tabs';
import type { PaneName } from '../workspace/store';
import { changeSplit } from './code-split';
import { CodeFile } from './CodeFile';
import { EditorPaneProvider } from './editor-pane';
import { rememberCodeView } from './memory';
import type { CodePanesState } from './useCodePanes';

const MIN_SIZE = 20;
const MAX_SIZE = 80;

type CodeFileViewProps = {
  directory: string;
  onOpen: (path: string) => void;
  truncated?: boolean;
  file?: string;
  line?: number;
  autoFocus: boolean;
  remember?: boolean;
};

const CodeFileView: FC<CodeFileViewProps> = ({
  directory,
  onOpen,
  truncated,
  file,
  line,
  autoFocus,
  remember,
}) => {
  useKeybindings();

  const { git } = useEditorHost();
  const find = keyLabel('app.find-files');

  if (file && isViewTab(file)) {
    return (
      git && (
        <Suspense fallback={null}>
          <git.View directory={directory} path={file} onOpen={onOpen} />
        </Suspense>
      )
    );
  }

  return (
    <>
      {truncated && (
        <p className="code-unavailable">
          This directory has over 100,000 files, so the tree shows the first 100,000. Find file
          searches all of them.
        </p>
      )}
      {file ? (
        <CodeFile
          directory={directory}
          path={file}
          line={line}
          editor
          autoFocus={autoFocus}
          onCursor={
            remember
              ? (cursorLine) => rememberCodeView({ folder: directory, file, line: cursorLine })
              : undefined
          }
        />
      ) : (
        <p className="code-unavailable">
          {find ? `Choose a file, or press ${find} to find one.` : 'Choose a file.'}
        </p>
      )}
    </>
  );
};

type PaneProps = {
  name: PaneName;
  panes: CodePanesState;
  children: ReactNode;
};

const Pane: FC<PaneProps> = ({ name, panes, children }) => {
  const { split, terminal, focusPane } = panes;
  const active = (split?.focus ?? 'first') === name;

  return (
    <div
      className="code-pane"
      data-pane={name}
      data-active={active || undefined}
      tabIndex={split ? -1 : undefined}
      onFocusCapture={() => focusPane(name)}
    >
      <EditorPaneProvider value={{ active, split: Boolean(split), terminal: Boolean(terminal) }}>
        {children}
      </EditorPaneProvider>
    </div>
  );
};

type SecondPaneProps = {
  directory: string;
  panes: CodePanesState;
  inCode: boolean;
};

const SecondPane: FC<SecondPaneProps> = ({ directory, panes, inCode }) => {
  const { TerminalPane } = useEditorHost();
  const { split, terminal, secondFile, toggleTerminal } = panes;
  const autoFocus = inCode && split?.focus === 'second';

  if (split?.terminal && terminal) {
    return (
      <Suspense fallback={null}>
        <TerminalPane
          id={terminal}
          directory={directory}
          takeFocus={autoFocus}
          onOpened={terminalOpened}
          onClosed={terminalClosed}
          onClose={toggleTerminal}
        />
      </Suspense>
    );
  }

  return (
    <CodeFileView
      directory={directory}
      onOpen={panes.showFile}
      file={secondFile}
      line={split?.line}
      autoFocus={autoFocus}
    />
  );
};

const useSplitSize = (directory: string, panes: CodePanesState) => {
  const { split } = panes;
  const box = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<number>();
  // A key resizes and ends at once, before the state above has changed.
  const latest = useRef<number>(undefined);
  const size = dragging ?? split?.size ?? 50;
  const below = split?.direction === 'below';

  return {
    box,
    size,
    divider: {
      label: below ? 'Resize the panes, up and down' : 'Resize the panes, left and right',
      min: MIN_SIZE,
      max: MAX_SIZE,
      axis: below ? 'y' : 'x',
      perPixel: () => 100 / ((below ? box.current?.clientHeight : box.current?.clientWidth) || 1),
    } as const,
    onResize: (next: number) => {
      latest.current = next;
      setDragging(next);
    },
    onResizeEnd: () => {
      if (split && latest.current !== undefined) {
        changeSplit(directory, { ...split, size: latest.current });
      }

      latest.current = undefined;
      setDragging(undefined);
    },
  };
};

type CodePanesProps = {
  directory: string;
  truncated: boolean;
  file?: string;
  line?: number;
  inCode: boolean;
  panes: CodePanesState;
};

export const CodePanes: FC<CodePanesProps> = ({
  directory,
  truncated,
  file,
  line,
  inCode,
  panes,
}) => {
  const { split } = panes;
  const { box, size, divider, onResize, onResizeEnd } = useSplitSize(directory, panes);
  const firstFocus = inCode && split?.focus !== 'second';

  return (
    <div
      ref={box}
      className="code-panes"
      data-direction={split?.direction}
      style={split ? cssVars({ '--code-split-size': `${size}%` }) : undefined}
    >
      <Pane name="first" panes={panes}>
        <CodeFileView
          directory={directory}
          onOpen={panes.showFile}
          truncated={truncated}
          file={file}
          line={line}
          autoFocus={firstFocus}
          remember
        />
      </Pane>
      {split && (
        <TreeResize width={size} divider={divider} onResize={onResize} onResizeEnd={onResizeEnd} />
      )}
      {split && (
        <Pane name="second" panes={panes}>
          <SecondPane directory={directory} panes={panes} inCode={inCode} />
        </Pane>
      )}
    </div>
  );
};
