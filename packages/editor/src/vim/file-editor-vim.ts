import type { EditorView } from '@codemirror/view';
import { type CodeMirror, getCM, Vim } from '@replit/codemirror-vim';
import { runCommand } from '@visor/ui/commands/registry';
import type { VimModeName } from '@visor/ui/vim/VimMode';

import { selectedLines } from '../comments/comments';
import type { EditorNavigation } from '../file-editor/file-opener';
import { writeTarget } from '../file-editor/save-as';
import type { JumpDirection } from '../file-editor/setup';
import {
  CLOSE_ALL_TABS,
  CLOSE_PANE,
  CLOSE_TAB,
  NEXT_TAB,
  PREVIOUS_TAB,
  SAVE_ALL,
  SAVE_ALL_AND_CLOSE,
  SPLIT_BELOW,
  SPLIT_RIGHT,
} from '../tab-commands';
import { EDITOR_BINDINGS } from './bindings';
import { defineEditingKeys } from './editing';
import type { PendingKeys } from './editor-keys';
import { defineViewKeys } from './file-editor-vim-view';
import { decoratePrompt, type VimPrompt } from './prompt';
import { configureVim, connectVimEditor, viewOf, vimEditing, vimStateOf } from './setup';
import { defineSurroundKeys } from './surround';
import { highlightYank, yankHighlight } from './yank';

export type FileEditorVim = {
  navigation: EditorNavigation;
  save: (view: EditorView, overwrite: boolean) => void;
  /** `:w path`, which stays on this file, and `:saveas path`, which moves on to the new one. */
  saveAs: (path: string, options: { stay: boolean; forced: boolean }) => void;
  mode: (view: EditorView, mode: VimModeName) => void;
  prompt: (prompt: VimPrompt | undefined) => void;
  /** Yanked, so also on the clipboard. */
  yank: (view: EditorView, text: string) => void;
  /** Picked out with `gs`, which leaves the registers alone. */
  pick: (view: EditorView, text: string) => void;
  ask: (view: EditorView, question: string, first: number, last: number) => void;
  /** What `:ask` would go to, shown as it's typed. */
  askTarget: () => string | undefined;
  /** Opens the comment box on these lines, counting from one. */
  comment: (view: EditorView, first: number, last: number) => void;
  saveAndClose: (view: EditorView, overwrite: boolean) => void;
  say: (text: string) => void;
  /** Vim's own jump, like G or a search, leaving from this line and column, counting from one. */
  jumped: (line: number, column: number) => void;
  /** Ctrl-O and Ctrl-I, which go between files as well as within this one. */
  walk: (direction: JumpDirection) => void;
  /** What's half typed, for which-key, or undefined once there's nothing waiting. */
  pending: (keys: PendingKeys | undefined) => void;
  /** Adds a comment that's already written, as `:comment why?` does. */
  note: (view: EditorView, note: string, first: number, last: number) => void;
};

const handlers = new WeakMap<object, FileEditorVim>();

type WriteParams = { argString?: string; input?: string };

const wantsOverwrite = (params: WriteParams) =>
  Boolean(params.argString?.startsWith('!') || params.input?.includes('!'));

type Position = { line: number; ch: number };

type VimEditor = CodeMirror & {
  posFromIndex: (index: number) => Position;
  state: { vim?: { visualMode?: boolean } };
};

type AskParams = { argString?: string; line?: number; lineEnd?: number };

// A range can name its lines backwards, and Vim counts them from zero.
const paramLines = (cm: CodeMirror, { line, lineEnd }: AskParams) => {
  const first = line ?? cm.getCursor().line;
  const last = lineEnd ?? first;

  return [Math.min(first, last) + 1, Math.max(first, last) + 1] as const;
};

type LineSend = (
  handler: FileEditorVim,
  view: EditorView,
  text: string,
  first: number,
  last: number,
) => void;

// With nothing written yet, both open the box to write it in.
const lineCommand = (send: LineSend) => (cm: CodeMirror, params: AskParams) => {
  const view = viewOf(cm);
  const handler = handlers.get(view);
  const [first, last] = paramLines(cm, params);
  const text = params.argString?.trim();

  if (!handler) return;

  if (text) send(handler, view, text, first, last);
  else handler.comment(view, first, last);
};

const commentOnSelection = (
  cm: CodeMirror,
  _args: unknown,
  _ranges: unknown,
  oldAnchor: Position,
) => {
  const view = viewOf(cm);
  const { first, last } = selectedLines(view);

  handlers.get(view)?.comment(view, first, last);

  return oldAnchor;
};

