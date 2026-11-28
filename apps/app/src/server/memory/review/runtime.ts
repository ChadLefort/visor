import { createHash } from 'node:crypto';

import { entriesOf } from '@visor/shared/memory';
import { defaultWorktreeFolder } from '@visor/shared/projects';
import type { Project } from '@visor/shared/types';

import { archiveWhenFinished } from '~/server/archive/archive';
import type { AutomaticRunGate } from '~/server/automation/gate';
import { worktreeFolderOf } from '~/server/chats/projects';
import { type ChatTurnReader, waitForIdleChat } from '~/server/chats/read-turn';
import { MemoryDoc, memoryOn, verdictOf } from '~/server/memory/documents';
import type { MemoryStore } from '~/server/memory/files';
import { memoriesOf } from '~/server/memory/memories';
import { type UnattendedAgent } from '~/server/models/unattended-model';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { type Engine } from '~/server/workflow/engine';

import { createMemoryReviewTask, type ReviewMemory } from './task';

// The commit a project is on, so new code is a reason to check its entries again. A folder that
// isn't a repository has none.
const headOf = async (project: string) => {
  const git = Bun.spawn(['git', '-C', project, 'rev-parse', '--verify', 'HEAD^{commit}'], {
    stdout: 'pipe',
    stderr: 'ignore',
  });

  const head = await new Response(git.stdout).text();

  return (await git.exited) === 0 ? head.trim() : '';
};

const stampOf = (entries: readonly string[], head: string) =>
  createHash('sha256')
    .update(JSON.stringify([entries, head]))
    .digest('hex')
    .slice(0, 16);

type ReviewDependencies = {
  late: FeatureContext & { engine: () => Engine };
  files: MemoryStore;
  /** The owner's projects, each with a memory of its own. */
  projects: () => Promise<Pick<Project, 'path' | 'name'>[]>;
  agent: UnattendedAgent;
};

/** The review's task, from which memories it checks and how it starts the chat that checks one. */
// The memories that are on, each with the entries the owner hasn't already kept.
const reviewMemories = async ({
  late,
  files,
  projects,
}: Pick<ReviewDependencies, 'late' | 'files' | 'projects'>) => {
  const state = await late.harness().snapshot(MemoryDoc, late.root().id, late.context);

  const found = await Promise.all(
    memoriesOf(await projects())
      .filter(({ id }) => memoryOn(state, id))
      .map(async ({ id, kind, name }): Promise<ReviewMemory> => {
        const entries = entriesOf(await files.read(id)).filter(
          (text) => !verdictOf(state, id, text)?.kept,
        );

        const project = kind === 'project' ? id : undefined;

        return {
          id,
          name,
          ...(project ? { project } : {}),
          entries,
          stamp: stampOf(entries, project ? await headOf(project) : ''),
        };
      }),
  );

  return found.filter(({ entries }) => entries.length);
};

export const createMemoryReview = (
  { late, files, projects, agent }: ReviewDependencies,
  readTurn: ChatTurnReader,
  gate: AutomaticRunGate,
) => {
  // A project's folder and where its worktrees go, which a review reads and never changes.
  const checkouts = async (project: string) => [
    ...new Set([
      project,
      defaultWorktreeFolder(project),
      await worktreeFolderOf(late.harness(), late.root(), late.context, project),
    ]),
  ];

  return createMemoryReviewTask({
    memories: () => reviewMemories({ late, files, projects }),
    // A sandboxed chat that only reads: in the project for its own memory, outside every project
    // for the rest. A model it can no longer run falls back to the default, and the chat says so.
    startChat: async (chat, memory, prompt, settings, owner) => {
      const chosen = await agent(
        { source: 'memory', label: 'Memory review', view: 'memory' },
        settings.model,
        false,
      );

      await late.engine().admit(
        {
          key: chat,
          source: 'local',
          kind: 'chat',
          summary: `Memory review: ${memory.name}`,
          description: chosen.note ? `${chosen.note}\n\n${prompt}` : prompt,
          ...(memory.project ? { sourceRepo: memory.project } : {}),
          workspaceMode: 'folder',
          origin: 'memory',
          sandboxed: true,
          readOnly: memory.project ? await checkouts(memory.project) : [],
          agent: chosen.agent,
        },
        owner,
      );

      // It leaves the sidebar once it answers; Settings, Memory links to it.
      await archiveWhenFinished(late, chat);
    },
    readTurn,
    waitForIdle: (...wait) => waitForIdleChat(late.engine(), ...wait),
    gate,
  });
};
