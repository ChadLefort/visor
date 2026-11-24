import * as z from 'zod/mini';

import { parseVimMappings, type VimMapping } from './code/vim-mappings';
import { type GoAction, VIEWS } from './views';

/**
 * Where a key works: `typing` keys also work in text fields, so they need ⌘, Ctrl or Alt unless
 * they're a named key like Enter, and can't be sequences. `menu` keys are the Mac app's native
 * menu shortcuts, which need ⌘ or Ctrl with one character.
 */
type KeyGroupKind = 'typing' | 'plain' | 'menu';

export const KEY_GROUPS = {
  app: { label: 'App', kind: 'typing' },
  mac: { label: 'Mac app menus', kind: 'menu' },
  navigation: { label: 'Vim mode: lists, trees and code', kind: 'plain' },
  leader: { label: 'Vim mode: leader keys', kind: 'plain' },
  scrolling: { label: 'Conversation and diff scrolling', kind: 'plain' },
  pickers: { label: 'Pickers', kind: 'typing' },
  editing: { label: 'Composer and editors', kind: 'typing' },
  resizing: { label: 'Sidebar resize handles', kind: 'plain' },
  insert: { label: 'Composer Vim mode', kind: 'plain' },
} as const satisfies Record<string, { label: string; kind: KeyGroupKind }>;

export type KeyGroup = keyof typeof KEY_GROUPS;

export type LeaderChain =
  | 'Ask Visor'
  | 'Buffers'
  | 'Changes'
  | 'Code'
  | 'Files'
  | 'Git'
  | 'Problems'
  | 'Review'
  | 'Run'
  | 'Search'
  | 'Tests'
  | 'Toggles'
  | 'UI'
  | 'Windows';

type KeyActionDefinition = {
  group: KeyGroup;
  label: string;
  keys: readonly string[];
  /** Actions that only work on some pages; keys shared across different pages don't clash. */
  page?: 'code' | 'lists' | 'runs' | 'outside-code' | 'composer' | 'forms';
  /** A leader key's app shortcut, which it runs as that shortcut's own key would. */
  runs?: ShortcutAction;
  /** What which-key calls the keys this one shares a start with, like Space b for Buffers. */
  chain?: LeaderChain;
};

const APP_ACTIONS = {
  'app.palette': { group: 'app', label: 'Command palette', keys: ['Mod+p'] },
  'app.find-files': { group: 'app', label: 'Find files', keys: ['Mod+o'] },
  'app.search-code': { group: 'app', label: 'Search code', keys: ['Mod+k'] },
  'app.replace-code': { group: 'app', label: 'Replace in files', keys: ['Mod+Shift+h'] },
  'app.sidebar': { group: 'app', label: 'Toggle sidebar', keys: ['Mod+e'] },
  'app.terminal': { group: 'app', label: 'Toggle terminal', keys: ['Mod+t', 'Ctrl+`'] },
  'app.code-terminal': {
    group: 'app',
    label: 'Terminal beside the file',
    keys: ['Ctrl+/'],
    page: 'code',
  },
  'app.reopen-tab': {
    group: 'app',
    label: 'Reopen closed tab',
    keys: ['Mod+Shift+t', 'Ctrl+Shift+t'],
    page: 'code',
  },
  'app.filter': { group: 'app', label: 'Filter this page', keys: ['Mod+f'], page: 'lists' },
  'app.focus': { group: 'app', label: 'Focus conversation', keys: ['Mod+f'], page: 'runs' },
  'app.details': { group: 'app', label: 'Toggle run details', keys: ['Mod+d'], page: 'runs' },
  'app.browser': { group: 'app', label: 'Toggle browser', keys: ['Mod+b'], page: 'runs' },
  'app.diff': { group: 'app', label: 'Toggle Git', keys: ['Mod+g'], page: 'runs' },
} as const;

type ShortcutAction = keyof typeof APP_ACTIONS;

const GO_ACTIONS = Object.fromEntries(
  VIEWS.map((view) => [
    view.action,
    { group: 'mac', label: `Go to ${view.title}`, keys: view.keys },
  ]),
) as Record<GoAction, KeyActionDefinition>;

// Elsewhere Space w goes to an area of the screen, where Code has its splits.
const AREAS = [
  ['rail', 'the rail', 'n'],
  ['sidebar', 'the sidebar', 's'],
  ['top-bar', 'the top bar', 't'],
  ['run-header', 'the run header', 'l'],
  ['conversation-toolbar', 'the conversation toolbar', 'a'],
  ['conversation', 'the conversation', 'c'],
  ['composer', 'the message box', 'i'],
  ['details', 'the details', 'd'],
] as const;

