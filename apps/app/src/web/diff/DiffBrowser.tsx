import type { DiffLineAnnotation, FileDiffMetadata, SelectedLineRange } from '@pierre/diffs';
import {
  CodeView,
  type CodeViewDiffItem,
  type CodeViewHandle,
  type CodeViewReactOptions,
  WorkerPoolContextProvider,
} from '@pierre/diffs/react';
import { hashText } from '@visor/editor/code-view/hash-text';
import {
  HIGHLIGHT_OPTIONS,
  markCodePreview,
  METRICS,
  WORKER_OPTIONS,
} from '@visor/editor/code-view/pierre';
import { TreeResize } from '@visor/editor/code-view/TreeResize';
import { WorkerSyntaxTheme } from '@visor/editor/code-view/worker';
import { commentLocation } from '@visor/editor/comments/review';
import { OpenInEditor } from '@visor/editor/open-in/OpenInEditor';
import { commentEndLine } from '@visor/shared/code/comments';
import type { CodeComment } from '@visor/shared/code/comments';
import type { DiffScope } from '@visor/shared/types';
import { useCommands } from '@visor/ui/commands/registry';
import { Button, SegmentToggle } from '@visor/ui/controls';
import { slideStartColumn } from '@visor/ui/disclosure-motion';
import { useSyntaxTheme } from '@visor/ui/themes/syntax';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { scrollDistance } from '@visor/ui/vim/scroll-distance';
import {
  Check,
  ChevronDown,
  ChevronRight,
  MessageSquare,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import {
  type CSSProperties,
  type FC,
  type ReactNode,
  type RefObject,
  use,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Checkbox, ToggleButtonGroup } from 'react-aria-components';

import { createScrollKeys, isJump } from '@/web/conversation/scroll-keys';
import {
  commitSidebarWidth,
  setSidebarWidth,
  useSidebarWidth,
} from '@/web/preferences/sidebar-widths';
import { ReviewCommentCard, ReviewCommentEditor } from '@/web/shared/review/Comment';
import type { ReviewDraftState } from '@/web/shared/review/draft';
import { readViewed, saveViewed } from '@/web/shared/review/store';

import { ChangedFileTree } from './ChangedFileTree';
import { FileTreeDrawer } from './FileTreeDrawer';
import { commentRange, excerptFor, MAX_REVIEW_LINES } from './review';
import { ToolbarEnd } from './toolbar-end';
import { fileFingerprint, isTestFile } from './viewed-files';

import reviewSelectionCss from '@visor/editor/code-view/assets/review-selection.css?inline';
import '@visor/editor/code-view/assets/diff.css';
import '@/web/shared/review/assets/review.css';

type Layout = 'unified' | 'split';

// A file's header stays over its code as it scrolls, so it's solid, and a shade darker than the
// code, as the hunk separators are; the panel itself lets the window show through.
const STICKY_HEADER_CSS = '[data-diffs-header][data-sticky]{background-color:var(--sidebar-solid)}';

const COMMON_OPTIONS = {
  overflow: 'wrap',
  hunkSeparators: 'metadata',
  diffIndicators: 'classic',
  unsafeCSS: reviewSelectionCss + STICKY_HEADER_CSS,
  stickyHeaders: true,
  itemMetrics: METRICS,
} as const;

const DIFF_OPTIONS = {
  unified: { ...COMMON_OPTIONS, diffStyle: 'unified' },
  split: { ...COMMON_OPTIONS, diffStyle: 'split' },
} satisfies Record<Layout, CodeViewReactOptions<ReviewLine, undefined>>;

/** Someone else's comment thread shown read-only beside a diff line. */
export type DiffThread = {
  id: string;
  file: string;
  side: 'old' | 'new';
  line: number;
  content?: ReactNode;
};

/**
 * An app that draws comments and lists the files itself, like the iPhone app's sheets.
 * The diff then marks the lines threads are on, and hands writing and reading them to the app.
 */
export type DiffSurface = {
  /** Lines picked for a comment, for the app's own box, when it writes comments itself. */
  compose?: (folder: string, comment: CodeComment) => void;
  /** A marker was tapped: the threads on its line, when the app reads them itself. */
  open?: (ids: readonly string[]) => void;
  /** The file picked last, each time it changes. */
  pick: (name: string | undefined) => void;
  /** What the app's picks do while the diff is up. What it returns lets go of them. */
  handle: (actions: {
    showFile: (name: string) => void;
    reveal: (id: string) => void;
  }) => () => void;
};

/** Where a comment can go at once, besides waiting with the rest of the review. */
export type DiffSendNow = {
  target: ReactNode;
  send: (comment: CodeComment) => void;
  /** What keeping the comment with the rest is called, when it's the next message's. */
  saveLabel?: string;
};

type DiffBrowserProps = {
  files: FileDiffMetadata[];
  /** The file to go to once it's loaded, for arriving from that file. */
  firstFile?: string;
  /** The line in the new file to go to in `firstFile`. */
  firstLine?: number;
  folder?: string;
  scope: DiffScope;
  review: ReviewDraftState;
  /** Controls between the file tree toggle and the layout switch. */
  toolbar?: ReactNode;
  /** Controls after the layout switch. */
  trailing?: ReactNode;
  /** Errors, loading and context between the toolbar and the files. */
  notices?: ReactNode;
  /** Context before the first file that scrolls away with the files, like a commit's message. */
  lead?: ReactNode;
  /** Shown instead of the files once loaded, when there are none. */
  empty?: ReactNode;
  ready: boolean;
  threads?: DiffThread[];
  /** Sends what's waiting at once, for a diff with a conversation for its comments to go to. */
  sendNow?: DiffSendNow;
  /** Covering the window, where the sidebar's toggle hides its file tree instead, as Code's does. */
  fullScreen?: boolean;
  /** An app that shows the comments, the files and the controls itself, in place of the page's. */
  surface?: DiffSurface;
  /** A tree of the files outside the diff, like Code's sidebar, which Files shows and hides. */
  outsideTree?: OutsideTree;
};

/** The files' tree where it lives outside the diff, and the file picked in it or here, either way. */
export type OutsideTree = {
  shown: boolean;
  toggle: () => void;
  picked?: string;
  onPick: (name: string) => void;
};

// The file picked outside goes to it here, and the one this shows is picked there.
const useOutsidePicks = (
  tree: OutsideTree | undefined,
  selected: string | undefined,
  jumpTo: (name: string) => void,
) => {
  const picked = tree?.picked;

  const go = useEffectEvent((name: string) => {
    if (name !== selected) jumpTo(name);
  });

  const tell = useEffectEvent((name: string) => tree?.onPick(name));

  useEffect(() => {
    if (picked) go(picked);
  }, [picked]);

  useEffect(() => {
    if (selected) tell(selected);
  }, [selected]);
};

const countComments = (comments: CodeComment[], scope: DiffScope, threads: DiffThread[]) => {
  const commentCounts = new Map<string, number>();

  for (const comment of comments)
    if (comment.scope === scope)
      commentCounts.set(comment.path, (commentCounts.get(comment.path) ?? 0) + 1);

  for (const thread of threads)
    commentCounts.set(thread.file, (commentCounts.get(thread.file) ?? 0) + 1);

  return commentCounts;
};

const useFileFolding = (firstFile: string | undefined) => {
  const [viewed, setViewed] = useState(() => new Set(readViewed()));
  // Files the owner opened or folded; the rest follow their viewed mark and whether they're tests.
  const [folded, setFolded] = useState(() => new Map<string, boolean>());

  const isViewed = (file: FileDiffMetadata) => viewed.has(fileFingerprint(file));

  const isCollapsed = (file: FileDiffMetadata) =>
    folded.get(file.name) ?? (file.name !== firstFile && (isViewed(file) || isTestFile(file.name)));

  const fold = (name: string, collapsed: boolean) =>
    setFolded((current) => new Map(current).set(name, collapsed));

  const markViewed = (file: FileDiffMetadata, value: boolean) => {
    const next = new Set(viewed);
    const fingerprint = fileFingerprint(file);

    next.delete(fingerprint);

    if (value) next.add(fingerprint);

    setViewed(next);
    saveViewed(next);
    // Viewed files fold away like on GitHub; unmarking one opens it again.
    fold(file.name, value);
  };

  return { isViewed, isCollapsed, fold, markViewed };
};

type FileFolding = ReturnType<typeof useFileFolding>;

const useFileJump = (
  files: FileDiffMetadata[],
  fold: FileFolding['fold'],
  arriving: Pick<DiffBrowserProps, 'firstFile' | 'firstLine'>,
) => {
  const { firstFile, firstLine } = arriving;
  // A file picked since the last arrival; arriving at another one, like from a link, goes there.
  const [picked, setPicked] = useState<{ name: string; arrival?: string }>();
  const view = useRef<CodeViewHandle<ReviewLine, undefined>>(null);
  const arrival = files.find((file) => file.name === firstFile);
  const pickedName = picked?.arrival === firstFile ? picked?.name : undefined;
  const selected = files.find((file) => file.name === pickedName) ?? arrival ?? files[0];
  // Unfolding changes the file's height, so scroll once the viewer has the unfolded file.
  const [jump, setJump] = useState<{ name: string; spot?: Pick<DiffThread, 'side' | 'line'> }>();

  useEffect(() => {
    if (!jump) return;

    view.current?.scrollTo(
      jump.spot
        ? {
            type: 'line',
            id: jump.name,
            lineNumber: jump.spot.line,
            side: jump.spot.side === 'old' ? 'deletions' : 'additions',
            align: 'center',
          }
        : { type: 'item', id: jump.name, align: 'start' },
    );
  }, [jump]);

  const jumpTo = (name: string, spot?: Pick<DiffThread, 'side' | 'line'>) => {
    setPicked({ name, arrival: firstFile });
    fold(name, false);
    setJump({ name, ...(spot ? { spot } : {}) });
  };

  const arrivalName = arrival?.name;

  useEffect(() => {
    if (!arrivalName) return;

    if (firstLine)
      view.current?.scrollTo({
        type: 'line',
        id: arrivalName,
        lineNumber: firstLine,
        align: 'center',
      });
    else view.current?.scrollTo({ type: 'item', id: arrivalName, align: 'start' });
  }, [arrivalName, firstLine]);

  return { view, selected, jumpTo };
};

const useDiffTree = () => {
  const [visible, setVisible] = useState(true);
  const grid = useRef<HTMLDivElement>(null);
  // A phone has no room for the tree beside the diff, so Files opens it in a drawer.
  const [drawerOpen, setDrawerOpen] = useState(false);
  const isMobile = useIsMobile();
  const width = useSidebarWidth('navigation') - 60;
  const setWidth = (next: number) => setSidebarWidth('navigation', next + 60, false);

  return {
    grid,
    visible,
    desktopVisible: visible && !isMobile,
    drawerOpen,
    setDrawerOpen,
    width,
    setWidth,
    toggle: () =>
      isMobile
        ? setDrawerOpen(true)
        : slideStartColumn(grid.current, visible, () => setVisible(!visible)),
  };
};

const useSurfacePicks = (
  surface: DiffSurface | undefined,
  threads: DiffThread[],
  selected: string | undefined,
  jumpTo: (name: string, spot?: Pick<DiffThread, 'side' | 'line'>) => void,
) => {
  const showFile = useEffectEvent((name: string) => jumpTo(name));

  const reveal = useEffectEvent((id: string) => {
    const thread = threads.find((item) => item.id === id);

    if (thread) jumpTo(thread.file, thread);
  });

  useEffect(
    () =>
      surface?.handle({
        showFile: (name) => showFile(name),
        reveal: (id) => reveal(id),
      }),
    [surface],
  );

  useEffect(() => surface?.pick(selected), [surface, selected]);
};

// Covering the window, the sidebar's key shows and hides the file tree.
const useTreeCommand = (fullScreen: boolean, tree: ReturnType<typeof useDiffTree>) =>
  useCommands(
    fullScreen
      ? [
          {
            id: 'diff-file-tree',
            label: tree.visible ? 'Hide file tree' : 'Show file tree',
            icon: PanelLeft,
            keys: 'app.sidebar',
            replaces: 'sidebar',
            run: tree.toggle,
          },
        ]
      : [],
  );

export const DiffBrowser: FC<DiffBrowserProps> = ({
  files,
  firstFile,
  firstLine,
  folder,
  scope,
  review,
  toolbar,
  trailing,
  notices,
  lead,
  empty,
  ready,
  threads = [],
  sendNow,
  fullScreen = false,
  surface,
  outsideTree,
}) => {
  const [layout, setLayout] = useState<Layout>('unified');
  const tree = useDiffTree();

  useTreeCommand(fullScreen, tree);

  const folding = useFileFolding(firstFile);
  const { view, selected, jumpTo } = useFileJump(files, folding.fold, { firstFile, firstLine });

  useSurfacePicks(surface, threads, selected?.name, jumpTo);
  useOutsidePicks(outsideTree, selected?.name, jumpTo);

  return (
    <div data-diff-browser style={{ display: 'contents' }}>
      {!surface && (
        <DiffToolbar
          files={files}
          isViewed={folding.isViewed}
          fileTreeVisible={outsideTree ? outsideTree.shown : tree.desktopVisible}
          onToggleTree={outsideTree ? outsideTree.toggle : tree.toggle}
          layout={layout}
          onLayout={setLayout}
          toolbar={toolbar}
          trailing={trailing}
          folder={folder}
          path={selected?.name}
        />
      )}
      {/* A skeleton among them takes the tree's width, so the files land where its bones were. */}
      <div style={{ display: 'contents', '--diff-tree-width': `${tree.width}px` } as CSSProperties}>
        {notices}
      </div>
      {ready && selected && (
        <DiffContent
          view={view}
          files={files}
          folder={folder}
          surface={surface}
          layout={layout}
          scope={scope}
          review={review}
          threads={threads}
          sendNow={sendNow}
          selected={selected}
          lead={lead}
          grid={tree.grid}
          fileTreeVisible={!surface && !outsideTree && tree.visible}
          treeDrawerOpen={tree.drawerOpen}
          onTreeDrawer={tree.setDrawerOpen}
          treeWidth={tree.width}
          onTreeResize={tree.setWidth}
          folding={folding}
          onSelect={jumpTo}
        />
      )}
      {ready && !selected && empty}
    </div>
  );
};

type DiffToolbarProps = Pick<DiffBrowserProps, 'toolbar' | 'trailing' | 'folder'> & {
  /** The file picked last, which Open in opens. */
  path: string | undefined;
  files: FileDiffMetadata[];
  isViewed: (file: FileDiffMetadata) => boolean;
  fileTreeVisible: boolean;
  onToggleTree: () => void;
  layout: Layout;
  onLayout: (layout: Layout) => void;
};

const DiffToolbar: FC<DiffToolbarProps> = ({
  files,
  isViewed,
  fileTreeVisible,
  onToggleTree,
  layout,
  onLayout,
  toolbar,
  trailing,
  folder,
  path,
}) => (
  <div className="diff-toolbar" {...{ [VIM.pane]: true, [VIM.controls]: true }}>
    <Button
      className="button button-quiet diff-tree-toggle"
      aria-label={fileTreeVisible ? 'Hide file tree' : 'Show file tree'}
      aria-pressed={fileTreeVisible}
      onPress={() => onToggleTree()}
    >
      {fileTreeVisible ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
      <span className="diff-label">Files</span>
    </Button>
    {toolbar}
    {files.length > 0 && (
      <span className="diff-viewed-count">
        {files.filter(isViewed).length} of {files.length} viewed
      </span>
    )}
    <ToggleButtonGroup
      className="diff-layout-buttons"
      aria-label="Diff layout"
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[layout]}
      onSelectionChange={(keys) => {
        const [next] = keys;

        if (next === 'unified' || next === 'split') onLayout(next);
      }}
    >
      <SegmentToggle id="unified">Unified</SegmentToggle>
      <SegmentToggle id="split">Side by side</SegmentToggle>
    </ToggleButtonGroup>
    {folder && <OpenInEditor folder={folder} path={path} compact />}
    {trailing}
    {use(ToolbarEnd)}
  </div>
);

type DiffContentProps = Pick<
  DiffFilesProps,
  | 'view'
  | 'files'
  | 'folder'
  | 'surface'
  | 'layout'
  | 'scope'
  | 'review'
  | 'threads'
  | 'sendNow'
  | 'lead'
> & {
  selected: FileDiffMetadata;
  grid: RefObject<HTMLDivElement | null>;
  fileTreeVisible: boolean;
  treeDrawerOpen: boolean;
  onTreeDrawer: (open: boolean) => void;
  treeWidth: number;
  onTreeResize: (width: number) => void;
  folding: FileFolding;
  onSelect: (name: string) => void;
};

const DiffContent: FC<DiffContentProps> = ({
  selected,
  grid,
  fileTreeVisible,
  treeDrawerOpen,
  onTreeDrawer,
  treeWidth,
  onTreeResize,
  onSelect,
  ...diff
}) => {
  const { files, scope } = diff;
  const commentCounts = countComments(diff.review.draft.comments, scope, diff.threads);

  return (
    <div
      ref={grid}
      className={`diff-content${fileTreeVisible ? '' : ' diff-tree-hidden'}`}
      style={{ '--diff-tree-width': `${treeWidth}px` } as CSSProperties}
    >
      {/* The tree sets its own inline display, so hiding it means not rendering it. */}
      {fileTreeVisible && (
        <div className="diff-file-tree-pane" {...{ [VIM.pane]: true }}>
          <ChangedFileTree
            key={[scope, ...files.map((file) => file.name)].join('\n')}
            files={files}
            selected={selected.name}
            commentCounts={commentCounts}
            onSelect={onSelect}
          />
        </div>
      )}
      <FileTreeDrawer
        files={files}
        selected={selected.name}
        commentCounts={commentCounts}
        isOpen={treeDrawerOpen}
        onOpenChange={onTreeDrawer}
        onSelect={onSelect}
      />
      {fileTreeVisible && (
        <TreeResize
          width={treeWidth}
          onResize={onTreeResize}
          onResizeEnd={() => commitSidebarWidth('navigation')}
        />
      )}
      <DiffFiles
        key={scope}
        {...diff}
        onStep={(step) => {
          const next = files[files.findIndex((file) => file.name === selected.name) + step];

          if (next) onSelect(next.name);
        }}
      />
    </div>
  );
};

type ReviewLine = { side: 'old' | 'new'; line: number };

type DiffFilesProps = {
  view: RefObject<CodeViewHandle<ReviewLine, undefined> | null>;
  files: FileDiffMetadata[];
  folder?: string | undefined;
  surface?: DiffSurface | undefined;
  layout: Layout;
  scope: DiffScope;
  review: ReviewDraftState;
  threads: DiffThread[];
  sendNow?: DiffSendNow;
  lead?: ReactNode;
  folding: FileFolding;
  /** { and } step to the previous or next file. */
  onStep: (step: 1 | -1) => void;
};

const annotation = (anchor: string): DiffLineAnnotation<ReviewLine> => {
  const [side, line] = anchor.split(':');

  return {
    side: side === 'old' ? 'deletions' : 'additions',
    lineNumber: Number(line),
    metadata: { side: side === 'old' ? 'old' : 'new', line: Number(line) },
  };
};

const lineAnchors = (threads: DiffThread[], comments: CodeComment[], name: string) =>
  [
    ...new Set([
      ...threads
        .filter((thread) => thread.file === name)
        .map((thread) => `${thread.side}:${thread.line}`),
      ...comments
        .filter((comment) => comment.path === name)
        .map((comment) => `${comment.oldSide ? 'old' : 'new'}:${commentEndLine(comment)}`),
    ]),
  ].join(',');

// CodeView keeps an item as drawn until its version changes, so the version covers its
// change, fold and anchors. Typing in a comment changes none of them.
const diffItems = (
  files: FileDiffMetadata[],
  isCollapsed: (file: FileDiffMetadata) => boolean,
  threads: DiffThread[],
  comments: CodeComment[],
) =>
  files.map((file): CodeViewDiffItem<ReviewLine> => {
    const collapsed = isCollapsed(file);
    const lines = lineAnchors(threads, comments, file.name);

    return {
      id: file.name,
      type: 'diff',
      fileDiff: file,
      collapsed,
      annotations: lines.split(',').filter(Boolean).map(annotation),
      version: hashText([fileFingerprint(file), collapsed, lines].join('|')),
    };
  });

const selectedLinesFor = (
  editing: CodeComment | undefined,
  selection: { id: string; range: SelectedLineRange } | null,
) =>
  editing
    ? {
        id: editing.path,
        range: {
          side: editing.oldSide ? ('deletions' as const) : ('additions' as const),
          start: editing.line,
          end: commentEndLine(editing),
        },
      }
    : selection;

// The conversation's Vim scroll keys: j, k, gg, G, Ctrl+D/U/F/B/E/Y, and { and } between files.
const useDiffScrollKeys = (
  preview: RefObject<HTMLDivElement | null>,
  onStep: (step: 1 | -1) => void,
) => {
  const [readScrollKey] = useState(createScrollKeys);

  const onScrollKey = useEffectEvent((event: KeyboardEvent) => {
    const element = preview.current?.querySelector('[data-code-preview]');

    // The diff window's header shares its keys, so a click there doesn't strand them.
    const scope =
      preview.current?.closest('[data-diff-window]') ??
      preview.current?.closest('[data-diff-browser]');

    if (!scope || !event.composedPath().includes(scope)) return;

    const action = readScrollKey(event);

    if (!element || !action || action === 'next-section' || action === 'previous-section') return;

    event.preventDefault();

    if (isJump(action)) onStep(action === 'next-item' ? 1 : -1);
    else if (action === 'top' || action === 'bottom')
      element.scrollTo({ top: action === 'top' ? 0 : element.scrollHeight });
    else element.scrollBy({ top: scrollDistance(action, element.clientHeight) });
  });

  useEffect(() => {
    window.addEventListener('keydown', onScrollKey);
    window.addEventListener('focusin', readScrollKey.reset);

    return () => {
      window.removeEventListener('keydown', onScrollKey);
      window.removeEventListener('focusin', readScrollKey.reset);
    };
  }, [readScrollKey.reset]);
};

/** With a surface, the app's own box takes the picked lines' comment in place of the page's. */
const useLineComments = (
  files: FileDiffMetadata[],
  scope: DiffScope,
  review: ReviewDraftState,
  surface?: DiffSurface,
  folder?: string,
) => {
  const [editing, setEditing] = useState<CodeComment>();
  const [selection, setSelection] = useState<{ id: string; range: SelectedLineRange } | null>(null);
  const [rangeError, setRangeError] = useState('');
  const saved = review.draft.comments.filter((comment) => comment.scope === scope);

  const comments =
    editing && !saved.some((comment) => comment.id === editing.id) ? [...saved, editing] : saved;

  const startComment = (name: string, range: SelectedLineRange) => {
    const file = files.find((item) => item.name === name);
    const lines = commentRange(range);
    const excerpt = file && lines && excerptFor(file, lines.side, lines.start, lines.end);

    setSelection(null);

    if (!lines || excerpt === undefined) {
      setRangeError(`Choose up to ${MAX_REVIEW_LINES} changed lines on one side of the diff.`);

      return;
    }

    setRangeError('');

    const compose = surface?.compose;

    (compose && folder ? (comment: CodeComment) => compose(folder, comment) : setEditing)({
      id: crypto.randomUUID(),
      scope,
      path: name,
      line: lines.start,
      endLine: lines.end,
      text: excerpt,
      note: '',
      ...(lines.side === 'old' ? { oldSide: scope } : {}),
    });
  };

  return {
    editing,
    setEditing,
    selectedLines: selectedLinesFor(editing, selection),
    setSelection,
    rangeError,
    comments,
    startComment,
  };
};

const useDiffOptions = (
  layout: Layout,
  startComment: (name: string, range: SelectedLineRange) => void,
) => {
  // Pierre keeps its option callbacks, so they read the latest handler through a ref.
  const startCommentRef = useRef(startComment);

  useLayoutEffect(() => {
    startCommentRef.current = startComment;
  });

  const syntax = useSyntaxTheme();
  // Wrapped rows on a phone have heights Pierre only learns by drawing them, so it keeps moving
  // the scroll under the finger. Unwrapped rows are all one line tall, as in Code.
  const overflow = useIsMobile() ? 'scroll' : COMMON_OPTIONS.overflow;

  return useMemo(
    () =>
      ({
        ...DIFF_OPTIONS[layout],
        ...syntax,
        overflow,
        enableLineSelection: true,
        enableGutterUtility: true,
        onGutterUtilityClick: (range: SelectedLineRange, context: { item: { id: string } }) =>
          startCommentRef.current(context.item.id, range),
        onLineSelectionEnd: (
          range: SelectedLineRange | null,
          context: { item: { id: string } },
        ) => {
          if (range) startCommentRef.current(context.item.id, range);
        },
      }) satisfies CodeViewReactOptions<ReviewLine, undefined>,
    [layout, syntax, overflow],
  );
};

// Every changed file in one scroll, each folding on its header like GitHub's Files changed.
const DiffFiles: FC<DiffFilesProps> = ({
  view,
  files,
  folder,
  surface,
  layout,
  scope,
  review,
  threads,
  sendNow,
  lead,
  folding,
  onStep,
}) => {
  const preview = useRef<HTMLDivElement>(null);

  const { editing, setEditing, selectedLines, setSelection, rangeError, comments, startComment } =
    useLineComments(files, scope, review, surface, folder);

  const options = useDiffOptions(layout, startComment);
  const fileOf = (id: string) => files.find((file) => file.name === id);

  useDiffScrollKeys(preview, onStep);

  return (
    // Focusable for Ctrl+H/J/K/L to land on, without a Tab stop of its own.
    <div
      ref={preview}
      className="diff-review-preview"
      tabIndex={-1}
      {...{ [VIM.pane]: true, [VIM.scroll]: true }}
    >
      {rangeError && (
        <p className="diff-range-error" role="alert">
          {rangeError}
        </p>
      )}
      <WorkerPoolContextProvider
        poolOptions={WORKER_OPTIONS}
        highlighterOptions={HIGHLIGHT_OPTIONS}
      >
        <WorkerSyntaxTheme />
        <CodeView
          ref={view}
          className="diff-preview"
          containerRef={markCodePreview}
          items={diffItems(files, folding.isCollapsed, threads, comments)}
          options={options}
          selectedLines={selectedLines}
          onSelectedLinesChange={setSelection}
          renderCodeViewHeader={lead ? () => lead : undefined}
          renderHeaderPrefix={(item) => renderFold(fileOf(item.id), folding)}
          renderHeaderMetadata={(item) => renderViewed(fileOf(item.id), folding)}
          renderAnnotation={({ metadata }, _file, item) => (
            <LineThread
              id={item.id}
              metadata={metadata}
              threads={threads}
              comments={comments}
              editing={editing}
              review={review}
              sendNow={sendNow}
              surface={surface}
              onEdit={setEditing}
            />
          )}
        />
      </WorkerPoolContextProvider>
    </div>
  );
};

const renderFold = (file: FileDiffMetadata | undefined, folding: FileFolding) =>
  file ? (
    <FileFold file={file} collapsed={folding.isCollapsed(file)} onFold={folding.fold} />
  ) : null;

const renderViewed = (file: FileDiffMetadata | undefined, folding: FileFolding) =>
  file ? (
    <FileViewed file={file} viewed={folding.isViewed(file)} onViewed={folding.markViewed} />
  ) : null;

type FileFoldProps = {
  file: FileDiffMetadata;
  collapsed: boolean;
  onFold: (name: string, collapsed: boolean) => void;
};

const FileFold: FC<FileFoldProps> = ({ file, collapsed, onFold }) => (
  <Button
    className="diff-file-fold"
    aria-label={collapsed ? `Expand ${file.name}` : `Collapse ${file.name}`}
    aria-expanded={!collapsed}
    onPress={() => onFold(file.name, !collapsed)}
  >
    {collapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
  </Button>
);

type FileViewedProps = {
  file: FileDiffMetadata;
  viewed: boolean;
  onViewed: (file: FileDiffMetadata, viewed: boolean) => void;
};

const FileViewed: FC<FileViewedProps> = ({ file, viewed, onViewed }) => (
  <Checkbox
    className="diff-file-viewed"
    isSelected={viewed}
    onChange={(value) => onViewed(file, value)}
    aria-label={`Viewed ${file.name}`}
  >
    <span className="diff-file-viewed-box" aria-hidden="true">
      <Check size={13} />
    </span>
    Viewed
  </Checkbox>
);

type LineThreadProps = DraftCommentsProps & {
  threads: DiffThread[];
  surface?: DiffSurface | undefined;
};

// With somewhere to go, the same way out of the box as a comment on a file.
const sendNowButtons = (sendNow: DiffSendNow | undefined, comment: CodeComment, done: () => void) =>
  sendNow && {
    ...(sendNow.saveLabel ? { saveLabel: sendNow.saveLabel } : {}),
    send: {
      label: 'Send now',
      target: sendNow.target,
      onSend: (text: string) => {
        sendNow.send({ ...comment, note: text });
        done();
      },
    },
  };

const LineThread: FC<LineThreadProps> = ({ threads, surface, ...drafts }) => {
  const { id, metadata } = drafts;

  const here = threads.filter(
    (thread) =>
      thread.file === id && thread.side === metadata?.side && thread.line === metadata.line,
  );

  return (
    <div className="review-line-thread">
      {surface?.open ? (
        <ThreadMarker ids={here.map((thread) => thread.id)} onOpen={surface.open} />
      ) : (
        here.map((thread) => (
          <div key={thread.id} className="review-line-existing">
            {thread.content}
          </div>
        ))
      )}
      <DraftComments {...drafts} />
    </div>
  );
};

type DraftCommentsProps = {
  id: string;
  metadata?: ReviewLine | undefined;
  comments: CodeComment[];
  editing?: CodeComment | undefined;
  review: ReviewDraftState;
  sendNow?: DiffSendNow | undefined;
  onEdit: (comment: CodeComment | undefined) => void;
};

// The owner's comments on this line still waiting in the review, and the one being written.
const DraftComments: FC<DraftCommentsProps> = ({
  id,
  metadata,
  comments,
  editing,
  review,
  sendNow,
  onEdit,
}) =>
  comments
    .filter(
      (comment) =>
        comment.path === id &&
        (comment.oldSide ? 'old' : 'new') === metadata?.side &&
        commentEndLine(comment) === metadata.line,
    )
    .map((comment) =>
      editing?.id === comment.id ? (
        <ReviewCommentEditor
          key={comment.id}
          label={`Comment on ${commentLocation(editing)}`}
          initialText={editing.note ?? ''}
          compact
          {...sendNowButtons(sendNow, editing, () => onEdit(undefined))}
          onSave={(text) => {
            review.save({ ...editing, note: text });
            onEdit(undefined);
          }}
          onCancel={() => onEdit(undefined)}
        />
      ) : (
        <ReviewCommentCard
          key={comment.id}
          label={commentLocation(comment)}
          text={comment.note ?? ''}
          onEdit={() => onEdit(comment)}
          onDelete={() => review.remove(comment.id)}
        />
      ),
    );

type ThreadMarkerProps = {
  ids: string[];
  onOpen: (ids: readonly string[]) => void;
};

// Where the app's sheets show a line's threads, in place of their cards.
const ThreadMarker: FC<ThreadMarkerProps> = ({ ids, onOpen }) =>
  ids.length > 0 && (
    <Button
      className="review-line-marker"
      aria-label={ids.length === 1 ? 'Open the comment' : `Open ${ids.length} comments`}
      onPress={() => onOpen(ids)}
    >
      <MessageSquare size={14} aria-hidden="true" />
      {ids.length > 1 && <span>{ids.length}</span>}
    </Button>
  );
