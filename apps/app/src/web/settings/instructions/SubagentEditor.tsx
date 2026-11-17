import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  SUBAGENT_FILE_LIMIT,
  type SubagentCheck,
  type SubagentFile,
  type SubagentLook,
} from '@visor/shared/subagent-files';
import type { Project } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { toast } from '@visor/ui/toast';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Check } from 'lucide-react';
import { type FC, useId, useState } from 'react';

import { AgentGlyph } from '@/web/runs/agents/agent-identity';
import { LazyMarkdownEditor } from '@/web/shared/markdown-editor/LazyMarkdownEditor';

import { EDITOR_PLACE, refreshSubagents, subagentFilesApi } from './data';
import { Location, Unwritable } from './FileEditor';
import { DeleteSubagent, RenameSubagent } from './SubagentDialogs';

const CHECK_WAIT = 300;

// What Visor reads from unsaved text, asked once typing pauses; saved text was read with the file.
const useCheck = (file: SubagentFile, draft: string | undefined) => {
  const [settled] = useDebouncedValue(draft, { wait: CHECK_WAIT });

  const checked = useQuery({
    queryKey: ['instructions', 'check', file.name, settled],
    queryFn: ({ signal }): Promise<SubagentCheck> =>
      call(
        subagentFilesApi['subagent-files'].check.$post(
          { json: { name: file.name, text: settled ?? '' } },
          { init: { signal } },
        ),
      ),
    enabled: settled !== undefined,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });

  if (draft === undefined) return { look: file.look, error: file.error, checking: false } as const;

  const result = checked.data;

  return {
    look: result && 'look' in result ? result.look : file.look,
    error: result && 'error' in result ? result.error : undefined,
    checking: settled !== draft || checked.isFetching || !result,
  } as const;
};

const summary = (file: SubagentFile, look: SubagentLook | undefined) =>
  [
    file.scope === 'project' ? 'Project subagent' : 'Subagent for all projects',
    look?.model && `on ${look.model}`,
    look?.thinking && `with ${look.thinking} thinking`,
  ]
    .filter(Boolean)
    .join(' ');

const Standing: FC<{ file: SubagentFile; look: SubagentLook | undefined }> = ({ file, look }) => (
  <>
    {look && !look.enabled && (
      <p className="settings-section-description">
        It's turned off, so conversations aren't offered it.
      </p>
    )}
    {file.replaced && (
      <p className="settings-section-description">
        A {file.name} in a folder above this one wins, so conversations get that one.
      </p>
    )}
    {file.replaces && (
      <p className="settings-section-description">
        It replaces the {file.name} from a folder below this one.
      </p>
    )}
    {file.scope === 'project' && (
      <p className="settings-section-description">
        Saving changes the file in your checkout. New worktrees get it once it's committed.
      </p>
    )}
  </>
);

type SubagentActionsProps = {
  file: SubagentFile;
  project?: string;
  dirty: boolean;
  saving: boolean;
  /** A save of this file on its way, perhaps from before a look at another file. */
  pending: boolean;
  /** Off while the text has a mistake, is being checked, or can't be written. */
  canSave: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onMoved: (file?: SubagentFile) => void;
};

// Delete and Rename act on the file; Discard and Save on its unsaved text.
const SubagentActions: FC<SubagentActionsProps> = ({
  file,
  project,
  dirty,
  saving,
  pending,
  canSave,
  onSave,
  onDiscard,
  onMoved,
}) => {
  const [dialog, setDialog] = useState<'rename' | 'delete'>();
  const waiting = useId();
  // A delete or rename that beat the save would leave the save nowhere to land.
  const describedBy = pending ? waiting : undefined;

  return (
    <div
      className="settings-actions instructions-actions"
      {...{ [VIM.pane]: true, [VIM.controls]: true }}
    >
      <Button
        className="button button-quiet instructions-delete"
        isDisabled={saving || pending}
        aria-describedby={describedBy}
        onPress={() => setDialog('delete')}
      >
        Delete
      </Button>
      <Button
        className="button button-quiet"
        isDisabled={dirty || saving || pending}
        aria-describedby={describedBy}
        onPress={() => setDialog('rename')}
      >
        Rename
      </Button>
      <span className="instructions-actions-gap" />
      <Button className="button button-quiet" isDisabled={!dirty || saving} onPress={onDiscard}>
        Discard
      </Button>
      <Button
        className="button button-primary"
        isDisabled={!dirty || saving || pending || !canSave}
        onPress={onSave}
      >
        {saving || pending ? 'Saving...' : `Save ${file.name}.md`}
      </Button>
      {pending && (
        <span id={waiting} className="sr-only">
          Delete and Rename wait until the save is done.
        </span>
      )}
      {dialog === 'rename' && (
        <RenameSubagent
          file={file}
          project={project}
          onClose={() => setDialog(undefined)}
          onRenamed={onMoved}
        />
      )}
      <DeleteSubagent
        file={file}
        project={project}
        isOpen={dialog === 'delete'}
        onOpenChange={(open) => setDialog(open ? 'delete' : undefined)}
        onDeleted={() => {
          onDiscard();
          onMoved();
        }}
      />
    </div>
  );
};

