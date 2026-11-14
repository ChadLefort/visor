import { EditorView } from '@codemirror/view';
import { getCM, Vim } from '@replit/codemirror-vim';
import { checkVimMapping, type VimMapping } from '@visor/shared/code/vim-mappings';
import { subscribeKeybindings, vimMappings } from '@visor/ui/keys/keymap';
import { handMappedLeaderTo } from '@visor/ui/keys/vim-leader';

// Space is already a key of Vim's own, which would go first, and the leader keys see it before Vim
// does. So those mappings go in under a character nothing else types, for the leader keys to press.
const FIRST_SPACE_KEY = 0xe100;

const spaceKeys = new Map<string, string>();

const spaceKeyId = ({ mode, from }: VimMapping) => `${mode} ${from}`;

const keysInVim = (mapping: VimMapping, index: number) => {
  if (!mapping.from.startsWith('<Space>')) return mapping.from;

  const key = String.fromCharCode(FIRST_SPACE_KEY + index);

  spaceKeys.set(spaceKeyId(mapping), key);

  return key;
};

let applied: { from: string; mode: string }[] = [];

// Vim's maps are global, so one change reaches every open editor and every file after it.
const applyMappings = () => {
  for (const { from, mode } of applied) Vim.unmap(from, mode);

  spaceKeys.clear();

  applied = vimMappings()
    .flatMap((saved) => {
      const checked = checkVimMapping(saved);

      return 'mapping' in checked ? [checked.mapping] : [];
    })
    .map((mapping, index) => {
      const from = keysInVim(mapping, index);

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

/** Keeps Vim on the owner's own mappings from now on. Again after more keys, so theirs go first. */
export const followVimMappings = () => {
  applyMappings();

  if (following) return;

  following = true;
  subscribeKeybindings(applyMappings);
  handMappedLeaderTo(pressInVim);
};
