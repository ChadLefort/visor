import { EditorView } from '@codemirror/view';
import { getCM } from '@replit/codemirror-vim';
import { setKeybindings } from '@visor/ui/keys/keymap';

import { fieldVim } from './field';

// Keys out of insert mode of every kind Settings takes, read as each box connects.
setKeybindings({
  'insert.leave': ['j j', 'F2', 'Shift+ArrowUp', 'Alt+[', 'Ctrl+Shift+k', 'q Ctrl+k'],
});

// Two boxes with Vim, like the composer and a subagent's steering sheet.
const box = (name: string) => {
  const parent = document.createElement('div');
  const vim = fieldVim({ mode: () => {}, pending: () => {}, keys: {} });

  parent.dataset.box = name;
  document.body.append(parent);

  return { vim, view: new EditorView({ parent, doc: 'one two', extensions: vim.extension }) };
};

const boxes = { first: box('first'), second: box('second') };

type Name = keyof typeof boxes;

Object.assign(window, {
  fieldVim: {
    focus: (name: Name) => boxes[name].view.focus(),
    text: (name: Name) => boxes[name].view.state.doc.toString(),
    insert: (name: Name) => boxes[name].vim.insert(),
    inserting: (name: Name) => Boolean(getCM(boxes[name].view)?.state.vim?.insertMode),
  },
});

document.body.dataset.ready = 'true';
