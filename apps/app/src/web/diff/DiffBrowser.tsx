import type { DiffLineAnnotation, FileDiffMetadata, SelectedLineRange } from '@pierre/diffs';
import { CodeView, useWorkerPool } from '@pierre/diffs/react';
import type { CodeViewDiffItem, CodeViewHandle, CodeViewReactOptions } from '@pierre/diffs/react';
import { DiffWorkerPool } from '@visor/editor/code-view/DiffWorkerPool';
import { markCodePreview, METRICS } from '@visor/editor/code-view/pierre';
import { TreeResize } from '@visor/editor/code-view/TreeResize';
import { OpenInEditor } from '@visor/editor/open-in/OpenInEditor';
import { cssVars } from '@visor/shared/appearance/css-vars';
import { navigationWidthFor, treeWidthOf } from '@visor/shared/appearance/sidebar-widths';
import { commentEndLine } from '@visor/shared/code/comments';
import type { CodeComment } from '@visor/shared/code/comments';
import { commentLocation, commentRange, REVIEW_RANGE_ERROR } from '@visor/shared/code/review';
import type { DiffScope } from '@visor/shared/git/diff-scopes';
import { fileFingerprint, isTestFile, NO_LINES_TO_SHOW } from '@visor/shared/git/viewed-files';
import { fnv1a } from '@visor/shared/hashing/fnv1a';
import { errorText } from '@visor/ui/api';
import { useCommands } from '@visor/ui/commands/registry';
import { SegmentToggle } from '@visor/ui/controls/controls';
import { slideStartColumn } from '@visor/ui/controls/disclosure-motion';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { useSyntaxTheme } from '@visor/ui/themes/syntax';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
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
  use,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { CSSProperties, FC, ReactNode, RefObject } from 'react';
import {
  Button,
  CheckboxButton,
  CheckboxField,
  ToggleButton,
  ToggleButtonGroup,
} from 'react-aria-components';

import { createScrollKeys, isJump, scrollMove } from '~/web/conversation/scroll-keys';
import {
  commitSidebarWidth,
  setSidebarWidth,
  useSidebarWidth,
} from '~/web/preferences/sidebar-widths';
import { ReviewCommentCard, ReviewCommentEditor } from '~/web/shared/review/Comment';
import type { ReviewDraftState } from '~/web/shared/review/draft';
import { sendNowButton } from '~/web/shared/review/send-now';
import { readViewed, saveViewedMark } from '~/web/shared/review/store';

import { ChangedFileTree } from './ChangedFileTree';
import { FileTreeDrawer } from './FileTreeDrawer';
import { excerptFor } from './review';
import { ToolbarEnd } from './toolbar-end';

import reviewSelectionCss from '@visor/editor/code-view/assets/review-selection.css?inline';
import '@visor/editor/code-view/assets/diff.css';
import '~/web/shared/review/assets/review.css';

type Layout = 'unified' | 'split';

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

export type DiffThread = {
  id: string;
  file: string;
  side: 'old' | 'new';
  line: number;
  content?: ReactNode;
};

export type DiffSurface = {
  compose?: (directory: string, comment: CodeComment) => void;
  open?: (ids: readonly string[]) => void;
  pick: (name: string | undefined) => void;
  handle: (actions: {
    showFile: (name: string) => void;
    reveal: (id: string) => void;
  }) => () => void;
};

export type DiffSendNow = {
  target: ReactNode;
  send: (comment: CodeComment) => void | Promise<void>;
  saveLabel?: string;
  sendsFirst?: boolean;
};

type DiffBrowserProps = {
  files: FileDiffMetadata[];
  firstFile?: string;
  firstLine?: number;
  directory?: string;
  scope: DiffScope;
  review: ReviewDraftState;
  toolbar?: ReactNode;
  trailing?: ReactNode;
  notices?: ReactNode;
  pending?: boolean;
  skeleton?: ReactNode;
  lead?: ReactNode;
  empty?: ReactNode;
  ready: boolean;
  threads?: DiffThread[];
  sendNow?: DiffSendNow;
  fullScreen?: boolean;
  surface?: DiffSurface;
  outsideTree?: OutsideTree;
  viewed?: ViewedMarks;
};

