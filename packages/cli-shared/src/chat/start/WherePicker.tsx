import { relativeTime } from '@visor/cli-shared/features/github/relative-time';
import { Picker } from '@visor/cli-shared/popup/Picker';
import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { worktreePull } from '@visor/shared/chats/chat-place';
import type { Place } from '@visor/shared/chats/chat-place';
import type { GithubPull } from '@visor/shared/github/github';
import type { Project } from '@visor/shared/projects/projects';
import type { Worktree } from '@visor/shared/projects/repositories';
import { runsInLabel } from '@visor/shared/vms/runs-in';
import { useState } from 'react';

import { useProjects } from '../backend/live';
import type { Where } from '../drafts/setup';
import { useMyPulls } from '../link-picker/useLinkSearch';
import { useChat } from '../screen/store';
import type { ChatPlace } from '../sidebar/place';
import { DirectoryPicker } from './DirectoryPicker';
import type { NewChat } from './useNewChat';
import { useWorktrees } from './useWorktrees';
import { isHere, whereHere } from './where';

const worktreeDetail = (worktree: Worktree, pull?: GithubPull) =>
  [worktree.ticket, pull && `#${pull.number}`, worktree.usedAt && relativeTime(worktree.usedAt)]
    .filter(Boolean)
    .join('  ');

const useProjectPlaces = (project: Project | undefined, { where, goTo }: NewChat) => {
  const hex = useHex();

  const worktrees = useWorktrees(project?.path) ?? [];

  const pulls = useMyPulls(worktrees.length > 0);

  if (!project) return { fresh: [], existing: [] };

  const inProject = where.project?.path === project.path ? where.place : undefined;

  const place = (next: Place) => () => goTo({ project, place: next });

  const fresh: PickerItem[] = [
    {
      id: 'worktree',
      label: 'New worktree',
      detail: 'from main',
      mark: <span fg={hex.blue}>{icons.worktree}</span>,
      current: inProject?.kind === 'worktree',
      run: place({ kind: 'worktree' }),
    },
  ];

  const existing: PickerItem[] = worktrees.map((worktree) => ({
    id: worktree.path,
    label: worktree.branch,
    detail: worktreeDetail(worktree, worktreePull(pulls, project.path, worktree.branch)),
    group: 'Existing worktrees',
    mark: <span fg={hex.blue}>{icons.gitBranch}</span>,
    current: inProject?.kind === 'existing' && inProject.worktree.path === worktree.path,
    run: place({ kind: 'existing', worktree }),
  }));

  return { fresh, existing };
};

type ProjectPlacesProps = { project: Project; chat: NewChat; onLeave: () => void };

const ProjectPlaces = ({ project, chat, onLeave }: ProjectPlacesProps) => {
  const hex = useHex();
  const { where, goTo } = chat;
  const { fresh, existing } = useProjectPlaces(project, chat);

  return (
    <Picker
      title="Where Visor edits"
      about={project.name}
      wide
      empty=""
      onLeave={onLeave}
      items={[
        {
          id: 'folder',
          label: 'In the directory',
          detail: project.path,
          mark: <span fg={hex.blue}>{icons.folder}</span>,
          current: where.project?.path === project.path && where.place.kind === 'folder',
          run: () => goTo({ project, place: { kind: 'folder' } }),
        },
        ...fresh,
        ...existing,
      ]}
    />
  );
};

const useRunsInRows = ({ runsIn }: NewChat): PickerItem[] => {
  const hex = useHex();
  const { choices, vm: used, pick } = runsIn;

  if (!choices.length) return [];

  const row = (vm: string | null, detail?: string) => ({
    id: `runs-in ${vm ?? ''}`,
    label: runsInLabel(vm, choices),
    detail,
    group: 'Runs in',
    mark: <span fg={hex.muted}>{vm ? icons.terminal : icons.home}</span>,
    current: vm === used,
    run: () => pick(vm),
  });

  return [row(null), ...choices.map(({ folder, description }) => row(folder, description))];
};

type View = { kind: 'directory' } | { kind: 'project'; project: Project };

const NOWHERE: Where = { place: { kind: 'folder' } };

type PlacesProps = { launch: ChatPlace; chat: NewChat; onView: (view: View) => void };

const Places = ({ launch, chat, onView }: PlacesProps) => {
  const hex = useHex();
  const open = useChat((state) => state.open);
  const { home, where, goTo } = chat;
  const { fresh, existing } = useProjectPlaces(home, chat);
  const runsIn = useRunsInRows(chat);
  const others = useProjects().filter(({ path }) => path !== launch.repository);

  const chosen =
    where.place.kind === 'chosen' && !isHere(where, launch) ? where.place.label : undefined;

  return (
    <Picker
      title="Where Visor edits"
      about={launch.name}
      wide
      empty=""
      onLeave={() => open()}
      items={[
        {
          id: 'here',
          label: 'This folder',
          detail: launch.branch,
          mark: <span fg={hex.blue}>{icons.folder}</span>,
          current: isHere(where, launch),
          run: () => goTo(whereHere(launch)),
        },
        ...fresh,
        ...runsIn,
        ...existing.filter(({ id }) => id !== launch.folder),
        ...others.map((project) => ({
          id: project.path,
          label: project.name,
          detail: project.path,
          group: 'Other projects',
          mark: <span fg={hex.purple}>{icons.package}</span>,
          current: where.project?.path === project.path,
          run: () => onView({ kind: 'project', project }),
        })),
        {
          id: 'none',
          label: 'No directory',
          group: 'Elsewhere',
          mark: <span fg={hex.muted}>{icons.chat}</span>,
          current: !where.project && where.place.kind === 'folder',
          run: () => goTo(NOWHERE),
        },
        {
          id: 'choose',
          label: 'Choose a directory...',
          detail: chosen,
          group: 'Elsewhere',
          mark: <span fg={hex.muted}>{icons.search}</span>,
          current: chosen !== undefined,
          run: () => onView({ kind: 'directory' }),
        },
      ]}
    />
  );
};

type WherePickerProps = { launch: ChatPlace; chat: NewChat };

export const WherePicker = ({ launch, chat }: WherePickerProps) => {
  const open = useChat((state) => state.open);
  const [view, setView] = useState<View>();
  const back = () => setView(undefined);

  const picking = {
    ...chat,
    goTo: (where: Where) => {
      chat.goTo(where);
      open();
    },
    runsIn: {
      ...chat.runsIn,
      pick: (vm: string | null) => {
        chat.runsIn.pick(vm);
        open();
      },
    },
  };

  if (view?.kind === 'project') {
    return <ProjectPlaces project={view.project} chat={picking} onLeave={back} />;
  }

  if (view?.kind === 'directory') {
    return (
      <DirectoryPicker
        onPick={({ path, label }) => picking.goTo({ place: { kind: 'chosen', path, label } })}
        onLeave={back}
      />
    );
  }

  return <Places launch={launch} chat={picking} onView={setView} />;
};
