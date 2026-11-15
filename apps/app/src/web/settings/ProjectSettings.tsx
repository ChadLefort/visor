import { useQuery } from '@tanstack/react-query';
import type { Project, RefusedProject } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import { Button, Input } from '@visor/ui/controls';
import { Bone } from '@visor/ui/Skeleton';
import { hc } from 'hono/client';
import { ChevronDown, FolderGit2, FolderX, Pencil, Trash2 } from 'lucide-react';
import { type FC, useState } from 'react';
import {
  FieldError,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  Text,
  TextField,
} from 'react-aria-components';

import type { RepositoriesApp } from '@/server/repositories/route';
import { useEditProject } from '@/web/chats/hooks';
import { AddProject } from '@/web/chats/projects/AddProject';
import { RemoveProject } from '@/web/chats/projects/RemoveProject';
import { useDashboardPart } from '@/web/data/dashboard';
import { repositoryName } from '@/web/repositories/RepositoryPicker';
import { useRememberHeights } from '@/web/shared/remembered-heights';

import { optionalText, type SettingsGroupProps } from './draft';
import { useJiraSet } from './jira-set';
import { ProjectRowBones } from './ProjectSkeleton';
import { useRememberCounts } from './remembered-counts';
import { InlineBone } from './SettingsBones';
import { SettingsPanel } from './SettingsPanel';
import { VisorInUse } from './VisorInUse';
import './assets/settings.css';

type ProjectSettingsProps = SettingsGroupProps & {
  /** Setup has no page to edit a project on, so it leaves the edit action out. */
  editable?: boolean;
};

export const ProjectSettings: FC<ProjectSettingsProps> = ({
  value,
  onChange,
  disabled,
  editable = true,
}) => {
  const projects = useDashboardPart((dashboard) => dashboard.projects);
  // None while the dashboard loads, when the list and the pick are bones.
  const shown = projects.isPending ? undefined : (projects.data ?? []);
  // Like the Jira view, it only applies once a Jira token is set.
  const jira = useJiraSet();

  // Saving refuses it anyway; this says why on the field rather than only in the save bar.
  const worktreeError =
    value.worktreeRoot && !value.worktreeRoot.startsWith('/')
      ? 'Give the worktree folder as a full path.'
      : undefined;

  return (
    <fieldset className="settings-section">
      <legend>Projects</legend>
      <p className="settings-section-description">
        The repositories chats, tickets and Board tasks work in, wherever they are on this computer.
      </p>
      <ProjectList projects={shown} editable={editable} />
      <VisorInUse />
      <RefusedProjects />
      {jira && (
        <JiraProjectSelect value={value} onChange={onChange} disabled={disabled} projects={shown} />
      )}
      <TextField
        className="field field-mono"
        name="worktreeRoot"
        data-setting-id="worktreeRoot"
        value={value.worktreeRoot ?? ''}
        onChange={(path) => onChange({ worktreeRoot: optionalText(path) })}
        isDisabled={disabled}
        isInvalid={Boolean(worktreeError)}
        maxLength={4096}
        data-setting-field
      >
        <Label>Worktree folder</Label>
        <Input placeholder="/Users/you/worktrees" />
        <Text slot="description">
          Each coding task gets a worktree here, unless its project has a folder of its own.
        </Text>
        <FieldError>{worktreeError}</FieldError>
      </TextField>
    </fieldset>
  );
};

const repositories = hc<RepositoriesApp>('/api');

// While visor is asked, a bone holds the badge's room, so a row whose path wraps around it doesn't
// shrink and grow back as it lands.
const ProviderBadge: FC<{ provider?: { id: string }; pending: boolean }> = ({
  provider,
  pending,
}) => {
  if (provider) return <span className="badge">{provider.id}</span>;

  return pending ? (
    <span className="badge" aria-hidden="true">
      <InlineBone chars={8} />
    </span>
  ) : null;
};

