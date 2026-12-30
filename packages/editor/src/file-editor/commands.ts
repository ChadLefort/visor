import type { EditorView } from '@codemirror/view';
import { pathAndLines } from '@visor/shared/code/review';
import type { Command } from '@visor/ui/commands/registry';
import type { ContextMenuItem, ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { clipboardItems } from '@visor/ui/context-menu/fallback';
import { copyText } from '@visor/ui/controls/useCopy';
import { keyLabel } from '@visor/ui/keys/keymap';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Info,
  Lightbulb,
  Link,
  ListTree,
  MessageCircleQuestion,
  MessageSquarePlus,
  Network,
  PencilLine,
  RefreshCw,
  Send,
  Shapes,
  SquareArrowOutUpRight,
  TextCursorInput,
  TriangleAlert,
  Wrench,
} from 'lucide-react';

import { askAboutHere } from '../comments/ask';
import { selectedLines } from '../comments/comments';
import {
  addSelectionToMessage,
  commentOnFile,
  commentOnSelection,
} from '../comments/file-comments';
import { gitMenuCommands } from '../git/commands';
import { leaderCommand } from '../keys/leader-command';
import {
  codeActionsHere,
  findReferencesHere,
  goToLocationHere,
  hasErrorHere,
  jumpToErrorHere,
  organizeImportsHere,
  renameHere,
  sendErrorHere,
  showHoverHere,
  showSignatureHere,
} from '../lsp/file-editor-language';
import { lspLanguage } from '../lsp/language';
import {
  callHierarchyHere,
  fileSymbolsHere,
  problemsHere,
  projectSymbolsHere,
  restartServerHere,
  serverStatusHere,
  toggleInlayHintsHere,
} from '../symbols/commands';
import {
  CALL_HIERARCHY,
  CODE_ACTIONS,
  COMMENT_FILE,
  COMMENT_LINES,
  EXPLAIN_THIS,
  FILE_SYMBOLS,
  FIND_REFERENCES,
  FIX_THIS,
  GO_TO_DEFINITION,
  GO_TO_IMPLEMENTATION,
  GO_TO_TYPE,
  NEXT_ERROR,
  ORGANIZE_IMPORTS,
  PREVIOUS_ERROR,
  PROJECT_SYMBOLS,
  RENAME_SYMBOL,
  RESTART_LANGUAGE_SERVER,
  SEND_ERROR,
  SERVER_STATUS,
  SHOW_HOVER,
  SHOW_PROBLEMS,
  SHOW_SIGNATURE,
  TOGGLE_INLAY_HINTS,
} from '../tab-commands';
import { vimKeyOf } from '../vim/bindings';
import { leaveVisual, selectingLines } from '../vim/file-editor-vim';
import type { FileSession } from './session';

export const commentCommands = (session: FileSession): Command[] => [
  leaderCommand(COMMENT_LINES, 'leader.comment', MessageSquarePlus, () =>
    commentOnSelection(session),
  ),
  leaderCommand(COMMENT_FILE, 'leader.comment-file', MessageSquarePlus, () =>
    commentOnFile(session),
  ),
  leaderCommand(EXPLAIN_THIS, 'leader.explain', MessageCircleQuestion, () =>
    askAboutHere(session, 'explain'),
  ),
  leaderCommand(FIX_THIS, 'leader.fix', Wrench, () => askAboutHere(session, 'fix')),
];

const symbolCommands = (session: FileSession): Command[] => [
  leaderCommand(
    GO_TO_DEFINITION,
    'leader.definition',
    SquareArrowOutUpRight,
    () => void goToLocationHere(session, 'definition'),
  ),
  {
    id: GO_TO_TYPE,
    label: 'Go to type definition',
    icon: SquareArrowOutUpRight,
    run: () => void goToLocationHere(session, 'typeDefinition'),
  },
  {
    id: GO_TO_IMPLEMENTATION,
    label: 'Go to implementation',
    icon: SquareArrowOutUpRight,
    run: () => void goToLocationHere(session, 'implementation'),
  },
  leaderCommand(
    FIND_REFERENCES,
    'leader.references',
    ListTree,
    () => void findReferencesHere(session),
  ),
  leaderCommand(RENAME_SYMBOL, 'leader.rename', PencilLine, () => void renameHere(session)),
  leaderCommand(CODE_ACTIONS, 'leader.code-action', Lightbulb, () => void codeActionsHere(session)),
];

