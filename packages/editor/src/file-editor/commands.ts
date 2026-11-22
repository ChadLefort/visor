import type { EditorView } from '@codemirror/view';
import type { Command } from '@visor/ui/commands/registry';
import type { ContextMenuItem, ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { isMac, keyLabel } from '@visor/ui/keys/keymap';
import { copyText } from '@visor/ui/useCopy';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ClipboardPaste,
  Copy,
  Info,
  Lightbulb,
  Link,
  ListTree,
  MessageCircleQuestion,
  MessageSquarePlus,
  Network,
  PencilLine,
  RefreshCw,
  Scissors,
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
  {
    id: COMMENT_LINES,
    leader: 'leader.comment' as const,
    label: 'Comment on these lines',
    icon: MessageSquarePlus,
    run: () => commentOnSelection(session),
  },
  {
    id: COMMENT_FILE,
    leader: 'leader.comment-file' as const,
    label: 'Comment on this file',
    icon: MessageSquarePlus,
    run: () => commentOnFile(session),
  },

  {
    id: EXPLAIN_THIS,
    leader: 'leader.explain' as const,
    label: 'Explain this',
    icon: MessageCircleQuestion,
    run: () => askAboutHere(session, 'explain'),
  },
  {
    id: FIX_THIS,
    leader: 'leader.fix' as const,
    label: 'Fix this',
    icon: Wrench,
    run: () => askAboutHere(session, 'fix'),
  },
];

// What can be done with the name under the cursor, which is also what a right click offers.
const symbolCommands = (session: FileSession): Command[] => [
  {
    id: GO_TO_DEFINITION,
    leader: 'leader.definition' as const,
    label: 'Go to definition',
    icon: SquareArrowOutUpRight,
    run: () => void goToLocationHere(session, 'definition'),
  },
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
  {
    id: FIND_REFERENCES,
    leader: 'leader.references' as const,
    label: 'Find references',
    icon: ListTree,
    run: () => void findReferencesHere(session),
  },
  {
    id: RENAME_SYMBOL,
    leader: 'leader.rename' as const,
    label: 'Rename',
    icon: PencilLine,
    run: () => void renameHere(session),
  },
  {
    id: CODE_ACTIONS,
    leader: 'leader.code-action' as const,
    label: 'Code actions',
    icon: Lightbulb,
    run: () => void codeActionsHere(session),
  },
];

const sendErrorCommand = (session: FileSession): Command => ({
  id: SEND_ERROR,
  leader: 'leader.send-error' as const,
  label: 'Add this error to next message',
  icon: Send,
  run: () => void sendErrorHere(session),
});

const inspectCommands = (session: FileSession): Command[] => [
  {
    id: SHOW_SIGNATURE,
    label: 'Show what this call takes',
    icon: Info,
    run: () => void showSignatureHere(session),
  },
  {
    id: SHOW_HOVER,
    leader: 'leader.hover' as const,
    label: 'Show the type here',
    icon: Info,
    run: () => void showHoverHere(session),
  },
  {
    id: NEXT_ERROR,
    leader: 'leader.next-error' as const,
    label: 'Next error',
    icon: ArrowDown,
    run: () => void jumpToErrorHere(session, 'next'),
  },
  {
    id: PREVIOUS_ERROR,
    leader: 'leader.previous-error' as const,
    label: 'Previous error',
    icon: ArrowUp,
    run: () => void jumpToErrorHere(session, 'previous'),
  },
  sendErrorCommand(session),
];

export const mayHaveServer = ({ path, large }: FileSession) => Boolean(lspLanguage(path)) && !large;

// What changes a file, which isn't on offer with editing off. The rest is for finding your way.
const CHANGES_THE_FILE = new Set<string>([RENAME_SYMBOL, CODE_ACTIONS, ORGANIZE_IMPORTS]);

const onOffer = (session: FileSession, commands: Command[]) =>
  session.readOnly ? commands.filter(({ id }) => !CHANGES_THE_FILE.has(id)) : commands;

// About the file or project rather than the name under the cursor, so not on a right click.
const listCommands = (session: FileSession): Command[] => [
  {
    id: FILE_SYMBOLS,
    leader: 'leader.file-symbols' as const,
    label: 'Symbols in this file',
    icon: Shapes,
    run: () => void fileSymbolsHere(session),
  },
  {
    id: PROJECT_SYMBOLS,
    leader: 'leader.project-symbols' as const,
    label: 'Symbols in this project',
    icon: Shapes,
    run: () => void projectSymbolsHere(session),
  },
  {
    id: CALL_HIERARCHY,
    leader: 'leader.call-hierarchy' as const,
    label: 'Calls to and from this function',
    icon: Network,
    run: () => void callHierarchyHere(session),
  },
  {
    id: SHOW_PROBLEMS,
    leader: 'leader.problems' as const,
    label: 'Problems in this file',
    icon: TriangleAlert,
    run: () => void problemsHere(session),
  },
  {
    id: SERVER_STATUS,
    label: 'Language server status',
    icon: Info,
    run: () => void serverStatusHere(session),
  },
];

