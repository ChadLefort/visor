import type { InstanceStart, SplitLine } from './orchestration';

export const INSTANCE_ANSWERS = { staleTime: 30_000, refetchInterval: 15_000 };

type Readiness = { state: InstanceStart['state'] | 'checking'; text: string };

type Held = { state: 'blocked' | 'checking'; text: string };

export const heldStart = (
  lines: readonly Pick<SplitLine, 'id' | 'title'>[],
  readiness: ReadonlyMap<string, Readiness | undefined>,
): Held | undefined => {
  const blocked = lines.find(({ id }) => readiness.get(id)?.state === 'blocked');
  const checking = lines.find(({ id }) => readiness.get(id)?.state === 'checking');

  if (blocked) {
    return {
      state: 'blocked',
      text: `"${blocked.title}" can't start yet. ${readiness.get(blocked.id)?.text}`,
    };
  }

  return checking && { state: 'checking', text: readiness.get(checking.id)?.text ?? '' };
};