const sendErrorCommand = (session: FileSession): Command =>
  leaderCommand(SEND_ERROR, 'leader.send-error', Send, () => void sendErrorHere(session));

const inspectCommands = (session: FileSession): Command[] => [
  {
    id: SHOW_SIGNATURE,
    label: 'Show what this call takes',
    icon: Info,
    run: () => void showSignatureHere(session),
  },
  leaderCommand(SHOW_HOVER, 'leader.hover', Info, () => void showHoverHere(session)),
  leaderCommand(
    NEXT_ERROR,
    'leader.next-error',
    ArrowDown,
    () => void jumpToErrorHere(session, 'next'),
  ),
  leaderCommand(
    PREVIOUS_ERROR,
    'leader.previous-error',
    ArrowUp,
    () => void jumpToErrorHere(session, 'previous'),
  ),
  sendErrorCommand(session),
];

export const mayHaveServer = ({ path, large }: FileSession) => Boolean(lspLanguage(path)) && !large;

const CHANGES_THE_FILE = new Set<string>([RENAME_SYMBOL, CODE_ACTIONS, ORGANIZE_IMPORTS]);

const onOffer = (session: FileSession, commands: Command[]) =>
  session.readOnly ? commands.filter(({ id }) => !CHANGES_THE_FILE.has(id)) : commands;

const listCommands = (session: FileSession): Command[] => [
  leaderCommand(FILE_SYMBOLS, 'leader.file-symbols', Shapes, () => void fileSymbolsHere(session)),
  leaderCommand(
    PROJECT_SYMBOLS,
    'leader.project-symbols',
    Shapes,
    () => void projectSymbolsHere(session),
  ),
  leaderCommand(
    CALL_HIERARCHY,
    'leader.call-hierarchy',
    Network,
    () => void callHierarchyHere(session),
  ),
  leaderCommand(SHOW_PROBLEMS, 'leader.problems', TriangleAlert, () => void problemsHere(session)),
  {
    id: SERVER_STATUS,
    label: 'Language server status',
    icon: Info,
    run: () => void serverStatusHere(session),
  },
];

const fileCommands = (session: FileSession): Command[] => [
  leaderCommand(
    ORGANIZE_IMPORTS,
    'leader.organize-imports',
    ArrowUpDown,
    () => void organizeImportsHere(session),
  ),
  leaderCommand(
    TOGGLE_INLAY_HINTS,
    'leader.inlay-hints',
    TextCursorInput,
    () => void toggleInlayHintsHere(session),
  ),
  leaderCommand(
    RESTART_LANGUAGE_SERVER,
    'leader.restart-language-server',
    RefreshCw,
    () => void restartServerHere(session),
  ),
];

export const languageCommands = (session: FileSession): Command[] =>
  onOffer(session, [
    ...symbolCommands(session),
    ...inspectCommands(session),
    ...listCommands(session),
    ...fileCommands(session),
  ]);

type MenuEvent = { clientX: number; clientY: number; target: EventTarget | null };

const NOT_THE_FILE = '[data-file-editor-comment], .cm-tooltip, .cm-panels';

const moveToClick = (view: EditorView, { clientX: x, clientY: y }: MenuEvent) => {
  const at = view.posAtCoords({ x, y }, false);
  const { from, to, empty } = view.state.selection.main;

  if (!empty && from <= at && at <= to) return;

  view.dispatch({ selection: { anchor: at }, userEvent: 'select.pointer' });
};

const menuItem =
  (vim: boolean) =>
  ({ id, label, icon, run, leader }: Command): ContextMenuItem => ({
    id,
    label,
    icon,
    shortcut: vim ? (vimKeyOf(id) ?? (leader && keyLabel(leader))) : undefined,
    onAction: run,
  });

