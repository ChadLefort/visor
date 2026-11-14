import { useApp } from '@visor/cli-shared/app/context';
import { queueWorkspace } from '@visor/cli-shared/cli/workspace';
import { ErrorMessage } from '@visor/cli-shared/components/ErrorMessage';
import { Header } from '@visor/cli-shared/components/Header';
import { KeyHint } from '@visor/cli-shared/components/KeyHint';
import { SelectMenu } from '@visor/cli-shared/components/SelectMenu';
import { rebuildAfterInstall } from '@visor/cli-shared/features/env-tools/fresh';
import { getWorktreePaths } from '@visor/cli-shared/features/worktrees/git';
import { useExit } from '@visor/cli-shared/hooks/useExit';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { CreateBranchStep } from '@visor/cli-shared/views/worktrees/CreateBranchStep';
import { CreateWorktreeStep } from '@visor/cli-shared/views/worktrees/CreateWorktreeStep';
import { LoadRefs } from '@visor/cli-shared/views/worktrees/LoadRefs';
import { NameInput } from '@visor/cli-shared/views/worktrees/NameInput';
import { useResultStepKeyboard } from '@visor/cli-shared/views/worktrees/useResultStepKeyboard';
import { useReducer } from 'react';

import {
  WorktreeBaseSourceSelect,
  WorktreeRefSelect,
  type WorktreeScope,
  WorktreeSourceSelect,
} from './source';

type Step =
  | 'source'
  | 'loading-refs'
  | 'pick-ref'
  | 'new-branch'
  | 'base-source'
  | 'loading-base-refs'
  | 'pick-base-ref'
  | 'creating-branch'
  | 'name'
  | 'profile'
  | 'creating'
  | 'result';

type State = {
  step: Step;
  scope: WorktreeScope;
  refs: string[];
  ref: string;
  name: string;
  /** Set when the worktree is for a branch created in this flow. */
  newBranch: string;
  profile: string;
  error: string;
};

const initialState: State = {
  step: 'source',
  scope: 'local',
  refs: [],
  ref: '',
  name: '',
  newBranch: '',
  profile: '',
  error: '',
};

const ProfileSelect = ({
  profiles,
  onBack,
  onSelect,
}: {
  profiles: Record<string, { description: string }>;
  onBack: () => void;
  onSelect: (profile: string) => void;
}) => {
  const hex = useHex();

  return (
    <box flexDirection="column" gap={1}>
      <Header icon={null} title="Start a profile after creating?" />
      <text fg={hex.muted}>The selected profile starts in the new worktree's shell</text>
      <SelectMenu
        onBack={onBack}
        items={[
          {
            label: 'none - create worktree only',
            value: '',
            icon: icons.terminal,
            iconColor: hex.success,
          },
          ...Object.entries(profiles).map(([key, profile]) => ({
            label: `${key} - ${profile.description}`,
            value: key,
            icon: icons.profile,
            iconColor: hex.primary,
          })),
        ]}
        onSelect={onSelect}
      />
    </box>
  );
};

type WorktreeCreateProps = {
  onBack: () => void;
  /** Skips the profile question and starts this one, as `wt create --auto-start` does. */
  autoStartProfile?: string;
  /**
   * Takes the name and base ref instead of creating the worktree here, for a dev container, which the
   * managed CLI sets up without the host install and checkout hooks this flow runs.
   */
  onChosen?: (choice: { name: string; baseRef: string }) => void;
};

const namedStep = (
  name: string,
  hasProfiles: boolean,
  autoStartProfile?: string,
): Partial<State> => {
  if (!hasProfiles) return { name, step: 'creating' };

  if (autoStartProfile) return { name, profile: autoStartProfile, step: 'creating' };

  return { name, step: 'profile' };
};

const useWorktreeCreate = ({ onBack, autoStartProfile, onChosen }: WorktreeCreateProps) => {
  const { definition, config } = useApp();
  const exit = useExit();
  const { repo, worktreesRoot } = getWorktreePaths(config);
  const profiles = definition.worktree.profiles?.(config);

  const [state, update] = useReducer(
    (current: State, patch: Partial<State>) => ({ ...current, ...patch }),
    initialState,
  );

  const fail = (error: string) => update({ error, step: 'result' });

  const named = (name: string) =>
    onChosen
      ? onChosen({ name, baseRef: state.scope === 'origin' ? `origin/${state.ref}` : state.ref })
      : update(namedStep(name, Boolean(profiles), autoStartProfile));

  const finish = (dir: string) => {
    queueWorkspace(
      dir,
      state.profile ? definition.worktree.startCommand?.(state.profile) : undefined,
    );
    void exit();
  };

  useResultStepKeyboard(state.step === 'result', onBack, () => update(initialState));

  return {
    state,
    update,
    fail,
    named,
    finish,
    worktree: definition.worktree,
    postInstall: rebuildAfterInstall(definition.maintenance),
    repo,
    worktreesRoot,
    profiles,
  };
};

