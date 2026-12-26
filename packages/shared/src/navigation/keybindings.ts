import * as z from 'zod/mini';

import { parseVimMappings } from '../code/vim-mappings';
import type { VimMapping } from '../code/vim-mappings';
import { objectKeys, ownKey } from '../object-keys';
import { JsonObjectSchema } from '../wire';
import { VIEWS } from './views';

type KeyGroupKind = 'typing' | 'plain' | 'menu';

export const KEY_GROUPS = {
  app: { label: 'App', kind: 'typing' },
  mac: { label: 'Mac app menus', kind: 'menu' },
  panes: { label: 'Panes', macLabel: 'Mac app panes', kind: 'menu' },
  navigation: { label: 'Vim mode: lists, trees and code', kind: 'plain' },
  leader: { label: 'Vim mode: leader keys', kind: 'plain' },
  scrolling: { label: 'Conversation and diff scrolling', kind: 'plain' },
  pickers: { label: 'Pickers', kind: 'typing' },
  editing: { label: 'Composer and editors', kind: 'typing' },
  resizing: { label: 'Sidebar resize handles', kind: 'plain' },
  insert: { label: 'Composer Vim mode', kind: 'plain' },
} as const satisfies Record<string, { label: string; macLabel?: string; kind: KeyGroupKind }>;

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
  macKeys?: readonly string[];
  // oxlint-disable-next-line visor/comments -- the web app's in a desktop window, as a browser has ⌘1 to ⌘9 for its own tabs
  desktopKeys?: readonly string[];
  macLabel?: string;
  macOnly?: true;
  page?: 'code' | 'lists' | 'runs' | 'outside-code' | 'composer' | 'forms';
  runs?: ShortcutAction;
  chain?: LeaderChain;
  /** The app answers it even inside the Code editor it hosts; see `hostedEditorOwner`. */
  hosted?: 'app';
};

const APP_ACTIONS = {
  'app.palette': { group: 'app', label: 'Command palette', keys: ['Mod+p'] },
  'app.find-files': { group: 'app', label: 'Find files', keys: ['Mod+o'] },
  'app.search-code': {
    group: 'app',
    label: 'Search code',
    keys: ['Mod+k'],
    macKeys: ['Mod+Shift+f'],
  },
  'app.replace-code': { group: 'app', label: 'Replace in files', keys: ['Mod+Shift+h'] },
  'app.sidebar': { group: 'app', label: 'Toggle sidebar', keys: ['Mod+e'] },
  'app.terminal': {
    group: 'app',
    label: 'Toggle terminal',
    macLabel: 'Open terminal',
    keys: ['Mod+t', 'Ctrl+`'],
    macKeys: ['Ctrl+`'],
  },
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
  'app.details': {
    group: 'app',
    label: 'Toggle run details',
    keys: ['Mod+d'],
    macKeys: ['Mod+Shift+d'],
    page: 'runs',
  },
  'app.browser': { group: 'app', label: 'Toggle browser', keys: ['Mod+b'], page: 'runs' },
  'app.address': {
    group: 'app',
    label: 'Go to the browser address field',
    keys: ['Mod+l'],
    page: 'runs',
  },
  'app.diff': { group: 'app', label: 'Toggle Git', keys: ['Mod+g'], page: 'runs' },
  'app.dictate': {
    group: 'app',
    label: 'Dictate, or mute voice mode',
    macLabel: 'Dictate',
    keys: ['Mod+Ctrl+Alt+Shift+d'],
  },
} as const;

type ShortcutAction = keyof typeof APP_ACTIONS;

const GoActionSchema = z.record(
  z.enum(VIEWS.map((view) => view.action)),
  z.object({ group: z.literal('mac'), label: z.string(), keys: z.array(z.string()) }),
);

const GO_ACTIONS = GoActionSchema.parse(
  Object.fromEntries(
    VIEWS.map((view) => [view.action, { group: 'mac', label: `Go to ${view.title}`, keys: [] }]),
  ),
);

// Elsewhere Space w goes to an area of the screen, where Code has its splits.
const goToArea = (label: string, key: string): KeyActionDefinition => ({
  group: 'leader',
  label: `Go to ${label}`,
  keys: [`Space w ${key}`],
  page: 'outside-code',
  chain: 'Windows',
});