const AREA_ACTIONS = Object.fromEntries(
  AREAS.map(([area, label, key]): [string, KeyActionDefinition] => [
    `leader.go-${area}`,
    {
      group: 'leader',
      label: `Go to ${label}`,
      keys: [`Space w ${key}`],
      page: 'outside-code',
      chain: 'Windows',
    },
  ]),
) as Record<`leader.go-${(typeof AREAS)[number][0]}`, KeyActionDefinition>;

/**
 * Every key that can be changed, with its default. A key is a chord like `Mod+p` (⌘ on macOS,
 * Ctrl elsewhere), `Ctrl+d` or `G`, or up to four chords in a row like `g g`. A letter with ⌘, Ctrl or
 * Alt is lowercase with Shift spelled out; a plain character carries Shift in itself, like `G`.
 */
const KEY_ACTIONS = {
  'resize.left': { group: 'resizing', label: 'Move divider left', keys: ['ArrowLeft'] },
  'resize.right': { group: 'resizing', label: 'Move divider right', keys: ['ArrowRight'] },
  'resize.minimum': { group: 'resizing', label: 'Minimum sidebar width', keys: ['Home'] },
  'resize.maximum': { group: 'resizing', label: 'Maximum sidebar width', keys: ['End'] },
  ...APP_ACTIONS,
  'mac.new-chat': { group: 'mac', label: 'New chat', keys: ['Mod+n'] },
  'mac.settings': { group: 'mac', label: 'Settings', keys: ['Mod+,'] },
  'mac.back': { group: 'mac', label: 'Back', keys: ['Mod+['] },
  'mac.forward': { group: 'mac', label: 'Forward', keys: ['Mod+]'] },
  ...GO_ACTIONS,
  'nav.down': { group: 'navigation', label: 'Down', keys: ['j'] },
  'nav.up': { group: 'navigation', label: 'Up', keys: ['k'] },
  'nav.left': { group: 'navigation', label: 'Left', keys: ['h'] },
  'nav.right': { group: 'navigation', label: 'Right', keys: ['l'] },
  'nav.first': { group: 'navigation', label: 'First', keys: ['g g'] },
  'nav.last': { group: 'navigation', label: 'Last', keys: ['G'] },
  'nav.center': { group: 'navigation', label: 'Center the cursor', keys: ['z z'] },
  'nav.half-down': { group: 'navigation', label: 'Half a page down', keys: ['Ctrl+d'] },
  'nav.half-up': { group: 'navigation', label: 'Half a page up', keys: ['Ctrl+u'] },
  'nav.page-down': { group: 'navigation', label: 'Page down', keys: ['Ctrl+f'] },
  'nav.page-up': { group: 'navigation', label: 'Page up', keys: ['Ctrl+b'] },
  'nav.next-section': { group: 'navigation', label: 'Next section', keys: ['}'] },
  'nav.previous-section': { group: 'navigation', label: 'Previous section', keys: ['{'] },
  'nav.next-tab': { group: 'navigation', label: 'Next tab, or forward without tabs', keys: ['L'] },
  'nav.previous-tab': {
    group: 'navigation',
    label: 'Previous tab, or back without tabs',
    keys: ['H'],
  },
  'editor.save': {
    group: 'editing',
    label: 'Save the file or form you’re editing',
    keys: ['Ctrl+s', 'Mod+s'],
  },
  'editor.accept-suggestion': {
    group: 'editing',
    label: 'Take Copilot’s suggestion',
    keys: ['Tab'],
    page: 'code',
  },
  'editor.accept-suggestion-word': {
    group: 'editing',
    label: 'Take the next word of Copilot’s suggestion',
    keys: ['Alt+ArrowRight'],
    page: 'code',
  },
  'nav.pane-left': { group: 'navigation', label: 'Pane to the left', keys: ['Ctrl+h', 'Ctrl+w h'] },
  'nav.pane-right': {
    group: 'navigation',
    label: 'Pane to the right',
    keys: ['Ctrl+l', 'Ctrl+w l'],
  },
  'nav.pane-down': {
    group: 'navigation',
    label: 'Pane below',
    keys: ['Ctrl+j', 'Ctrl+w j'],
  },
  'nav.pane-up': {
    group: 'navigation',
    label: 'Pane above',
    keys: ['Ctrl+k', 'Ctrl+w k'],
  },
  'nav.pane-other': {
    group: 'navigation',
    label: 'Other pane',
    keys: ['Ctrl+w w', 'Ctrl+w Ctrl+w'],
    page: 'code',
  },
  'nav.pane-close': {
    group: 'navigation',
    label: 'Close this pane',
    keys: ['Ctrl+w q', 'Ctrl+w c'],
    page: 'code',
  },
  'nav.split-right': {
    group: 'navigation',
    label: 'Split to the right',
    keys: ['Ctrl+w v'],
    page: 'code',
  },
  'nav.split-below': {
    group: 'navigation',
    label: 'Split below',
    keys: ['Ctrl+w s'],
    page: 'code',
  },
  'scroll.line-down': { group: 'scrolling', label: 'Scroll down', keys: ['j', 'Ctrl+e'] },
  'scroll.line-up': { group: 'scrolling', label: 'Scroll up', keys: ['k', 'Ctrl+y'] },
  'scroll.half-down': { group: 'scrolling', label: 'Half a page down', keys: ['Ctrl+d'] },
  'scroll.half-up': { group: 'scrolling', label: 'Half a page up', keys: ['Ctrl+u'] },
  'scroll.page-down': { group: 'scrolling', label: 'Page down', keys: ['Ctrl+f'] },
  'scroll.page-up': { group: 'scrolling', label: 'Page up', keys: ['Ctrl+b'] },
  'leader.find-files': {
    group: 'leader',
    label: 'Find files',
    keys: ['Space Space', 'f f'],
    runs: 'app.find-files',
  },
  'leader.search-code': {
    group: 'leader',
    label: 'Search code',
    keys: ['Space /'],
    runs: 'app.search-code',
  },
  'leader.palette': {
    group: 'leader',
    label: 'Command palette, to switch chats',
    keys: ['Space :', 'Space o'],
    runs: 'app.palette',
  },
  'leader.sidebar': {
    group: 'leader',
    label: 'Toggle sidebar',
    keys: ['Space e'],
    runs: 'app.sidebar',
  },
  // Code has `Space t` as its test keys and `Space f t` for its terminal.
  'leader.terminal': {
    group: 'leader',
    label: 'Toggle terminal',
    keys: ['Space t'],
    page: 'outside-code',
    runs: 'app.terminal',
  },
  // Toggles a chat's panel on Changes, Code's Git or the Git window's; elsewhere opens Code with Git.
  'leader.diff': {
    group: 'leader',
    label: 'Toggle Git',
    keys: ['Space g g'],
    chain: 'Git',
  },
  // Shows Git on History, wherever it can show, and goes to its commits.
  'leader.git-history': {
    group: 'leader',
    label: 'Git history',
    keys: ['Space g l'],
    chain: 'Git',
  },
  // Wherever Git can show, beside Code's splits too: shows it if it's hidden, then goes there.
  'leader.go-git': {
    group: 'leader',
    label: 'Go to Git',
    keys: ['Space w g'],
    chain: 'Windows',
  },
  'leader.details': {
    group: 'leader',
    label: 'Toggle run details',
    keys: ['Space d'],
    page: 'runs',
    runs: 'app.details',
  },
  'leader.browser': {
    group: 'leader',
    label: 'Toggle browser',
    keys: ['Space b'],
    page: 'runs',
    runs: 'app.browser',
  },
  'leader.focus': {
    group: 'leader',
    label: 'Focus conversation',
    keys: ['Space z'],
    page: 'runs',
    runs: 'app.focus',
  },
  'leader.archive': {
    group: 'leader',
    label: 'Archive or unarchive the conversation',
    keys: ['Space a'],
    page: 'runs',
  },
  'leader.filter': {
    group: 'leader',
    label: 'Filter this page',
    keys: ['Space f'],
    page: 'lists',
    runs: 'app.filter',
  },
  'leader.save': {
    group: 'leader',
    label: 'Save file',
    keys: ['Space f s'],
    page: 'code',
    chain: 'Files',
  },
  'leader.split-right': {
    group: 'leader',
    label: 'Split to the right',
    keys: ['Space |', 'Space w v'],
    page: 'code',
    chain: 'Windows',
  },
  'leader.split-below': {
    group: 'leader',
    label: 'Split below',
    keys: ['Space -', 'Space w s'],
    page: 'code',
    chain: 'Windows',
  },
  'leader.close-pane': {
    group: 'leader',
    label: 'Close this pane',
    keys: ['Space w d'],
    page: 'code',
    chain: 'Windows',
  },
  'leader.other-pane': {
    group: 'leader',
    label: 'Other pane',
    keys: ['Space w w'],
    page: 'code',
    chain: 'Windows',
  },
  ...AREA_ACTIONS,
  'leader.code-terminal': {
    group: 'leader',
    label: 'Terminal beside the file',
    keys: ['Space f t'],
    page: 'code',
    chain: 'Files',
  },
  'leader.run-test': {
    group: 'leader',
    label: 'Run the test under the cursor',
    keys: ['Space t r'],
    page: 'code',
    chain: 'Tests',
  },
  'leader.run-test-file': {
    group: 'leader',
    label: 'Run this file’s tests',
    keys: ['Space t t'],
    page: 'code',
    chain: 'Tests',
  },
  'leader.run-task': {
    group: 'leader',
    label: 'Run a task',
    keys: ['Space r t'],
    page: 'code',
    chain: 'Run',
  },
  'leader.file-symbols': {
    group: 'leader',
    label: 'Symbols in this file',
    keys: ['Space s s'],
    page: 'code',
    chain: 'Search',
  },
  'leader.project-symbols': {
    group: 'leader',
    label: 'Symbols in this project',
    keys: ['Space s S'],
    page: 'code',
    chain: 'Search',
  },
  'leader.replace-code': {
    group: 'leader',
    label: 'Replace in files',
    keys: ['Space s r'],
    runs: 'app.replace-code',
    chain: 'Search',
  },
  'leader.problems': {
    group: 'leader',
    label: 'Problems in this file',
    keys: ['Space x x'],
    page: 'code',
    chain: 'Problems',
  },
  'leader.inlay-hints': {
    group: 'leader',
    label: 'Toggle inlay hints',
    keys: ['Space u h'],
    page: 'code',
    chain: 'Toggles',
  },
  'leader.comment': {
    group: 'leader',
    label: 'Comment on these lines',
    keys: ['Space c c'],
    page: 'code',
    chain: 'Code',
  },
  'leader.code-action': {
    group: 'leader',
    label: 'Code actions',
    keys: ['Space c a'],
    page: 'code',
    chain: 'Code',
  },
  'leader.rename': {
    group: 'leader',
    label: 'Rename',
    keys: ['Space c r'],
    page: 'code',
    chain: 'Code',
  },
  'leader.organize-imports': {
    group: 'leader',
    label: 'Organize imports',
    keys: ['Space c o'],
    page: 'code',
    chain: 'Code',
  },
  'leader.preview': {
    group: 'leader',
    label: 'Preview this file',
    keys: ['Space c p'],
    page: 'code',
    chain: 'Code',
  },
  'leader.symbol-map': {
    group: 'leader',
    label: 'Toggle symbols beside the code',
    keys: ['Space c s'],
    page: 'code',
    chain: 'Code',
  },
  'leader.call-hierarchy': {
    group: 'leader',
    label: 'Calls to and from this function',
    keys: ['Space c h'],
    page: 'code',
    chain: 'Code',
  },
  'leader.restart-language-server': {
    group: 'leader',
    label: 'Restart the language server',
    keys: ['Space c R'],
    page: 'code',
    chain: 'Code',
  },
  'leader.undo-files': {
    group: 'leader',
    label: 'Undo that change in every file',
    keys: ['Space c u'],
    page: 'code',
    chain: 'Code',
  },
  'leader.comment-file': {
    group: 'leader',
    label: 'Comment on this file',
    keys: ['Space C'],
    page: 'code',
  },
  'leader.explain': {
    group: 'leader',
    label: 'Explain this',
    keys: ['Space a e'],
    page: 'code',
    chain: 'Ask Visor',
  },
  'leader.fix': {
    group: 'leader',
    label: 'Fix this',
    keys: ['Space a f'],
    page: 'code',
    chain: 'Ask Visor',
  },
  'leader.side-chats': {
    group: 'leader',
    label: 'Reopen side chat',
    keys: ['Space a s'],
    page: 'code',
    chain: 'Ask Visor',
  },
  'leader.close-tab': {
    group: 'leader',
    label: 'Close tab',
    keys: ['Space b d'],
    page: 'code',
    chain: 'Buffers',
  },
  'leader.other-tab': {
    group: 'leader',
    label: 'Other tab',
    keys: ['Space b b', 'Space `'],
    page: 'code',
    chain: 'Buffers',
  },
  'leader.close-other-tabs': {
    group: 'leader',
    label: 'Close other tabs',
    keys: ['Space b o'],
    page: 'code',
    chain: 'Buffers',
  },
  'leader.close-left-tabs': {
    group: 'leader',
    label: 'Close tabs to the left',
    keys: ['Space b l'],
    page: 'code',
    chain: 'Buffers',
  },
  'leader.close-right-tabs': {
    group: 'leader',
    label: 'Close tabs to the right',
    keys: ['Space b r'],
    page: 'code',
    chain: 'Buffers',
  },
  'leader.reopen-tab': {
    group: 'leader',
    label: 'Reopen closed tab',
    keys: ['Space b u'],
    page: 'code',
    chain: 'Buffers',
  },
  'leader.recent-files': {
    group: 'leader',
    label: 'Recent files',
    keys: ['Space f r'],
    page: 'code',
    chain: 'Files',
  },
  'leader.new-file': {
    group: 'leader',
    label: 'New file',
    keys: ['Space f n'],
    page: 'code',
    chain: 'Files',
  },
  'leader.list-tabs': { group: 'leader', label: 'Open tabs', keys: ['Space ,'], page: 'code' },
  'leader.next-tab': { group: 'leader', label: 'Next tab', keys: ['Space n'], page: 'code' },
  'leader.previous-tab': {
    group: 'leader',
    label: 'Previous tab',
    keys: ['Space p'],
    page: 'code',
  },
  'leader.definition': {
    group: 'leader',
    label: 'Go to definition',
    keys: ['Space D'],
    page: 'code',
  },
  'leader.references': {
    group: 'leader',
    label: 'Find references',
    keys: ['Space r r'],
    page: 'code',
    chain: 'Run',
  },
  'leader.hover': { group: 'leader', label: 'Show the type here', keys: ['Space k'], page: 'code' },
  'leader.next-error': { group: 'leader', label: 'Next error', keys: ['Space ]'], page: 'code' },
  'leader.previous-error': {
    group: 'leader',
    label: 'Previous error',
    keys: ['Space ['],
    page: 'code',
  },
  'leader.send-error': {
    group: 'leader',
    label: 'Add this error to next message',
    keys: ['Space E'],
    page: 'code',
  },
  'leader.word-wrap': {
    group: 'leader',
    label: 'Toggle word wrap',
    keys: ['Space u w'],
    page: 'code',
    chain: 'UI',
  },
  'leader.relative-numbers': {
    group: 'leader',
    label: 'Toggle relative line numbers',
    keys: ['Space u L'],
    page: 'code',
    chain: 'UI',
  },
  'leader.indent-guides': {
    group: 'leader',
    label: 'Toggle indent guides',
    keys: ['Space u g'],
    page: 'code',
    chain: 'UI',
  },
  // Blame goes first, so which-key calls `g` Git, and `h` under it Changes.
  'leader.blame': {
    group: 'leader',
    label: 'Blame this line',
    keys: ['Space g B'],
    page: 'code',
    chain: 'Git',
  },
  'leader.file-diff': {
    group: 'leader',
    label: 'Open this file’s changes in the diff',
    keys: ['Space g D'],
    page: 'code',
    chain: 'Git',
  },
  'leader.show-change': {
    group: 'leader',
    label: 'Show what HEAD has here',
    keys: ['Space g h p', 'Space g d'],
    page: 'code',
    chain: 'Changes',
  },
  'leader.revert-change': {
    group: 'leader',
    label: 'Revert this change',
    keys: ['Space g h r'],
    page: 'code',
    chain: 'Changes',
  },
  'leader.accept-review': {
    group: 'leader',
    label: 'Accept this change',
    keys: ['Space a a'],
    page: 'code',
    chain: 'Review',
  },
  'leader.reject-review': {
    group: 'leader',
    label: 'Reject this change',
    keys: ['Space a r'],
    page: 'code',
    chain: 'Review',
  },
  'leader.accept-all-review': {
    group: 'leader',
    label: 'Accept all changes',
    keys: ['Space a A'],
    page: 'code',
    chain: 'Review',
  },
  'leader.reject-all-review': {
    group: 'leader',
    label: 'Reject all changes',
    keys: ['Space a R'],
    page: 'code',
    chain: 'Review',
  },
  'leader.keys': { group: 'leader', label: 'All keys', keys: ['Space ?'] },
  'leader.composer': { group: 'leader', label: 'Focus the message box', keys: ['i'] },
  'leader.back': { group: 'leader', label: 'Back', keys: ['Ctrl+o'] },
  'leader.forward': { group: 'leader', label: 'Forward', keys: ['Ctrl+i'] },
  'scroll.top': { group: 'scrolling', label: 'Top', keys: ['g g'] },
  'scroll.bottom': { group: 'scrolling', label: 'Bottom', keys: ['G'] },
  'scroll.next-item': { group: 'scrolling', label: 'Next message or file', keys: ['}'] },
  'scroll.previous-item': { group: 'scrolling', label: 'Previous message or file', keys: ['{'] },
  'scroll.next-section': { group: 'scrolling', label: 'Next turn', keys: ['] ]'] },
  'scroll.previous-section': { group: 'scrolling', label: 'Previous turn', keys: ['[ ['] },
  'picker.next': { group: 'pickers', label: 'Next result', keys: ['Ctrl+n', 'Ctrl+j'] },
  'picker.previous': { group: 'pickers', label: 'Previous result', keys: ['Ctrl+p', 'Ctrl+k'] },
  'picker.close': { group: 'pickers', label: 'Close', keys: ['Ctrl+c'] },
  'picker.preview-down': { group: 'pickers', label: 'Scroll the preview down', keys: ['Ctrl+d'] },
  'picker.preview-up': { group: 'pickers', label: 'Scroll the preview up', keys: ['Ctrl+u'] },
  'picker.toggle-match': {
    group: 'pickers',
    label: 'Keep or leave out a match',
    keys: ['Alt+x'],
  },
  'picker.replace': { group: 'pickers', label: 'Replace', keys: ['Mod+Enter'] },
  'picker.undo-replace': { group: 'pickers', label: 'Undo the replace', keys: ['Alt+u'] },
  'picker.match-case': { group: 'pickers', label: 'Match case', keys: ['Alt+c'] },
  'picker.whole-word': { group: 'pickers', label: 'Whole word', keys: ['Alt+w'] },
  'edit.stop-command': { group: 'editing', label: 'Stop shell command', keys: ['Ctrl+c'] },
  'edit.send': {
    group: 'editing',
    label: 'Send a message',
    keys: ['Enter', 'Mod+Enter', 'Ctrl+Enter'],
    page: 'composer',
  },
  'edit.stash': {
    group: 'editing',
    label: 'Stash the draft, or bring it back',
    keys: ['Alt+s'],
    page: 'composer',
  },
  'edit.save': {
    group: 'editing',
    label: 'Save a task or cron',
    keys: ['Mod+Enter', 'Ctrl+Enter'],
    page: 'forms',
  },
  'edit.bold': { group: 'editing', label: 'Bold', keys: ['Mod+b'] },
  'edit.italic': { group: 'editing', label: 'Italic', keys: ['Mod+i'] },
  'edit.code': { group: 'editing', label: 'Inline code', keys: ['Mod+e'] },
  'edit.link': { group: 'editing', label: 'Link', keys: ['Mod+k'] },
  'insert.leave': { group: 'insert', label: 'Leave insert mode', keys: ['j j', 'h h'] },
} as const satisfies Record<string, KeyActionDefinition>;

