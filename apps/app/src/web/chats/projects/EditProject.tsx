import { useForm, useSelector } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { defaultWorktreeFolder, type EditProjectDto } from '@visor/shared/projects';
import type { Project } from '@visor/shared/types';
import {
  DEFAULT_WORKFLOW_ID,
  type WorkflowChoice,
  workflowChoices,
} from '@visor/shared/workflow-config';
import { call, errorText } from '@visor/ui/api';
import { Button, Input } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { onDraftSubmit } from '@visor/ui/form';
import { Bone } from '@visor/ui/Skeleton';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import {
  FieldError,
  Form,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  Text,
  TextField,
} from 'react-aria-components';

import { conversations } from '@/web/data/conversations';
import { refreshDashboard } from '@/web/data/update-dashboard';
import { useSettings } from '@/web/settings/useSettings';

import { ProjectAppearance } from './ProjectAppearance';
import '../assets/project.css';

const useSaveProject = (path: string) => {
  const client = useQueryClient();
  const navigate = useNavigate();

  const close = () => {
    void navigate({ to: '/projects', search: { project: path } });
  };

  const save = useMutation({
    retry: false,
    mutationFn: (input: EditProjectDto) => call(conversations.projects.edit.$post({ json: input })),
    onSuccess: async () => {
      await refreshDashboard(client);
      close();
    },
  });

  return { save, close };
};

type EditProjectProps = { project: Project };

// The workflow as the project saves it: none for the default, and none for one since removed,
// which its work follows the default for. Until the workflows are read, it keeps what it has.
const savedWorkflow = (id: string, choices: WorkflowChoice[] | undefined) => {
  if (id === DEFAULT_WORKFLOW_ID) return {};

  return !choices || choices.some((choice) => choice.id === id) ? { workflow: id } : {};
};

const useProjectForm = (project: Project) => {
  const { save, close } = useSaveProject(project.path);
  const settings = useSettings();
  const choices = settings.data && workflowChoices(settings.data.settings);

  // Untouched, the fields follow the saved project.
  const form = useForm({
    defaultValues: {
      name: project.name,
      color: project.color ?? 'default',
      icon: project.icon ?? 'auto',
      worktreeFolder: project.worktreeFolder ?? '',
      workflow: project.workflow ?? DEFAULT_WORKFLOW_ID,
    },
    onSubmit: ({ value: { worktreeFolder, workflow, ...value } }) =>
      save.mutateAsync({
        path: project.path,
        ...value,
        ...(worktreeFolder.trim() ? { worktreeFolder: worktreeFolder.trim() } : {}),
        ...savedWorkflow(workflow, choices),
      }),
  });

  const values = useSelector(form.store, (state) => state.values);
  const pending = useSelector(form.store, (state) => state.isSubmitting);

  return {
    form,
    preview: { ...project, ...values },
    workflows: { choices, error: settings.error },
    error: save.error,
    pending,
    close,
  };
};

type WorkflowFieldProps = {
  value: string;
  onChange: (id: string) => void;
  /** Every workflow, the default first, once the settings are read. */
  choices: WorkflowChoice[] | undefined;
  /** Why the workflows couldn't be read. */
  error: unknown;
  disabled: boolean;
};

// The workflow the project's own work follows. A workflow since removed shows as the default,
// which its work follows now.
const WorkflowField: FC<WorkflowFieldProps> = ({ value, onChange, choices, error, disabled }) => (
  <>
    <Select
      className="field"
      selectedKey={choices?.some((choice) => choice.id === value) ? value : DEFAULT_WORKFLOW_ID}
      onSelectionChange={(key) => {
        if (key !== null) onChange(String(key));
      }}
      isDisabled={disabled || !choices}
    >
      <Label>Workflow</Label>
      <Button className="select-trigger">
        {/* A read that failed says so below, and leaves no bone standing in for it. */}
        {choices ? <SelectValue /> : !error && <Bone width="40%" />}
        <ChevronDown size={16} aria-hidden="true" />
      </Button>
      <Popover className="popover">
        <ListBox items={choices ?? []}>
          {(choice) => (
            <ListBoxItem id={choice.id} textValue={choice.name}>
              {choice.name}
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
      <Text slot="description">
        For Board tasks and chats in this project. Jira tickets follow their key's workflow.
      </Text>
    </Select>
    {Boolean(error) && <ErrorNotice>{errorText(error)}</ErrorNotice>}
  </>
);

// The title, and the project's folder folded under it.
const EditProjectHeading: FC<EditProjectProps> = ({ project }) => (
  <header className="project-edit-heading">
    <h1 id="edit-project-title">Edit project</h1>
    <details className="project-edit-folder">
      <summary>
        Project folder
        <span className="mono" title={project.path}>
          {project.path.split('/').filter(Boolean).at(-1) ?? project.path}
        </span>
      </summary>
      <p className="project-edit-path mono">{project.path}</p>
    </details>
  </header>
);

// Its files have their own editor and their own Save, so they open there, outside this form.
const ProjectFiles: FC<{ path: string }> = ({ path }) => (
  <p className="project-edit-files">
    <Link to="/settings/$section" params={{ section: 'instructions' }} search={{ project: path }}>
      Instructions and subagents
    </Link>
    This project's AGENTS.md and its own subagents, in Settings.
  </p>
);

export const EditProject: FC<EditProjectProps> = ({ project }) => {
  const { form, preview, workflows, error, pending, close } = useProjectForm(project);

  return (
    <section className="project-edit" aria-labelledby="edit-project-title">
      <EditProjectHeading project={project} />
      <Form onSubmit={onDraftSubmit(form)}>
        <form.Field name="name">
          {(field) => (
            <TextField
              className="field"
              value={field.state.value}
              onChange={field.handleChange}
              isRequired
              maxLength={100}
              isDisabled={pending}
              validate={(value) => (value.trim() ? null : 'Enter a display name.')}
            >
              <Label>Display name</Label>
              <Input />
              <FieldError />
            </TextField>
          )}
        </form.Field>
        <form.Field name="worktreeFolder">
          {(field) => (
            <TextField
              className="field field-mono"
              value={field.state.value}
              onChange={field.handleChange}
              maxLength={4096}
              isDisabled={pending}
              validate={(value) =>
                !value.trim() || value.trim().startsWith('/')
                  ? null
                  : 'Give the worktree folder as a full path.'
              }
            >
              <Label>Worktree folder</Label>
              <Input placeholder={defaultWorktreeFolder(project.path)} />
              <Text slot="description">
                Where this project's worktrees go. Leave it empty to keep them beside the project.
              </Text>
              <FieldError />
            </TextField>
          )}
        </form.Field>
        <form.Field name="workflow">
          {(field) => (
            <WorkflowField
              value={field.state.value}
              onChange={field.handleChange}
              choices={workflows.choices}
              error={workflows.error}
              disabled={pending}
            />
          )}
        </form.Field>
        <ProjectAppearance
          project={preview}
          onColorChange={(next) => form.setFieldValue('color', next)}
          onIconChange={(next) => form.setFieldValue('icon', next)}
          isDisabled={pending}
        />
        {error && <ErrorNotice>{errorText(error)}</ErrorNotice>}
        <footer className="project-edit-actions">
          <Button className="button button-quiet" onPress={close} isDisabled={pending}>
            Cancel
          </Button>
          <Button type="submit" className="button button-primary" isDisabled={pending}>
            {pending ? 'Saving…' : 'Save'}
          </Button>
        </footer>
      </Form>
      <ProjectFiles path={project.path} />
    </section>
  );
};