const AREA_ACTIONS = {
  'leader.go-rail': goToArea('the rail', 'n'),
  'leader.go-sidebar': goToArea('the sidebar', 's'),
  'leader.go-top-bar': goToArea('the top bar', 't'),
  'leader.go-run-header': goToArea('the run header', 'l'),
  'leader.go-conversation-toolbar': goToArea('the conversation toolbar', 'a'),
  'leader.go-conversation': goToArea('the conversation', 'c'),
  'leader.go-composer': goToArea('the message box', 'i'),
  'leader.go-details': goToArea('the details', 'd'),
};

// oxlint-disable-next-line visor/comments -- browsers take ⌘N, ⌘T, ⌘W and ⌘[ for themselves
const pane = (label: string, key?: string, ...macKeys: string[]): KeyActionDefinition => ({
  group: 'panes',
  label,
  keys: key ? [key] : [],
  macKeys,
});

const macPane = (label: string, ...keys: string[]): KeyActionDefinition => ({
  group: 'panes',
  label,
  keys,
  macOnly: true,
});

const tab = (label: string, number: number): KeyActionDefinition => ({
  ...pane(label, `Ctrl+Alt+${number}`, `Mod+${number}`),
  desktopKeys: [`Mod+${number}`, `Ctrl+Alt+${number}`],
});

const PANE_ACTIONS = {
  'panes.new-pane': pane('New pane'),
  'panes.split-right': pane('Split right', 'Mod+\\', 'Mod+n'),
  'panes.split-down': pane('Split down', 'Mod+Alt+\\', 'Mod+Shift+n'),
  'panes.close': pane('Close pane', 'Mod+Shift+d', 'Mod+d'),
  'panes.reopen': pane('Reopen closed pane', 'Mod+Shift+u', 'Mod+Shift+t'),
  'panes.back': pane('Back in pane', 'Mod+Alt+[', 'Mod+Alt+['),
  'panes.forward': pane('Forward in pane', 'Mod+Alt+]', 'Mod+Alt+]'),
  'panes.previous': pane('Previous pane', undefined, 'Mod+['),
  'panes.next': pane('Next pane', undefined, 'Mod+]'),
  'panes.focus-left': pane('Pane to the left', 'Ctrl+Alt+ArrowLeft', 'Mod+Alt+ArrowLeft'),
  'panes.focus-right': pane('Pane to the right', 'Ctrl+Alt+ArrowRight', 'Mod+Alt+ArrowRight'),
  'panes.focus-up': pane('Pane above', 'Ctrl+Alt+ArrowUp', 'Mod+Alt+ArrowUp'),
  'panes.focus-down': pane('Pane below', 'Ctrl+Alt+ArrowDown', 'Mod+Alt+ArrowDown'),
  'panes.move-left': pane('Move pane left', 'Ctrl+Alt+Shift+ArrowLeft', 'Mod+Alt+Shift+ArrowLeft'),
  'panes.move-right': pane(
    'Move pane right',
    'Ctrl+Alt+Shift+ArrowRight',
    'Mod+Alt+Shift+ArrowRight',
  ),
  'panes.move-up': pane('Move pane up', 'Ctrl+Alt+Shift+ArrowUp', 'Mod+Alt+Shift+ArrowUp'),
  'panes.move-down': pane('Move pane down', 'Ctrl+Alt+Shift+ArrowDown', 'Mod+Alt+Shift+ArrowDown'),
  'panes.grow-left': pane('Move pane edge left', undefined, 'Mod+Ctrl+ArrowLeft'),
  'panes.grow-right': pane('Move pane edge right', undefined, 'Mod+Ctrl+ArrowRight'),
  'panes.grow-up': pane('Move pane edge up', undefined, 'Mod+Ctrl+ArrowUp'),
  'panes.grow-down': pane('Move pane edge down', undefined, 'Mod+Ctrl+ArrowDown'),
  'panes.tab-1': tab('Go to tab 1', 1),
  'panes.tab-2': tab('Go to tab 2', 2),
  'panes.tab-3': tab('Go to tab 3', 3),
  'panes.tab-4': tab('Go to tab 4', 4),
  'panes.tab-5': tab('Go to tab 5', 5),
  'panes.tab-6': tab('Go to tab 6', 6),
  'panes.tab-7': tab('Go to tab 7', 7),
  'panes.tab-8': tab('Go to tab 8', 8),
  'panes.last-tab': tab('Go to last tab', 9),
  'panes.maximize': pane('Maximize pane', 'Mod+Shift+Enter', 'Mod+Shift+Enter'),
  'panes.float': macPane('Move pane to its own window', 'Mod+Alt+Enter'),
  'panes.even': {
    ...pane('Even out', 'Ctrl+Alt+=', 'Mod+Ctrl+='),
    macLabel: 'Even out panes',
  },
  'panes.change-content': {
    ...pane('Change what’s here', 'Mod+Alt+r', 'Mod+Alt+r'),
    macLabel: 'Change pane content',
  },
  'panes.map': macPane('Pane map', '`'),
  'panes.new-tab': pane('New tab', 'Mod+Alt+t', 'Mod+t'),
  'panes.rename-tab': pane('Rename tab'),
  'panes.close-tab': pane('Close tab'),
  'panes.previous-tab': pane('Previous tab', undefined, 'Mod+Shift+[', 'Ctrl+Shift+Tab'),
  'panes.next-tab': pane('Next tab', undefined, 'Mod+Shift+]', 'Ctrl+Tab'),
};

