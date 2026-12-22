import type { KeyGroup, LeaderChain } from '@visor/shared/navigation/keybindings';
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
import type { LucideIcon } from 'lucide-react';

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

export const chainLook = (chain: LeaderChain | undefined) => (chain ? CHAINS[chain] : undefined);

const GROUPS: Record<KeyGroup, KeyLook> = {
  app: look(LayoutGrid, 'blue'),
  mac: look(SquareTerminal, 'cyan'),
  panes: look(Columns2, 'teal'),
  navigation: look(Compass, 'purple'),
  leader: look(Keyboard, 'teal'),
  scrolling: look(ArrowUpDown, 'green'),
  pickers: look(Search, 'orange'),
  editing: look(PenLine, 'yellow'),
  resizing: look(MoveHorizontal, 'cyan'),
  insert: look(TextCursorInput, 'yellow'),
};

export const groupLook = (group: KeyGroup) => GROUPS[group];

const EDITOR_LOOKS = {
  tabs: look(File, 'blue'),
  problems: look(TriangleAlert, 'yellow'),
  messages: look(MessageSquarePlus, 'teal'),
  symbols: look(Compass, 'purple'),
  changes: look(Diff, 'orange'),
  motions: look(ArrowRightLeft, 'green'),
  text: look(ListChecks, 'cyan'),
} satisfies Record<string, KeyLook>;

export type EditorLookGroup = keyof typeof EDITOR_LOOKS;

export const editorKeyLook = (group: EditorLookGroup | undefined) =>
  group ? EDITOR_LOOKS[group] : undefined;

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
  'app.address': look(Globe, 'blue'),
  'app.focus': look(MessageSquare, 'teal'),
  'app.filter': look(Funnel, 'yellow'),
};

export const shortcutLook = (shortcut: string | undefined) =>
  shortcut ? SHORTCUTS[shortcut] : undefined;