// Like `y`, but for the agent alone: it takes any motion or text object, or `gss` for the line.
const pickForAgent = (cm: CodeMirror, _args: unknown, _ranges: unknown, oldAnchor: Position) => {
  const editor = cm as unknown as VimEditor;
  const view = viewOf(cm);

  handlers.get(view)?.pick(view, cm.getSelection());

  return editor.state.vim?.visualMode
    ? editor.posFromIndex(view.state.selection.main.from)
    : oldAnchor;
};

// They run after Vim finishes the key, since they can replace the editor it's working in. Vim's
// keys are global, so the composer has these too, and there they do nothing.
const afterKey = (cm: CodeMirror, run: () => void) => {
  if (handlers.has(viewOf(cm))) queueMicrotask(run);
};

// LazyVim's keys for moving between open files, and Vim's commands for it.
const runAfterKey = (id: string) => (cm: CodeMirror) => afterKey(cm, () => runCommand(id));

/** `:q`, as Vim has it: it closes this pane, and without another one, this tab. */
export const quitPane = () => runCommand(CLOSE_PANE) || runCommand(CLOSE_TAB);

const defineBindings = () => {
  for (const [keys, , action, contexts = ['normal']] of EDITOR_BINDINGS) {
    if (!action) continue;

    const command = typeof action === 'object' && !('operator' in action) ? action : undefined;

    const operator =
      typeof action === 'object' && 'operator' in action ? action.operator : undefined;

    const name =
      typeof action === 'string' ? action : 'operator' in action ? action.operator : action[0];

    if (command)
      Vim.defineAction(name, (cm: CodeMirror) =>
        afterKey(cm, () => {
          if (!runCommand(command[0]) && command[1]) handlers.get(viewOf(cm))?.say(command[1]);
        }),
      );

    for (const context of contexts)
      Vim.mapCommand(keys, operator ? 'operator' : 'action', name, {}, { context });
  }

  Vim.defineEx('bnext', 'bn', runAfterKey(NEXT_TAB));
  Vim.defineEx('bprevious', 'bp', runAfterKey(PREVIOUS_TAB));
  Vim.defineEx('bdelete', 'bd', runAfterKey(CLOSE_TAB));
  Vim.defineEx('quit', 'q', (cm: CodeMirror) => afterKey(cm, quitPane));
};