const KEY_ACTIONS = {
  'resize.left': { group: 'resizing', label: 'Move divider left', keys: ['ArrowLeft'] },
  'resize.right': { group: 'resizing', label: 'Move divider right', keys: ['ArrowRight'] },
  'resize.minimum': { group: 'resizing', label: 'Minimum sidebar width', keys: ['Home'] },
  'resize.maximum': { group: 'resizing', label: 'Maximum sidebar width', keys: ['End'] },
  ...APP_ACTIONS,
  'mac.new-chat': { group: 'mac', label: 'New chat', keys: ['Mod+n'], macKeys: ['Mod+Alt+n'] },
  'mac.settings': { group: 'mac', label: 'Settings', keys: ['Mod+,'] },
  'mac.back': { group: 'mac', label: 'Back', keys: ['Mod+['] },
  'mac.forward': { group: 'mac', label: 'Forward', keys: ['Mod+]'] },
  'mac.checklist': { group: 'mac', label: 'Toggle checklist', keys: ['Mod+Shift+c'], page: 'runs' },
  'mac.restart-backend': { group: 'mac', label: 'Restart backend', keys: [] },
  'mac.stop-backend': { group: 'mac', label: 'Stop backend', keys: [] },
  'mac.start-backend': { group: 'mac', label: 'Start backend', keys: [] },
  ...GO_ACTIONS,
  ...PANE_ACTIONS,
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
  'nav.pane-left': {
    group: 'navigation',
    label: 'Pane to the left',
    keys: ['Ctrl+h', 'Ctrl+w h'],
    hosted: 'app',
  },
  'nav.pane-right': {
    group: 'navigation',
    label: 'Pane to the right',
    keys: ['Ctrl+l', 'Ctrl+w l'],
    hosted: 'app',
  },
  'nav.pane-down': {
    group: 'navigation',
    label: 'Pane below',
    keys: ['Ctrl+j', 'Ctrl+w j'],
    hosted: 'app',
  },
  'nav.pane-up': {
    group: 'navigation',
    label: 'Pane above',
    keys: ['Ctrl+k', 'Ctrl+w k'],
    hosted: 'app',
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
    macLabel: 'Open terminal',
    keys: ['Space t'],
    page: 'outside-code',
    runs: 'app.terminal',
  },
  'leader.diff': {
    group: 'leader',
    label: 'Toggle Git',
    keys: ['Space g g'],
    chain: 'Git',
  },
  'leader.git-history': {
    group: 'leader',
    label: 'Git history',
    keys: ['Space g l'],
    chain: 'Git',
  },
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
  'list.move-up': {
    group: 'app',
    label: 'Move the focused project or row up',
    keys: ['Alt+ArrowUp'],
  },
  'list.move-down': {
    group: 'app',
    label: 'Move the focused project or row down',
    keys: ['Alt+ArrowDown'],
  },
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
  'edit.link': { group: 'editing', label: 'Link', keys: ['Mod+k'], macKeys: ['Mod+Shift+k'] },
  'insert.leave': { group: 'insert', label: 'Leave insert mode', keys: ['j j', 'h h'] },
} as const satisfies Record<string, KeyActionDefinition>;