export type KeyAction = keyof typeof KEY_ACTIONS;

export type LeaderAction = Extract<KeyAction, `leader.${string}`>;

/**
 * The owner's changes: an action's keys in place of its defaults, where an empty list turns it off,
 * and their own Vim mappings for the file editor.
 */
export type Keybindings = Partial<Record<KeyAction, string[]>> & { vimMappings?: VimMapping[] };

const ACTIONS = Object.keys(KEY_ACTIONS) as KeyAction[];

export const keyActions = (): readonly KeyAction[] => ACTIONS;

const isKeyAction = (value: unknown): value is KeyAction =>
  typeof value === 'string' && Object.hasOwn(KEY_ACTIONS, value);

export const definition = (action: KeyAction): KeyActionDefinition => KEY_ACTIONS[action];

export type Chord = { mod: boolean; ctrl: boolean; alt: boolean; shift: boolean; key: string };

const FLAGS = { Mod: 'mod', Ctrl: 'ctrl', Alt: 'alt', Shift: 'shift' } as const;

// Names for the keys that would read badly or split a binding.
const SPELLED: Record<string, string> = { Space: ' ', Plus: '+' };

const NAMED_KEYS = new Set([
  'Enter',
  'Escape',
  'Tab',
  'Backspace',
  'Delete',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  ...Array.from({ length: 12 }, (_, index) => `F${index + 1}`),
]);

