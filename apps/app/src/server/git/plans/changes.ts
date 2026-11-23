import { join } from 'node:path';

import type { GitAction, GitSelection } from '@visor/shared/git';

import { refuseIgnored } from '@/server/code/files/code-access';

import { hunkPatch } from '../diffs';
import { tag } from '../reflog';
import { outcome, plan, type PlanContext, type Planner, plural, refusal } from './plan';

type Kind<K extends GitAction['kind']> = Extract<GitAction, { kind: K }>;

const MOVED = 'That change is no longer there. Refresh and try again.';

const under = (path: string, selected: readonly string[]) =>
  selected.some((each) => {
    const folder = each.replace(/\/+$/, '');

    return path === folder || path.startsWith(`${folder}/`);
  });

const named = (selection: GitSelection) =>
  'paths' in selection ? selection.paths : [selection.path];

const describe = (verb: string, selection: GitSelection) =>
  'paths' in selection
    ? `${verb} ${selection.paths.length === 1 ? selection.paths[0] : plural(selection.paths.length, 'path')}`
    : `${verb} a change in ${selection.path}`;

// Paths Git ignores stay out of the panel's reach, as they do out of Code's.
const ignored = async (checkout: string, selection: GitSelection) => {
  const found = await refuseIgnored(checkout, named(selection));

  return found.length ? `Git ignores ${found.join(', ')}, so Visor leaves it alone.` : undefined;
};

type Hunk = { path: string; hunk: string };

// Staging and discarding take a hunk of the unstaged diff, unstaging one of the staged diff.
const applyHunk = async (
  context: PlanContext,
  kind: 'stage' | 'unstage' | 'discard',
  selection: Hunk,
) => {
  const args = { stage: ['--cached'], unstage: ['--cached', '--reverse'], discard: ['--reverse'] }[
    kind
  ];

  const side = kind === 'unstage' ? 'staged' : 'unstaged';
  const patch = await hunkPatch(context.git, selection.path, side, selection.hunk);
  const summary = describe(kind[0].toUpperCase() + kind.slice(1), selection);

  if (!patch) return refusal(summary, MOVED);

  return plan({
    summary,
    ...(kind === 'discard'
      ? { destructive: true, lost: [`A change in ${selection.path}`], state: patch }
      : {}),
    run: async () =>
      outcome(
        context,
        await context.git.run(['apply', ...args, '--whitespace=nowarn', '-'], { input: patch }),
        `${summary}.`,
      ),
  });
};

export const stage: Planner<Kind<'stage'>> = async (context, action) => {
  const refused = await ignored(context.git.checkout, action.selection);
  const summary = describe('Stage', action.selection);

  if (refused) return refusal(summary, refused);

  if ('hunk' in action.selection) return applyHunk(context, 'stage', action.selection);

  const { paths } = action.selection;

  return plan({
    summary,
    run: async () =>
      outcome(context, await context.git.run(['add', '-A', '--', ...paths]), `${summary}.`),
  });
};

export const unstage: Planner<Kind<'unstage'>> = async (context, action) => {
  const summary = describe('Unstage', action.selection);

  if ('hunk' in action.selection) return applyHunk(context, 'unstage', action.selection);

  const { paths } = action.selection;

  // Before the first commit there's nothing to restore from, so the paths leave the index instead.
  const args = context.status.head
    ? ['restore', '--staged', '--', ...paths]
    : ['rm', '--cached', '-r', '-q', '--', ...paths];

  return plan({
    summary,
    run: async () => outcome(context, await context.git.run(args), `${summary}.`),
  });
};

export const discard: Planner<Kind<'discard'>> = async (context, action) => {
  const summary = describe('Discard', action.selection);
  const refused = await ignored(context.git.checkout, action.selection);

  if (refused) return refusal(summary, refused);

  const { selection } = action;

  if ('hunk' in selection) {
    if (
      context.status.unstaged.some(
        (file) => file.path === selection.path && file.change === 'untracked',
      )
    )
      return refusal(summary, 'Discard a file Git has never seen as a whole.');

    return applyHunk(context, 'discard', selection);
  }

  const { paths } = selection;

  const files = context.status.unstaged.filter(
    (file) => file.change !== 'conflicted' && under(file.path, paths),
  );

  if (!files.length) return refusal(summary, 'There are no unstaged changes there to discard.');

  const tracked = files.filter((file) => file.change !== 'untracked').map((file) => file.path);
  const untracked = files.filter((file) => file.change === 'untracked').map((file) => file.path);

  const patch = tracked.length
    ? await context.git.read(['diff', '--no-ext-diff', '--', ...tracked])
    : '';

  // A file Git never saw goes to the Trash, so it can be put back from there.
  return plan({
    summary,
    destructive: tracked.length > 0,
    lost: tracked.map((path) => `Unstaged changes to ${path}`),
    details: untracked.map((path) => `${path} is moved to the Trash`),
    state: `${patch}\0${untracked.join('\0')}`,
    run: async () => {
      if (tracked.length) {
        const restored = await context.git.run(['restore', '--worktree', '--', ...tracked]);

        if (!restored.ok) return outcome(context, restored, `${summary}.`);
      }

      // Only what Git lists as untracked, which never includes an ignored file.
      try {
        if (untracked.length)
          await context.trash(untracked.map((path) => join(context.git.checkout, path)));
      } catch (error) {
        const output = error instanceof Error ? error.message : String(error);

        return { outcome: 'failed', message: output, output };
      }

      return { outcome: 'done', message: `${summary}.` };
    },
  });
};

export const commit: Planner<Kind<'commit'>> = async (context, { message }) => {
  const { staged, operation } = context.status;
  const subject = message.split('\n')[0];
  const summary = `Commit ${plural(staged.length, 'file')}: ${subject}`;

  if (operation?.conflicts.length) return refusal(summary, 'Resolve the conflicts first.');

  if (!staged.length && operation?.kind !== 'merge') return refusal(summary, 'Nothing is staged.');

  return plan({
    summary,
    undoable: true,
    run: async () => {
      const tagged = tag('commit', summary);

      const result = await context.git.run(['commit', '--file=-'], {
        input: message,
        env: tagged.env,
      });

      return outcome(context, result, `Committed ${subject}.`, tagged.id);
    },
  });
};