export type KeyAction = keyof typeof KEY_ACTIONS;

export const CODE_TERMINAL_ACTIONS = [
  'app.code-terminal',
  'leader.code-terminal',
] as const satisfies readonly KeyAction[];

export type LeaderAction = Extract<KeyAction, `leader.${string}`>;

export type Keybindings = Partial<Record<KeyAction, string[]>> & { vimMappings?: VimMapping[] };

const ACTIONS = objectKeys(KEY_ACTIONS);

export const keyActions = (): readonly KeyAction[] => ACTIONS;

const isKeyAction = (value: unknown): value is KeyAction =>
  typeof value === 'string' && Object.hasOwn(KEY_ACTIONS, value);

export const definition = (action: KeyAction): KeyActionDefinition => KEY_ACTIONS[action];

const APP_GROUPS = new Set<KeyGroup>(['app', 'mac', 'panes']);

const leads = (key: string) => {
  const [first] = parseSequence(key) ?? [];

  return Boolean(first && (first.key === ' ' || held(first)));
};

/**
 * Who answers a key pressed inside the Code editor when the Mac app hosts it. The app keeps its own
 * keys, its palette and finders, panes, history and Space leader keys, so the editor never opens
 * its own versions of them; the editor keeps typing, Vim and a page's own keys, like ⌘S, ⌘F and ⌘Z.
 */
export const hostedEditorOwner = (action: KeyAction): 'app' | 'editor' => {
  const { group, page, keys, hosted } = definition(action);

  if (hosted) return hosted;

  if (page) return 'editor';

  if (APP_GROUPS.has(group)) return 'app';

  return group === 'leader' && keys.some(leads) ? 'app' : 'editor';
};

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