export const isKeyName = (key: string) =>
  NAMED_KEYS.has(key) || (key.length === 1 && (key === ' ' || key.trim() === key));

export const held = (chord: Chord) => chord.mod || chord.ctrl || chord.alt;

export const parseChord = (text: string): Chord | undefined => {
  const parts = text.split('+');
  const name = parts.pop() ?? '';
  const key = SPELLED[name] ?? name;

  if (!isKeyName(key)) return undefined;

  const chord: Chord = { mod: false, ctrl: false, alt: false, shift: false, key };

  for (const part of parts) {
    const flag = Object.hasOwn(FLAGS, part) ? FLAGS[part as keyof typeof FLAGS] : undefined;

    if (!flag || chord[flag]) return undefined;

    chord[flag] = true;
  }

  if (key.length > 1) return chord;

  // A letter held with ⌘, Ctrl or Alt is lowercase, Shift spelled out; a plain one carries Shift.
  if (held(chord)) return key === key.toLowerCase() ? chord : undefined;

  return chord.shift ? undefined : chord;
};

/** The most chords a key can have in a row, which gitsigns' `Space g h p` takes. */
export const MAX_CHORDS = 4;

export const parseSequence = (text: string): Chord[] | undefined => {
  const chords = text.split(' ').map(parseChord);

  if (chords.length > MAX_CHORDS || chords.some((chord) => !chord)) return undefined;

  return chords as Chord[];
};

