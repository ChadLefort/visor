import type { KeyGroup, LeaderChain } from '@visor/shared/keybindings';
import {
  ArrowRightLeft,
  ArrowUpDown,
  Bot,
  CodeXml,
  Columns2,
  Command,
  Compass,
  Diff,
  File,
  FileSearch,
  FlaskConical,
  FolderOpen,
  Funnel,
  GitBranch,
  Globe,
  Keyboard,
  LayoutGrid,
  ListChecks,
  type LucideIcon,
  MessageSquare,
  MessageSquarePlus,
  MoveHorizontal,
  PanelLeft,
  PanelRight,
  PenLine,
  Play,
  Replace,
  Search,
  SquareTerminal,
  TextCursorInput,
  TextSearch,
  ToggleRight,
  TriangleAlert,
} from 'lucide-react';

/** An icon and a color for telling keys apart at a glance, as LazyVim's which-key has. */
export type KeyLook = { icon: LucideIcon; color: string };

const look = (icon: LucideIcon, name: string): KeyLook => ({ icon, color: `var(--${name})` });

const CHAINS: Partial<Record<LeaderChain, KeyLook>> = {
  'Ask Visor': look(Bot, 'teal'),
  Buffers: look(File, 'blue'),
  Changes: look(Diff, 'orange'),
  Code: look(CodeXml, 'yellow'),
  Files: look(FolderOpen, 'green'),
  Git: look(GitBranch, 'red'),
  Problems: look(TriangleAlert, 'yellow'),
  Run: look(Play, 'green'),
  Search: look(Search, 'orange'),
  Tests: look(FlaskConical, 'green'),
  Toggles: look(ToggleRight, 'teal'),
  UI: look(ToggleRight, 'teal'),
  Windows: look(Columns2, 'blue'),
};

/** What a chain of keys, like Space c, looks like. */
export const chainLook = (chain: LeaderChain | undefined) => (chain ? CHAINS[chain] : undefined);

const GROUPS: Record<KeyGroup, KeyLook> = {
  app: look(LayoutGrid, 'blue'),
  mac: look(SquareTerminal, 'cyan'),
  navigation: look(Compass, 'purple'),
  leader: look(Keyboard, 'teal'),
  scrolling: look(ArrowUpDown, 'green'),
  pickers: look(Search, 'orange'),
  editing: look(PenLine, 'yellow'),
  resizing: look(MoveHorizontal, 'cyan'),
  insert: look(TextCursorInput, 'yellow'),
};

export const groupLook = (group: KeyGroup) => GROUPS[group];

const EDITOR_LOOKS: readonly (readonly [RegExp, KeyLook])[] = [
  [/tab/i, look(File, 'blue')],
  [/error|problem/i, look(TriangleAlert, 'yellow')],
  [/comment|message/i, look(MessageSquarePlus, 'teal')],
  [/definition|implementation|type|reference|symbol/i, look(Compass, 'purple')],
  [/change/i, look(Diff, 'orange')],
  [/jump|top of|selection/i, look(ArrowRightLeft, 'green')],
  [/fold|lowercase|uppercase|show/i, look(ListChecks, 'cyan')],
];

/** Vim's own keys have no command behind them, so what they do decides how they look. */
export const editorKeyLook = (label: string) =>
  EDITOR_LOOKS.find(([words]) => words.test(label))?.[1];

const SHORTCUTS: Record<string, KeyLook> = {
  'app.find-files': look(FileSearch, 'blue'),
  'app.search-code': look(TextSearch, 'orange'),
  'app.replace-code': look(Replace, 'orange'),
  'app.palette': look(Command, 'purple'),
  'app.sidebar': look(PanelLeft, 'cyan'),
  'app.details': look(PanelRight, 'cyan'),
  'app.terminal': look(SquareTerminal, 'green'),
  'app.diff': look(Diff, 'orange'),
  'app.browser': look(Globe, 'blue'),
  'app.focus': look(MessageSquare, 'teal'),
  'app.filter': look(Funnel, 'yellow'),
};

/** What a leader key that runs one of the app's own shortcuts looks like. */
export const shortcutLook = (shortcut: string | undefined) =>
  shortcut ? SHORTCUTS[shortcut] : undefined;
