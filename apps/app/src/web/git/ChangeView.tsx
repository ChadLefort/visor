import { PatchDiff, WorkerPoolContextProvider } from '@pierre/diffs/react';
import { useQuery } from '@tanstack/react-query';
import { DiffSkeleton } from '@visor/editor/code-view/DiffSkeleton';
import { HIGHLIGHT_OPTIONS, WORKER_OPTIONS } from '@visor/editor/code-view/pierre';
import { WorkerSyntaxTheme } from '@visor/editor/code-view/worker';
import type { GitAction, GitHunk, GitTarget } from '@visor/shared/git';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { useSyntaxTheme } from '@visor/ui/themes/syntax';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Minus, Plus, Undo2 } from 'lucide-react';
import { type FC, use, useState } from 'react';
import { Radio, RadioGroup } from 'react-aria-components';

import { ToolbarEnd } from '@/web/diff/toolbar-end';

import { useGitActions } from './git-actions';
import { fileDiffQuery, type GitSide } from './git-api';
import { GitDialogs } from './GitDialogs';
import { hunkPatches } from './hunk-patches';
import '@visor/editor/code-view/assets/diff.css';
import './assets/git.css';

type Layout = 'unified' | 'split';

type HunkBarProps = {
  path: string;
  side: GitSide;
  hunk: GitHunk;
  run: (action: GitAction) => unknown;
};

const HunkBar: FC<HunkBarProps> = ({ path, side, hunk, run }) => {
  const selection = { path, hunk: hunk.id };

  return (
    <div className="git-hunk-bar">
      <code>{hunk.header}</code>
      {side === 'unstaged' && (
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

type ChangeBarProps = {
  path: string;
  side: GitSide;
  onSide: (side: GitSide) => void;
  layout: Layout;
  onLayout: (layout: Layout) => void;
  run: (action: GitAction) => unknown;
};

const ChangeBar: FC<ChangeBarProps> = ({ path, side, onSide, layout, onLayout, run }) => (
  <header className="git-view-bar" role="toolbar" aria-label="Diff">
    <span className="mono">{path}</span>
    <RadioGroup
      aria-label="Side"
      orientation="horizontal"
      className="segmented"
      value={side}
      onChange={(next) => onSide(next === 'staged' ? 'staged' : 'unstaged')}
    >
      <Radio value="unstaged" className="segment">
        Unstaged
      </Radio>
      <Radio value="staged" className="segment">
        Staged
      </Radio>
    </RadioGroup>
    <RadioGroup
      aria-label="Layout"
      orientation="horizontal"
      className="segmented"
      value={layout}
      onChange={(next) => onLayout(next === 'split' ? 'split' : 'unified')}
    >
      <Radio value="unified" className="segment">
        Unified
      </Radio>
      <Radio value="split" className="segment">
        Split
      </Radio>
    </RadioGroup>
    <Button
      className="button"
      onPress={() =>
        run({
          kind: side === 'unstaged' ? 'stage' : 'unstage',
          selection: { paths: [path] },
        })
      }
    >
      {side === 'unstaged' ? 'Stage file' : 'Unstage file'}
    </Button>
    {use(ToolbarEnd)}
  </header>
);

type ChangeViewProps = {
  target: GitTarget;
  path: string;
  side: GitSide;
  onSide: (side: GitSide) => void;
  /** Hosted by an app whose own bar names the file, picks its side and stages it. */
  hosted?: boolean;
};

/** One changed file's staged or unstaged diff, a hunk at a time, each staged, unstaged or discarded. */
export const ChangeView: FC<ChangeViewProps> = ({ target, path, side, onSide, hosted }) => {
  const diff = useQuery(fileDiffQuery(target, path, side));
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
          path={path}
          side={side}
          onSide={onSide}
          layout={layout}
          onLayout={setLayout}
          run={actions.run}
        />
      )}
      <div className="git-change-hunks" tabIndex={-1} {...{ [VIM.pane]: true, [VIM.scroll]: true }}>
        {diff.isPending && <DiffSkeleton label="Reading the diff" />}
        {diff.error && (
          <ErrorNotice retry={() => void diff.refetch()}>{errorText(diff.error)}</ErrorNotice>
        )}
        {diff.data?.binary && (
          <p className="git-note">A binary file; there's nothing to show line by line.</p>
        )}
        {diff.data && !diff.data.binary && !patches.length && (
          <p className="git-note">Nothing {side} in this file.</p>
        )}
        <WorkerPoolContextProvider
          poolOptions={WORKER_OPTIONS}
          highlighterOptions={HIGHLIGHT_OPTIONS}
        >
          <WorkerSyntaxTheme />
          {diff.data?.hunks.map((hunk, index) => (
            <div key={hunk.id} className="git-hunk">
              <HunkBar path={path} side={side} hunk={hunk} run={actions.run} />
              {patches[index] && <PatchDiff patch={patches[index]} options={options} />}
            </div>
          ))}
        </WorkerPoolContextProvider>
      </div>
      <GitDialogs {...actions.dialogs} />
    </section>
  );
};
