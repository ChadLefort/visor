import type { JiraBoard, JiraIssue } from '@visor/shared/jira/jira-panel';
import type { ReactNode } from 'react';

import type { CliConfig } from '../cli/config';
import type { ManagedProvider } from '../managed/provider';
import type { NavigationRestore } from '../navigation/navigation-restore';
import type { Result } from '../result';
import type { Paint } from '../theme/colors';
import type { View, ViewName, ViewOf, ViewParams } from './view';

export type AppViewContext = {
  push: (view: View, restore?: NavigationRestore) => void;
  pop: () => void;
  restoredSelection?: NavigationRestore;
  exit: () => void;
  back: () => void;
};

type Look = { label: string; icon: string; iconColor: Paint };

// Menus and leader keys open a view by its name, so they only offer views without required parameters.
type Offer<Name extends ViewName, Shape> = object extends ViewParams[Name] ? Shape : never;

export type ViewSpec<Name extends ViewName> = {
  render: (view: ViewOf<Name>, context: AppViewContext) => ReactNode;
  section?: string;
  entry?: Offer<Name, Look>;
  leader?: Offer<Name, Look & { keys: readonly string[] }>;
  fullScreen?: true;
};

/** A build's views. Section menus list their entries in this order. */
export type ViewTable = { [Name in ViewName]?: ViewSpec<Name> };

export type Section = {
  id: string;
  label: string;
  icon: string;
  iconColor: Paint;
  key: string;
  hint: string;
  view?: View;
};

export type AppDefinition = {
  /** What Status checks and Fresh or a new worktree rebuilds in a workspace. */
  maintenance?: (workspace: string) => Promise<ManagedProvider['maintenance']>;
  sections: Section[][];
  views: ViewTable;
  /** A fixed repository skips the GitHub repository picker. */
  githubRepo?: string;
  jira?: {
    issues: () => Promise<Result<JiraIssue[]>>;
    view: (issueKey: string) => View;
    board: JiraBoard;
  };
  worktree: {
    label: string;
    profiles?: (config: CliConfig) => Record<string, { description: string }>;
    startCommand?: (profile: string) => string[];
    autoStartProfile?: string;
  };
};
