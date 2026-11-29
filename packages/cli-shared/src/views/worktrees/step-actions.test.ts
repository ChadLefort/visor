import { beforeEach, describe, expect, it, mock } from 'bun:test';
import type { Mock } from 'bun:test';

await mock.module('@visor/cli-shared/features/worktrees/git', () => ({
  validateWorktreeName: mock(),
  branchExists: mock(),
  createBranch: mock(),
}));

const { branchExists, createBranch, validateWorktreeName } =
  await import('@visor/cli-shared/features/worktrees/git');

const { runCreateBranchStep } = await import('@visor/cli-shared/views/worktrees/CreateBranchStep');

const runStep = () => {
  const onCreated = mock();
  const onError = mock();

  return {
    onCreated,
    onError,
    promise: runCreateBranchStep({
      repo: '/repo',
      branchName: 'branch',
      baseRef: 'main',
      onCreated,
      onError,
    }),
  };
};

describe('runCreateBranchStep', () => {
  beforeEach(() => {
    (validateWorktreeName as Mock<typeof validateWorktreeName>).mockResolvedValue('');
    (branchExists as Mock<typeof branchExists>).mockResolvedValue(false);
    (createBranch as Mock<typeof createBranch>).mockResolvedValue({ ok: true, data: undefined });
  });

  it('reports invalid names', async () => {
    (validateWorktreeName as Mock<typeof validateWorktreeName>).mockResolvedValue('Invalid name');

    const step = runStep();

    await step.promise;

    expect(step.onError).toHaveBeenCalledWith('Invalid name');
    expect(createBranch).not.toHaveBeenCalled();
  });

  it('continues when branch already exists', async () => {
    (branchExists as Mock<typeof branchExists>).mockResolvedValue(true);

    const step = runStep();

    await step.promise;

    expect(createBranch).not.toHaveBeenCalled();
    expect(step.onError).not.toHaveBeenCalled();
    expect(step.onCreated).toHaveBeenCalledTimes(1);
  });

  it('reports create failures', async () => {
    (createBranch as Mock<typeof createBranch>).mockResolvedValue({ ok: false, error: 'nope' });

    const step = runStep();

    await step.promise;

    expect(step.onError).toHaveBeenCalledWith('nope');
  });

  it('notifies when branch creation succeeds', async () => {
    const step = runStep();

    await step.promise;

    expect(createBranch).toHaveBeenCalledWith('/repo', 'branch', 'main');
    expect(step.onCreated).toHaveBeenCalledTimes(1);
  });
});
