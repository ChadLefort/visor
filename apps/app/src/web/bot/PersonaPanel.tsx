import type { MemorySettings } from '@visor/shared/memory';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { Bone, skeleton } from '@visor/ui/Skeleton';
import { toast } from '@visor/ui/toast';
import { type FC, useState } from 'react';

import { LazyMarkdownEditor } from '@/web/shared/markdown-editor/LazyMarkdownEditor';

import { EditorSkeleton } from './EditorSkeleton';
import { useMemory, useSaveMemory } from './memory-hooks';

type PersonaEditorProps = {
  saved: MemorySettings;
  save: ReturnType<typeof useSaveMemory>;
  defaultPreview: boolean;
  /** After its own save, with the text saved. */
  onSaved: (soul: string) => void;
};

const PersonaEditor: FC<PersonaEditorProps> = ({ saved, save, defaultPreview, onSaved }) => {
  const [soul, setSoul] = useState(saved.soul);
  const dirty = soul !== saved.soul;
  const canSave = dirty && !save.isPending;
  const status = save.isSuccess && !dirty ? 'Saved' : undefined;
  const saveLabel = save.isPending ? 'Saving...' : 'Save persona';

  const run = () =>
    save.mutate(
      { soul },
      {
        onSuccess: () => onSaved(soul),
        onError: (error) => toast.error("Couldn't save the persona", { error }),
      },
    );

  return (
    <div className="bot-card">
      <LazyMarkdownEditor
        label="SOUL.md"
        value={soul}
        onChange={setSoul}
        isDisabled={save.isPending}
        maxLength={saved.limits.soul}
        placeholder="How Visor talks, what it cares about, and how it treats you."
        defaultPreview={defaultPreview}
        save={{ run, pending: save.isPending, canSave, status }}
      />
      <footer className="bot-card-footer">
        <span className="bot-count">
          {soul.length.toLocaleString()} of {saved.limits.soul.toLocaleString()} characters
        </span>
        <span className="bot-saved" role="status">
          {status}
        </span>
        <Button
          className="button button-quiet"
          isDisabled={!dirty || save.isPending}
          onPress={() => setSoul(saved.soul)}
        >
          Discard
        </Button>
        <Button className="button button-primary" isDisabled={!canSave} onPress={run}>
          {saveLabel}
        </Button>
      </footer>
    </div>
  );
};

export const PersonaPanel: FC = () => {
  const memory = useMemory();
  const save = useSaveMemory();
  // The persona the page opened with shows on Preview, and an empty one on Write. After a save the
  // editor starts over on Write, so it stays where the owner was typing.
  const [opened, setOpened] = useState<string>();
  // The editor's own save keeps it as it is, focus mode included; a change from anywhere else
  // starts it over.
  const [kept, setKept] = useState<{ from: string; to: string }>();

  if (memory.data && opened === undefined) setOpened(memory.data.soul);

  const soul = memory.data?.soul;
  const key = kept && soul === kept.to ? kept.from : soul;

  return (
    <section className="bot-panel" aria-labelledby="persona-title">
      <header className="bot-panel-heading">
        <div>
          <h2 id="persona-title">Persona</h2>
          <p>
            Who Visor is in every chat without a project, on Discord and in crons. Project and
            ticket work never sees it.
          </p>
        </div>
      </header>
      {memory.error && <ErrorNotice>{errorText(memory.error)}</ErrorNotice>}
      {memory.isPending && (
        // The editor as it opens, from its own classes, then the count and the buttons, which stay
        // off until the text changes.
        <div className="bot-card" {...skeleton('Loading persona')}>
          <EditorSkeleton label="SOUL.md" lines={2} />
          <footer className="bot-card-footer">
            <span className="bot-count">
              <Bone width={170} />
            </span>
            <Button className="button button-quiet" isDisabled>
              Discard
            </Button>
            <Button className="button button-primary" isDisabled>
              Save persona
            </Button>
          </footer>
        </div>
      )}
      {memory.data && (
        // Visor can rewrite the files, so a change on disk starts the editor over.
        <PersonaEditor
          key={key}
          saved={memory.data}
          save={save}
          onSaved={(to) => setKept({ from: key ?? to, to })}
          defaultPreview={save.isIdle && memory.data.soul === opened && Boolean(opened.trim())}
        />
      )}
    </section>
  );
};