export type ViewedMarks = {
  has: (name: string) => boolean;
  set: (name: string, viewed: boolean) => void;
};

export type OutsideTree = {
  shown: boolean;
  toggle: () => void;
  picked?: string;
  onPick: (name: string) => void;
};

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

  for (const comment of comments) {
    if (comment.scope === scope) {
      commentCounts.set(comment.path, (commentCounts.get(comment.path) ?? 0) + 1);
    }
  }

  for (const thread of threads) {
    commentCounts.set(thread.file, (commentCounts.get(thread.file) ?? 0) + 1);
  }

  return commentCounts;
};

const useFileFolding = (firstFile: string | undefined, marks: ViewedMarks | undefined) => {
  const [viewed, setViewed] = useState(() => new Set(readViewed()));
  const [folded, setFolded] = useState(() => new Map<string, boolean>());

  const isViewed = (file: FileDiffMetadata) =>
    marks ? marks.has(file.name) : viewed.has(fileFingerprint(file));

  const isCollapsed = (file: FileDiffMetadata) =>
    folded.get(file.name) ?? (file.name !== firstFile && (isViewed(file) || isTestFile(file.name)));

  const fold = (name: string, collapsed: boolean) =>
    setFolded((current) => new Map(current).set(name, collapsed));

  const markViewed = (file: FileDiffMetadata, value: boolean) => {
    fold(file.name, value);

    if (marks) return marks.set(file.name, value);

    setViewed(new Set(saveViewedMark(fileFingerprint(file), value)));
  };

  return { isViewed, isCollapsed, fold, markViewed };
};

type FileFolding = ReturnType<typeof useFileFolding>;

// Pierre's viewer draws nothing, not even `lead`, until its worker pool has started.
const usePoolStarted = () => {
  const pool = useWorkerPool();

  useEffect(() => {
    // A pool that fails to start reports workersFailed, and Pierre highlights on the main thread.
    pool?.initialize().catch(() => {});
  }, [pool]);

  return useSyncExternalStore(
    (onChange) => pool?.subscribeToStatChanges(onChange) ?? (() => {}),
    () => {
      const stats = pool?.getStats();

      return !stats || stats.managerState === 'initialized' || stats.workersFailed;
    },
  );
};

const useFileJump = (
  files: FileDiffMetadata[],
  fold: FileFolding['fold'],
  arriving: Pick<DiffBrowserProps, 'firstFile' | 'firstLine'>,
) => {
  const { firstFile, firstLine } = arriving;
  const drawable = usePoolStarted();
  const [picked, setPicked] = useState<{ name: string; arrival?: string }>();
  const view = useRef<CodeViewHandle<ReviewLine, undefined>>(null);
  const arrival = files.find((file) => file.name === firstFile);
  const pickedName = picked?.arrival === firstFile ? picked?.name : undefined;
  const selected = files.find((file) => file.name === pickedName) ?? arrival ?? files[0];
  const [jump, setJump] = useState<{ name: string; spot?: Pick<DiffThread, 'side' | 'line'> }>();

  useEffect(() => {
    if (!jump || !drawable) return;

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
  }, [jump, drawable]);

  const jumpTo = (name: string, spot?: Pick<DiffThread, 'side' | 'line'>) => {
    setPicked({ name, arrival: firstFile });
    fold(name, false);
    setJump({ name, ...(spot ? { spot } : {}) });
  };

  const arrivalName = arrival?.name;

  useEffect(() => {
    if (!arrivalName || !drawable) return;

    if (firstLine) {
      view.current?.scrollTo({
        type: 'line',
        id: arrivalName,
        lineNumber: firstLine,
        align: 'center',
      });
    } else view.current?.scrollTo({ type: 'item', id: arrivalName, align: 'start' });
  }, [arrivalName, firstLine, drawable]);

  return { view, drawable, selected, jumpTo };
};

