import type { GitAction } from '@visor/shared/git';

import { tag } from '../reflog';
import { outcome, plan, type Planner, plural, refusal } from './plan';

type Kind<K extends GitAction['kind']> = Extract<GitAction, { kind: K }>;

export const continueOperation: Planner<Kind<'continue'>> = async (context) => {
  const { operation } = context.status;

  if (!operation) return refusal('Continue', 'Nothing is waiting to continue.');

  const summary = `Continue the ${operation.kind}${operation.onto ? ` of ${operation.onto}` : ''}`;

  if (operation.conflicts.length)
    return refusal(
      summary,
      `Resolve and stage ${plural(operation.conflicts.length, 'conflicting file')} first: ${operation.conflicts.join(', ')}.`,
    );

  return plan({
    summary,
    undoable: true,
    run: async () => {
      const tagged = tag('continue', summary);

      const result = await context.git.run([operation.kind, '--continue'], {
        env: { ...tagged.env, GIT_EDITOR: 'true' },
      });

      return outcome(context, result, `Continued the ${operation.kind}.`, tagged.id);
    },
  });
};

export const abortOperation: Planner<Kind<'abort'>> = async (context) => {
  const { operation } = context.status;

  if (!operation) return refusal('Abort', 'Nothing is waiting to abort.');

  const summary = `Abort the ${operation.kind}`;

  return plan({
    summary,
    destructive: true,
    lost: ['Any conflicts resolved so far'],
    state: operation.kind,
    run: async () =>
      outcome(
        context,
        await context.git.run([operation.kind, '--abort']),
        `Aborted the ${operation.kind}.`,
      ),
  });
};