const spell = (key: string) => Object.keys(SPELLED).find((name) => SPELLED[name] === key) ?? key;

const formatChord = (chord: Chord) =>
  [
    chord.mod && 'Mod',
    chord.ctrl && 'Ctrl',
    chord.alt && 'Alt',
    chord.shift && 'Shift',
    spell(chord.key),
  ]
    .filter(Boolean)
    .join('+');

export const formatSequence = (chords: readonly Chord[]) => chords.map(formatChord).join(' ');

const MAC_SYMBOLS: Record<string, string> = {
  Enter: '↵',
  Escape: 'Esc',
  Tab: '⇥',
  Backspace: '⌫',
  Delete: '⌦',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  ' ': 'Space',
};

const OTHER_NAMES: Record<string, string> = {
  Escape: 'Esc',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  ' ': 'Space',
};

/** How one chord reads: ⌘P or Space on macOS, Ctrl+P elsewhere. */
export const chordLabel = (chord: Chord, mac: boolean) => {
  const letter = held(chord) ? chord.key.toUpperCase() : chord.key;

  if (mac)
    return [
      chord.ctrl && '⌃',
      chord.alt && '⌥',
      chord.shift && '⇧',
      chord.mod && '⌘',
      MAC_SYMBOLS[chord.key] ?? letter,
    ]
      .filter(Boolean)
      .join('');

  return [
    (chord.mod || chord.ctrl) && 'Ctrl',
    chord.alt && 'Alt',
    chord.shift && 'Shift',
    OTHER_NAMES[chord.key] ?? letter,
  ]
    .filter(Boolean)
    .join('+');
};

