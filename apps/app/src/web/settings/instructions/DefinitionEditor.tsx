import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SUBAGENT_FILE_LIMIT } from '@visor/shared/subagent-files';
import type { Project } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { toast } from '@visor/ui/toast';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Check } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';

import { LazyMarkdownEditor } from '@/web/shared/markdown-editor/LazyMarkdownEditor';

import { EDITOR_PLACE } from './data';
import { DeleteDefinition, RenameDefinition } from './DefinitionDialogs';
import { Location } from './FileEditor';
import type { DefinitionFile, DefinitionKind } from './kinds';

const CHECK_WAIT = 300;

type Looked<L> = DefinitionFile & { look?: L };

// What Visor reads from unsaved text, asked once typing pauses; saved text was read with the file.
const useCheck = <F extends Looked<L>, L>(
  kind: DefinitionKind<F, L>,
  file: F,
  draft: string | undefined,
) => {
  const [settled] = useDebouncedValue(draft, { wait: CHECK_WAIT });

  const checked = useQuery({
    queryKey: ['instructions', 'check', kind.noun, file.name, settled],
    queryFn: ({ signal }) => kind.check(file.name, settled ?? '', signal),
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

const Standing = ({ file, off }: { file: DefinitionFile; off: boolean }) => (
  <>
    {off && (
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

type CheckNoteProps = {
  error: string | undefined;
  checking: boolean;
  /** What a mistake stops, after the mistake. */
  broken: string;
  /** What it says once Visor has read it. */
  readable: string;
};

// Under the text: its mistake, or that Visor can read it, once the check has caught up.
const CheckNote = ({ error, checking, broken, readable }: CheckNoteProps) =>
  error ? (
    <ErrorNotice>
      {error} {broken}
    </ErrorNotice>
  ) : (
    <p className="instructions-check" data-checking={checking || undefined}>
      <Check size={16} aria-hidden="true" />
      {checking ? 'Checking the front matter…' : readable}
    </p>
  );

type ActionsProps<F extends Looked<L>, L> = {
  kind: DefinitionKind<F, L>;
  file: F;
  project?: string;
  dirty: boolean;
  saving: boolean;
  /** Off while the text has a mistake, is being checked, or can't be written. */
  canSave: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onMoved: (file?: F) => void;
};

// Delete and Rename act on the file; Discard and Save on its unsaved text.
const Actions = <F extends Looked<L>, L>({
  kind,
  file,
  project,
  dirty,
  saving,
  canSave,
  onSave,
  onDiscard,
  onMoved,
}: ActionsProps<F, L>) => {
  const [dialog, setDialog] = useState<'rename' | 'delete'>();

  return (
    <div
      className="settings-actions instructions-actions"
      {...{ [VIM.pane]: true, [VIM.controls]: true }}
    >
      <Button
        className="button button-quiet instructions-delete"
        isDisabled={saving}
        onPress={() => setDialog('delete')}
      >
        Delete
      </Button>
      <Button
        className="button button-quiet"
        isDisabled={dirty || saving}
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
        isDisabled={!dirty || saving || !canSave}
        onPress={onSave}
      >
        {saving ? 'Saving...' : `Save ${file.name}.md`}
      </Button>
      {dialog === 'rename' && (
        <RenameDefinition
          kind={kind}
          file={file}
          project={project}
          onClose={() => setDialog(undefined)}
          onRenamed={onMoved}
        />
      )}
      <DeleteDefinition
        kind={kind}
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

const useSave = <F extends Looked<L>, L>(
  kind: DefinitionKind<F, L>,
  file: F,
  project: string | undefined,
  onSaved: () => void,
) => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (text: string) => kind.save(file, project, text),
    onSuccess: async () => {
      await kind.refresh(client);
      onSaved();
    },
    onError: (error) => toast.error(`Couldn't save ${file.name}.md`, { error }),
  });
};

/** The heading's look: its icon and color, then what the text says, as it reads now. */
export type DefinitionHeading = { glyph: ReactNode; color?: string; summary: string };

export type DefinitionEditorProps<F extends Looked<L>, L> = {
  kind: DefinitionKind<F, L>;
  file: F;
  project?: Project;
  /** Its unsaved text, kept above so it outlives a look at another file. */
  draft: string | undefined;
  onDraft: (text: string | undefined) => void;
  /** After a rename, or a delete, which leaves nothing to show. */
  onMoved: (file?: F) => void;
  /** Just made with New, so its template opens on Write. */
  isNew: boolean;
  /** After its text is saved, when it's no longer new. */
  onSaved: () => void;
  heading: (look: L | undefined, file: F) => DefinitionHeading;
  /** Turned off in its front matter, so conversations aren't offered it. */
  off?: (look: L | undefined) => boolean;
};

/** One definition: the whole file, front matter included, with what Visor reads from it above. */
export const DefinitionEditor = <F extends Looked<L>, L>({
  kind,
  file,
  project,
  draft,
  onDraft,
  onMoved,
  isNew,
  onSaved,
  heading,
  off,
}: DefinitionEditorProps<F, L>) => {
  const title = useId();
  const { look, error, checking } = useCheck(kind, file, draft);

  const save = useSave(kind, file, project?.path, () => {
    onDraft(undefined);
    onSaved();
  });

  const text = draft ?? file.text;
  // A saved definition opens on Preview; a new one, or unsaved text, on Write.
  const [preview] = useState(() => !isNew && draft === undefined && Boolean(file.text.trim()));
  const { glyph, color, summary } = heading(look, file);
  const canSave = file.writable && !checking && !error;

  return (
    <section className="instructions-editor" aria-labelledby={title} {...{ [VIM.pane]: true }}>
      <header className="instructions-subagent">
        <h2 id={title} className="agent-identity" data-color={color}>
          {glyph}
          {file.name}
        </h2>
        <span>{summary}</span>
      </header>
      <Location path={file.path} target={file.target} />
      <Standing file={file} off={off?.(look) ?? false} />
      {!file.writable && (
        <ErrorNotice>
          Visor can't write <code>{file.target ?? file.path}</code>, so changes can't be saved.
        </ErrorNotice>
      )}
      <LazyMarkdownEditor
        label={`${file.name}.md`}
        value={text}
        onChange={(next) => onDraft(next === file.text ? undefined : next)}
        isDisabled={save.isPending || !file.writable}
        maxLength={SUBAGENT_FILE_LIMIT}
        resizeKey={EDITOR_PLACE}
        placeholder={kind.placeholder}
        defaultPreview={preview}
        save={{
          run: () => save.mutate(text),
          label: save.isPending ? 'Saving...' : `Save ${file.name}.md`,
          canSave: draft !== undefined && !save.isPending && canSave,
          error: draft === undefined ? undefined : error,
        }}
      />
      <CheckNote error={error} checking={checking} broken={kind.broken} readable={kind.readable} />
      <Actions
        kind={kind}
        file={file}
        project={project?.path}
        dirty={draft !== undefined}
        saving={save.isPending}
        canSave={canSave}
        onSave={() => save.mutate(text)}
        onDiscard={() => onDraft(undefined)}
        onMoved={onMoved}
      />
    </section>
  );
};
