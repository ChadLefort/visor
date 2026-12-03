import { createHash } from 'node:crypto';

import { entriesOf } from '@visor/shared/agents/memory';
import { defaultWorktreeDirectory } from '@visor/shared/projects/projects';
import type { Project } from '@visor/shared/types';

import { archiveWhenFinished } from '~/server/archive/archive';
import type { AutomaticRunGate } from '~/server/automation/gate';
import { worktreeDirectoryOf } from '~/server/chats/projects';
import { waitForIdleChat } from '~/server/chats/read-turn';
import type { ChatTurnReader } from '~/server/chats/read-turn';
import { MemoryDoc, memoryOn, verdictOf } from '~/server/memory/documents';
import type { MemoryStore } from '~/server/memory/files';
import { memoriesOf } from '~/server/memory/memories';
import type { UnattendedAgent } from '~/server/models/unattended-model';
import type { FeatureContext } from '~/server/runtime/feature-context';
import type { Engine } from '~/server/workflow/engine';

import { createMemoryReviewTask } from './task';
import type { ReviewMemory } from './task';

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
  projects: () => Promise<Pick<Project, 'path' | 'name'>[]>;
  agent: UnattendedAgent;
};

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
  const checkouts = async (project: string) => [
    ...new Set([
      project,
      defaultWorktreeDirectory(project),
      await worktreeDirectoryOf(late.harness(), late.root(), late.context, project),
    ]),
  ];

  return createMemoryReviewTask({
    memories: () => reviewMemories({ late, files, projects }),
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

      await archiveWhenFinished(late, chat);
    },
    readTurn,
    waitForIdle: (...wait) => waitForIdleChat(late.engine(), ...wait),
    gate,
  });
};