/** How a key reads: ⌘P and g g on macOS, Ctrl+P elsewhere. */
export const keyLabelOf = (text: string, mac: boolean) =>
  parseSequence(text)
    ?.map((chord) => chordLabel(chord, mac))
    .join(' ');

// Keys that move focus, confirm, cancel or delete, and editing's ⌘C, ⌘V, ⌘X, ⌘A and ⌘Z, stay as
// they are everywhere. Send keeps Enter and taking a suggestion keeps Tab, their own defaults, which
// only work while there's a message or a suggestion.
const RESERVED = new Set(['Enter', 'Escape', 'Tab', 'Backspace', 'Delete']);
const EDITING = new Set(['c', 'v', 'x', 'a', 'z']);

const OWN_PLAIN_KEY: Partial<Record<KeyAction, string>> = {
  'edit.send': 'Enter',
  'editor.accept-suggestion': 'Tab',
};

const ownPlainKey = (action: KeyAction, chord: Chord) => OWN_PLAIN_KEY[action] === chord.key;

const reservedProblem = (action: KeyAction, chords: readonly Chord[]) =>
  chords.some((chord) => !held(chord) && RESERVED.has(chord.key) && !ownPlainKey(action, chord))
    ? 'Enter, Esc, Tab, Backspace and Delete stay as they are; hold ⌘, Ctrl or Alt with them.'
    : undefined;