const parseChord = (text: string): Chord | undefined => {
  const parts = text.split('+');
  const name = parts.pop() ?? '';
  const key = SPELLED[name] ?? name;

  if (!isKeyName(key)) return undefined;

  const chord: Chord = { mod: false, ctrl: false, alt: false, shift: false, key };

  for (const part of parts) {
    const found = ownKey(FLAGS, part);
    const flag = found && FLAGS[found];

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

export const MAX_KEYS_PER_ACTION = 4;

export const parseSequence = (text: string): Chord[] | undefined => {
  const parts = text.split(' ');

  if (parts.length > MAX_CHORDS) return undefined;

  const chords: Chord[] = [];

  for (const part of parts) {
    const chord = parseChord(part);

    if (!chord) return undefined;

    chords.push(chord);
  }

  return chords;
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

export const chordLabel = (chord: Chord, mac: boolean) => {
  const letter = held(chord) ? chord.key.toUpperCase() : chord.key;

  if (mac) {
    return [
      chord.ctrl && '⌃',
      chord.alt && '⌥',
      chord.shift && '⇧',
      chord.mod && '⌘',
      MAC_SYMBOLS[chord.key] ?? letter,
    ]
      .filter(Boolean)
      .join('');
  }

  return [
    (chord.mod || chord.ctrl) && 'Ctrl',
    chord.alt && 'Alt',
    chord.shift && 'Shift',
    OTHER_NAMES[chord.key] ?? letter,
  ]
    .filter(Boolean)
    .join('+');
};

export const keyLabelOf = (text: string, mac: boolean) =>
  parseSequence(text)
    ?.map((chord) => chordLabel(chord, mac))
    .join(' ');

export const INSTANCE_SWITCH_LIMIT = 9;

export const instanceSwitchChord = (index: number, mac: boolean): Chord | undefined => {
  if (index < 0 || index >= INSTANCE_SWITCH_LIMIT) return undefined;

  return mac
    ? { mod: true, ctrl: false, alt: true, shift: false, key: String(index + 1) }
    : { mod: false, ctrl: false, alt: true, shift: true, key: String(index + 1) };
};

export const RESERVED = new Set(['Enter', 'Escape', 'Tab', 'Backspace', 'Delete']);

export const MENU_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Enter',
  'Tab',
]);

export const EDITING = new Set(['c', 'v', 'x', 'a', 'z']);

export const OWN_PLAIN_KEY: Partial<Record<KeyAction, string>> = {
  'edit.send': 'Enter',
  'editor.accept-suggestion': 'Tab',
  'panes.map': '`',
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

  if (action === 'edit.stop-command' && first.ctrl && !first.mod && first.key === 'c') {
    return undefined;
  }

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

  if (kind === 'menu') {
    const menuKey = first && (first.key.length === 1 || MENU_KEYS.has(first.key));

    return chords.length === 1 &&
      (first?.mod || first?.ctrl || (first && !held(first) && ownPlainKey(action, first))) &&
      menuKey
      ? undefined
      : 'Menu keys need ⌘ or Ctrl with a letter, number, symbol, arrow, Enter or Tab.';
  }

  if (kind === 'typing') {
    if (chords.length > 1) return 'This one works while typing, so it takes one key, not two.';

    return first && (held(first) || /^F\d+$/.test(first.key) || ownPlainKey(action, first))
      ? undefined
      : 'This one works while typing, so hold ⌘, Ctrl or Alt with the key.';
  }

  // Numbers before a motion count it, and they answer an agent's question in a conversation.
  return first && !held(first) && /^\d$/.test(first.key) ? 'Numbers are taken here.' : undefined;
};

export const sameKeys = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((key, index) => key === b[index]);

export const parseKeybindings = (value: unknown): Keybindings | undefined => {
  const parsed = JsonObjectSchema.safeParse(value);

  if (!parsed.success) return undefined;

  const result: Keybindings = {};

  for (const [action, keys] of Object.entries(parsed.data)) {
    if (action === 'vimMappings') {
      const mappings = parseVimMappings(keys);

      if (!mappings) return undefined;

      if (mappings.length) result.vimMappings = mappings;

      continue;
    }

    if (!isKeyAction(action) || !Array.isArray(keys) || keys.length > MAX_KEYS_PER_ACTION) {
      return undefined;
    }

    const normalized = new Set<string>();

    for (const key of keys) {
      const chords = typeof key === 'string' && key.length <= 40 ? parseSequence(key) : undefined;
      const text = chords && formatSequence(chords);

      if (!text || bindingProblem(action, text) || normalized.has(text)) return undefined;

      normalized.add(text);
    }

    const { keys: defaults, macKeys } = definition(action);

    // oxlint-disable-next-line visor/comments -- the web's default is a change on the Mac, which has its own
    if (macKeys || !sameKeys([...normalized], defaults)) result[action] = [...normalized];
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

export const KeybindingsInputSchema = z.object({ bindings: KeybindingsSchema });

export type KeybindingsInput = z.infer<typeof KeybindingsInputSchema>;

export const VimInputSchema = z.object({ enabled: z.boolean() });

export type VimInput = z.infer<typeof VimInputSchema>;

export const defaultKeys = (action: KeyAction, desktop = false): readonly string[] => {
  const { keys, desktopKeys = keys } = definition(action);

  return desktop ? desktopKeys : keys;
};

export const keysOf = (
  bindings: Keybindings,
  action: KeyAction,
  desktop = false,
): readonly string[] => bindings[action] ?? defaultKeys(action, desktop);

const startsWith = (longer: readonly string[], shorter: readonly string[]) =>
  shorter.every((chord, index) => longer[index] === chord);

export const clashes = (
  bindings: Keybindings,
  action: KeyAction,
  text: string,
  desktop = false,
) => {
  const own = definition(action);
  const chords = text.split(' ');

  return ACTIONS.filter((other) => {
    const theirs = definition(other);

    if (other === action || theirs.group !== own.group) return false;

    if (own.page && theirs.page && own.page !== theirs.page) return false;

    return keysOf(bindings, other, desktop).some((key) => {
      const split = key.split(' ');

      return startsWith(split, chords) || startsWith(chords, split);
    });
  });
};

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
