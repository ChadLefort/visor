import {
  BellRing,
  Blocks,
  Brain,
  Bug,
  Camera,
  Clock,
  FileCode,
  GitBranch,
  GitPullRequest,
  Globe,
  Keyboard,
  MessageCircle,
  MessageSquareCode,
  Mic,
  MonitorSmartphone,
  MousePointerClick,
  Network,
  Palette,
  PanelLeft,
  PanelsTopLeft,
  Puzzle,
  Scale,
  Server,
  Smartphone,
  Sparkles,
  SquareKanban,
  SquareTerminal,
  Tablet,
} from 'lucide-react';

export const FEATURE_GROUPS = [
  {
    title: 'code',
    features: [
      {
        name: 'editor',
        line: 'For when you still want to look at the code. Language servers, rename, lint and tests.',
        Icon: FileCode,
      },
      {
        name: 'vim keys',
        line: 'In the editor, in the message box and between panes. You know who you are.',
        Icon: Keyboard,
      },
      {
        name: 'copilot',
        line: 'Suggestions as you type, with the account you already have.',
        Icon: Sparkles,
      },
      {
        name: 'git graph',
        line: 'Stage changes, read the history and move branches around.',
        Icon: GitBranch,
      },
      {
        name: 'sidebar',
        line: 'It changes with where you are. Projects in Work, files in Code, pull requests in GitHub.',
        Icon: PanelLeft,
      },
      {
        name: 'github',
        line: 'Review, fix checks and merge pull requests in the same window.',
        Icon: GitPullRequest,
      },
      {
        name: 'jira',
        line: 'Your boards, in the app. Move tickets, comment on them and start one.',
        Icon: SquareKanban,
      },
    ],
  },
  {
    title: 'agents',
    features: [
      {
        name: 'agent reviews',
        line: 'Comment on its changes mid-chat. It answers on the line, fixes it, or comments back.',
        Icon: MessageSquareCode,
      },
      {
        name: 'subagents',
        line: 'Smaller jobs go to helpers with their own context.',
        Icon: Network,
      },
      {
        name: 'councils',
        line: 'A few models take the same question, and reviewers weigh the answers.',
        Icon: Scale,
      },
      {
        name: 'memory',
        line: 'It keeps what matters about you and about each project.',
        Icon: Brain,
      },
      {
        name: 'crons',
        line: 'Work on a schedule. It runs while you sleep and reports back.',
        Icon: Clock,
      },
      {
        name: 'worktrees',
        line: "Give a task its own, and agents stay out of each other's way.",
        Icon: Blocks,
      },
      {
        name: 'other machines',
        line: 'Link your computers and hand work from one to the next.',
        Icon: Server,
      },
    ],
  },
  {
    title: 'browser',
    features: [
      {
        name: 'element picker',
        line: 'Click a part of your page and talk about exactly that.',
        Icon: MousePointerClick,
      },
      { name: 'dev tools', line: 'They open in a pane, in your theme.', Icon: Bug },
      {
        name: 'extensions',
        line: 'Add the ones you use in Chrome. uBlock Origin is already in.',
        Icon: Puzzle,
      },
      {
        name: 'emulators',
        line: 'An iPhone or an Android phone runs beside the chat.',
        Icon: Smartphone,
      },
      {
        name: 'artifacts',
        line: 'Ask for three versions of a page and pick one.',
        Icon: PanelsTopLeft,
      },
      {
        name: 'from chrome',
        line: 'Send a screenshot or an element from your own Chrome.',
        Icon: Camera,
      },
      {
        name: 'on your phone',
        line: 'Open what runs on your computer in the iPhone app.',
        Icon: MonitorSmartphone,
      },
    ],
  },
  {
    title: 'anywhere',
    features: [
      { name: 'web', line: 'The same chats in any browser on your network.', Icon: Globe },
      {
        name: 'terminal',
        line: 'visor chat has your chats, runs and councils.',
        Icon: SquareTerminal,
      },
      { name: 'voice', line: 'Dictate a message, or just talk with it.', Icon: Mic },
      {
        name: 'notifications',
        line: 'Your iPhone buzzes when an agent needs an answer.',
        Icon: BellRing,
      },
      {
        name: 'themes',
        line: 'Change one, and your Mac, iPhone and terminal follow. Try it at the top.',
        Icon: Palette,
      },
      { name: 'discord', line: 'Ask it something from your own server.', Icon: MessageCircle },
      {
        name: 'wall frame',
        line: 'An Android frame on the wall shows what is going on.',
        Icon: Tablet,
      },
    ],
  },
] as const;

export const FEATURES = FEATURE_GROUPS.flatMap((group) => [...group.features]);
