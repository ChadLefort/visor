import { useSearch } from '@tanstack/react-router';
import { INSTRUCTIONS_NAMES } from '@visor/shared/agents/instructions';
import type { InstructionsName } from '@visor/shared/agents/instructions';
import { Button } from '@visor/ui/controls/controls';
import { Bone, Lines, range, skeleton, wave } from '@visor/ui/feedback/Skeleton';
import type { FC, ReactNode } from 'react';

import { EditorBarBones, ToolbarBones } from '~/web/shared/markdown-editor/EditorBones';
import '~/web/shared/markdown-editor/assets/markdown-editor.css';

import { heightOf, useRememberedHeights } from '~/web/shared/remembered-heights';

import { aboutInstructions } from './instructions/about';
import { LIST_COUNTS, locationHeights } from './instructions/data';
import { useRememberedCount } from './remembered-counts';
import './assets/instructions.css';

const EditorBones: FC<{ name: string; previewed: boolean }> = ({ name, previewed }) => (
  <div className="markdown-editor" inert>
    <EditorBarBones label={name} previewing={previewed} />
    {previewed ? (
      <div className="markdown-editor-panel markdown-editor-preview">
        <Lines count={4} />
      </div>
    ) : (
      <div className="markdown-editor-panel">
        <ToolbarBones />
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

const GroupBones: FC<{ title: string; count: number; first: number; folder?: ReactNode }> = ({
  title,
  count,
  first,
  folder: directory,
}) => (
  <>
    <div className="instructions-list-head">
      <h3>{title}</h3>
      <Button className="button button-quiet instructions-new" isDisabled>
        New
      </Button>
    </div>
    {directory}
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

const ListBones: FC<{ inProject: boolean; folder: ReactNode }> = ({
  inProject,
  folder: directory,
}) => {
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
      <GroupBones title="Subagents" count={subagents} first={files} folder={directory} />
      <GroupBones title="Councils" count={councils} first={files + subagents} />
    </div>
  );
};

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

export const InstructionsSkeleton: FC<{ folder: ReactNode }> = ({ folder: directory }) => {
  const inProject = useSearch({ strict: false, select: (search) => Boolean(search.project) });
  const file = useSearch({ strict: false, select: (search) => search.file });
  const name = INSTRUCTIONS_NAMES.find((it) => it === file) ?? 'AGENTS.md';

  return (
    <div className="instructions-panes" {...skeleton('Loading instructions and subagents')}>
      <ListBones inProject={inProject} folder={directory} />
      <FileBones name={name} inProject={inProject} />
    </div>
  );
};