const agentItems = (session: FileSession, view: EditorView, vim: boolean): ContextMenuItem[] => {
  const item = menuItem(vim);
  const comments = commentCommands(session);
  const pick = (id: string) => comments.filter((command) => command.id === id).map(item);

  const asks = [...pick(EXPLAIN_THIS), ...pick(FIX_THIS)];

  if (session.native?.sheets) return asks;

  const { first, last } = selectedLines(view);

  const comment = pick(COMMENT_LINES).map((lines) => ({
    ...lines,
    label: `Comment on ${first === last ? 'this line' : `lines ${first}-${last}`}`,
  }));

  if (session.native) return [...comment, ...asks];

  return [
    ...comment,
    {
      id: 'add-to-message',
      label: 'Add to next message',
      icon: Send,
      shortcut: vim ? vimKeyOf('pickForAgent') : undefined,
      onAction: () => addSelectionToMessage(session),
    },
    ...(hasErrorHere(session) ? [item(sendErrorCommand(session))] : []),
    ...pick(COMMENT_FILE).map((file) => ({ ...file, shortcut: undefined })),
    ...asks,
  ];
};

const writeClipboard = async (session: FileSession, text: string) => {
  if (await copyText(text)) return true;

  session.announce("Couldn't reach the clipboard");

  return false;
};

const selectedRange = (view: EditorView) => {
  const { from, to } = view.state.selection.main;

  return { from, to: selectingLines(view) ? Math.min(to + 1, view.state.doc.length) : to };
};

const cut = async (session: FileSession, view: EditorView) => {
  const range = selectedRange(view);
  const { doc } = view.state;
  const copied = await writeClipboard(session, doc.sliceString(range.from, range.to));

  if (!copied || view.state.doc !== doc) return;

  leaveVisual(view);
  view.dispatch({ changes: range, userEvent: 'delete.cut' });
};

const paste = async (session: FileSession, view: EditorView) => {
  try {
    const text = await navigator.clipboard.readText();

    const replaced = view.state.replaceSelection(text);

    leaveVisual(view);
    view.dispatch({ ...replaced, userEvent: 'input.paste', scrollIntoView: true });
  } catch {
    session.announce("Couldn't reach the clipboard");
  }
};

const clipboardSection = (session: FileSession, view: EditorView) =>
  clipboardItems({
    selected: !view.state.selection.main.empty,
    copy: () => {
      const { from, to } = selectedRange(view);

      void writeClipboard(session, view.state.sliceDoc(from, to));
    },
    cut: session.readOnly ? undefined : () => void cut(session, view),
    paste: session.readOnly ? undefined : () => void paste(session, view),
  });

const copyPathItem = (session: FileSession, view: EditorView): ContextMenuItem => {
  const { first, last } = selectedLines(view);

  return {
    id: 'copy-path',
    label: 'Copy path and line',
    icon: Link,
    onAction: () => void writeClipboard(session, pathAndLines(session.path, first, last)),
  };
};

// Back in the file first: the menu would hand focus back after these ran, taking it from a box they
// opened, and they're all about the cursor there anyway.
const focusingFirst = (view: EditorView, section: ContextMenuItem[]) =>
  section.map((item) => ({
    ...item,
    onAction: () => {
      view.focus();
      item.onAction?.();
    },
  }));

export const fileEditorMenu = (
  session: FileSession,
  event: MenuEvent,
  vim: boolean,
): ContextMenuSections | undefined => {
  const { view } = session;

  if (!view || !(event.target instanceof Element) || event.target.closest(NOT_THE_FILE)) {
    return undefined;
  }

  moveToClick(view, event);

  const onLineNumber = Boolean(event.target.closest('.cm-gutters'));
  const language = !onLineNumber && mayHaveServer(session);

  return [
    agentItems(session, view, vim),
    (language ? onOffer(session, symbolCommands(session)) : []).map(menuItem(vim)),
    gitMenuCommands(session, view).map(menuItem(vim)),
    onLineNumber ? [] : clipboardSection(session, view),
    [copyPathItem(session, view)],
  ].map((section) => focusingFirst(view, section));
};
