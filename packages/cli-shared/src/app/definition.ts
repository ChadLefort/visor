import type { JiraBoard, JiraIssue } from '@visor/shared/jira-panel';
import type { ReactNode } from 'react';

import type { ManagedProvider } from '../managed/provider';
import type { Paint } from '../theme/colors';
import type { NavigationRestore } from '../types/common';
import type { CliConfig } from '../types/config';
import type { Result } from '../types/result';
import type { View, ViewName, ViewOf, ViewParams } from '../types/view';

export type AppViewContext = {
  push: (view: View, restore?: NavigationRestore) => void;
  pop: () => void;
  restoredSelection?: NavigationRestore;
  exit: () => void;
  /** Back when there is somewhere to go back to, otherwise the rail, or out of a command's view. */
  back: () => void;
};

type Look = { label: string; icon: string; iconColor: Paint };

// Menus and leader keys open a view by its name, so they only offer views without required parameters.
type Offer<Name extends ViewName, Shape> = object extends ViewParams[Name] ? Shape : never;

/** One view: how it renders, the rail section it opens in, and where menus and leader keys offer it. */
export type ViewSpec<Name extends ViewName> = {
  render: (view: ViewOf<Name>, context: AppViewContext) => ReactNode;
  /** The id of the rail section it opens in; Home without one. */
  section?: string;
  /** Its entry in its section's menu, such as Worktrees' or Tools'. */
  entry?: Offer<Name, Look>;
  /** The keys after the leader that open it: a letter, or its group's letter and then its own. */
  leader?: Offer<Name, Look & { keys: readonly string[] }>;
};

/** A build's views. Section menus list their entries in this order. */
export type ViewTable = { [Name in ViewName]?: ViewSpec<Name> };

/** A rail section: the view the pane opens on, or without one, a menu of its views' entries. */
export type Section = {
  id: string;
  label: string;
  icon: string;
  iconColor: Paint;
  /** Opens the section from the rail or the compact menu. */
  key: string;
  /** What the section holds, beside it in the compact menu. */
  hint: string;
  view?: View;
};

export type AppDefinition = {
  /** What Status checks and Fresh or a new worktree rebuilds in a workspace. */
  maintenance?: (workspace: string) => Promise<ManagedProvider['maintenance']>;
  /** The rail's sections after Home. */
  sections: Section[];
  /** Every view this build has; a view it leaves out has no renderer, menu entry or leader keys. */
  views: ViewTable;
  /** A fixed repository skips the GitHub repository picker. */
  githubRepo?: string;
  /** The owner's Jira tickets for Home's Needs you, the view that opens one and their board. */
  jira?: {
    issues: () => Promise<Result<JiraIssue[]>>;
    view: (issueKey: string) => View;
    board: JiraBoard;
  };
  worktree: {
    /** What a worktree is called in titles, such as "Bookshop Worktree". */
    label: string;
    /** Profiles offered to start in the new worktree. */
    profiles?: (config: CliConfig) => Record<string, { description: string }>;
    /** The command that starts a profile in the new worktree's shell. */
    startCommand?: (profile: string) => string[];
    /** The profile `wt create --auto-start` starts. */
    autoStartProfile?: string;
  };
};
