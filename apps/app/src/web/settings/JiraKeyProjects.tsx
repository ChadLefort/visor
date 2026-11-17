import type { Project } from '@visor/shared/types';
import {
  DEFAULT_WORKFLOW_ID,
  type WorkflowChoice,
  workflowChoices,
} from '@visor/shared/workflow-config';
import { Button } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { ChevronDown, FolderGit2, Plus } from 'lucide-react';
import type { FC } from 'react';
import {
  ListBox,
  ListBoxItem,
  Menu,
  MenuItem,
  MenuTrigger,
  Popover,
  Select,
  SelectValue,
} from 'react-aria-components';

import { useDashboardPart } from '@/web/data/dashboard';
import { LinkChips } from '@/web/planning/LinkChips';
import { repositoryName } from '@/web/repositories/RepositoryPicker';
import '@/web/link-picker/assets/link-picker.css';

import type { SettingsGroupProps } from './draft';

type Links = NonNullable<SettingsGroupProps['value']['jiraProjects']>;

// A key left with no projects goes from the setting rather than staying as an empty list.
const relinked = (links: Links, key: string, paths: string[]): Links => {
  const { [key]: _replaced, ...rest } = links;

  return paths.length ? { ...rest, [key]: paths } : rest;
};

type Workflows = NonNullable<SettingsGroupProps['value']['jiraWorkflows']>;

// A key on the default goes from the setting rather than naming it.
const rekeyed = (workflows: Workflows, key: string, id: string): Workflows => {
  const { [key]: _replaced, ...rest } = workflows;

  return id === DEFAULT_WORKFLOW_ID ? rest : { ...rest, [key]: id };
};

type KeyWorkflowProps = {
  projectKey: string;
  choices: WorkflowChoice[];
  picked: string | undefined;
  disabled: boolean;
  onChange: (id: string) => void;
};

// The workflow a key's tickets follow. The Jira page's own Workflow card maps statuses, so the
// picker's name says it's this key's tickets'; a workflow since removed shows as the default, which
// its tickets follow.
const KeyWorkflow: FC<KeyWorkflowProps> = ({ projectKey, choices, picked, disabled, onChange }) => (
  <Select
    className="jira-key-workflow"
    aria-label={`Workflow for ${projectKey} tickets`}
    selectedKey={choices.some((choice) => choice.id === picked) ? picked : DEFAULT_WORKFLOW_ID}
    onSelectionChange={(key) => {
      if (key !== null) onChange(String(key));
    }}
    isDisabled={disabled}
    data-setting-id="jiraWorkflows"
    data-setting-field
  >
    <span className="jira-key-workflow-label" aria-hidden="true">
      Workflow
    </span>
    <Button className="select-trigger">
      <SelectValue />
      <ChevronDown size={16} aria-hidden="true" />
    </Button>
    <Popover className="popover">
      <ListBox items={choices}>
        {(choice) => (
          <ListBoxItem id={choice.id} textValue={choice.name}>
            {choice.name}
          </ListBoxItem>
        )}
      </ListBox>
    </Popover>
  </Select>
);

type KeyProjectsProps = {
  projectKey: string;
  linked: string[];
  projects: Project[];
  disabled: boolean;
  onChange: (paths: string[]) => void;
};

// A key's projects as chips, first one first, and a chip that links another of the owner's.
const KeyProjects: FC<KeyProjectsProps> = ({
  projectKey,
  linked,
  projects,
  disabled,
  onChange,
}) => {
  const available = projects.filter((project) => !linked.includes(project.path));

  const links = linked.map((path) => ({
    id: path,
    label: projects.find((project) => project.path === path)?.name ?? repositoryName(path),
    icon: <FolderGit2 size={15} aria-hidden="true" />,
  }));

  return (
    <LinkChips
      label={`${projectKey} projects`}
      links={links}
      disabled={disabled}
      onRemove={(path) => onChange(linked.filter((each) => each !== path))}
      picker={
        <MenuTrigger>
          <Button
            className="filter-chip link-picker-trigger"
            aria-label={`Link a project to ${projectKey}`}
            isDisabled={disabled || !available.length}
          >
            <Plus size={14} aria-hidden="true" />
            <span>Project</span>
          </Button>
          <ResponsivePopover title={`Link a project to ${projectKey}`} className="popover">
            <Menu
              aria-label={`Projects to link to ${projectKey}`}
              items={available}
              onAction={(path) => onChange([...linked, String(path)])}
            >
              {(project) => (
                <MenuItem id={project.path} textValue={project.name}>
                  {project.name}
                </MenuItem>
              )}
            </Menu>
          </ResponsivePopover>
        </MenuTrigger>
      }
    />
  );
};

// What a key's row says under its chips: nothing while its tickets can start in every project.
const keyNote = (linked: string[], projects: Project[] | undefined) => {
  if (!projects) return undefined;

  const gone = linked.filter((path) => !projects.some((project) => project.path === path));
  const kept = linked.length - gone.length;

  if (!linked.length)
    return projects.length
      ? "Its tickets don't start until you link a project."
      : 'Add a project first. Jira tickets start only in a project.';

  if (!gone.length) return undefined;

  const named = `${gone.map(repositoryName).join(', ')} ${gone.length === 1 ? "isn't a project" : "aren't projects"} anymore`;

  return kept
    ? `${named}, so tickets skip ${gone.length === 1 ? 'it' : 'them'}.`
    : `${named}, so its tickets don't start until you link another.`;
};

type JiraKeyProjectsProps = SettingsGroupProps & { keys: string[] };

/**
 * The project keys Visor links, each with the projects its tickets work in and the workflow they
 * follow. A ticket starts in its key's first project, and its agent moves it to another when the
 * work belongs there.
 */
export const JiraKeyProjects: FC<JiraKeyProjectsProps> = ({ keys, value, onChange, disabled }) => {
  // None while the dashboard loads, when no key says it's missing a project.
  const projects = useDashboardPart((dashboard) => dashboard.projects).data;
  const links = value.jiraProjects ?? {};
  const workflows = value.jiraWorkflows ?? {};
  const choices = workflowChoices(value);

  return (
    <div className="field" data-setting-id="jiraProjects">
      <span className="jira-settings-label" id="jira-project-keys">
        Project keys Visor links
      </span>
      <ul className="jira-key-projects" aria-labelledby="jira-project-keys">
        {keys.map((key) => {
          const linked = links[key] ?? [];
          const note = keyNote(linked, projects);

          return (
            <li key={key}>
              <span className="jira-key mono">{key}</span>
              <KeyProjects
                projectKey={key}
                linked={linked}
                projects={projects ?? []}
                disabled={disabled}
                onChange={(paths) => onChange({ jiraProjects: relinked(links, key, paths) })}
              />
              <KeyWorkflow
                projectKey={key}
                choices={choices}
                picked={workflows[key]}
                disabled={disabled}
                onChange={(id) => onChange({ jiraWorkflows: rekeyed(workflows, key, id) })}
              />
              {note && <span className="jira-settings-note jira-key-note">{note}</span>}
            </li>
          );
        })}
      </ul>
      <span className="jira-settings-note">
        From the default board and the boards you've opened. A key's tickets start in its first
        project, and with more than one, a ticket's agent moves it to the one the work belongs in.
        Branches and pull request titles with these keys link their tickets, once Jira says the
        issue exists.
      </span>
    </div>
  );
};
