import { useForm, useSelector } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { defaultWorktreeFolder, type EditProjectDto } from '@visor/shared/projects';
import type { Project } from '@visor/shared/types';
import { call, errorText } from '@visor/ui/api';
import { Button, Input } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { onDraftSubmit } from '@visor/ui/form';
import type { FC } from 'react';
import { FieldError, Form, Label, Text, TextField } from 'react-aria-components';

import { conversations } from '@/web/data/conversations';
import { refreshDashboard } from '@/web/data/update-dashboard';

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

const useProjectForm = (project: Project) => {
  const { save, close } = useSaveProject(project.path);

  // Untouched, the fields follow the saved project.
  const form = useForm({
    defaultValues: {
      name: project.name,
      color: project.color ?? 'default',
      icon: project.icon ?? 'auto',
      worktreeFolder: project.worktreeFolder ?? '',
    },
    onSubmit: ({ value: { worktreeFolder, ...value } }) =>
      save.mutateAsync({
        path: project.path,
        ...value,
        ...(worktreeFolder.trim() ? { worktreeFolder: worktreeFolder.trim() } : {}),
      }),
  });

  const values = useSelector(form.store, (state) => state.values);
  const pending = useSelector(form.store, (state) => state.isSubmitting);

  return { form, preview: { ...project, ...values }, error: save.error, pending, close };
};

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
  const { form, preview, error, pending, close } = useProjectForm(project);

  return (
    <section className="project-edit" aria-labelledby="edit-project-title">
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