// fallow-ignore-next-line complexity -- One case per wizard step reads better than splitting the steps apart.
export const WorktreeCreate = ({ onBack, autoStartProfile, onChosen }: WorktreeCreateProps) => {
  const {
    state,
    update,
    fail,
    named,
    finish,
    worktree,
    postInstall,
    repo,
    worktreesRoot,
    profiles,
  } = useWorktreeCreate({ onBack, autoStartProfile, onChosen });

  switch (state.step) {
    case 'source':
      return (
        <WorktreeSourceSelect
          title={`Create ${worktree.label}`}
          repo={repo}
          onBack={onBack}
          onCreateNewBranch={() => update({ step: 'new-branch' })}
          onSelectScope={(scope) => update({ scope, step: 'loading-refs' })}
        />
      );
    case 'loading-refs':
      return (
        <LoadRefs
          repo={repo}
          scope={state.scope}
          onLoaded={(refs) => update({ refs, step: 'pick-ref' })}
          onError={fail}
        />
      );
    case 'pick-ref':
      return (
        <WorktreeRefSelect
          title="Select base ref:"
          refs={state.refs}
          scope={state.scope}
          onBack={() => update({ step: 'source' })}
          onSelect={(ref) => update({ ref, name: ref, step: 'name' })}
        />
      );
    case 'new-branch':
    case 'base-source':
    case 'loading-base-refs':
    case 'pick-base-ref':
    case 'creating-branch':
      return <WorktreeBranchStep state={state} update={update} repo={repo} onError={fail} />;
    case 'name':
      return (
        <NameInput
          title={state.newBranch ? 'Enter worktree name:' : undefined}
          defaultName={state.ref}
          onBack={() => update(state.newBranch ? initialState : { step: 'pick-ref' })}
          onSubmit={(value) => named(value.trim() || state.ref)}
        />
      );
    case 'profile':
      return (
        <ProfileSelect
          profiles={profiles ?? {}}
          onBack={() => update({ step: 'name' })}
          onSelect={(profile) => update({ profile, step: 'creating' })}
        />
      );
    case 'creating':
      return (
        <CreateWorktreeStep
          repo={repo}
          worktreesRoot={worktreesRoot}
          name={state.name}
          selectedRef={state.ref}
          scope={state.scope}
          postInstall={postInstall}
          onDone={finish}
          onError={fail}
        />
      );
    case 'result':
      return (
        <box flexDirection="column" gap={1}>
          <ErrorMessage message={state.error} />
          <KeyHint
            hints={[
              { key: 'any key', label: 'Retry' },
              { key: 'q', label: 'Back' },
            ]}
          />
        </box>
      );
  }
};

type WorktreeBranchStepProps = {
  state: State;
  update: (patch: Partial<State>) => void;
  repo: string;
  onError: (error: string) => void;
};

const WorktreeBranchStep = ({ state, update, repo, onError }: WorktreeBranchStepProps) => {
  switch (state.step) {
    case 'new-branch':
      return (
        <NameInput
          title="Enter new branch name:"
          defaultName=""
          onBack={() => update({ step: 'source' })}
          onSubmit={(value) => {
            if (value.trim()) update({ newBranch: value.trim(), step: 'base-source' });
          }}
        />
      );
    case 'base-source':
      return (
        <WorktreeBaseSourceSelect
          onBack={() => update({ step: 'new-branch' })}
          onSelectScope={(scope) => update({ scope, step: 'loading-base-refs' })}
        />
      );
    case 'loading-base-refs':
      return (
        <LoadRefs
          repo={repo}
          scope={state.scope}
          onLoaded={(refs) => update({ refs, step: 'pick-base-ref' })}
          onError={onError}
        />
      );
    case 'pick-base-ref':
      return (
        <WorktreeRefSelect
          title={`Select base branch for "${state.newBranch}":`}
          refs={state.refs}
          scope={state.scope}
          onBack={() => update({ step: 'base-source' })}
          onSelect={(ref) => update({ ref, step: 'creating-branch' })}
        />
      );
    case 'creating-branch':
      return (
        <CreateBranchStep
          repo={repo}
          branchName={state.newBranch}
          baseRef={state.scope === 'origin' ? `origin/${state.ref}` : state.ref}
          onCreated={() =>
            update({ ref: state.newBranch, scope: 'local', name: state.newBranch, step: 'name' })
          }
          onError={onError}
        />
      );
    default:
      return null;
  }
};
