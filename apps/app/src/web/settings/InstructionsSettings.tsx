import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  INSTRUCTIONS_LIMIT,
  type InstructionsFile,
  type InstructionsName,
} from '@visor/shared/instructions';
import { call, errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { toast } from '@visor/ui/toast';
import { hc } from 'hono/client';
import { type FC, useEffect, useEffectEvent, useRef, useState } from 'react';

import type { InstructionsApp } from '@/server/instructions/route';
import { LazyMarkdownEditor } from '@/web/shared/markdown-editor/LazyMarkdownEditor';
import { useRememberHeights } from '@/web/shared/remembered-heights';

import { InstructionsSkeleton } from './InstructionsSkeleton';
import { useRememberCounts } from './remembered-counts';
import type { SectionProps } from './sections';

const api = hc<InstructionsApp>('/api');

const INSTRUCTIONS_KEY = ['instructions'] as const;

const ABOUT: Record<InstructionsName, { description: string; placeholder: string }> = {
  'AGENTS.md': {
    description: 'Goes first in every conversation. More specific instructions win.',
    placeholder: 'How you want agents to work, in every project and chat.',
  },
  'APPEND_SYSTEM.md': {
    description: "Added to the end of every conversation's system prompt.",
    placeholder: 'What goes last in every system prompt.',
  },
};

type EditorProps = {
  name: InstructionsName;
  initialText: string;
  locked: boolean;
  onEditingChange: (editing: boolean) => void;
};

// An edit lives outside the settings draft, so it counts as unsaved until it's saved or discarded.
const InstructionsEditor: FC<EditorProps> = ({ name, initialText, locked, onEditingChange }) => {
  const client = useQueryClient();
  const [text, setText] = useState(initialText);
  const dirty = text !== initialText;

  const save = useMutation({
    retry: false,
    mutationFn: () => call(api.instructions.$post({ json: { name, text } })),
    onSuccess: (next) =>
      client.setQueryData<InstructionsFile[]>(INSTRUCTIONS_KEY, (files) =>
        files?.map((file) => (file.name === next.name ? next : file)),
      ),
    // The text stays in the editor, so Save is there for another go.
    onError: (error) => toast.error(`Couldn't save ${name}`, { error }),
  });

  const edit = (next: string) => {
    setText(next);
    onEditingChange(next !== initialText);
  };

  const editorGone = useEffectEvent(() => onEditingChange(false));

  useEffect(() => () => editorGone(), []);

  return (
    <>
      <LazyMarkdownEditor
        label={name}
        value={text}
        onChange={edit}
        isDisabled={save.isPending || locked}
        maxLength={INSTRUCTIONS_LIMIT}
        placeholder={ABOUT[name].placeholder}
      />
      <div className="settings-actions">
        <Button
          className="button button-quiet"
          isDisabled={!dirty || save.isPending}
          onPress={() => edit(initialText)}
        >
          Discard
        </Button>
        <Button
          className="button button-primary"
          isDisabled={!dirty || save.isPending || locked}
          onPress={() => save.mutate()}
        >
          {save.isPending ? 'Saving...' : `Save ${name}`}
        </Button>
      </div>
    </>
  );
};

const Location: FC<{ file: InstructionsFile }> = ({ file }) => {
  const [location, setLocation] = useState<HTMLParagraphElement | null>(null);

  // Its path can wrap, on a phone, over several lines, which the next visit's bones keep.
  useRememberHeights(`settings:instructions:${file.name}`, location, { whole: true });

  return (
    <p ref={setLocation} className="settings-section-description">
      {ABOUT[file.name].description}
      <br />
      <code>{file.path}</code>
      {file.target && (
        <>
          {' → '}
          <code>{file.target}</code>
        </>
      )}
      {file.state === 'missing' && (
        <>
          <br />
          No file yet; saving creates it.
        </>
      )}
    </p>
  );
};

const Problem: FC<{ file: InstructionsFile }> = ({ file }) => {
  if (file.state === 'unreadable')
    return (
      <ErrorNotice>
        Visor can't read <code>{file.path}</code>. Fix its permissions, or remove it to start over.
      </ErrorNotice>
    );

  if (!file.writable)
    return (
      <ErrorNotice>
        Visor can't write <code>{file.target ?? file.path}</code>, so changes can't be saved.
      </ErrorNotice>
    );

  return null;
};

const SETTING_IDS: Record<InstructionsName, string> = {
  'AGENTS.md': 'instructions.agents',
  'APPEND_SYSTEM.md': 'instructions.append',
};

/** The owner's AGENTS.md and APPEND_SYSTEM.md, which every conversation reads. */
export const InstructionsSettings: FC<SectionProps> = ({ onEditingChange }) => {
  const files = useQuery({
    queryKey: INSTRUCTIONS_KEY,
    queryFn: ({ signal }) => call(api.instructions.$get(undefined, { init: { signal } })),
  });

  useRememberCounts(
    files.data &&
      Object.fromEntries(
        files.data.map((file) => [
          `instructions:${file.name}:missing`,
          Number(file.state === 'missing'),
        ]),
      ),
  );

  // Either file's unsaved edit holds the page.
  const editing = useRef(new Set<InstructionsName>());

  const editingChange = (name: InstructionsName) => (next: boolean) => {
    if (next) editing.current.add(name);
    else editing.current.delete(name);

    onEditingChange(editing.current.size > 0);
  };

  if (files.isPending)
    return (
      <InstructionsSkeleton
        files={Object.keys(SETTING_IDS) as InstructionsName[]}
        about={(name) => ABOUT[name].description}
      />
    );

  const notice = files.error && (
    <ErrorNotice retry={() => void files.refetch()}>{errorText(files.error)}</ErrorNotice>
  );

  // A failed background refetch keeps the editors and their unsaved text.
  if (!files.data) return notice;

  return (
    <>
      {notice}
      {files.data.map((file) => (
        <fieldset
          key={file.name}
          className="settings-section"
          data-setting-id={SETTING_IDS[file.name]}
        >
          <legend>{file.name}</legend>
          <Location file={file} />
          <Problem file={file} />
          {/* A save, or a change on disk, starts the editor over from the saved text. */}
          <InstructionsEditor
            key={file.text}
            name={file.name}
            initialText={file.text}
            locked={file.state === 'unreadable' || !file.writable}
            onEditingChange={editingChange(file.name)}
          />
        </fieldset>
      ))}
    </>
  );
};
