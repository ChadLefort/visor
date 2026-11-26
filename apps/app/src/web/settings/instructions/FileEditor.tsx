import { useMutation, useQueryClient } from '@tanstack/react-query';
import { INSTRUCTIONS_LIMIT, type InstructionsFile } from '@visor/shared/instructions';
import type { Project } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { toast } from '@visor/ui/toast';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { type FC, type ReactNode, useId, useState } from 'react';

import type { EditorSave } from '@/web/shared/markdown-editor/editor-save';
import { LazyMarkdownEditor } from '@/web/shared/markdown-editor/LazyMarkdownEditor';
import { useRememberHeights } from '@/web/shared/remembered-heights';

import { aboutInstructions } from './about';
import {
  EDITOR_PLACE,
  instructionsApi,
  instructionsOptions,
  locationHeights,
  projectInstructionsApi,
} from './data';

type LocationProps = {
  path: string;
  target?: string;
  /** Keeps how tall it is under this name, for the bones a path that wraps gets next time. */
  remember?: string;
  children?: ReactNode;
  /** After the path, on a line of its own. */
  after?: ReactNode;
};

/** Where a file is, and where it links to when it's a link. */
export const Location: FC<LocationProps> = ({ path, target, remember, children, after }) => {
  const [location, setLocation] = useState<HTMLParagraphElement | null>(null);

  useRememberHeights(remember ?? '', remember ? location : null, { whole: true });

  return (
    <p ref={setLocation} className="settings-section-description">
      {children}
      <code>{path}</code>
      {target && (
        <>
          {' → '}
          <code>{target}</code>
        </>
      )}
      {after && (
        <>
          <br />
          {after}
        </>
      )}
    </p>
  );
};

const problemOf = (file: InstructionsFile) => {
  if (file.state === 'unreadable')
    return (
      <>
        Visor can't read <code>{file.path}</code>. Fix its permissions, or remove it to start over.
      </>
    );

  if (!file.writable)
    return (
      <>
        Visor can't write <code>{file.target ?? file.path}</code>, so changes can't be saved.
      </>
    );

  if (file.text.length > INSTRUCTIONS_LIMIT)
    return (
      <>
        <code>{file.path}</code> is longer than Visor edits here. Open it in an editor instead.
      </>
    );

  return undefined;
};

const useSaveInstructions = (
  file: InstructionsFile,
  project: Project | undefined,
  text: string,
  canEdit: boolean,
  onSaved: () => void,
): EditorSave => {
  const client = useQueryClient();

  const save = useMutation({
    retry: false,
    mutationFn: () =>
      call(
        project
          ? projectInstructionsApi['project-instructions'].$post({
              json: { project: project.path, text },
            })
          : instructionsApi.instructions.$post({ json: { name: file.name, text } }),
      ),
    onSuccess: (next) => {
      client.setQueryData(instructionsOptions(project?.path).queryKey, (files) =>
        files?.map((it) => (it.name === next.name ? next : it)),
      );
      onSaved();
    },
    // The text stays in the editor, so Save is there for another go.
    onError: (error) => toast.error(`Couldn't save ${file.name}`, { error }),
  });

  return {
    run: () => save.mutate(),
    pending: save.isPending,
    canSave: canEdit && !save.isPending,
  };
};

type FileEditorProps = {
  file: InstructionsFile;
  project?: Project;
  /** Its unsaved text, kept above so it outlives a look at another file. */
  draft: string | undefined;
  onDraft: (text: string | undefined) => void;
};

/** One instructions file: the AGENTS.md every project gets, or a project's own. */
export const FileEditor: FC<FileEditorProps> = ({ file, project, draft, onDraft }) => {
  const title = useId();
  const about = aboutInstructions(file.name, Boolean(project));
  const problem = problemOf(file);
  const text = draft ?? file.text;
  // Saved text opens on Preview; a missing or empty file, or unsaved text, on Write.
  const [preview] = useState(() => draft === undefined && Boolean(file.text.trim()));

  const saving = useSaveInstructions(file, project, text, draft !== undefined && !problem, () =>
    onDraft(undefined),
  );

  return (
    <section className="instructions-editor" aria-labelledby={title} {...{ [VIM.pane]: true }}>
      <h2 id={title}>{file.name}</h2>
      <Location
        path={file.path}
        target={file.target}
        remember={locationHeights(file.name, project?.path)}
        after={file.state === 'missing' && 'No file yet; saving creates it.'}
      >
        {about.description}
        <br />
      </Location>
      {file.loaded && (
        <p className="settings-section-description">
          This project has a <code>{file.loaded}</code>, which Visor loads. An AGENTS.md saved here
          takes its place.
        </p>
      )}
      {problem && <ErrorNotice>{problem}</ErrorNotice>}
      <LazyMarkdownEditor
        label={file.name}
        value={text}
        onChange={(next) => onDraft(next === file.text ? undefined : next)}
        isDisabled={saving.pending || Boolean(problem)}
        maxLength={INSTRUCTIONS_LIMIT}
        placeholder={about.placeholder}
        resizeKey={EDITOR_PLACE}
        defaultPreview={preview}
        save={saving}
      />
      <div
        className="settings-actions instructions-actions"
        {...{ [VIM.pane]: true, [VIM.controls]: true }}
      >
        <Button
          className="button button-quiet"
          isDisabled={draft === undefined || saving.pending}
          onPress={() => onDraft(undefined)}
        >
          Discard
        </Button>
        <Button className="button button-primary" isDisabled={!saving.canSave} onPress={saving.run}>
          {saving.pending ? 'Saving...' : `Save ${file.name}`}
        </Button>
      </div>
    </section>
  );
};