const useSaveSubagent = (
  file: SubagentFile,
  project: string | undefined,
  onSaved: (text: string) => void,
  onSaving: (on: boolean) => void,
) => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (text: string) =>
      call(
        subagentFilesApi['subagent-files'].$post({
          json: { project, folder: file.folder, name: file.name, text },
        }),
      ),
    onMutate: () => onSaving(true),
    // This editor may be gone by now, as after a look at another file and back.
    onSuccess: async (_saved, text) => {
      await refreshSubagents(client);
      onSaved(text);
    },
    onError: (error) => toast.error(`Couldn't save ${file.name}.md`, { error }),
    onSettled: () => onSaving(false),
  });
};

type SubagentEditorProps = {
  file: SubagentFile;
  project?: Project;
  /** Its unsaved text, kept above so it outlives a look at another file. */
  draft: string | undefined;
  onDraft: (text: string | undefined) => void;
  /** Clears the draft once `text` is saved, unless it has changed since. */
  onSaved: (text: string) => void;
  /** Whether a save of this file is on its way, which this editor may not have started. */
  pending: boolean;
  onSaving: (on: boolean) => void;
  /** After a rename, or a delete, which leaves nothing to show. */
  onMoved: (file?: SubagentFile) => void;
};

/** One definition: the whole file, front matter included, with what Visor reads from it above. */
export const SubagentEditor: FC<SubagentEditorProps> = ({
  file,
  project,
  draft,
  onDraft,
  onSaved,
  pending,
  onSaving,
  onMoved,
}) => {
  const title = useId();
  const { look, error, checking } = useCheck(file, draft);
  const save = useSaveSubagent(file, project?.path, onSaved, onSaving);
  const text = draft ?? file.text;

  return (
    <section className="instructions-editor" aria-labelledby={title} {...{ [VIM.pane]: true }}>
      <header className="instructions-subagent">
        <h2 id={title} className="agent-identity" data-color={look?.color}>
          <AgentGlyph agent={{ icon: look?.icon }} />
          {file.name}
        </h2>
        <span>{summary(file, look)}</span>
      </header>
      <Location path={file.path} target={file.target} />
      <Standing file={file} look={look} />
      {!file.writable && (
        <ErrorNotice>
          <Unwritable path={file.path} target={file.target} />
        </ErrorNotice>
      )}
      <LazyMarkdownEditor
        label={`${file.name}.md`}
        value={text}
        onChange={(next) => onDraft(next === file.text ? undefined : next)}
        isDisabled={save.isPending || !file.writable}
        maxLength={SUBAGENT_FILE_LIMIT}
        resizeKey={EDITOR_PLACE}
        placeholder="Front matter between --- lines, then the subagent's prompt."
      />
      {error ? (
        <ErrorNotice>{error} No subagent from this folder loads until it's fixed.</ErrorNotice>
      ) : (
        <p className="instructions-check" data-checking={checking || undefined}>
          <Check size={16} aria-hidden="true" />
          {checking ? 'Checking the front matter…' : 'Visor can read this definition.'}
        </p>
      )}
      <SubagentActions
        file={file}
        project={project?.path}
        dirty={draft !== undefined}
        saving={save.isPending}
        pending={pending}
        canSave={file.writable && !checking && !error}
        onSave={() => save.mutate(text)}
        onDiscard={() => onDraft(undefined)}
        onMoved={onMoved}
      />
    </section>
  );
};
