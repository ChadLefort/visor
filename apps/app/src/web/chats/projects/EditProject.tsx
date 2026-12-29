import { useForm, useSelector } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { MEMORY_BUDGET_RANGE, MEMORY_WORDS, memoryLimits } from '@visor/shared/agents/memory';
import {
  defaultWorktreeDirectory,
  MAX_DIRECTORY,
  MAX_PROJECT_NAME,
  ProjectNameSchema,
  WorktreeDirectorySchema,
} from '@visor/shared/projects/projects';
import type { EditProjectDto, Project } from '@visor/shared/projects/projects';
import { DEFAULT_WORKFLOW_ID, workflowChoices } from '@visor/shared/workflow/workflow-config';
import type { WorkflowChoice } from '@visor/shared/workflow/workflow-config';
import { call, errorText } from '@visor/ui/api';
import { Input } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Bone } from '@visor/ui/feedback/Skeleton';
import { onDraftSubmit } from '@visor/ui/forms/form';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import {
  Button,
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

import { conversations } from '~/web/data/conversations';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { BudgetSlider } from '~/web/settings/BudgetSlider';
import { useSettings } from '~/web/settings/useSettings';
import { VMS_KEY } from '~/web/vms/hooks';
import { projectFilesOptions } from '~/web/vms/project-files';
import { ProjectFilesField } from '~/web/vms/ProjectFilesField';
import { ProjectVm } from '~/web/vms/ProjectVm';

import { ProjectAppearance } from './ProjectAppearance';
import '../assets/project.css';

const useSaveProject = (path: string) => {
  const client = useQueryClient();
  const navigate = useNavigate();

  const close = () => {
    void navigate({ to: '/work', search: { project: path } });
  };

  const save = useMutation({
    retry: false,
    mutationFn: async ({ files, ...input }: EditProjectDto & { files?: string[] }) => {
      if (files) await call(conversations.projects.setup.$post({ json: { path, files } }));

      return call(conversations.projects.edit.$post({ json: input }));
    },
    onSuccess: async () => {
      void client.invalidateQueries({ queryKey: projectFilesOptions(path).queryKey });
      void client.invalidateQueries({ queryKey: VMS_KEY });
      await refreshDashboard(client);
      close();
    },
  });

  return { save, close };
};

type EditProjectProps = { project: Project };

const problem = ({ error }: { error?: { issues: { message: string }[] } }) =>
  error?.issues[0]?.message ?? null;

const savedWorkflow = (id: string, choices: WorkflowChoice[] | undefined) => {
  if (id === DEFAULT_WORKFLOW_ID) return {};

  return !choices || choices.some((choice) => choice.id === id) ? { workflow: id } : {};
};

const useProjectForm = (project: Project) => {
  const { save, close } = useSaveProject(project.path);
  const settings = useSettings();
  const choices = settings.data && workflowChoices(settings.data.settings);

  const form = useForm({
    defaultValues: {
      name: project.name,
      color: project.color ?? 'default',
      icon: project.icon ?? 'auto',
      worktreeFolder: project.worktreeFolder ?? '',
      workflow: project.workflow ?? DEFAULT_WORKFLOW_ID,
      memoryBudget: project.memoryBudget,
      vm: project.vm,
      files: undefined as string[] | undefined,
    },
    onSubmit: ({ value: { worktreeFolder: worktreeDirectory, workflow, ...value } }) =>
      save.mutateAsync({
        path: project.path,
        ...value,
        ...(worktreeDirectory.trim() ? { worktreeFolder: worktreeDirectory.trim() } : {}),
        ...savedWorkflow(workflow, choices),
      }),
  });

  const values = useSelector(form.store, (state) => state.values);
  const pending = useSelector(form.store, (state) => state.isSubmitting);

  return {
    form,
    preview: { ...project, ...values },
    vm: values.vm ?? null,
    workflows: { choices, error: settings.error },
    globalBudget: memoryLimits(settings.data?.settings ?? {}).project,
    error: save.error,
    pending,
    close,
  };
};

type WorkflowFieldProps = {
  value: string;
  onChange: (id: string) => void;
  choices: WorkflowChoice[] | undefined;
  error: unknown;
  disabled: boolean;
};

const WorkflowField: FC<WorkflowFieldProps> = ({ value, onChange, choices, error, disabled }) => (
  <>
    <Select
      className="field"
      value={choices?.some((choice) => choice.id === value) ? value : DEFAULT_WORKFLOW_ID}
      onChange={(key) => {
        if (key !== null) onChange(String(key));
      }}
      isDisabled={disabled || !choices}
    >
      <Label>Workflow</Label>
      <Button className="select-trigger">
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
        For local tasks and chats in this project. Jira tickets follow their key's workflow.
      </Text>
    </Select>
    {Boolean(error) && <ErrorNotice>{errorText(error)}</ErrorNotice>}
  </>
);

type NameFieldProps = { value: string; onChange: (value: string) => void; disabled: boolean };

const NameField: FC<NameFieldProps> = ({ value, onChange, disabled }) => (
  <TextField
    className="field"
    value={value}
    onChange={onChange}
    isRequired
    maxLength={MAX_PROJECT_NAME}
    isDisabled={disabled}
    validate={(next) => problem(ProjectNameSchema.safeParse(next))}
  >
    <Label>Display name</Label>
    <Input />
    <FieldError />
  </TextField>
);

type WorktreeFieldProps = {
  value: string;
  onChange: (value: string) => void;
  path: string;
  disabled: boolean;
};

const WorktreeField: FC<WorktreeFieldProps> = ({ value, onChange, path, disabled }) => (
  <TextField
    className="field field-mono"
    value={value}
    onChange={onChange}
    maxLength={MAX_DIRECTORY}
    isDisabled={disabled}
    validate={(next) =>
      next.trim() ? problem(WorktreeDirectorySchema.safeParse(next.trim())) : null
    }
  >
    <Label>Worktree directory</Label>
    <Input placeholder={defaultWorktreeDirectory(path)} />
    <Text slot="description">
      Where this project's worktrees go. Leave it empty to keep them beside the project.
    </Text>
    <FieldError />
  </TextField>
);

type ProjectBudgetProps = {
  value: number | undefined;
  global: number;
  disabled: boolean;
  onChange: (value: number | undefined) => void;
};

const ProjectBudget: FC<ProjectBudgetProps> = ({ value, global, disabled, onChange }) => (
  <BudgetSlider
    id="project.memoryBudget"
    label={MEMORY_WORDS.projectBudget}
    saved={value}
    fallback={global}
    fallbackName="Global budget"
    reset="Use the global budget"
    range={MEMORY_BUDGET_RANGE}
    disabled={disabled}
    onChange={onChange}
  />
);

const EditProjectHeading: FC<EditProjectProps> = ({ project }) => (
  <header className="project-edit-heading">
    <h1 id="edit-project-title">Edit project</h1>
    <details className="project-edit-folder">
      <summary>
        Project directory
        <span className="mono" title={project.path}>
          {project.path.split('/').filter(Boolean).at(-1) ?? project.path}
        </span>
      </summary>
      <p className="project-edit-path mono">{project.path}</p>
    </details>
  </header>
);

const ProjectFiles: FC<{ path: string }> = ({ path }) => (
  <p className="project-edit-files">
    <Link to="/settings/$section" params={{ section: 'instructions' }} search={{ project: path }}>
      Instructions and subagents
    </Link>
    This project's AGENTS.md and its own subagents, in Settings.
  </p>
);

const EditActions: FC<{ pending: boolean; onCancel: () => void }> = ({ pending, onCancel }) => (
  <footer className="project-edit-actions">
    <Button className="button button-quiet" onPress={onCancel} isDisabled={pending}>
      Cancel
    </Button>
    <Button type="submit" className="button button-primary" isDisabled={pending}>
      {pending ? 'Saving…' : 'Save'}
    </Button>
  </footer>
);

export const EditProject: FC<EditProjectProps> = ({ project }) => {
  const { form, preview, vm, workflows, globalBudget, error, pending, close } =
    useProjectForm(project);

  return (
    <section className="project-edit" aria-labelledby="edit-project-title">
      <EditProjectHeading project={project} />
      <Form onSubmit={onDraftSubmit(form)}>
        <form.Field name="name">
          {(field) => (
            <NameField value={field.state.value} onChange={field.handleChange} disabled={pending} />
          )}
        </form.Field>
        <form.Field name="worktreeFolder">
          {(field) => (
            <WorktreeField
              value={field.state.value}
              onChange={field.handleChange}
              path={project.path}
              disabled={pending}
            />
          )}
        </form.Field>
        <form.Field name="vm">
          {(field) => (
            <ProjectVm
              project={project}
              value={field.state.value ?? null}
              onChange={field.handleChange}
              disabled={pending}
            />
          )}
        </form.Field>
        {vm && (
          <form.Field name="files">
            {(field) => (
              <ProjectFilesField
                path={project.path}
                vm={vm}
                value={field.state.value}
                onChange={field.handleChange}
                disabled={pending}
              />
            )}
          </form.Field>
        )}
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
        <form.Field name="memoryBudget">
          {(field) => (
            <ProjectBudget
              value={field.state.value}
              global={globalBudget}
              disabled={pending}
              onChange={field.handleChange}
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
        <EditActions pending={pending} onCancel={close} />
      </Form>
      <ProjectFiles path={project.path} />
    </section>
  );
};
