import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { ErrorMessage } from '@visor/cli-shared/components/ErrorMessage';
import { FuzzySelect } from '@visor/cli-shared/components/FuzzySelect';
import { Header } from '@visor/cli-shared/components/Header';
import { SelectMenu } from '@visor/cli-shared/components/SelectMenu';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

const WORKTREE_SCOPES = ['local', 'origin'] as const;

export type WorktreeScope = (typeof WORKTREE_SCOPES)[number];

const scopeOf = (value: string) => WORKTREE_SCOPES.find((scope) => scope === value);

const worktreeScopeItems = (hex: CliColors) => [
  { label: 'Local branches', value: 'local', icon: icons.worktree, iconColor: hex.purple },
  { label: 'Origin branches', value: 'origin', icon: icons.worktree, iconColor: hex.purple },
];

type WorktreeRefSelectProps = {
  title: string;
  refs: string[];
  scope: WorktreeScope;
  onBack: () => void;
  onSelect: (value: string) => void;
};

export const WorktreeRefSelect = ({
  title,
  refs,
  scope,
  onBack,
  onSelect,
}: WorktreeRefSelectProps) => {
  const hex = useHex();

  if (refs.length === 0) {
    return <ErrorMessage message={`No ${scope} branches available`} onBack={onBack} />;
  }

  const items = refs.map((ref) => ({
    label: ref,
    value: ref,
    icon: icons.worktree,
    iconColor: hex.purple,
  }));

  return (
    <box flexDirection="column" gap={1} flexGrow={1}>
      <Header icon={null} title={title} />
      <FuzzySelect onBack={onBack} items={items} onSelect={onSelect} />
    </box>
  );
};

type WorktreeSourceSelectProps = {
  title: string;
  repo: string;
  onBack: () => void;
  onCreateNewBranch: () => void;
  onSelectScope: (scope: WorktreeScope) => void;
};

export const WorktreeSourceSelect = ({
  title,
  repo,
  onBack,
  onCreateNewBranch,
  onSelectScope,
}: WorktreeSourceSelectProps) => {
  const hex = useHex();

  if (!existsSync(join(repo, '.git'))) {
    return <ErrorMessage message={`Source repo not found: ${repo}`} onBack={onBack} />;
  }

  const items = [
    { label: 'Create new branch', value: 'new', icon: icons.worktree, iconColor: hex.purple },
    ...worktreeScopeItems(hex),
  ];

  return (
    <box flexDirection="column" gap={1}>
      <Header icon={icons.worktree} title={title} />
      <Header icon={null} title="Choose branch source:" />
      <SelectMenu
        onBack={onBack}
        items={items}
        onSelect={(value) => {
          if (value === 'new') return onCreateNewBranch();

          const scope = scopeOf(value);

          if (scope) onSelectScope(scope);
        }}
      />
    </box>
  );
};

type WorktreeBaseSourceSelectProps = {
  onBack: () => void;
  onSelectScope: (scope: WorktreeScope) => void;
};

export const WorktreeBaseSourceSelect = ({
  onBack,
  onSelectScope,
}: WorktreeBaseSourceSelectProps) => {
  const hex = useHex();

  return (
    <box flexDirection="column" gap={1}>
      <Header icon={null} title="Select base branch source:" />
      <SelectMenu
        onBack={onBack}
        items={worktreeScopeItems(hex)}
        onSelect={(value) => {
          const scope = scopeOf(value);

          if (scope) onSelectScope(scope);
        }}
      />
    </box>
  );
};
