import { definition } from '@visor/shared/navigation/keybindings';
import type { KeyAction, KeyGroup, LeaderChain } from '@visor/shared/navigation/keybindings';
import {
  Archive,
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  ArrowUpDown,
  Bot,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  CodeXml,
  Columns2,
  Command,
  Compass,
  Diff,
  Eye,
  File,
  FileDiff,
  FilePlus,
  Files,
  FileSearch,
  FlaskConical,
  FolderOpen,
  Funnel,
  GitBranch,
  Globe,
  Heading,
  History,
  Info,
  Keyboard,
  LayoutGrid,
  Lightbulb,
  List,
  ListChecks,
  ListIndentIncrease,
  ListOrdered,
  ListTree,
  ListX,
  MessageCircleQuestion,
  MessageSquare,
  MessageSquarePlus,
  MessagesSquare,
  MoveHorizontal,
  MoveLeft,
  MoveRight,
  Network,
  PanelLeft,
  PanelRight,
  PanelTop,
  PencilLine,
  PenLine,
  Play,
  RefreshCw,
  Replace,
  RotateCcw,
  Rows2,
  Save,
  Search,
  Send,
  Shapes,
  SlidersHorizontal,
  SquareArrowOutUpRight,
  SquareTerminal,
  TextCursorInput,
  TextSearch,
  ToggleRight,
  TriangleAlert,
  Undo2,
  WrapText,
  Wrench,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

type KeyTone = 'blue' | 'cyan' | 'green' | 'orange' | 'purple' | 'red' | 'teal' | 'yellow';

export type KeyLook = { icon: LucideIcon; tone: KeyTone };

const look = (icon: LucideIcon, tone: KeyTone): KeyLook => ({ icon, tone });

export const toneColor = (tone: KeyTone) => `var(--${tone})`;

const CHAINS: Record<LeaderChain, KeyLook> = {
  Agent: look(Bot, 'teal'),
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

const LEADERS: Partial<Record<KeyAction, KeyLook>> = {
  'leader.archive': look(Archive, 'orange'),
  'leader.definition': look(SquareArrowOutUpRight, 'purple'),
  'leader.hover': look(Info, 'purple'),
  'leader.comment-file': look(MessageSquarePlus, 'teal'),
  'leader.send-error': look(Send, 'teal'),
  'leader.next-error': look(ArrowDown, 'yellow'),
  'leader.previous-error': look(ArrowUp, 'yellow'),
  'leader.list-tabs': look(Files, 'blue'),
  'leader.next-tab': look(ChevronRight, 'blue'),
  'leader.previous-tab': look(ChevronLeft, 'blue'),
  'leader.keys': look(Keyboard, 'teal'),
};

const CHAINED_ICONS: Partial<Record<KeyAction, LucideIcon>> = {
  'leader.git-history': History,
  'leader.go-git': GitBranch,
  'leader.save': Save,
  'leader.split-below': Rows2,
  'leader.close-pane': X,
  'leader.other-pane': ArrowRightLeft,
  'leader.go-rail': PanelLeft,
  'leader.go-sidebar': List,
  'leader.go-top-bar': PanelTop,
  'leader.go-run-header': Heading,
  'leader.go-conversation-toolbar': SlidersHorizontal,
  'leader.go-conversation': MessageSquare,
  'leader.go-composer': TextCursorInput,
  'leader.go-details': PanelRight,
  'leader.code-terminal': SquareTerminal,
  'leader.run-task': ListChecks,
  'leader.file-symbols': Shapes,
  'leader.project-symbols': Shapes,
  'leader.inlay-hints': TextCursorInput,
  'leader.comment': MessageSquarePlus,
  'leader.code-action': Lightbulb,
  'leader.rename': PencilLine,
  'leader.organize-imports': ArrowUpDown,
  'leader.preview': Eye,
  'leader.symbol-map': ListTree,
  'leader.call-hierarchy': Network,
  'leader.restart-language-server': RefreshCw,
  'leader.undo-files': Undo2,
  'leader.explain': MessageCircleQuestion,
  'leader.fix': Wrench,
  'leader.side-chats': MessagesSquare,
  'leader.close-tab': X,
  'leader.other-tab': ArrowRightLeft,
  'leader.close-other-tabs': ListX,
  'leader.close-left-tabs': MoveLeft,
  'leader.close-right-tabs': MoveRight,
  'leader.reopen-tab': RotateCcw,
  'leader.recent-files': History,
  'leader.new-file': FilePlus,
  'leader.references': ListTree,
  'leader.word-wrap': WrapText,
  'leader.relative-numbers': ListOrdered,
  'leader.indent-guides': ListIndentIncrease,
  'leader.blame': History,
  'leader.file-diff': FileDiff,
  'leader.show-change': Eye,
  'leader.revert-change': Undo2,
  'leader.accept-review': Check,
  'leader.reject-review': X,
  'leader.accept-all-review': CheckCheck,
  'leader.reject-all-review': Undo2,
};

export const leaderLook = (action: KeyAction): KeyLook | undefined => {
  const { chain, runs } = definition(action);
  const look = chainLook(chain) ?? (runs && SHORTCUTS[runs]) ?? LEADERS[action];
  const icon = CHAINED_ICONS[action];

  return look && icon ? { ...look, icon } : look;
};
