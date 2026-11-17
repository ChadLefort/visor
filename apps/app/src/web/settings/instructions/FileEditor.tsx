import { useMutation, useQueryClient } from '@tanstack/react-query';
import { INSTRUCTIONS_LIMIT, type InstructionsFile } from '@visor/shared/instructions';
import type { Project } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { toast } from '@visor/ui/toast';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { type FC, type ReactNode, useId, useState } from 'react';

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

/** Why a file that Visor can't write can't be saved. */
export const Unwritable: FC<{ path: string; target?: string }> = ({ path, target }) => (
  <>
    Visor can't write <code>{target ?? path}</code>, so changes can't be saved.
  </>
);

const problemOf = (file: InstructionsFile) => {
  if (file.state === 'unreadable')
    return (
      <>
        Visor can't read <code>{file.path}</code>. Fix its permissions, or remove it to start over.
      </>
    );

  if (!file.writable) return <Unwritable path={file.path} target={file.target} />;

  if (file.text.length > INSTRUCTIONS_LIMIT)
    return (
      <>
        <code>{file.path}</code> is longer than Visor edits here. Open it in an editor instead.
      </>
    );

  return undefined;
};

type FileEditorProps = {
  file: InstructionsFile;
  project?: Project;
  /** Its unsaved text, kept above so it outlives a look at another file. */
  draft: string | undefined;
  onDraft: (text: string | undefined) => void;
  /** Clears the draft once `text` is saved, unless it has changed since. */
  onSaved: (text: string) => void;
};

/** One instructions file: the AGENTS.md every project gets, or a project's own. */
export const FileEditor: FC<FileEditorProps> = ({ file, project, draft, onDraft, onSaved }) => {
  const client = useQueryClient();
  const title = useId();
  const about = aboutInstructions(file.name, Boolean(project));
  const problem = problemOf(file);
  const text = draft ?? file.text;

  const save = useMutation({
    retry: false,
    mutationFn: (saving: string) =>
      call(
        project
          ? projectInstructionsApi['project-instructions'].$post({
              json: { project: project.path, text: saving },
            })
          : instructionsApi.instructions.$post({ json: { name: file.name, text: saving } }),
      ),
    // This editor may be gone by now, as after a look at another file and back.
    onSuccess: (next, saving) => {
      client.setQueryData(instructionsOptions(project?.path).queryKey, (files) =>
        files?.map((it) => (it.name === next.name ? next : it)),
      );
      onSaved(saving);
    },
    // The text stays in the editor, so Save is there for another go.
    onError: (error) => toast.error(`Couldn't save ${file.name}`, { error }),
  });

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
        isDisabled={save.isPending || Boolean(problem)}
        maxLength={INSTRUCTIONS_LIMIT}
        placeholder={about.placeholder}
        resizeKey={EDITOR_PLACE}
      />
      <div
        className="settings-actions instructions-actions"
        {...{ [VIM.pane]: true, [VIM.controls]: true }}
      >
        <Button
          className="button button-quiet"
          isDisabled={draft === undefined || save.isPending}
          onPress={() => onDraft(undefined)}
        >
          Discard
        </Button>
        <Button
          className="button button-primary"
          isDisabled={draft === undefined || save.isPending || Boolean(problem)}
          onPress={() => save.mutate(text)}
        >
          {save.isPending ? 'Saving...' : `Save ${file.name}`}
        </Button>
      </div>
    </section>
  );
};
