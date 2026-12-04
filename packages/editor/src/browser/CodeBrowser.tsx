import { FILE_TREE_TAG_NAME } from '@pierre/trees';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';
import { cssVars } from '@visor/shared/appearance/css-vars';
import type { CodeDirectory, CodeTree } from '@visor/shared/code/code';
import { ApiError, errorText } from '@visor/ui/api';
import { runCommand, useCommands } from '@visor/ui/commands/registry';
import { Button, IconButton } from '@visor/ui/controls/controls';
import { slidePanel } from '@visor/ui/controls/disclosure-motion';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Empty } from '@visor/ui/feedback/ui';
import { KeyHint } from '@visor/ui/keys/KeyHint';
import { matchesAction } from '@visor/ui/keys/keymap';
import { useNavigationSheet } from '@visor/ui/responsive/navigation-sheet';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { toast } from '@visor/ui/toasts/toast';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { useVimPreference } from '@visor/ui/vim/preference';
import { focusPane } from '@visor/ui/vim/regions';
import {
  FileSearch,
  GitBranch,
  ListTree,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  TextSearch,
} from 'lucide-react';
import { Suspense, useEffect, useEffectEvent, useRef, useState } from 'react';
import type { FC, KeyboardEvent, ReactNode, RefObject } from 'react';
import { useStore } from 'zustand';

import { TreeResize } from '../code-view/TreeResize';
import { draftKey, useDirtyDrafts } from '../file-editor/drafts';
import { EditorDialogs } from '../file-editor/EditorDialogs';
import { setViewPreference, useViewPreference } from '../file-editor/view-preferences';
import { gitJumpCommands } from '../git-jump';
import { useEditorHost } from '../host';
import { useEditorLayout } from '../layout';
import { OpenInEditor } from '../open-in/OpenInEditor';
import { codeTreeOptions } from '../queries';
import { editorSettings } from '../settings/store';
import { focusSymbolPanel } from '../symbols/outline-feed';
import { PathRevealContext } from '../symbols/path-reveal';
import { SymbolMap } from '../symbols/SymbolMap';
import { FIND_FILES, GIT_PANEL, OPEN_GIT, SEARCH_CODE, SYMBOL_MAP } from '../tab-commands';
import { openTab, useDirectoryTabs } from '../tabs/code-tabs';
import { EditorTabs } from '../tabs/EditorTabs';
import { noteRecentFile } from '../tabs/file-history';
import { RecentFiles } from '../tabs/RecentFiles';
import { isViewTab } from '../tabs/view-tabs';
import { DirectoryPicker } from '../tree/DirectoryPicker';
import { DirectoryTree } from '../tree/DirectoryTree';
import { NewFile } from '../tree/NewFile';
import type { PaneName } from '../workspace/store';
import { focusCodePane, useCodeSplit } from './code-split';
import { CodeTreeContext } from './code-tree';
import { CodeContentSkeleton, DirectoryPickerBone } from './CodeDirectorySkeleton';
import { CodePanes } from './CodePanes';
import { CodeNavigationState, CodeNavigationToolbar, CodeSidebar } from './CodeSidebar';
import {
  codeGrid,
  FILE_TREE_COMMAND_ID,
  setFileTreeOpen,
  toggleFileTree,
  useFileTreeOpen,
} from './file-tree';
import { rememberCodeView } from './memory';
import type { CodeViewSearch } from './search';
import { useCodePanes } from './useCodePanes';
import type { CodePanesState } from './useCodePanes';
import { paneKeysAvailable, useSplitKeys } from './useSplitKeys';
import './assets/code.css';

const README = /^readme(?:\.md|\.markdown|\.txt)?$/i;

type CodeToolbarProps = {
  showTree: boolean;
  onToggleTree: () => void;
  children: ReactNode;
};