const useDiffTree = () => {
  const [visible, setVisible] = useState(true);
  const grid = useRef<HTMLDivElement>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const isMobile = useIsMobile();
  const width = treeWidthOf(useSidebarWidth('navigation'));
  const setWidth = (next: number) => setSidebarWidth('navigation', navigationWidthFor(next), false);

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

export const DiffBrowser: FC<DiffBrowserProps> = (props) => (
  <DiffWorkerPool>
    <DiffPanes {...props} />
  </DiffWorkerPool>
);

const showing = (ready: boolean, selected: boolean, drawable: boolean, pending: boolean) => ({
  skeleton: pending || (ready && selected && !drawable),
  diff: ready && selected && drawable,
  empty: ready && !selected,
});

const useDiffPicks = ({
  files,
  firstFile,
  firstLine,
  viewed,
  surface,
  threads,
  outsideTree,
}: Pick<
  DiffBrowserProps,
  'files' | 'firstFile' | 'firstLine' | 'viewed' | 'surface' | 'outsideTree'
> & { threads: DiffThread[] }) => {
  const folding = useFileFolding(firstFile, viewed);
  const jump = useFileJump(files, folding.fold, { firstFile, firstLine });

  useSurfacePicks(surface, threads, jump.selected?.name, jump.jumpTo);
  useOutsidePicks(outsideTree, jump.selected?.name, jump.jumpTo);

  return { folding, ...jump };
};

const DiffPanes: FC<DiffBrowserProps> = ({
  files,
  directory,
  scope,
  review,
  toolbar,
  trailing,
  notices,
  pending = false,
  skeleton,
  lead,
  empty,
  ready,
  threads = [],
  sendNow,
  fullScreen = false,
  surface,
  outsideTree,
  ...arriving
}) => {
  const [layout, setLayout] = useState<Layout>('unified');
  const tree = useDiffTree();
  const commentBox = useCommentBox(review.key);

  useTreeCommand(fullScreen, tree);

  const picks = useDiffPicks({ ...arriving, files, surface, threads, outsideTree });
  const { folding, view, drawable, selected, jumpTo } = picks;

  const treeControl = outsideTree ?? { shown: tree.desktopVisible, toggle: tree.toggle };
  const shown = showing(ready, Boolean(selected), drawable, pending);

  return (
    <div data-diff-browser style={{ display: 'contents' }}>
      {!surface && (
        <DiffToolbar
          files={files}
          isViewed={folding.isViewed}
          fileTreeVisible={treeControl.shown}
          onToggleTree={treeControl.toggle}
          layout={layout}
          onLayout={setLayout}
          toolbar={toolbar}
          trailing={trailing}
          directory={directory}
          path={selected?.name}
        />
      )}
      <div style={{ display: 'contents', '--diff-tree-width': `${tree.width}px` } as CSSProperties}>
        {notices}
        {shown.skeleton && skeleton}
      </div>
      {shown.diff && selected && (
        <DiffContent
          view={view}
          files={files}
          directory={directory}
          surface={surface}
          layout={layout}
          scope={scope}
          review={review}
          commentBox={commentBox}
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
      {shown.empty && empty}
    </div>
  );
};

type DiffToolbarProps = Pick<DiffBrowserProps, 'toolbar' | 'trailing' | 'directory'> & {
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
  directory,
  path,
}) => (
  <div className="diff-toolbar" {...{ [VIM.pane]: true, [VIM.controls]: true }}>
    <ToggleButton
      className="button button-quiet diff-tree-toggle"
      aria-label={fileTreeVisible ? 'Hide file tree' : 'Show file tree'}
      isSelected={fileTreeVisible}
      onChange={() => onToggleTree()}
    >
      {fileTreeVisible ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
      <span className="diff-label">Files</span>
    </ToggleButton>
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
    {directory && <OpenInEditor folder={directory} path={path} compact />}
    {trailing}
    {use(ToolbarEnd)}
  </div>
);

type DiffContentProps = Pick<
  DiffFilesProps,
  | 'view'
  | 'files'
  | 'directory'
  | 'surface'
  | 'layout'
  | 'scope'
  | 'review'
  | 'commentBox'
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
      style={cssVars({ '--diff-tree-width': `${treeWidth}px` })}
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
  directory?: string | undefined;
  surface?: DiffSurface | undefined;
  layout: Layout;
  scope: DiffScope;
  review: ReviewDraftState;
  commentBox: CommentBox;
  threads: DiffThread[];
  sendNow?: DiffSendNow;
  lead?: ReactNode;
  folding: FileFolding;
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
      version: fnv1a([fileFingerprint(file), collapsed, lines].join('|')),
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

const useDiffScrollKeys = (
  preview: RefObject<HTMLDivElement | null>,
  onStep: (step: 1 | -1) => void,
) => {
  const [readScrollKey] = useState(createScrollKeys);

  const onScrollKey = useEffectEvent((event: KeyboardEvent) => {
    const element = preview.current?.querySelector('[data-code-preview]');

    const scope =
      preview.current?.closest('[data-diff-window]') ??
      preview.current?.closest('[data-diff-browser]');

    if (!scope || !event.composedPath().includes(scope)) return;

    const action = readScrollKey(event);

    if (!element || !action || action === 'next-section' || action === 'previous-section') return;

    event.preventDefault();

    if (isJump(action)) onStep(action === 'next-item' ? 1 : -1);
    else scrollMove(element, action);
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

const useCommentBox = (review: string) => {
  const [open, setOpen] = useState<{ review: string; comment: CodeComment }>();
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState('');

  return {
    editing: open?.review === review ? open.comment : undefined,
    setEditing: (comment: CodeComment | undefined) => setOpen(comment && { review, comment }),
    sending,
    setSending,
    failure,
    setFailure,
  };
};

type CommentBox = ReturnType<typeof useCommentBox>;

const useLineComments = (
  files: FileDiffMetadata[],
  scope: DiffScope,
  review: ReviewDraftState,
  { editing, setEditing, sending, setSending, failure, setFailure }: CommentBox,
  surface?: DiffSurface,
  directory?: string,
) => {
  const [selection, setSelection] = useState<{ id: string; range: SelectedLineRange } | null>(null);
  const [rangeError, setRangeError] = useState('');

  const unsaved =
    editing && !review.draft.comments.some((comment) => comment.id === editing.id)
      ? editing
      : undefined;

  const comments = [...review.draft.comments, ...(unsaved ? [unsaved] : [])].filter(
    (comment) => comment.scope === scope,
  );

  const startComment = (name: string, range: SelectedLineRange) => {
    const file = files.find((item) => item.name === name);
    const lines = commentRange(range);
    const excerpt = file && lines && excerptFor(file, lines.side, lines.start, lines.end);

    setSelection(null);

    if (sending) return;

    if (!lines || excerpt === undefined) {
      setRangeError(REVIEW_RANGE_ERROR);

      return;
    }

    setRangeError('');
    setFailure('');

    const compose = surface?.compose;

    (compose && directory ? (comment: CodeComment) => compose(directory, comment) : setEditing)({
      id: crypto.randomUUID(),
      scope,
      path: name,
      line: lines.start,
      endLine: lines.end,
      text: excerpt,
      note: unsaved?.note ?? '',
      ...(lines.side === 'old' ? { oldSide: scope } : {}),
    });
  };

  const send = (sent: void | Promise<void>) => {
    setSending(true);
    setFailure('');

    return Promise.resolve(sent)
      .then(
        () => setEditing(undefined),
        (error: unknown) => setFailure(errorText(error)),
      )
      .finally(() => setSending(false));
  };

  return {
    box: {
      editing,
      sending,
      failure,
      onEdit: (comment: CodeComment | undefined) => {
        if (sending) return;

        setEditing(comment);

        if (comment?.id !== editing?.id) setFailure('');
      },
      onSend: send,
    },
    selectedLines: selectedLinesFor(editing?.scope === scope ? editing : undefined, selection),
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

const DiffFiles: FC<DiffFilesProps> = ({
  view,
  files,
  directory,
  surface,
  layout,
  scope,
  review,
  commentBox,
  threads,
  sendNow,
  lead,
  folding,
  onStep,
}) => {
  const preview = useRef<HTMLDivElement>(null);

  const { box, selectedLines, setSelection, rangeError, comments, startComment } = useLineComments(
    files,
    scope,
    review,
    commentBox,
    surface,
    directory,
  );

  const options = useDiffOptions(layout, startComment);
  const fileOf = (id: string) => files.find((file) => file.name === id);

  useDiffScrollKeys(preview, onStep);

  return (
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
            {...box}
            review={review}
            sendNow={sendNow}
            surface={surface}
          />
        )}
      />
    </div>
  );
};

const renderFold = (file: FileDiffMetadata | undefined, folding: FileFolding) =>
  file ? (
    <FileFold file={file} collapsed={folding.isCollapsed(file)} onFold={folding.fold} />
  ) : null;

const renderViewed = (file: FileDiffMetadata | undefined, folding: FileFolding) =>
  file ? (
    <>
      {!file.hunks.length && (
        <span className="diff-file-empty" title={NO_LINES_TO_SHOW}>
          No lines
        </span>
      )}
      <FileViewed file={file} viewed={folding.isViewed(file)} onViewed={folding.markViewed} />
    </>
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
  <CheckboxField
    isSelected={viewed}
    onChange={(value) => onViewed(file, value)}
    aria-label={`Viewed ${file.name}`}
  >
    <CheckboxButton className="diff-file-viewed">
      <span className="diff-file-viewed-box" aria-hidden="true">
        <Check size={13} />
      </span>
      Viewed
    </CheckboxButton>
  </CheckboxField>
);

type LineThreadProps = DraftCommentsProps & {
  threads: DiffThread[];
  surface?: DiffSurface | undefined;
};

const boxButtons = (
  {
    sendNow,
    review,
    onEdit,
    onSend,
  }: Pick<DraftCommentsProps, 'sendNow' | 'review' | 'onEdit' | 'onSend'>,
  comment: CodeComment,
) => {
  const save = (note: string) => {
    review.save({ ...comment, note });
    onEdit(undefined);
  };

  if (!sendNow) return { onSave: save };

  const { target, saveLabel = 'Save comment', send, sendsFirst } = sendNow;

  if (sendsFirst) {
    return {
      target,
      saveLabel: 'Send',
      onSave: (note: string) => onSend(send({ ...comment, note })),
      second: { label: saveLabel, onPress: save },
    };
  }

  return {
    target,
    saveLabel,
    onSave: save,
    second: sendNowButton((note) => {
      void send({ ...comment, note });
      onEdit(undefined);
    }),
  };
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
  sending: boolean;
  failure: string;
  onEdit: (comment: CodeComment | undefined) => void;
  onSend: (sent: void | Promise<void>) => Promise<void>;
};

const DraftComments: FC<DraftCommentsProps> = ({
  id,
  metadata,
  comments,
  editing,
  review,
  sendNow,
  sending,
  failure,
  onEdit,
  onSend,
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
          // oxlint-disable-next-line visor/comments -- Pierre unmounts annotations of files scrolled out of view
          onChange={(note) => onEdit({ ...editing, note })}
          isSending={sending}
          sendFailure={failure}
          {...boxButtons({ sendNow, review, onEdit, onSend }, editing)}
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
