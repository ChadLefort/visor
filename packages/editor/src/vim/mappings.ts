import { EditorView } from '@codemirror/view';
import { getCM, Vim } from '@replit/codemirror-vim';
import { checkVimMapping } from '@visor/shared/code/vim-mappings';
import type { VimMapping } from '@visor/shared/code/vim-mappings';
import { subscribeKeybindings, vimMappings } from '@visor/ui/keys/keymap';
import { handMappedLeaderTo } from '@visor/ui/keys/vim-leader';

import { ownVimKey } from './own-keys';

// Space is already a key of Vim's own, which would go first, and the leader keys see it before Vim
// does. So those mappings go in under a character nothing else types, for the leader keys to press.
const spaceKeys = new Map<string, string>();

const spaceKeyId = ({ mode, from }: VimMapping) => `${mode} ${from}`;

const keysInVim = (mapping: VimMapping) => {
  if (!mapping.from.startsWith('<Space>')) return mapping.from;

  const id = spaceKeyId(mapping);
  const key = ownVimKey(`mapping ${id}`);

  spaceKeys.set(id, key);

  return key;
};

let applied: { from: string; mode: string }[] = [];

const applyMappings = () => {
  for (const { from, mode } of applied) Vim.unmap(from, mode);

  spaceKeys.clear();

  applied = vimMappings()
    .flatMap((saved) => {
      const checked = checkVimMapping(saved);

      return 'mapping' in checked ? [checked.mapping] : [];
    })
    .map((mapping) => {
      const from = keysInVim(mapping);

      Vim.map(from, mapping.to, mapping.mode);

      return { from, mode: mapping.mode };
    });
};

const pressInVim = (mapping: VimMapping, target: Element) => {
  const editor = target.closest<HTMLElement>('.cm-editor');
  const view = editor && EditorView.findFromDOM(editor);
  const cm = view && getCM(view);
  const key = spaceKeys.get(spaceKeyId(mapping));

  if (cm && key) Vim.handleKey(cm, key, 'user');
};

let following = false;

export const followVimMappings = () => {
  applyMappings();

  if (following) return;

  following = true;
  subscribeKeybindings(applyMappings);
  handMappedLeaderTo(pressInVim);
};
