// What a council's member may touch, from its run's mode and its own role and worktree. The
// member's tools and instructions, the bash guard and the file environment all read it.
import type { Context } from '@earendil-works/chord/context';
import type { ConversationId, DocumentReader } from '@earendil-works/pi-durable';
import type { CouncilMode } from '@visor/shared/council';

import { AgentsDoc } from '@/server/workflow/subagents/documents';

import { CouncilDoc, type StoredMember } from './documents';

const REVIEW_ONLY =
  'You are a member of a review council, which only reads: run nothing that changes files or Git state, and put what should change in your answer.';

const REVIEWER =
  "You review a council's workers, which only reads: run nothing that changes files or Git state, and put what should change in your answer.";

/**
 * What a member may change: nothing, and why; its own worktree, for a worker of a council that
 * makes changes; or what any subagent may, for the Apply agent.
 */
export type MemberRule = { block: string } | { worktree: string } | undefined;

type Member = Pick<StoredMember, 'role' | 'worktree'> | undefined;

// What each kind of council lets its members change, by run mode.
const MEMBER_RULES: Record<CouncilMode, (member: Member) => MemberRule> = {
  review: () => ({ block: REVIEW_ONLY }),
  changes: (member) => {
    if (member?.role === 'apply') return undefined;

    return member?.role === 'worker' && member.worktree
      ? { worktree: member.worktree }
      : { block: REVIEWER };
  },
};

export const memberRule = (mode: CouncilMode, member: Member) => MEMBER_RULES[mode](member);

export const ownWorktree = (rule: MemberRule) =>
  rule && 'worktree' in rule ? rule.worktree : undefined;

const WRITING_TOOLS = ['edit', 'write'];

/**
 * No member starts agents or chats: one it started wouldn't be a member, so it would escape what
 * its council lets it change.
 */
const STARTING_TOOLS = ['delegate', 'start_chat', 'cron_save', 'cron_run'];

/** The tools a member starts without: a member that only reads has no file tools either. */
export const withheldTools = (rule: MemberRule) =>
  rule && 'block' in rule ? [...WRITING_TOOLS, ...STARTING_TOOLS] : STARTING_TOOLS;

/** What a council's member may change, or nothing for a conversation that isn't one. */
export const councilMemberRule = async (
  read: DocumentReader,
  owner: ConversationId,
  member: ConversationId,
  context: Context,
): Promise<MemberRule> => {
  const agents = (await read.snapshot(AgentsDoc, owner, context))?.agents ?? {};

  const [id, record] =
    Object.entries(agents).find(([, agent]) => agent.conversationId === member) ?? [];

  if (!record?.council) return undefined;

  const runs = (await read.snapshot(CouncilDoc, owner, context))?.runs ?? [];
  const run = runs.find((each) => each.id === record.council);

  // A run that's gone holds its members to reading.
  return memberRule(
    run?.mode ?? 'review',
    run?.members.find((each) => each.agent === id),
  );
};
