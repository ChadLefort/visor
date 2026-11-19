import { useSearch } from '@tanstack/react-router';
import { INSTRUCTIONS_NAMES, type InstructionsName } from '@visor/shared/instructions';
import { Button } from '@visor/ui/controls';
import { Bone, Lines, range, skeleton, wave } from '@visor/ui/Skeleton';
import type { FC, ReactNode } from 'react';

import { FORMATS } from '@/web/shared/markdown-editor/formats';
import '@/web/shared/markdown-editor/assets/markdown-editor.css';

import { heightOf, useRememberedHeights } from '@/web/shared/remembered-heights';

import { aboutInstructions } from './instructions/about';
import { LIST_COUNTS, locationHeights } from './instructions/data';
import { useRememberedCount } from './remembered-counts';
import './assets/instructions.css';

// The Markdown editor's own shape, its text as lines, so the editor that loads takes its place: on
// Preview for a saved file, as it opens, and on Write for one not made yet.
const EditorBones: FC<{ name: string; previewed: boolean }> = ({ name, previewed }) => (
  <div className="markdown-editor" inert>
    <div className="markdown-editor-bar">
      <span className="markdown-editor-label">{name}</span>
      <div className="markdown-editor-controls">
        <div className="markdown-editor-tabs">
          <span className="markdown-editor-tab" data-selected={!previewed || undefined}>
            Write
          </span>
          <span className="markdown-editor-tab" data-selected={previewed || undefined}>
            Preview
          </span>
        </div>
        <span className="icon-button markdown-editor-focus" />
      </div>
    </div>
    {previewed ? (
      <div className="markdown-editor-panel markdown-editor-preview">
        <Lines count={4} />
      </div>
    ) : (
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
    )}
  </div>
);

// A row's two lines, its name over where it is.
const RowBones: FC<{ index: number }> = ({ index }) => (
  <li className="instructions-row" style={wave(index)}>
    <span className="instructions-row-name">
      <Bone width={`${10 + (index % 3) * 3}ch`} className="settings-inline-bone" />
    </span>
    <span className="instructions-row-note">
      <Bone width="12ch" className="settings-inline-bone" />
    </span>
  </li>
);

// A group of definitions as it was last time: its heading, then as many rows, or none yet.
const GroupBones: FC<{ title: string; count: number; first: number; folder?: ReactNode }> = ({
  title,
  count,
  first,
  folder,
}) => (
  <>
    <div className="instructions-list-head">
      <h3>{title}</h3>
      <Button className="button button-quiet instructions-new" isDisabled>
        New
      </Button>
    </div>
    {folder}
    {count ? (
      <ul>
        {range(count).map((index) => (
          <RowBones key={index} index={first + index} />
        ))}
      </ul>
    ) : (
      <p className="instructions-list-empty">
        <Bone width="9ch" className="settings-inline-bone" />
      </p>
    )}
  </>
);

// The list as it was last time: as many instructions files and definitions, or none yet.
const ListBones: FC<{ inProject: boolean; folder: ReactNode }> = ({ inProject, folder }) => {
  const files = useRememberedCount(LIST_COUNTS.files, inProject ? 1 : INSTRUCTIONS_NAMES.length);
  const subagents = useRememberedCount(LIST_COUNTS.subagents, 0);
  const councils = useRememberedCount(LIST_COUNTS.councils, 0);

  return (
    <div className="instructions-list">
      <h3>Instructions</h3>
      <ul>
        {range(files).map((index) => (
          <RowBones key={index} index={index} />
        ))}
      </ul>
      <GroupBones title="Subagents" count={subagents} first={files} folder={folder} />
      <GroupBones title="Councils" count={councils} first={files + subagents} />
    </div>
  );
};

// The open instructions file: what it's for, its path as a bone, as tall as it was last time.
const FileBones: FC<{ name: InstructionsName; inProject: boolean }> = ({ name, inProject }) => {
  const missing = useRememberedCount(`instructions:${name}:missing`, 1) > 0;
  const empty = useRememberedCount(`instructions:${name}:empty`, 1) > 0;
  const heights = useRememberedHeights(locationHeights(name, inProject ? 'project' : undefined));

  return (
    <div className="instructions-editor">
      <h2>{name}</h2>
      <p className="settings-section-description" style={heightOf(heights, 0)}>
        {aboutInstructions(name, inProject).description}
        <br />
        <Bone width="24ch" className="settings-inline-bone" />
        {missing && (
          <>
            <br />
            <Bone width="22ch" className="settings-inline-bone" />
          </>
        )}
      </p>
      <EditorBones name={name} previewed={!missing && !empty} />
      <div className="settings-actions instructions-actions">
        <Button className="button button-quiet" isDisabled>
          Discard
        </Button>
        <Button className="button button-primary" isDisabled>
          Save {name}
        </Button>
      </div>
    </div>
  );
};

/**
 * The files while they load, in the shape they last had: the list with as many rows and the Agents
 * directory field, and the open instructions file with its text as lines and its actions as they'll
 * be until there's an edit.
 */
export const InstructionsSkeleton: FC<{ folder: ReactNode }> = ({ folder }) => {
  const inProject = useSearch({ strict: false, select: (search) => Boolean(search.project) });
  const file = useSearch({ strict: false, select: (search) => search.file });
  const name = INSTRUCTIONS_NAMES.find((it) => it === file) ?? 'AGENTS.md';

  return (
    <div className="instructions-panes" {...skeleton('Loading instructions and subagents')}>
      <ListBones inProject={inProject} folder={folder} />
      <FileBones name={name} inProject={inProject} />
    </div>
  );
};
