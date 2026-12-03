import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import type { Worktree } from '@visor/cli-shared/features/worktrees/git';
import { useWorktreeRemoveController } from '@visor/cli-shared/views/worktrees/useWorktreeRemoveController';
import type { ReactNode } from 'react';

import {
  CheckChanges,
  WorktreeDeleteBranchConfirm,
  WorktreeForceRemoveConfirm,
  WorktreeListStep,
  WorktreeRemoveConfirm,
  WorktreeRemoveResult,
} from './WorktreeRemoveViews';

type WorktreeRemoveFlowProps = {
  repo: string;
  worktrees: Worktree[];
  worktreesRoot: string;
  refresh: () => void;
  onBack: () => void;
};

type WorktreeRemoveController = ReturnType<typeof useWorktreeRemoveController>;

type WorktreeRemoveStep = WorktreeRemoveController['step'];

type SelectedWorktree = NonNullable<WorktreeRemoveController['selected']>;

type WorktreeRemoveStepContext = WorktreeRemoveFlowProps & {
  controller: WorktreeRemoveController;
  selected: SelectedWorktree;
};

type WorktreeRemoveStepRenderer = (context: WorktreeRemoveStepContext) => ReactNode;

const noSelectedWorktree = () => <WorktreeRemoveResult error="No worktree selected" result={[]} />;

const selectWorktreeStep: WorktreeRemoveStepRenderer = ({
  worktrees,
  worktreesRoot,
  onBack,
  controller,
}) => (
  <WorktreeListStep
    worktrees={worktrees}
    worktreesRoot={worktreesRoot}
    onBack={onBack}
    onSelect={controller.selectWorktree}
  />
);

const checkChangesStep: WorktreeRemoveStepRenderer = ({ selected, controller }) => (
  <CheckChanges
    path={selected.path}
    onClean={controller.showCleanState}
    onDirty={controller.showDirtyState}
  />
);

const confirmForceStep: WorktreeRemoveStepRenderer = ({ onBack, controller }) => (
  <WorktreeForceRemoveConfirm onConfirm={controller.confirmForceRemove} onCancel={onBack} />
);

const confirmRemoveStep: WorktreeRemoveStepRenderer = ({ selected, onBack, controller }) => (
  <WorktreeRemoveConfirm
    name={selected.name}
    path={selected.path}
    onConfirm={() => void controller.confirmRemove()}
    onCancel={onBack}
  />
);

const removingStep: WorktreeRemoveStepRenderer = ({ selected }) => (
  <PaneLoader label={`Removing worktree '${selected.name}'...`} />
);

const confirmDeleteBranchStep: WorktreeRemoveStepRenderer = ({ selected, controller }) => (
  <WorktreeDeleteBranchConfirm
    result={controller.result[0]}
    branch={selected.branch}
    onConfirm={() => void controller.confirmDeleteBranch()}
    onCancel={controller.finishWithoutDeletingBranch}
  />
);

const resultStep: WorktreeRemoveStepRenderer = ({ controller }) => (
  <WorktreeRemoveResult error={controller.error} result={controller.result} />
);

const emptySelectedWorktree: SelectedWorktree = {
  name: '',
  path: '',
  branch: '',
};

const worktreeRemoveStepRenderers = {
  select: selectWorktreeStep,
  'check-changes': checkChangesStep,
  'confirm-force': confirmForceStep,
  'confirm-remove': confirmRemoveStep,
  removing: removingStep,
  'confirm-delete-branch': confirmDeleteBranchStep,
  result: resultStep,
} satisfies Record<WorktreeRemoveStep, WorktreeRemoveStepRenderer>;

const missingSelectedStepRenderers = {
  select: selectWorktreeStep,
  'check-changes': noSelectedWorktree,
  'confirm-force': noSelectedWorktree,
  'confirm-remove': noSelectedWorktree,
  removing: noSelectedWorktree,
  'confirm-delete-branch': noSelectedWorktree,
  result: resultStep,
} satisfies Record<WorktreeRemoveStep, WorktreeRemoveStepRenderer>;

export const WorktreeRemoveFlow = (props: WorktreeRemoveFlowProps) => {
  const controller = useWorktreeRemoveController(props);
  const selected = controller.selected ?? emptySelectedWorktree;

  const renderers = controller.selected
    ? worktreeRemoveStepRenderers
    : missingSelectedStepRenderers;

  const renderStep = renderers[controller.step];

  return renderStep({ ...props, controller, selected });
};
