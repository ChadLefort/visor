import { pullsCiState } from '@visor/shared/ci/checks';
import type { GithubCheckState, GithubPull } from '@visor/shared/github';

import { needsAttention } from './filters';

export type PullEntry =
  | { kind: 'pull'; pull: GithubPull }
  | {
      kind: 'stack';
      id: string;
      number: number;
      size: number;
      pulls: GithubPull[];
      checks: GithubCheckState;
      attention: boolean;
    };

const stackId = (pull: GithubPull) =>
  pull.stack ? `${pull.repository}#${pull.stack.number}` : undefined;

/** Gathers each stack where its most recent pull request would be, top first like GitHub; a stack with one part in view stays a plain row. */
export const stackEntries = (pulls: GithubPull[]): PullEntry[] => {
  const members = new Map<string, GithubPull[]>();

  for (const pull of pulls) {
    const id = stackId(pull);

    if (id) members.set(id, [...(members.get(id) ?? []), pull]);
  }

  const placed = new Set<string>();

  return pulls.flatMap((pull): PullEntry[] => {
    const id = stackId(pull);
    const stack = id ? members.get(id) : undefined;

    if (!id || !pull.stack || !stack || stack.length < 2) return [{ kind: 'pull', pull }];

    if (placed.has(id)) return [];

    placed.add(id);

    return [
      {
        kind: 'stack',
        id,
        number: pull.stack.number,
        size: pull.stack.size,
        pulls: stack.toSorted((a, b) => (b.stack?.position ?? 0) - (a.stack?.position ?? 0)),
        checks: pullsCiState(stack.map((part) => part.checks)),
        attention: stack.some(needsAttention),
      },
    ];
  });
};
