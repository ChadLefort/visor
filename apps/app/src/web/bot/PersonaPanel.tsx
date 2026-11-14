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

type PersonaEditorProps = { saved: MemorySettings; save: ReturnType<typeof useSaveMemory> };

const PersonaEditor: FC<PersonaEditorProps> = ({ saved, save }) => {
  const [soul, setSoul] = useState(saved.soul);
  const dirty = soul !== saved.soul;

  return (
    <div className="bot-card">
      <LazyMarkdownEditor
        label="SOUL.md"
        value={soul}
        onChange={setSoul}
        isDisabled={save.isPending}
        maxLength={saved.limits.soul}
        placeholder="How Visor talks, what it cares about, and how it treats you."
      />
      <footer className="bot-card-footer">
        <span className="bot-count">
          {soul.length.toLocaleString()} of {saved.limits.soul.toLocaleString()} characters
        </span>
        <span className="bot-saved" role="status">
          {save.isSuccess && !dirty && 'Saved'}
        </span>
        <Button
          className="button button-quiet"
          isDisabled={!dirty || save.isPending}
          onPress={() => setSoul(saved.soul)}
        >
          Discard
        </Button>
        <Button
          className="button button-primary"
          isDisabled={!dirty || save.isPending}
          onPress={() =>
            save.mutate(
              { soul },
              { onError: (error) => toast.error("Couldn't save the persona", { error }) },
            )
          }
        >
          {save.isPending ? 'Saving...' : 'Save persona'}
        </Button>
      </footer>
    </div>
  );
};

export const PersonaPanel: FC = () => {
  const memory = useMemory();
  const save = useSaveMemory();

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
        <PersonaEditor key={memory.data.soul} saved={memory.data} save={save} />
      )}
    </section>
  );
};