/** The provider visor picks for each project; asking visor costs a run each, so only Settings does. */
const useProjectProviders = (projects: readonly Project[]) => {
  const providers = useQuery({
    queryKey: ['repositories', 'providers', projects.map(({ path }) => path)],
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

/** The projects, with where each one's worktrees go and a way to add more. */
const ProjectList: FC<{ projects?: Project[]; editable: boolean }> = ({ projects, editable }) => {
  const list = projects ?? [];
  const edit = useEditProject();
  const providerOf = useProjectProviders(list);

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
            <li key={project.path} title={project.path}>
              <FolderGit2 size={16} aria-hidden="true" />
              <span className="repository-name">
                {project.name}
                <span className="repository-detail">
                  {project.worktreeFolderRefused
                    ? `Its own worktree folder isn't used: ${project.worktreeFolderRefused}`
                    : project.worktreeFolder
                      ? `Worktrees in ${project.worktreeFolder}`
                      : project.path}
                </span>
              </span>
              <ProviderBadge
                provider={providerOf.of.get(project.path)}
                pending={providerOf.pending}
              />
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
          ))}
        </ul>
      )}
      {projects?.length === 0 && (
        <p className="repository-list-empty">
          No projects yet. Add a repository, or every repository in a folder like ~/development.
        </p>
      )}
    </SettingsPanel>
  );
};

type JiraProjectSelectProps = SettingsGroupProps & {
  /** None while the dashboard loads, when the pick and its hint are bones. */
  projects: Project[] | undefined;
};

// What to do next: add a project, pick one, or pick another once the chosen one is gone.
const jiraHint = (projects: Project[], chosen: string | undefined) => {
  if (chosen && !projects.some((project) => project.path === chosen))
    return {
      error: `${repositoryName(chosen)} isn't a project anymore, so Jira tickets can't start there. Choose another project.`,
    };

  if (!projects.length)
    return { hint: 'Add a project first. Jira tickets start only in a project.' };

  return chosen
    ? { hint: 'A ticket can change it until its worktree exists.' }
    : { hint: "Choose one. Jira tickets don't start until you do." };
};

const JiraProjectSelect: FC<JiraProjectSelectProps> = ({ value, onChange, disabled, projects }) => {
  const { hint, error } = projects ? jiraHint(projects, value.jiraWorkspace) : {};

  return (
    <Select
      className="field"
      name="jiraWorkspace"
      data-setting-id="jiraWorkspace"
      placeholder="Choose a project"
      value={value.jiraWorkspace ?? null}
      onChange={(key) => onChange({ jiraWorkspace: key === null ? undefined : String(key) })}
      isDisabled={disabled || !projects || (!projects.length && !value.jiraWorkspace)}
      isInvalid={Boolean(error)}
      data-setting-field
    >
      <Label>Jira tickets start in</Label>
      <Button className="select-trigger">
        {projects ? <SelectValue /> : <Bone width="40%" />}
        <ChevronDown size={16} aria-hidden="true" />
      </Button>
      {hint && <Text slot="description">{hint}</Text>}
      {!projects && (
        <Text slot="description">
          <Bone width="45%" />
        </Text>
      )}
      <FieldError>{error}</FieldError>
      <Popover className="popover">
        <ListBox>
          {(projects ?? []).map((project) => (
            <ListBoxItem key={project.path} id={project.path} textValue={project.name}>
              {project.name}
            </ListBoxItem>
          ))}
          {error && value.jiraWorkspace && (
            <ListBoxItem id={value.jiraWorkspace} textValue={value.jiraWorkspace} isDisabled>
              {repositoryName(value.jiraWorkspace)}
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
    </Select>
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

/**
 * Stored projects the folder rules refuse, as one added before them could be. Nothing works in
 * them; each says why, for the owner to remove it.
 */
const RefusedProjects: FC = () => {
  const refused = useDashboardPart((dashboard) => dashboard.refusedProjects ?? []).data ?? [];
  const chats = useDashboardPart((dashboard) => dashboard.chats ?? []).data ?? [];
  const [removing, setRemoving] = useState<RefusedProject>();

  if (!refused.length) return null;

  return (
    <SettingsPanel
      title="Not used"
      toolbar={
        <span className="settings-panel-count">
          {refused.length} not used: Visor keeps tasks out of these folders
        </span>
      }
    >
      <ul className="repository-list">
        {refused.map((project) => (
          <RefusedRow key={project.path} project={project} onRemove={() => setRemoving(project)} />
        ))}
      </ul>
      <RemoveProject project={removing} chats={chats} onClose={() => setRemoving(undefined)} />
    </SettingsPanel>
  );
};
