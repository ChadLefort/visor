import { useQuery } from '@tanstack/react-query';
import type { Project, RefusedProject } from '@visor/shared/projects/projects';
import { MAX_SETTING_TEXT, SettingPathSchema } from '@visor/shared/settings/settings';
import { call } from '@visor/ui/api';
import { Input } from '@visor/ui/controls/controls';
import { hc } from 'hono/client';
import { FolderGit2, FolderX, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { Button, FieldError, Label, Text, TextField } from 'react-aria-components';
import * as z from 'zod/mini';

import type { RepositoriesApp } from '~/server/repositories/route';
import { useEditProject } from '~/web/chats/hooks';
import { AddProject } from '~/web/chats/projects/AddProject';
import { RemoveProject } from '~/web/chats/projects/RemoveProject';
import { useDashboardPart } from '~/web/data/dashboard';
import { useRememberHeights } from '~/web/shared/remembered-heights';

import { optionalText } from './draft';
import type { SettingsGroupProps } from './draft';
import { ProjectRowBones, VisorInUseBones } from './ProjectSkeleton';
import { useRememberCounts } from './remembered-counts';
import { InlineBone } from './SettingsBones';
import { SettingsPanel } from './SettingsPanel';
import { VisorInUse } from './VisorInUse';
import './assets/settings.css';

type ProjectSettingsProps = SettingsGroupProps & {
  editable?: boolean;
};

const CloneDirectory: FC<SettingsGroupProps> = ({ value, onChange, disabled }) => (
  <TextField
    className="field field-mono"
    name="cloneFolder"
    data-setting-id="cloneFolder"
    value={value.cloneFolder ?? ''}
    onChange={(cloneDirectory) => onChange({ cloneFolder: optionalText(cloneDirectory) })}
    isDisabled={disabled}
    maxLength={MAX_SETTING_TEXT}
    validate={(directory) =>
      directory.trim()
        ? (z.safeParse(SettingPathSchema, directory).error?.issues[0]?.message ?? null)
        : null
    }
  >
    <Label>Clone directory</Label>
    <Input />
    <Text slot="description">
      When your other instances send work for a repository this one lacks, Visor clones it here and
      adds it as a project. Leave it empty to refuse.
    </Text>
    <FieldError />
  </TextField>
);

export const ProjectSettings: FC<ProjectSettingsProps> = ({ editable = true, ...settings }) => {
  const projects = useDashboardPart((dashboard) => dashboard.projects);
  const shown = projects.isPending ? undefined : (projects.data ?? []);

  return (
    <fieldset className="settings-section">
      <legend>Projects</legend>
      <p className="settings-section-description">
        The repositories chats, tickets and local tasks work in. Each project keeps its worktrees
        beside it unless it names a directory.
      </p>
      <ProjectList projects={shown} editable={editable} />
      {shown ? <VisorInUse /> : <VisorInUseBones />}
      <RefusedProjects />
      {editable && <CloneDirectory {...settings} />}
    </fieldset>
  );
};

const repositories = hc<RepositoriesApp>('/api');

const PROVIDER_CHARS = 8;

const ProviderBadge: FC<{ provider?: { id: string }; pending: boolean }> = ({
  provider,
  pending,
}) => {
  if (provider) {
    return (
      <span className="badge">
        <span className="provider-name" style={{ minWidth: `${PROVIDER_CHARS}ch` }}>
          {provider.id}
        </span>
      </span>
    );
  }

  return pending ? (
    <span className="badge" aria-hidden="true">
      <InlineBone chars={PROVIDER_CHARS} />
    </span>
  ) : null;
};

const repositoryProvidersKey = (paths: readonly string[]) =>
  ['repositories', 'providers', paths] as const;

const useProjectProviders = (projects: readonly Project[]) => {
  const providers = useQuery({
    queryKey: repositoryProvidersKey(projects.map(({ path }) => path)),
    queryFn: ({ signal }) =>
      call(repositories.repositories.providers.$get(undefined, { init: { signal } })),
    enabled: projects.length > 0,
    staleTime: 60_000,
  });

  return {
    of: new Map(providers.data?.map(({ path, provider }) => [path, provider])),
    pending: providers.isPending && projects.length > 0,
  };
};

const ProjectRow: FC<{
  project: Project;
  providers: ReturnType<typeof useProjectProviders>;
  editable: boolean;
}> = ({ project, providers, editable }) => {
  const edit = useEditProject();

  return (
    <li title={project.path}>
      <FolderGit2 size={16} aria-hidden="true" />
      <span className="repository-name">
        {project.name}
        <span className="repository-detail">
          {project.worktreeFolderRefused
            ? `Its own worktree directory isn't used: ${project.worktreeFolderRefused}`
            : project.worktreeFolder
              ? `Worktrees in ${project.worktreeFolder}`
              : project.path}
        </span>
      </span>
      <ProviderBadge provider={providers.of.get(project.path)} pending={providers.pending} />
      {editable && (
        <Button
          className="button button-quiet"
          aria-label={`Edit ${project.name}`}
          onPress={() => edit(project.path)}
        >
          <Pencil size={14} aria-hidden="true" />
        </Button>
      )}
    </li>
  );
};

const ProjectList: FC<{ projects?: Project[]; editable: boolean }> = ({ projects, editable }) => {
  const list = projects ?? [];
  const providers = useProjectProviders(list);

  const [rows, setRows] = useState<HTMLUListElement | null>(null);

  useRememberCounts(projects && { projects: projects.length });
  useRememberHeights('settings:projects', rows);

  return (
    <SettingsPanel
      title="Projects"
      toolbar={
        <>
          <span className="settings-panel-count">
            {projects ? list.length : <InlineBone chars={2} />}{' '}
            {list.length === 1 ? 'project' : 'projects'}
          </span>
          <span data-setting-id="projects.list">
            <AddProject projects={list} label="Add a project" className="button button-quiet" />
          </span>
        </>
      }
    >
      {!projects && <ProjectRowBones editable={editable} />}
      {projects && list.length > 0 && (
        <ul ref={setRows} className="repository-list">
          {list.map((project) => (
            <ProjectRow
              key={project.path}
              project={project}
              providers={providers}
              editable={editable}
            />
          ))}
        </ul>
      )}
      {projects?.length === 0 && (
        <p className="repository-list-empty">
          No projects yet. Add a repository, or every repository in a directory like ~/development.
        </p>
      )}
    </SettingsPanel>
  );
};

const RefusedRow: FC<{ project: RefusedProject; onRemove: () => void }> = ({
  project,
  onRemove,
}) => (
  <li title={project.path}>
    <FolderX size={16} aria-hidden="true" />
    <span className="repository-name">
      {project.name}
      <span className="repository-detail">{project.reason}</span>
    </span>
    <Button
      className="button button-quiet"
      aria-label={`Remove ${project.name}`}
      onPress={onRemove}
    >
      <Trash2 size={14} aria-hidden="true" />
    </Button>
  </li>
);

const RefusedProjects: FC = () => {
  const refused = useDashboardPart((dashboard) => dashboard.refusedProjects ?? []).data ?? [];
  const [removing, setRemoving] = useState<RefusedProject>();

  if (!refused.length) return null;

  return (
    <SettingsPanel
      title="Not used"
      toolbar={
        <span className="settings-panel-count">
          {refused.length} not used: Visor keeps tasks out of these directories
        </span>
      }
    >
      <ul className="repository-list">
        {refused.map((project) => (
          <RefusedRow key={project.path} project={project} onRemove={() => setRemoving(project)} />
        ))}
      </ul>
      <RemoveProject project={removing} onClose={() => setRemoving(undefined)} />
    </SettingsPanel>
  );
};