// ⌘ takes them everywhere, and Ctrl does too where keys work while typing, since off macOS Ctrl is
// what edits there. Ctrl+C still closes a picker or stops a shell command.
const editingProblem = (action: KeyAction, [first]: readonly Chord[]) => {
  if (!first || first.alt || first.shift || !EDITING.has(first.key)) return undefined;

  if (action === 'edit.stop-command' && first.ctrl && !first.mod && first.key === 'c')
    return undefined;

  const { group } = definition(action);
  const ctrlEdits = first.ctrl && (group === 'app' || group === 'editing');

  return (first.mod && !first.ctrl) || ctrlEdits
    ? 'Copy, paste, cut, select all and undo keep their keys.'
    : undefined;
};

export const bindingProblem = (action: KeyAction, text: string) => {
  const chords = parseSequence(text);

  if (!chords) return "That key can't be used.";

  const [first] = chords;
  const { kind } = KEY_GROUPS[definition(action).group];
  const reserved = reservedProblem(action, chords) ?? editingProblem(action, chords);

  if (reserved) return reserved;

  if (kind === 'menu')
    return chords.length === 1 && (first?.mod || first?.ctrl) && first.key.length === 1
      ? undefined
      : 'Menu keys need ⌘ or Ctrl with one letter, number or symbol.';

  if (kind === 'typing') {
    if (chords.length > 1) return 'This one works while typing, so it takes one key, not two.';

    // Send also takes a plain Enter, and a suggestion Tab; anything else needs a held key, or a
    // function key.
    return first && (held(first) || /^F\d+$/.test(first.key) || ownPlainKey(action, first))
      ? undefined
      : 'This one works while typing, so hold ⌘, Ctrl or Alt with the key.';
  }

  // Numbers before a motion count it, and they answer an agent's question in a conversation.
  return first && !held(first) && /^\d$/.test(first.key) ? 'Numbers are taken here.' : undefined;
};