const CodeToolbar: FC<CodeToolbarProps> = ({ showTree, onToggleTree, children }) => (
  <div className="code-toolbar">
    {useNavigationSheet()}
    <Button
      className="button button-quiet diff-tree-toggle"
      aria-label={showTree ? 'Hide file tree' : 'Show file tree'}
      aria-pressed={showTree}
      onPress={onToggleTree}
    >
      {showTree ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
    </Button>
    {children}
    <div className="code-search-buttons">
      <Button className="button button-quiet" onPress={() => runCommand(FIND_FILES)}>
        <FileSearch size={17} />
        <span className="code-toolbar-label">Find file</span>
        <KeyHint action="app.find-files" />
      </Button>
      <Button className="button button-quiet" onPress={() => runCommand(SEARCH_CODE)}>
        <TextSearch size={17} />
        <span className="code-toolbar-label">Search</span>
        <KeyHint action="app.search-code" />
      </Button>
    </div>
  </div>
);

type DirectoryControlsProps = {
  directories: CodeDirectory[];
  directory: string;
  onDirectory: (directory: string) => void;
  git: CodeViewSearch['git'];
  onGit: (() => void) | undefined;
};

const DirectoryControls: FC<DirectoryControlsProps> = ({
  directories,
  directory,
  onDirectory,
  git,
  onGit,
}) => {
  const { SideChats } = useEditorHost();

  return (
    <>
      <DirectoryPicker directories={directories} value={directory} onChange={onDirectory} />
      <OpenInEditor folder={directory} compact />
      <SideChats folder={directory} />
      {onGit && (
        <IconButton
          label={git ? 'Hide Git' : 'Show Git'}
          aria-pressed={Boolean(git)}
          onPress={onGit}
        >
          <GitBranch size={18} />
        </IconButton>
      )}
    </>
  );
};

const useGitPanel = (search: CodeViewSearch, navigate: (change: CodeViewSearch) => void) => {
  const host = useEditorHost();
  const git = host.git;
  const toggle = () => navigate({ git: search.git ? undefined : 'changes' });

  useCommands(
    git
      ? [
          {
            id: GIT_PANEL,
            label: search.git ? 'Hide Git' : 'Show Git',
            icon: GitBranch,
            run: toggle,
          },
          {
            id: `${OPEN_GIT}-code`,
            label: search.git ? 'Hide Git' : 'Show Git',
            icon: GitBranch,
            leader: 'leader.diff',
            replaces: OPEN_GIT,
            run: toggle,
          },
          ...gitJumpCommands((tab) => navigate({ git: tab })),
        ]
      : [],
  );

  return { gitTab: git && search.git, toggleGit: git && toggle };
};

const useTreeToggle = (isMobile: boolean, linkedFile?: string) => {
  // Phones show the tree or the file; the tree comes first unless a link names a file.
  const showTree = useFileTreeOpen() ?? !(isMobile && linkedFile);
  const toggleTree = setFileTreeOpen;

  // Code has no sidebar list to hide, so what would hide it hides the file tree.
  useCommands([
    {
      id: FILE_TREE_COMMAND_ID,
      label: showTree ? 'Hide file tree' : 'Show file tree',
      icon: PanelLeft,
      keys: 'app.sidebar',
      replaces: 'sidebar',
      run: () => toggleFileTree(showTree),
    },
  ]);

  return { showTree, toggleTree };
};

const usePaneFocus = () => {
  const [pane, setPane] = useState<'tree' | 'code'>('code');
  const treePane = useRef<HTMLDivElement>(null);
  const codePane = useRef<HTMLDivElement>(null);

  const focusTree = () => {
    setPane('tree');
    treePane.current
      ?.querySelector(FILE_TREE_TAG_NAME)
      ?.shadowRoot?.querySelector<HTMLElement>('button[tabindex="0"]')
      ?.focus();
  };

  const focusCode = (which?: PaneName) => {
    setPane('code');
    focusCodePane(codePane.current, which);
  };

  return { pane, setPane, treePane, codePane, focusTree, focusCode };
};

type PaneFocus = Pick<ReturnType<typeof usePaneFocus>, 'focusTree' | 'focusCode'>;

// The tree, the code and the symbols, left to right. Past them, like into Git beside the code, the
// page's panes take over, and Git beside the code moves as the page does.
const movePane = (event: KeyboardEvent<HTMLElement>, showTree: boolean, panes: PaneFocus) => {
  const target = event.target instanceof Element ? event.target : undefined;
  const inSymbols = target?.closest('[data-symbol-panel]');
  const inCode = target?.closest('[data-code-file-pane]');
  const inTree = target?.closest('.code-tree-pane');

  if (matchesAction(event, 'nav.pane-left')) {
    if (inSymbols) panes.focusCode();
    else if (inCode && showTree) panes.focusTree();
    else return;

    event.preventDefault();
  } else if (matchesAction(event, 'nav.pane-right')) {
    if (inTree) panes.focusCode();
    else if (!target || !inCode || !(focusSymbolPanel() || focusPane(target, 'right'))) return;

    event.preventDefault();
  }
};

const handlePaneKeys = (
  event: KeyboardEvent<HTMLElement>,
  close: () => void,
  showTree: boolean,
  panes: PaneFocus,
  vim: boolean,
) => {
  // A shell keeps its own keys, Escape most of all.
  if (event.target instanceof Element && event.target.closest('[data-terminal-pane]')) return;

  if (event.key === 'Escape' && !event.defaultPrevented) {
    event.preventDefault();
    close();

    return;
  }

  if (
    vim &&
    !event.defaultPrevented &&
    !event.nativeEvent.isComposing &&
    event.target instanceof Element &&
    paneKeysAvailable(event.target)
  ) {
    movePane(event, showTree, panes);
  }
};

// A project opens on the file it was showing, or else its README. Whatever shows has a tab, so edits
// to it can always be seen and closed, and after closing the last one nothing opens on its own.
const useOpenFile = (
  directory: string | undefined,
  linked: string | undefined,
  tree?: CodeTree,
) => {
  const inApp = useStore(editorSettings, ({ inApp }) => inApp);
  const tabs = useDirectoryTabs(directory);
  const split = useCodeSplit(directory);
  const readme = tabs.closed ? undefined : tree?.files.find((item) => README.test(item.path))?.path;
  // The last one opened may be the second pane's, which isn't where this one was.
  const active = tabs.active === split?.file ? (tabs.previous ?? tabs.active) : tabs.active;
  const file = linked ?? active ?? readme;

  useEffect(() => {
    if (directory && file) openTab(directory, file);
  }, [directory, file]);

  useEffect(() => {
    if (directory && file) noteRecentFile(directory, file);
  }, [directory, file]);

  return { inApp, file };
};

const useFileOpener = (
  directory: string | undefined,
  setPane: (pane: 'tree' | 'code') => void,
  showFile: CodePanesState['showFile'],
) => {
  const client = useQueryClient();
  const { navigation } = useEditorHost();

  useEffect(
    () =>
      navigation.connect({
        open: (path, line) => {
          const tree = client.getQueryData(codeTreeOptions(directory ?? '').queryKey);

          if (!tree?.files.some((item) => item.path === path)) return false;

          setPane('code');
          showFile(path, line);

          return true;
        },
        files: () =>
          client
            .getQueryData(codeTreeOptions(directory ?? '').queryKey)
            ?.files.map(({ path }) => path) ?? [],
      }),
    [client, directory, navigation, setPane, showFile],
  );
};

// A new one each time, so asking again shows the row again.
const useRevealInTree = (toggleTree: (open: boolean) => void) => {
  const [reveal, setReveal] = useState<{ path: string }>();

  const revealInTree = (path: string) => {
    toggleTree(true);
    setReveal({ path });
  };

  return { reveal, revealInTree };
};

// Phones leave it out: they show the tree or the code, and it would take the code's width.
const useSymbolMapToggle = (isMobile: boolean) => {
  const open = useViewPreference('symbolMap');
  const symbolPanel = useRef<HTMLElement>(null);

  useCommands(
    isMobile
      ? []
      : [
          {
            id: SYMBOL_MAP,
            leader: 'leader.symbol-map' as const,
            label: open ? 'Hide symbols' : 'Show symbols',
            icon: ListTree,
            run: () =>
              slidePanel(
                () => symbolPanel.current,
                open,
                () => setViewPreference('symbolMap', !open),
              ),
          },
        ],
  );

  return { symbolsOpen: open && !isMobile, symbolPanel };
};

type CodeNavigate = (change: CodeViewSearch, options?: { replace?: boolean }) => void;

type CodeBrowserProps = {
  search: CodeViewSearch;
  navigate: CodeNavigate;
  directory: string | undefined;
  directories: UseQueryResult<CodeDirectory[]>;
  close: () => void;
  docked: boolean;
  closeDocked: () => void;
};

const useMissingWorktreeRedirect = (
  directory: string | undefined,
  directories: readonly CodeDirectory[] | undefined,
  tree: Pick<UseQueryResult<CodeTree>, 'error' | 'errorUpdatedAt' | 'isFetching'>,
  navigate: CodeNavigate,
) => {
  const dirty = useDirtyDrafts();
  const mainCheckout = directories?.find((item) => item.path === directory)?.mainCheckout;

  const target =
    mainCheckout && mainCheckout !== directory
      ? directories?.find((item) => item.path === mainCheckout)
      : undefined;

  const isNotFound = tree.error instanceof ApiError && tree.error.code === 'not-found';

  const hasDirtyDraft = Boolean(
    directory && [...dirty].some((key) => key.startsWith(draftKey(directory, ''))),
  );

  const canRedirect = Boolean(directory && target && isNotFound && !hasDirtyDraft);
  const handledAt = useRef(new Map<string, number>());

  const redirect = useEffectEvent(() => {
    if (!directory || !target || !canRedirect || tree.isFetching) return;

    if (handledAt.current.get(directory) === tree.errorUpdatedAt) return;

    handledAt.current.set(directory, tree.errorUpdatedAt);
    rememberCodeView({ folder: target.path });
    toast.info('Worktree removed', {
      detail: `Showing the main checkout of ${target.name} instead.`,
      id: `code:missing-worktree:${directory}`,
    });
    navigate({ folder: target.path, file: undefined, line: undefined }, { replace: true });
  });

  useEffect(() => {
    if (canRedirect && !tree.isFetching) redirect();
  }, [canRedirect, directory, mainCheckout, tree.errorUpdatedAt, tree.isFetching]);

  return canRedirect;
};

const useCodeFiles = ({ directory, directories, search, navigate }: CodeBrowserProps) => {
  const tree = useQuery({ ...codeTreeOptions(directory ?? ''), enabled: Boolean(directory) });
  const redirecting = useMissingWorktreeRedirect(directory, directories.data, tree, navigate);
  const isMobile = useIsMobile();
  const { showTree, toggleTree } = useTreeToggle(isMobile, search.file);
  const reveals = useRevealInTree(toggleTree);
  const { symbolsOpen, symbolPanel } = useSymbolMapToggle(isMobile);

  const { navigationWidth, resizeNavigation } = useEditorLayout();
  const treeWidth = navigationWidth - 60;
  const setTreeWidth = (next: number) => resizeNavigation(next + 60, false);
  const { inApp, file: firstFile } = useOpenFile(directory, search.file, tree.data);

  const show = (next: { folder?: string; file?: string; line?: number }) => {
    if (isMobile) toggleTree(false);

    navigate({ line: undefined, ...next });
  };

  return {
    tree,
    redirecting,
    isMobile,
    showTree,
    toggleTree,
    ...reveals,
    symbolsOpen,
    symbolPanel,
    treeWidth,
    setTreeWidth,
    inApp,
    firstFile,
    show,
  };
};

const useCodeBrowser = (
  props: CodeBrowserProps,
  {
    setPane,
    focusCode,
    focusTree,
  }: Pick<ReturnType<typeof usePaneFocus>, 'setPane' | 'focusCode' | 'focusTree'>,
) => {
  const { search, directory, directories, docked, closeDocked } = props;
  const files = useCodeFiles(props);
  const { isMobile, toggleTree, firstFile, show } = files;

  const panes = useCodePanes({
    docked,
    closeDocked,
    folder: directory,
    linked: search.file,
    first: firstFile,
    isMobile,
    terminal: directories.data?.find((item) => item.path === directory)?.terminal,
    showFirst: (next, line) => show({ file: next, line }),
    focusEditor: focusCode,
  });

  const file = panes.focusedFile;

  const onKeyDownCapture = useSplitKeys({
    split: panes.split,
    moveTo: panes.moveTo,
    focusTree,
    focusCode,
  });

  useFileOpener(directory, setPane, panes.showFile);

  const open = (path: string) => {
    setPane('code');

    if (path !== (panes.split ? file : search.file)) {
      panes.showFile(path);

      return;
    }

    if (isMobile) toggleTree(false);

    focusCode();
  };

  return {
    ...props,
    ...files,
    ...useGitPanel(search, props.navigate),
    file,
    panes,
    onKeyDownCapture,
    open,
  };
};

type CodeBrowserState = ReturnType<typeof useCodeBrowser>;

export const CodeBrowser: FC<CodeBrowserProps> = (props) => {
  const panes = usePaneFocus();
  const code = useCodeBrowser(props, panes);
  const vim = useVimPreference();

  return (
    <section
      className="code-browser"
      aria-label="Code"
      {...{ [VIM.scope]: true }}
      style={cssVars({ '--diff-tree-width': `${code.treeWidth}px` })}
      onKeyDownCapture={code.onKeyDownCapture}
      onKeyDown={(event) => handlePaneKeys(event, code.close, code.showTree, panes, vim)}
    >
      <PathRevealContext value={code.revealInTree}>
        <CodeBrowserBody code={code} panes={panes} />
      </PathRevealContext>
      <EditorDialogs />
    </section>
  );
};

type CodeBrowserBodyProps = {
  code: CodeBrowserState;
  panes: ReturnType<typeof usePaneFocus>;
};

const CodeBrowserBody: FC<CodeBrowserBodyProps> = ({ code, panes }) => {
  const { directory, directories, showTree, show } = code;

  if (directories.isPending) {
    return (
      <>
        <CodeToolbar showTree={showTree} onToggleTree={() => toggleFileTree(showTree)}>
          <DirectoryPickerBone />
        </CodeToolbar>
        <CodeContentSkeleton label="Finding your directories" tree={showTree} />
      </>
    );
  }

  if (!directory) {
    return (
      <>
        <CodeNavigationToolbar />
        <CodeNavigationState>
          {directories.error ? (
            <ErrorNotice
              retry={() => {
                void directories.refetch();
              }}
            >
              {errorText(directories.error)}
            </ErrorNotice>
          ) : (
            <Empty title="No directories to browse">
              Add a project, or start a ticket or chat in a repository, to browse its code here.
            </Empty>
          )}
        </CodeNavigationState>
      </>
    );
  }

  return (
    <>
      <CodeToolbar showTree={showTree} onToggleTree={() => toggleFileTree(showTree)}>
        <DirectoryControls
          directories={directories.data ?? []}
          directory={directory}
          onDirectory={(next) => show({ folder: next, file: undefined })}
          git={code.gitTab}
          onGit={code.toggleGit}
        />
      </CodeToolbar>
      <CodeDirectoryContent code={code} panes={panes} folder={directory} />
    </>
  );
};

const CodeDirectoryContent: FC<CodeBrowserBodyProps & { folder: string }> = ({
  code,
  panes,
  folder: directory,
}) => {
  const { tree } = code;

  if (tree.isPending || code.redirecting) {
    return <CodeContentSkeleton label="Indexing the directory" tree={code.showTree} />;
  }

  if (!tree.data) {
    return (
      <CodeNavigationState>
        <ErrorNotice
          retry={() => {
            void tree.refetch();
          }}
        >
          {errorText(tree.error)}
        </ErrorNotice>
      </CodeNavigationState>
    );
  }

  return (
    <>
      {tree.error && (
        <ErrorNotice
          retry={() => {
            void tree.refetch();
          }}
        >
          {errorText(tree.error)}
        </ErrorNotice>
      )}
      <CodeContent
        code={code}
        directory={directory}
        data={tree.data}
        pane={panes.pane}
        treePane={panes.treePane}
        codePane={panes.codePane}
      />
    </>
  );
};

type FilePickersProps = {
  directory: string;
  tree: CodeTree;
  file?: string;
  editable: boolean;
  onOpen: (path: string) => void;
};

const FilePickers: FC<FilePickersProps> = ({ directory, tree, file, editable, onOpen }) => (
  <>
    <RecentFiles directory={directory} tree={tree} onOpen={onOpen} />
    {editable && <NewFile directory={directory} file={file} onOpen={onOpen} />}
  </>
);

type CodeContentProps = {
  code: CodeBrowserState;
  directory: string;
  data: CodeTree;
  pane: 'tree' | 'code';
  treePane: RefObject<HTMLDivElement | null>;
  codePane: RefObject<HTMLDivElement | null>;
};

type CodeFilePaneProps = Omit<CodeContentProps, 'treePane'>;

const CodeFilePane: FC<CodeFilePaneProps> = ({ code, directory, data, pane, codePane }) => {
  const { file, open, inApp } = code;

  return (
    <div ref={codePane} className="code-file-pane" data-code-file-pane {...{ [VIM.pane]: true }}>
      <EditorTabs
        directory={directory}
        file={file}
        onOpen={open}
        beside={code.panes.besideFile}
        onClosed={(next) => code.panes.showFile(next)}
        onReveal={code.revealInTree}
      />
      <FilePickers directory={directory} tree={data} file={file} editable={inApp} onOpen={open} />
      <CodePanes
        directory={directory}
        truncated={data.truncated}
        file={code.firstFile}
        line={code.search.line}
        inCode={pane === 'code'}
        panes={code.panes}
      />
    </div>
  );
};

type CodeGitPanelProps = { code: CodeBrowserState; directory: string; tab: 'changes' | 'history' };

const CodeGitPanel: FC<CodeGitPanelProps> = ({ code, directory, tab }) => {
  const { git } = useEditorHost();

  return (
    git && (
      <Suspense fallback={null}>
        <git.Panel
          directory={directory}
          tab={tab}
          onTab={(next) => code.navigate({ git: next })}
          onOpen={(...open: Parameters<typeof code.open>) => {
            // A phone shows Git in the code's place, so a file opened from it brings the code back.
            if (code.isMobile) code.navigate({ git: undefined });

            code.open(...open);
          }}
          showing={code.file}
        />
      </Suspense>
    )
  );
};

// The sidebar follows the tab: a commit's or a change's files while its tab shows, the project's
// otherwise, kept mounted so it comes back as it was.
const useSidebarFiles = (file: string | undefined) => {
  const { git } = useEditorHost();
  const [projectFor, setProjectFor] = useState<string>();

  const view =
    file && isViewTab(file) && git?.hasFiles(file) && projectFor !== file ? file : undefined;

  return { git, view, back: () => setProjectFor(file) };
};

const CodeContent: FC<CodeContentProps> = ({ code, directory, data, pane, treePane, codePane }) => {
  const { commitNavigation } = useEditorLayout();
  const { search, isMobile, treeWidth, setTreeWidth, file, open, inApp } = code;
  const sidebar = useSidebarFiles(file);
  const gitAlone = isMobile && Boolean(code.gitTab);
  const showTree = code.showTree && !gitAlone;

  return (
    <CodeTreeContext value={{ shown: showTree, toggle: () => code.toggleTree(!showTree) }}>
      <div
        ref={codeGrid}
        className={`diff-content code-content${showTree ? '' : ' diff-tree-hidden'}`}
        data-tree={showTree ? 'open' : 'closed'}
        style={cssVars({ '--diff-tree-width': `${treeWidth}px` })}
      >
        {showTree && (
          <CodeSidebar ref={treePane}>
            {sidebar.view && sidebar.git && (
              <Suspense fallback={null}>
                <sidebar.git.Files
                  directory={directory}
                  path={sidebar.view}
                  onOpen={open}
                  onBack={sidebar.back}
                />
              </Suspense>
            )}
            <div className="code-project-tree" hidden={Boolean(sidebar.view)}>
              <DirectoryTree
                key={`${directory}:${inApp}`}
                directory={directory}
                editable={inApp}
                files={data.files}
                directories={data.folders}
                // On phones the README only opens when tapped, so it starts unselected.
                selected={isMobile ? search.file : file}
                onSelect={(path) => {
                  // Revealing the open file selects it too; only another file opens.
                  if (path !== file || isMobile) open(path);
                }}
                onOpen={open}
                onClosed={(next) => code.panes.showFile(next)}
                reveal={code.reveal}
              />
            </div>
          </CodeSidebar>
        )}
        {showTree && (
          <TreeResize width={treeWidth} onResize={setTreeWidth} onResizeEnd={commitNavigation} />
        )}
        <div className="code-main">
          {!gitAlone && (
            <CodeFilePane
              code={code}
              directory={directory}
              data={data}
              pane={pane}
              codePane={codePane}
            />
          )}
          {code.symbolsOpen && <SymbolMap panel={code.symbolPanel} />}
          {code.gitTab && <CodeGitPanel code={code} directory={directory} tab={code.gitTab} />}
        </div>
      </div>
    </CodeTreeContext>
  );
};