const pathArgument = ({ argString }: { argString?: string }) =>
  argString?.trim().replace(/^\.\//, '');

const editFile = (cm: CodeMirror, params: { argString?: string }) => {
  const view = viewOf(cm);
  const path = pathArgument(params);

  afterKey(cm, () => {
    if (!path) handlers.get(view)?.say('Name a file to open');
    else if (!handlers.get(view)?.navigation.openFile(path))
      handlers.get(view)?.say(`${path} isn't a file in this project`);
  });
};

// `:vs` and `:sp`. With no file the new pane shows this one, with its own cursor, as in Vim.
const splitFile = (id: string) => (cm: CodeMirror, params: { argString?: string }) => {
  const view = viewOf(cm);
  const path = pathArgument(params);

  afterKey(cm, () => {
    if (!runCommand(id)) handlers.get(view)?.say('Code has two panes at most');
    else if (path && !handlers.get(view)?.navigation.openFile(path))
      handlers.get(view)?.say(`${path} isn't a file in this project`);
  });
};

// With editing off there's nothing to save, and they're not on offer.
const savingCommand = (id: string) => (cm: CodeMirror) => {
  const view = viewOf(cm);

  afterKey(cm, () => {
    if (!runCommand(id)) handlers.get(view)?.say('Saving is off');
  });
};

const defineFileCommands = () => {
  Vim.defineEx('edit', 'e', editFile);
  Vim.defineEx('vsplit', 'vs', splitFile(SPLIT_RIGHT));
  Vim.defineEx('split', 'sp', splitFile(SPLIT_BELOW));
  Vim.defineEx('wall', 'wa', savingCommand(SAVE_ALL));
  Vim.defineEx('wqall', 'wqa', savingCommand(SAVE_ALL_AND_CLOSE));
  Vim.defineEx('xall', 'xa', savingCommand(SAVE_ALL_AND_CLOSE));
  Vim.defineEx('qall', 'qa', runAfterKey(CLOSE_ALL_TABS));
};

// Vim's list only knows the file it's in, and each file has its own editor, so these use the one
// that spans them. Its own jumps still go on that list.
const defineJumpKeys = () => {
  const walk = (direction: JumpDirection) => (cm: CodeMirror) => {
    const view = viewOf(cm);

    queueMicrotask(() => handlers.get(view)?.walk(direction));
  };

  Vim.defineAction('jumpOlder', walk('back'));
  Vim.defineAction('jumpNewer', walk('forward'));

  const { jumpList } = Vim.getVimGlobalState_();
  const add = jumpList.add.bind(jumpList);

  jumpList.add = (cm, from, to) => {
    add(cm, from, to);
    handlers.get(viewOf(cm))?.jumped(from.line + 1, from.ch + 1);
  };
};

// The file editor's own keys. Vim's commands are global, so each finds its own editor.
const defineFileEditorKeys = () => {
  const write = (cm: CodeMirror, params: WriteParams) => {
    const view = viewOf(cm);
    const { path, overwrite } = writeTarget(params.argString);

    if (path) handlers.get(view)?.saveAs(path, { stay: true, forced: overwrite });
    else handlers.get(view)?.save(view, wantsOverwrite(params));
  };

  const saveAs = (cm: CodeMirror, params: WriteParams) => {
    const handler = handlers.get(viewOf(cm));
    const { path, overwrite } = writeTarget(params.argString);

    if (path) handler?.saveAs(path, { stay: false, forced: overwrite });
    else handler?.say('Name a file to save as');
  };

  const writeAndClose = (cm: CodeMirror, params: WriteParams) => {
    const view = viewOf(cm);

    handlers.get(view)?.saveAndClose(view, wantsOverwrite(params));
  };

  Vim.defineEx('write', 'w', write);
  Vim.defineEx('saveas', 'sav', saveAs);
  Vim.defineEx('wq', 'wq', writeAndClose);
  Vim.defineEx('xit', 'x', writeAndClose);

  Vim.defineEx(
    'ask',
    'ask',
    lineCommand((handler, view, text, first, last) => handler.ask(view, text, first, last)),
  );
  Vim.defineEx(
    'comment',
    'comment',
    lineCommand((handler, view, text, first, last) => handler.note(view, text, first, last)),
  );
  Vim.defineOperator('commentOnSelection', commentOnSelection);
  Vim.defineOperator('pickForAgent', pickForAgent);
  defineBindings();
  defineFileCommands();
  defineJumpKeys();
  defineEditingKeys();
  defineViewKeys({ viewOf, say: (view, text) => handlers.get(view)?.say(text) });
  defineSurroundKeys((view, text) => handlers.get(view)?.say(text));
};

/** Back to normal mode from a selection, once a command has used it. */
export const leaveVisual = (view: EditorView) => {
  const cm = getCM(view);

  if (cm?.state.vim?.visualMode) Vim.exitVisualMode(cm as Parameters<typeof Vim.exitVisualMode>[0]);
};

/** Whether Vim's selecting whole lines, whose selection stops short of the last one's ending. */
export const selectingLines = (view: EditorView) => Boolean(getCM(view)?.state.vim?.visualLine);

export const fileEditorVim = () => {
  configureVim(defineFileEditorKeys);

  return [vimEditing(), yankHighlight];
};

const pendingState = (operator: unknown, visualMode: unknown): PendingKeys['state'] => {
  if (operator) return 'operator';

  return visualMode ? 'visual' : 'normal';
};

/** Hands this editor's Vim its save and mode reports. Returns what to call when it closes. */
export const connectVim = (view: EditorView, connected: FileEditorVim) => {
  const cm = getCM(view);

  if (!cm) return () => {};

  handlers.set(view, connected);

  // Fires as Vim's prompt or a message opens and closes, with whichever is open in the state.
  const onDialog = () => {
    const { dialog } = cm.state as { dialog?: HTMLElement | null };

    connected.prompt(
      dialog
        ? decoratePrompt(dialog, connected.askTarget, connected.navigation.listedFiles)
        : undefined,
    );
  };

  const onKey = () => {
    const vim = vimStateOf(cm);
    const { keyBuffer, operator, operatorShortcut } = vim?.inputState ?? {};

    connected.pending(
      keyBuffer?.length || operator
        ? {
            typed: (keyBuffer ?? []).join(''),
            state: pendingState(operator, vim?.visualMode),
            line: operatorShortcut?.at(-1),
            operator: operator ?? undefined,
          }
        : undefined,
    );
  };

  // What's half typed stops being what's next once the keys go somewhere else.
  const onBlur = () => connected.pending(undefined);

  const disconnect = connectVimEditor(view, {
    mode: (mode) => connected.mode(view, mode),
    key: onKey,
    yank: (text) => {
      highlightYank(view);
      connected.yank(view, text);
    },
  });

  view.contentDOM.addEventListener('blur', onBlur);
  cm.on('dialog', onDialog);

  return () => {
    view.contentDOM.removeEventListener('blur', onBlur);
    connected.pending(undefined);
    cm.off('dialog', onDialog);
    disconnect();
  };
};