const sameKeys = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((key, index) => key === b[index]);

/**
 * The owner's saved keys, checked: known actions only, keys each action can take, no repeats.
 * Keys that match the defaults are dropped, so only changes are kept.
 */
export const parseKeybindings = (value: unknown): Keybindings | undefined => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;

  const result: Keybindings = {};

  for (const [action, keys] of Object.entries(value)) {
    if (action === 'vimMappings') {
      const mappings = parseVimMappings(keys);

      if (!mappings) return undefined;

      if (mappings.length) result.vimMappings = mappings;

      continue;
    }

    if (!isKeyAction(action) || !Array.isArray(keys) || keys.length > 4) return undefined;

    const normalized = new Set<string>();

    for (const key of keys) {
      const chords = typeof key === 'string' && key.length <= 40 ? parseSequence(key) : undefined;
      const text = chords && formatSequence(chords);

      if (!text || bindingProblem(action, text) || normalized.has(text)) return undefined;

      normalized.add(text);
    }

    if (!sameKeys([...normalized], definition(action).keys)) result[action] = [...normalized];
  }

  return result;
};

export const KeybindingsSchema = z.pipe(
  z.unknown(),
  z.transform((value, context) => {
    const bindings = parseKeybindings(value);

    if (bindings) return bindings;

    context.issues.push({
      code: 'custom',
      input: value,
      message: 'Provide keys every action can take.',
    });

    return z.NEVER;
  }),
);

/** What Settings saves: every change to the keys at once. */
export const KeybindingsInputSchema = z.object({ bindings: KeybindingsSchema });

export type KeybindingsInput = z.infer<typeof KeybindingsInputSchema>;

/** Whether Vim mode is on, for every device here. */
export const VimInputSchema = z.object({ enabled: z.boolean() });

export type VimInput = z.infer<typeof VimInputSchema>;

export const keysOf = (bindings: Keybindings, action: KeyAction): readonly string[] =>
  bindings[action] ?? definition(action).keys;

const startsWith = (longer: readonly string[], shorter: readonly string[]) =>
  shorter.every((chord, index) => longer[index] === chord);

/**
 * The other actions a key would clash with: ones in the same group that work on the same pages,
 * where one key is the other or starts it.
 */
export const clashes = (bindings: Keybindings, action: KeyAction, text: string) => {
  const own = definition(action);
  const chords = text.split(' ');

  return ACTIONS.filter((other) => {
    const theirs = definition(other);

    if (other === action || theirs.group !== own.group) return false;

    if (own.page && theirs.page && own.page !== theirs.page) return false;

    return keysOf(bindings, other).some((key) => {
      const split = key.split(' ');

      return startsWith(split, chords) || startsWith(chords, split);
    });
  });
};

/** A native menu accelerator, like `Command+1` or `Shift+Control+n`. */
export const menuAccelerator = (text: string) => {
  const chord = parseChord(text);

  if (!chord) return undefined;

  return [
    chord.shift && 'Shift',
    chord.alt && 'Option',
    chord.ctrl && 'Control',
    chord.mod && 'Command',
    chord.key,
  ]
    .filter(Boolean)
    .join('+');
};
