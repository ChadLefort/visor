import type { GitAction } from '@visor/shared/git';

import { ownerPushPass } from '@/server/workspaces/push-hook';

import { tag } from '../reflog';
import {
  commitLines,
  count,
  localBranch,
  outcome,
  plan,
  type PlanContext,
  type Planner,
  plural,
  refusal,
} from './plan';

type Kind<K extends GitAction['kind']> = Extract<GitAction, { kind: K }>;

const FETCH_TIMEOUT_MS = 60_000;

const remoteOf = async (context: PlanContext, branch: string) =>
  (
    await context.git.run(['config', '--get', `branch.${branch}.remote`], { timeout: 15_000 })
  ).stdout.trim();

const fetchUpstream = async (context: PlanContext, remote: string) =>
  context.git.run(['fetch', '--quiet', '--end-of-options', remote], { timeout: FETCH_TIMEOUT_MS });

/** Brings the upstream's commits in, only when the branch can fast-forward to them. */
export const pull: Planner<Kind<'pull'>> = async (context) => {
  const { branch, upstream } = context.status;

  if (!branch || !upstream) return refusal('Pull', 'This branch has no upstream to pull from.');

  const summary = `Pull ${upstream.name} into ${branch}`;
  const fetched = await fetchUpstream(context, await remoteOf(context, branch));

  if (!fetched.ok) return refusal(summary, `Git couldn't fetch: ${fetched.stderr.trim()}`);

  const behind = await count(context.git, `HEAD..${upstream.name}`);
  const ahead = await count(context.git, `${upstream.name}..HEAD`);

  if (!behind) return refusal(summary, `${branch} already has everything on ${upstream.name}.`);

  if (ahead)
    return refusal(
      summary,
      `${branch} and ${upstream.name} have both moved on: ${plural(ahead, 'commit')} here and ${plural(behind, 'commit')} there.`,
      [
        { label: 'Rebase onto upstream', action: { kind: 'rebase', onto: upstream.name } },
        { label: 'Merge upstream', action: { kind: 'merge', branch: upstream.name, into: branch } },
      ],
    );

  return plan({
    summary: `Fast-forward ${branch} by ${plural(behind, 'commit')} from ${upstream.name}`,
    details: await commitLines(context.git, [`HEAD..${upstream.name}`]),
    undoable: true,
    run: async () => {
      const tagged = tag('pull', summary);

      await fetchUpstream(context, await remoteOf(context, branch));

      const merged = await context.git.run(['merge', '--ff-only', '@{upstream}'], {
        env: tagged.env,
      });

      return outcome(context, merged, `Pulled ${upstream.name}.`, tagged.id);
    },
  });
};

/**
 * Sends a branch to a remote. Force is --force-with-lease against the remote branch as Visor last
 * fetched it. The default branch goes up only as the owner's own push, with a one-use pass.
 */
export const push: Planner<Kind<'push'>> = async (context, { branch, remote, force }) => {
  const summary = `Push ${branch} to ${remote}${force ? ' with force' : ''}`;
  const local = localBranch(context.refs, branch);

  if (!local) return refusal(summary, `There's no branch called ${branch}.`);

  if (!context.status.remotes.includes(remote))
    return refusal(summary, `There's no remote called ${remote}.`);

  const remoteRef = `refs/remotes/${remote}/${branch}`;
  const there = context.refs.refs.find((ref) => ref.ref === remoteRef)?.target;

  const going = await commitLines(context.git, [
    local.ref,
    '--not',
    there ?? `--remotes=${remote}`,
  ]);

  const onlyThere = there ? await commitLines(context.git, [there, '--not', local.ref]) : [];

  if (onlyThere.length && !force)
    return refusal(
      summary,
      `${remote}/${branch} has ${plural(onlyThere.length, 'commit')} this branch doesn't. Pull first, or push with force.`,
      [{ label: 'Push with force', action: { kind: 'push', branch, remote, force: true } }],
    );

  if (!going.length && !onlyThere.length)
    return refusal(summary, `${remote} already has ${branch}.`);

  const isDefault = branch === context.status.defaultBranch;

  return plan({
    summary: `${summary}: ${plural(going.length, 'commit')} ${going.length === 1 ? 'goes' : 'go'} up${isDefault ? ', to the default branch' : ''}`,
    details: going,
    lost: onlyThere.map((line) => `${line}, only on ${remote}`),
    destructive: force || isDefault,
    state: `${local.target} ${there}`,
    run: async () => {
      const tracking = await remoteOf(context, branch);
      const pass = isDefault ? await ownerPushPass(context.passes) : undefined;

      try {
        const pushed = await context.git.run(
          [
            'push',
            ...(force ? [`--force-with-lease=${local.ref}:${there ?? ''}`] : []),
            ...(tracking ? [] : ['--set-upstream']),
            '--end-of-options',
            remote,
            `${local.ref}:${local.ref}`,
          ],
          { env: pass?.env, timeout: FETCH_TIMEOUT_MS },
        );

        return outcome(context, pushed, `Pushed ${branch} to ${remote}.`);
      } finally {
        await pass?.release();
      }
    },
  });
};