const fileCommands = (session: FileSession): Command[] => [
  {
    id: ORGANIZE_IMPORTS,
    leader: 'leader.organize-imports' as const,
    label: 'Organize imports',
    icon: ArrowUpDown,
    run: () => void organizeImportsHere(session),
  },
  {
    id: TOGGLE_INLAY_HINTS,
    leader: 'leader.inlay-hints' as const,
    label: 'Toggle inlay hints',
    icon: TextCursorInput,
    run: () => void toggleInlayHintsHere(session),
  },
  {
    id: RESTART_LANGUAGE_SERVER,
    leader: 'leader.restart-language-server' as const,
    label: 'Restart the language server',
    icon: RefreshCw,
    run: () => void restartServerHere(session),
  },
];

/** What a language server can do for this file, from Space or the palette. */
export const languageCommands = (session: FileSession): Command[] =>
  onOffer(session, [
    ...symbolCommands(session),
    ...inspectCommands(session),
    ...listCommands(session),
    ...fileCommands(session),
  ]);

type MenuEvent = { clientX: number; clientY: number; target: EventTarget | null };

// A comment's box, a hover or Vim's prompt: those have text of their own, and the usual menu.
const NOT_THE_FILE = '[data-file-editor-comment], .cm-tooltip, .cm-panels';

// Outside what's selected the cursor goes there first, so the menu is about what was clicked.
const moveToClick = (view: EditorView, { clientX: x, clientY: y }: MenuEvent) => {
  const at = view.posAtCoords({ x, y }, false);
  const { from, to, empty } = view.state.selection.main;

  if (!empty && from <= at && at <= to) return;

  view.dispatch({ selection: { anchor: at }, userEvent: 'select.pointer' });
};

// The key is only Vim's when it's on, since neither `gd` nor Space mean anything without it.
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

  // The app the editor is in writes comments in its own sheets, from its own bar and menus.
  if (session.native) return [...pick(EXPLAIN_THIS), ...pick(FIX_THIS)];

  const { first, last } = selectedLines(view);

  return [
    ...pick(COMMENT_LINES).map((lines) => ({
      ...lines,
      label: `Comment on ${first === last ? 'this line' : `lines ${first}-${last}`}`,
    })),
    {
      id: 'add-to-message',
      label: 'Add to next message',
      icon: Send,
      shortcut: vim ? vimKeyOf('pickForAgent') : undefined,
      onAction: () => addSelectionToMessage(session),
    },
    ...(hasErrorHere(session) ? [item(sendErrorCommand(session))] : []),
    // The old hand-written menu showed no key for commenting on the file; kept so the menu doesn't
    // change.
    ...pick(COMMENT_FILE).map((file) => ({ ...file, shortcut: undefined })),
    ...pick(EXPLAIN_THIS),
    ...pick(FIX_THIS),
  ];
};

const shortcut = (letter: string) => (isMac() ? `⌘${letter}` : `Ctrl+${letter}`);

const writeClipboard = async (session: FileSession, text: string) => {
  if (await copyText(text)) return true;

  session.announce("Couldn't reach the clipboard");

  return false;
};

// With Vim on whole lines that takes in their ending, as `yy` and `dd` would.
const selectedRange = (view: EditorView) => {
  const { from, to } = view.state.selection.main;

  return { from, to: selectingLines(view) ? Math.min(to + 1, view.state.doc.length) : to };
};

const cut = async (session: FileSession, view: EditorView) => {
  const range = selectedRange(view);
  const { doc } = view.state;
  const copied = await writeClipboard(session, doc.sliceString(range.from, range.to));

  // Unless it changed while the clipboard answered, when what's selected has moved.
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

const clipboardItems = (session: FileSession, view: EditorView): ContextMenuItem[] => {
  const { empty } = view.state.selection.main;

  const copyItem: ContextMenuItem = {
    id: 'copy',
    label: 'Copy',
    icon: Copy,
    shortcut: shortcut('C'),
    isDisabled: empty,
    onAction: () => {
      const { from, to } = selectedRange(view);

      void writeClipboard(session, view.state.sliceDoc(from, to));
    },
  };

  if (session.readOnly) return [copyItem];

  return [
    {
      id: 'cut',
      label: 'Cut',
      icon: Scissors,
      shortcut: shortcut('X'),
      isDisabled: empty,
      onAction: () => void cut(session, view),
    },
    copyItem,
    {
      id: 'paste',
      label: 'Paste',
      icon: ClipboardPaste,
      shortcut: shortcut('V'),
      onAction: () => void paste(session, view),
    },
  ];
};

const copyPathItem = (session: FileSession, view: EditorView): ContextMenuItem => {
  const { first, last } = selectedLines(view);

  return {
    id: 'copy-path',
    label: 'Copy path and line',
    icon: Link,
    onAction: () =>
      void writeClipboard(
        session,
        `${session.path}:${first === last ? first : `${first}-${last}`}`,
      ),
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

/** What a right click offers, or nothing if it wasn't on the file's own text or line numbers. */
export const fileEditorMenu = (
  session: FileSession,
  event: MenuEvent,
  vim: boolean,
): ContextMenuSections | undefined => {
  const { view } = session;

  if (!view || !(event.target instanceof Element) || event.target.closest(NOT_THE_FILE))
    return undefined;

  moveToClick(view, event);

  const onLineNumber = Boolean(event.target.closest('.cm-gutters'));
  const language = !onLineNumber && mayHaveServer(session);

  return [
    agentItems(session, view, vim),
    (language ? onOffer(session, symbolCommands(session)) : []).map(menuItem(vim)),
    gitMenuCommands(session, view).map(menuItem(vim)),
    onLineNumber ? [] : clipboardItems(session, view),
    [copyPathItem(session, view)],
  ].map((section) => focusingFirst(view, section));
};
