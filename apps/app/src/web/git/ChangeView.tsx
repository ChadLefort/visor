import { PatchDiff } from '@pierre/diffs/react';
import { useQuery } from '@tanstack/react-query';
import { DiffWorkerPool } from '@visor/editor/code-view/DiffWorkerPool';
import { changeOffers, SIDE_NAMES } from '@visor/shared/git/change-offers';
import { hunkAsPatch } from '@visor/shared/git/git';
import type { GitAction, GitHunk, GitTarget } from '@visor/shared/git/git';
import { errorText } from '@visor/ui/api';
import { SegmentToggle } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { useSyntaxTheme } from '@visor/ui/themes/syntax';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Minus, Plus, Undo2 } from 'lucide-react';
import { use, useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button, SharedElementTransition, Toolbar } from 'react-aria-components';

import type { GitLayout } from '~/web/code/phone-protocol';
import { ToolbarEnd } from '~/web/diff/toolbar-end';

import { useGitActions } from './git-actions';
import { fileDiffQuery, statusQuery } from './git-api';
import type { GitSide } from './git-api';
import { GitDialogs } from './GitDialogs';
import { HunkBones } from './GitViewBones';
import '@visor/editor/code-view/assets/diff.css';
import './assets/git.css';

type ChangeOffers = ReturnType<typeof changeOffers>;

type HunkBarProps = {
  side: GitSide;
  hunk: GitHunk;
  offers: ReturnType<ChangeOffers['hunk']>;
  run: (action: GitAction) => unknown;
};

const HunkBar: FC<HunkBarProps> = ({ side, hunk, offers, run }) => {
  if (!offers) {
    return (
      <div className="git-hunk-bar">
        <code>{hunk.header}</code>
      </div>
    );
  }

  const { stage, discard } = offers;

  return (
    <div className="git-hunk-bar">
      <code>{hunk.header}</code>
      {discard && (
        <Button className="button button-quiet" onPress={() => run(discard.action)}>
          <Undo2 size={14} aria-hidden="true" />
          Discard
        </Button>
      )}
      <Button className="button" onPress={() => run(stage.action)}>
        {side === 'unstaged' ? (
          <Plus size={14} aria-hidden="true" />
        ) : (
          <Minus size={14} aria-hidden="true" />
        )}
        {stage.label}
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

const LAYOUTS: Record<GitLayout, string> = { unified: 'Unified', split: 'Side by side' };

type ChangeBarProps = {
  offers: ChangeOffers;
  leading?: ReactNode;
  path: string;
  side: GitSide;
  onSide: (side: GitSide) => void;
  layout: GitLayout;
  onLayout: (layout: GitLayout) => void;
  run: (action: GitAction) => unknown;
};

const ChangeBar: FC<ChangeBarProps> = ({
  path,
  side,
  onSide,
  layout,
  onLayout,
  run,
  offers: { choosesSide, file },
  leading,
}) => (
  <Toolbar className="git-view-bar" aria-label="Diff">
    {leading}
    <span className="mono git-view-path" title={path}>
      {path}
    </span>
    {choosesSide && <Choice label="Side" value={side} choices={SIDE_NAMES} onChange={onSide} />}
    <Choice label="Diff layout" value={layout} choices={LAYOUTS} onChange={onLayout} />
    {file.discard && (
      <Button
        className="button button-quiet"
        onPress={() => file.discard && run(file.discard.action)}
      >
        <Undo2 size={14} aria-hidden="true" />
        Discard
      </Button>
    )}
    <Button className="button" onPress={() => run(file.stage.action)}>
      {file.stage.label}
    </Button>
    {use(ToolbarEnd)}
  </Toolbar>
);

type ChangeViewProps = {
  target: GitTarget;
  path: string;
  side: GitSide;
  onSide: (side: GitSide) => void;
  hosted?: { layout: GitLayout };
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
  const offers = changeOffers({ status, path, side });
  const actions = useGitActions(target);
  const [chosen, setLayout] = useState<GitLayout>('unified');
  const layout = hosted?.layout ?? chosen;
  const syntax = useSyntaxTheme();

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
          offers={offers}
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
        {diff.data && !diff.data.binary && !diff.data.hunks.length && (
          <p className="git-note">{offers.empty}</p>
        )}
        <DiffWorkerPool>
          {diff.data?.hunks.map((hunk) => (
            <div key={hunk.id} className="git-hunk">
              <HunkBar side={side} hunk={hunk} offers={offers.hunk(hunk.id)} run={actions.run} />
              <PatchDiff
                className="themed-diff"
                patch={hunkAsPatch(diff.data.head, hunk)}
                options={options}
              />
            </div>
          ))}
        </DiffWorkerPool>
      </div>
      <GitDialogs {...actions.dialogs} />
    </section>
  );
};
