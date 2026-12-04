import { PatchDiff } from '@pierre/diffs/react';
import { useQuery } from '@tanstack/react-query';
import { DiffWorkerPool } from '@visor/editor/code-view/DiffWorkerPool';
import type { GitAction, GitHunk, GitTarget } from '@visor/shared/git/git';
import { errorText } from '@visor/ui/api';
import { Button, SegmentToggle } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { useSyntaxTheme } from '@visor/ui/themes/syntax';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Minus, Plus, Undo2 } from 'lucide-react';
import { use, useState } from 'react';
import type { FC, ReactNode } from 'react';
import { SharedElementTransition, Toolbar } from 'react-aria-components';

import { ToolbarEnd } from '~/web/diff/toolbar-end';

import { useGitActions } from './git-actions';
import { fileDiffQuery, statusQuery } from './git-api';
import type { GitSide } from './git-api';
import { GitDialogs } from './GitDialogs';
import { HunkBones } from './GitViewBones';
import { hunkPatches } from './hunk-patches';
import '@visor/editor/code-view/assets/diff.css';
import './assets/git.css';

type Layout = 'unified' | 'split';

type HunkBarProps = {
  path: string;
  side: GitSide;
  hunk: GitHunk;
  run: (action: GitAction) => unknown;
  conflicted: boolean;
  untracked: boolean;
};

const HunkBar: FC<HunkBarProps> = ({ path, side, hunk, run, conflicted, untracked }) => {
  const selection = { path, hunk: hunk.id };

  if (conflicted) {
    return (
      <div className="git-hunk-bar">
        <code>{hunk.header}</code>
      </div>
    );
  }

  return (
    <div className="git-hunk-bar">
      <code>{hunk.header}</code>
      {side === 'unstaged' && !untracked && (
        <Button className="button button-quiet" onPress={() => run({ kind: 'discard', selection })}>
          <Undo2 size={14} aria-hidden="true" />
          Discard
        </Button>
      )}
      <Button
        className="button"
        onPress={() => run({ kind: side === 'unstaged' ? 'stage' : 'unstage', selection })}
      >
        {side === 'unstaged' ? (
          <Plus size={14} aria-hidden="true" />
        ) : (
          <Minus size={14} aria-hidden="true" />
        )}
        {side === 'unstaged' ? 'Stage hunk' : 'Unstage hunk'}
      </Button>
    </div>
  );
};

type ChoiceProps<Id extends string> = {
  label: string;
  value: Id;
  choices: Record<Id, string>;
  onChange: (value: Id) => void;
};

const Choice = <Id extends string>({ label, value, choices, onChange }: ChoiceProps<Id>) => {
  const ids = Object.keys(choices).filter((id): id is Id => id in choices);

  return (
    <SharedElementTransition>
      <div className="diff-layout-buttons" role="group" aria-label={label}>
        {ids.map((id) => (
          <SegmentToggle key={id} isSelected={value === id} onChange={() => onChange(id)}>
            {choices[id]}
          </SegmentToggle>
        ))}
      </div>
    </SharedElementTransition>
  );
};

const SIDES: Record<GitSide, string> = { unstaged: 'Unstaged', staged: 'Staged' };

const LAYOUTS: Record<Layout, string> = { unified: 'Unified', split: 'Side by side' };

type ChangeBarProps = {
  conflicted: boolean;
  untracked: boolean;
  showSideChoice: boolean;
  leading?: ReactNode;
  path: string;
  side: GitSide;
  onSide: (side: GitSide) => void;
  layout: Layout;
  onLayout: (layout: Layout) => void;
  run: (action: GitAction) => unknown;
};

const ChangeBar: FC<ChangeBarProps> = ({
  path,
  side,
  onSide,
  layout,
  onLayout,
  run,
  conflicted,
  untracked,
  showSideChoice,
  leading,
}) => (
  <Toolbar className="git-view-bar" aria-label="Diff">
    {leading}
    <span className="mono git-view-path" title={path}>
      {path}
    </span>
    {showSideChoice && <Choice label="Side" value={side} choices={SIDES} onChange={onSide} />}
    <Choice label="Diff layout" value={layout} choices={LAYOUTS} onChange={onLayout} />
    {untracked && side === 'unstaged' && (
      <Button
        className="button button-quiet"
        onPress={() => run({ kind: 'discard', selection: { paths: [path] } })}
      >
        <Undo2 size={14} aria-hidden="true" />
        Discard
      </Button>
    )}
    <Button
      className="button"
      onPress={() =>
        run({
          kind: side === 'unstaged' ? 'stage' : 'unstage',
          selection: { paths: [path] },
        })
      }
    >
      {/* Staging a file a merge or rebase stopped on tells Git it's resolved. */}
      {conflicted ? 'Mark resolved' : side === 'unstaged' ? 'Stage file' : 'Unstage file'}
    </Button>
    {use(ToolbarEnd)}
  </Toolbar>
);

type ChangeViewProps = {
  target: GitTarget;
  path: string;
  side: GitSide;
  onSide: (side: GitSide) => void;
  hosted?: boolean;
  leading?: ReactNode;
};

export const ChangeView: FC<ChangeViewProps> = ({
  target,
  path,
  side,
  onSide,
  hosted,
  leading,
}) => {
  const diff = useQuery(fileDiffQuery(target, path, side));
  const status = useQuery(statusQuery(target)).data;
  const unstagedChange = status?.unstaged.find((file) => file.path === path)?.change;
  const conflicted = unstagedChange === 'conflicted';
  const untracked = unstagedChange === 'untracked';
  const staged = Boolean(status?.staged.some((file) => file.path === path));

  const actions = useGitActions(target);
  const [layout, setLayout] = useState<Layout>('unified');
  const syntax = useSyntaxTheme();
  const patches = diff.data ? hunkPatches(diff.data.patch) : [];

  const options = {
    ...syntax,
    diffStyle: layout,
    overflow: 'wrap',
    diffIndicators: 'classic',
    disableFileHeader: true,
  } as const;

  return (
    <section className="git-change-view" aria-label={`${path}, ${side}`}>
      {!hosted && (
        <ChangeBar
          conflicted={conflicted}
          untracked={untracked}
          showSideChoice={!conflicted && (!untracked || staged)}
          leading={leading}
          path={path}
          side={side}
          onSide={onSide}
          layout={layout}
          onLayout={setLayout}
          run={actions.run}
        />
      )}
      <div className="git-change-hunks" tabIndex={-1} {...{ [VIM.pane]: true, [VIM.scroll]: true }}>
        {diff.isPending && <HunkBones />}
        {diff.error && (
          <ErrorNotice retry={() => void diff.refetch()}>{errorText(diff.error)}</ErrorNotice>
        )}
        {diff.data?.binary && (
          <p className="git-note">A binary file; there's nothing to show line by line.</p>
        )}
        {diff.data && !diff.data.binary && !patches.length && (
          <p className="git-note">
            {untracked && side === 'unstaged'
              ? 'This untracked file is empty.'
              : `Nothing ${side} in this file.`}
          </p>
        )}
        <DiffWorkerPool>
          {diff.data?.hunks.map((hunk, index) => (
            <div key={hunk.id} className="git-hunk">
              <HunkBar
                path={path}
                side={side}
                hunk={hunk}
                run={actions.run}
                conflicted={conflicted}
                untracked={untracked}
              />
              {patches[index] && (
                <PatchDiff className="themed-diff" patch={patches[index]} options={options} />
              )}
            </div>
          ))}
        </DiffWorkerPool>
      </div>
      <GitDialogs {...actions.dialogs} />
    </section>
  );
};
