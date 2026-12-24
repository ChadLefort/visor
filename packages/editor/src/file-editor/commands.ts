import type { EditorView } from '@codemirror/view';
import { pathAndLines } from '@visor/shared/code/review';
import { definition } from '@visor/shared/navigation/keybindings';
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
    label: definition('leader.comment').label,
    icon: MessageSquarePlus,
    run: () => commentOnSelection(session),
  },
  {
    id: COMMENT_FILE,
    leader: 'leader.comment-file' as const,
    label: definition('leader.comment-file').label,
    icon: MessageSquarePlus,
    run: () => commentOnFile(session),
  },

  {
    id: EXPLAIN_THIS,
    leader: 'leader.explain' as const,
    label: definition('leader.explain').label,
    icon: MessageCircleQuestion,
    run: () => askAboutHere(session, 'explain'),
  },
  {
    id: FIX_THIS,
    leader: 'leader.fix' as const,
    label: definition('leader.fix').label,
    icon: Wrench,
    run: () => askAboutHere(session, 'fix'),
  },
];

const symbolCommands = (session: FileSession): Command[] => [
  {
    id: GO_TO_DEFINITION,
    leader: 'leader.definition' as const,
    label: definition('leader.definition').label,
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
    label: definition('leader.references').label,
    icon: ListTree,
    run: () => void findReferencesHere(session),
  },
  {
    id: RENAME_SYMBOL,
    leader: 'leader.rename' as const,
    label: definition('leader.rename').label,
    icon: PencilLine,
    run: () => void renameHere(session),
  },
  {
    id: CODE_ACTIONS,
    leader: 'leader.code-action' as const,
    label: definition('leader.code-action').label,
    icon: Lightbulb,
    run: () => void codeActionsHere(session),
  },
];

const sendErrorCommand = (session: FileSession): Command => ({
  id: SEND_ERROR,
  leader: 'leader.send-error' as const,
  label: definition('leader.send-error').label,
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
    label: definition('leader.hover').label,
    icon: Info,
    run: () => void showHoverHere(session),
  },
  {
    id: NEXT_ERROR,
    leader: 'leader.next-error' as const,
    label: definition('leader.next-error').label,
    icon: ArrowDown,
    run: () => void jumpToErrorHere(session, 'next'),
  },
  {
    id: PREVIOUS_ERROR,
    leader: 'leader.previous-error' as const,
    label: definition('leader.previous-error').label,
    icon: ArrowUp,
    run: () => void jumpToErrorHere(session, 'previous'),
  },
  sendErrorCommand(session),
];

export const mayHaveServer = ({ path, large }: FileSession) => Boolean(lspLanguage(path)) && !large;

const CHANGES_THE_FILE = new Set<string>([RENAME_SYMBOL, CODE_ACTIONS, ORGANIZE_IMPORTS]);

const onOffer = (session: FileSession, commands: Command[]) =>
  session.readOnly ? commands.filter(({ id }) => !CHANGES_THE_FILE.has(id)) : commands;

const listCommands = (session: FileSession): Command[] => [
  {
    id: FILE_SYMBOLS,
    leader: 'leader.file-symbols' as const,
    label: definition('leader.file-symbols').label,
    icon: Shapes,
    run: () => void fileSymbolsHere(session),
  },
  {
    id: PROJECT_SYMBOLS,
    leader: 'leader.project-symbols' as const,
    label: definition('leader.project-symbols').label,
    icon: Shapes,
    run: () => void projectSymbolsHere(session),
  },
  {
    id: CALL_HIERARCHY,
    leader: 'leader.call-hierarchy' as const,
    label: definition('leader.call-hierarchy').label,
    icon: Network,
    run: () => void callHierarchyHere(session),
  },
  {
    id: SHOW_PROBLEMS,
    leader: 'leader.problems' as const,
    label: definition('leader.problems').label,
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
    label: definition('leader.organize-imports').label,
    icon: ArrowUpDown,
    run: () => void organizeImportsHere(session),
  },
  {
    id: TOGGLE_INLAY_HINTS,
    leader: 'leader.inlay-hints' as const,
    label: definition('leader.inlay-hints').label,
    icon: TextCursorInput,
    run: () => void toggleInlayHintsHere(session),
  },
  {
    id: RESTART_LANGUAGE_SERVER,
    leader: 'leader.restart-language-server' as const,
    label: definition('leader.restart-language-server').label,
    icon: RefreshCw,
    run: () => void restartServerHere(session),
  },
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
    ...pick(COMMENT_FILE).map((file) => ({ ...file, shortcut: undefined })),
    ...pick(EXPLAIN_THIS),
    ...pick(FIX_THIS),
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
