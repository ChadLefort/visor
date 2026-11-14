import type { MemorySettings } from '@visor/shared/memory';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { Bone, skeleton, wave } from '@visor/ui/Skeleton';
import { toast } from '@visor/ui/toast';
import { type FC, useState } from 'react';
import { Meter } from 'react-aria-components';

import { LazyMarkdownEditor } from '@/web/shared/markdown-editor/LazyMarkdownEditor';

import { EditorSkeleton } from './EditorSkeleton';
import { useMemory, useSaveMemory } from './memory-hooks';

type MemoryFile = 'user' | 'memory';

const FILES: { file: MemoryFile; name: string; placeholder: string }[] = [
  {
    file: 'user',
    name: 'USER.md',
    placeholder: 'What Visor knows about you: preferences, routines, people and places.',
  },
  {
    file: 'memory',
    name: 'MEMORY.md',
    placeholder: 'What Visor keeps for itself: setups, decisions and lessons worth remembering.',
  },
];

type Save = ReturnType<typeof useSaveMemory>;

type MemoryMeterProps = { name: string; used: number; limit: number };

const MemoryMeter: FC<MemoryMeterProps> = ({ name, used, limit }) => (
  <Meter className="memory-meter" value={used} maxValue={limit} aria-label={`${name} size`}>
    {({ percentage }) => (
      <>
        <span className="memory-meter-track">
          <span
            data-full={percentage > 85 || undefined}
            style={{ width: `${Math.min(100, percentage)}%` }}
          />
        </span>
        <span className="bot-count">
          {used.toLocaleString()} of {limit.toLocaleString()} characters
        </span>
      </>
    )}
  </Meter>
);

type MemoryEditorProps = (typeof FILES)[number] & { saved: MemorySettings; save: Save };

// The file as Visor keeps it: a blank line between entries, which is how the memory tool tells
// them apart.
const MemoryEditor: FC<MemoryEditorProps> = ({ file, name, placeholder, saved, save }) => {
  const [text, setText] = useState(saved[file]);
  const dirty = text !== saved[file];
  const limit = saved.limits[file];

  return (
    <div className="bot-card memory-card">
      <LazyMarkdownEditor
        label={name}
        value={text}
        onChange={setText}
        isDisabled={save.isPending}
        maxLength={limit}
        placeholder={placeholder}
      />
      <MemoryMeter name={name} used={text.length} limit={limit} />
      <footer className="bot-card-footer">
        <span className="bot-saved" role="status">
          {save.isSuccess && !dirty && 'Saved'}
        </span>
        <Button
          className="button button-quiet"
          isDisabled={!dirty || save.isPending}
          onPress={() => setText(saved[file])}
        >
          Discard
        </Button>
        <Button
          className="button button-primary"
          isDisabled={!dirty || save.isPending}
          onPress={() =>
            save.mutate(
              { [file]: text },
              { onError: (error) => toast.error(`Couldn't save ${name}`, { error }) },
            )
          }
        >
          {save.isPending ? 'Saving...' : `Save ${name}`}
        </Button>
      </footer>
    </div>
  );
};

// Each file's name is fixed, so it shows for real above bones for its text and size. Discard and
// Save stay off until the text changes, as they land.
const MemoryEditorSkeleton: FC<{ name: string; index: number }> = ({ name, index }) => (
  <div className="bot-card memory-card" style={wave(index * 3)}>
    <EditorSkeleton label={name} lines={3 - index} offset={index} />
    <div className="memory-meter">
      <Bone height={6} />
      <span className="bot-count">
        <Bone width={190} />
      </span>
    </div>
    <footer className="bot-card-footer">
      <Button className="button button-quiet" isDisabled>
        Discard
      </Button>
      <Button className="button button-primary" isDisabled>
        Save {name}
      </Button>
    </footer>
  </div>
);

export const MemoryPanel: FC = () => {
  const memory = useMemory();
  const save = useSaveMemory();

  return (
    <section className="bot-panel" aria-labelledby="memory-title">
      <header className="bot-panel-heading">
        <div>
          <h2 id="memory-title">Memory</h2>
          <p>
            Short facts Visor carries into every chat without a project. Visor keeps them current
            with its memory tool and searches older chats for anything that isn't here.
          </p>
        </div>
      </header>
      {memory.error && <ErrorNotice>{errorText(memory.error)}</ErrorNotice>}
      {memory.isPending && (
        <div className="memory-grid" {...skeleton('Loading memory')}>
          {FILES.map(({ file, name }, index) => (
            <MemoryEditorSkeleton key={file} name={name} index={index} />
          ))}
        </div>
      )}
      {memory.data && (
        <div className="memory-grid">
          {FILES.map((item) => (
            // Visor can rewrite a file, so a change on disk starts its editor over.
            <MemoryEditor
              key={`${item.file}:${memory.data[item.file]}`}
              {...item}
              saved={memory.data}
              save={save}
            />
          ))}
        </div>
      )}
    </section>
  );
};
