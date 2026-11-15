import type { InstructionsName } from '@visor/shared/instructions';
import { Button } from '@visor/ui/controls';
import { Bone, Lines, range, skeleton, wave } from '@visor/ui/Skeleton';
import type { FC } from 'react';

import { FORMATS } from '@/web/shared/markdown-editor/formats';
import '@/web/shared/markdown-editor/assets/markdown-editor.css';

import { heightOf, useRememberedHeights } from '@/web/shared/remembered-heights';

import { useRememberedCount } from './remembered-counts';

// Where the file is, and whether it's there yet, as it was last time: missing, before it's read,
// and as tall, for a path that wraps.
const LocationBones: FC<{ name: InstructionsName; index: number; about: string }> = ({
  name,
  index,
  about,
}) => {
  const missing = useRememberedCount(`instructions:${name}:missing`, 1) > 0;
  const heights = useRememberedHeights(`settings:instructions:${name}`);

  return (
    <p className="settings-section-description" style={heightOf(heights, 0)}>
      {about}
      <br />
      <Bone width={`${24 + index * 6}ch`} className="settings-inline-bone" />
      {missing && (
        <>
          <br />
          <Bone width="22ch" className="settings-inline-bone" />
        </>
      )}
    </p>
  );
};

// The Markdown editor's own shape, its text as lines, so the editor that loads takes its place.
const EditorBones: FC<{ name: InstructionsName }> = ({ name }) => (
  <div className="markdown-editor" inert>
    <div className="markdown-editor-bar">
      <span className="markdown-editor-label">{name}</span>
      <div className="markdown-editor-tabs">
        <span className="markdown-editor-tab" data-selected>
          Write
        </span>
        <span className="markdown-editor-tab">Preview</span>
      </div>
    </div>
    <div className="markdown-editor-panel">
      <div className="markdown-toolbar">
        {range(FORMATS.length).map((index) => (
          <span key={index} className="icon-button" />
        ))}
      </div>
      <div className="markdown-editor-field">
        <div className="cm-editor">
          <div className="cm-scroller">
            <div className="cm-content">
              <Lines count={4} />
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
);

type InstructionsSkeletonProps = {
  files: readonly InstructionsName[];
  /** What each file is for, which doesn't wait on the read. */
  about: (name: InstructionsName) => string;
};

/**
 * Each instructions file while they load: its name and what it's for, its path as a bone, the
 * editor with its text as lines, and Discard and Save as they'll be until there's an edit.
 */
export const InstructionsSkeleton: FC<InstructionsSkeletonProps> = ({ files, about }) => (
  <>
    {files.map((name, index) => (
      <fieldset
        key={name}
        className="settings-section"
        style={wave(index * 4)}
        {...skeleton(`Loading ${name}`)}
      >
        <legend>{name}</legend>
        <LocationBones name={name} index={index} about={about(name)} />
        <EditorBones name={name} />
        <div className="settings-actions">
          <Button className="button button-quiet" isDisabled>
            Discard
          </Button>
          <Button className="button button-primary" isDisabled>
            Save {name}
          </Button>
        </div>
      </fieldset>
    ))}
  </>
);
