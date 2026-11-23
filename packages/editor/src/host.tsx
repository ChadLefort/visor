import type { QueryClient } from '@tanstack/react-query';
import type { CodeChanges } from '@visor/shared/code/code';
import type { EditorSelection } from '@visor/shared/code/editor';
import type { AgentComment, ResolvedComment, Ticket } from '@visor/shared/types';
import { type ComponentType, createContext, type ReactNode, use } from 'react';

import type { SentComment } from './comments/snippets';
import type { EditorNavigation } from './file-editor/file-opener';
import type { CommentDraft, SessionAgent } from './file-editor/session';

type CommentEditorProps = {
  folder: string;
  label: string;
  initialText: string;
  onChange: (note: string) => void;
  onSave: (note: string) => void;
  /** Sends it now to the conversation with this key. */
  onSend: (note: string, key: string) => void;
  /** Starts a side chat with it instead, in this folder. */
  onStartChat: (note: string) => void;
  onCancel: () => void;
};

type CommentCardProps = {
  label: string;
  text: string;
  /** Beside the label, for a comment that's past being a draft. */
  status?: string;
  onEdit?: () => void;
  onDelete: () => void;
  deleteLabel?: string;
};

type DiffModalProps = {
  isOpen: boolean;
  ticketKey: string;
  file?: string;
  onOpenChange: (isOpen: boolean) => void;
};

/** One message under a comment, in the order they were said. */
export type ThreadReply = { id: string; by: 'agent' | 'owner'; text: string; at: string };

/** What's become of a comment since: whether it's been dealt with, and what's been said. */
export type CommentThread = { resolved?: ResolvedComment; replies: ThreadReply[] };

export type SentCard = { comment: SentComment; thread: CommentThread };

export type AgentCard = { comment: AgentComment; conversation: Ticket; thread: CommentThread };

/**
 * Comments the app the editor is hosted in draws and writes itself, like the iPhone app's sheets. The
 * editor then marks the lines threads are on, and hands writing and reading them to the app.
 */
export type NativeComments = {
  compose: (draft: CommentDraft) => void;
  /** A marker was tapped: the threads that start on its line. */
  open: (ids: readonly string[]) => void;
  /** The threads on this file, each time they change. */
  show: (folder: string, path: string, cards: { sent: SentCard[]; agent: AgentCard[] }) => void;
};

/** An open file, with its folder's name when another open file shares its own. */
export type NativeTab = { path: string; name: string; folder?: string | undefined };

/** What the app's list of open files does to them. */
export type TabActions = {
  open: (path: string) => void;
  /** Asks first about unsaved changes, as a tab's own close does. */
  close: (path: string) => void;
  /** Closes the saved ones; one with unsaved changes stays. */
  closeOthers: (path: string) => void;
};

/** The open files, for an app that lists them itself in place of the tab row. */
export type NativeTabs = {
  /** The folder's open files in order and the one showing, each time they change. */
  show: (folder: string, tabs: NativeTab[], active: string | undefined) => void;
  /** What the app's picks do while the tabs are up. What it returns lets go of them. */
  handle: (actions: TabActions) => () => void;
};

/** What a hosting app shows in place of the comment cards, the comment box and the tab row. */
export type EditorSurface = { comments: NativeComments; tabs: NativeTabs };

type GitPanelProps = {
  folder: string;
  tab: 'changes' | 'history';
  onTab: (tab: 'changes' | 'history') => void;
  /** Opens one of its views in a tab. */
  onOpen: (path: string) => void;
  /** The view showing, so the panel can mark it. */
  showing?: string;
};

type GitViewProps = { folder: string; path: string; onOpen: (path: string) => void };

type GitFilesProps = GitViewProps & {
  /** Shows the project's files again, while the view's tab stays open. */
  onBack: () => void;
};

/** Git beside the code: its panel, and the views its tabs show, by paths that start with a slash. */
export type EditorGit = {
  Panel: ComponentType<GitPanelProps>;
  View: ComponentType<GitViewProps>;
  /** A view's changed files, which Code's sidebar shows in place of the project's while it's open. */
  Files: ComponentType<GitFilesProps>;
  /** Whether a view lists files of its own, like a commit or a change, unlike the graph. */
  hasFiles: (path: string) => boolean;
  label: (path: string) => { name: string; title: string };
};

type TerminalPaneProps = {
  id: string;
  folder: string;
  takeFocus: boolean;
  onOpened: () => void;
  onClosed: () => void;
  onClose: () => void;
};

export type OpenInPiProps = EditorSelection & { compact?: boolean; isDisabled?: boolean };

/**
 * What the editor needs from whatever it's embedded in: conversations to ask, how a comment is
 * written, a diff, Markdown and a way to get to the Code view. `DiffModal` may be lazy.
 */
export type EditorHost = {
  navigation: EditorNavigation;
  agent: (client: QueryClient, folder: string) => SessionAgent;
  CommentEditor: ComponentType<CommentEditorProps>;
  CommentCard: ComponentType<CommentCardProps>;
  SentCommentCard: ComponentType<
    SentCard & { folder: string; onDismiss: () => void; onDone?: () => void }
  >;
  AgentCommentCard: ComponentType<AgentCard & { folder: string; onDone?: () => void }>;
  /** Hands down the comments in a folder that have gone to a conversation or come from one. */
  FolderComments: ComponentType<{
    folder: string;
    children: (comments: { sent: SentCard[]; agent: AgentCard[] }) => ReactNode;
  }>;
  /** Hears what changes on disk in a folder, until what it returns is called. */
  watchFolderChanges: (folder: string, listener: (changes: CodeChanges) => void) => () => void;
  /** A shell in the place of a second editor. May be lazy. */
  TerminalPane: ComponentType<TerminalPaneProps>;
  DiffModal: ComponentType<DiffModalProps>;
  MarkdownPreview: ComponentType<{ text: string }>;
  OpenInPi: ComponentType<OpenInPiProps>;
  /** Reopens the folder's side chats beside the code, and shows nothing while it has none. */
  SideChats: ComponentType<{ folder: string }>;
  git?: EditorGit;
  /** An app that shows comments and the open files itself, like the iPhone app's sheets and title menu. */
  surface?: EditorSurface;
};

export const EditorHostContext = createContext<EditorHost | undefined>(undefined);

export const useEditorHost = () => {
  const host = use(EditorHostContext);

  if (!host) throw new Error('The editor needs an EditorHostContext above it.');

  return host;
};
