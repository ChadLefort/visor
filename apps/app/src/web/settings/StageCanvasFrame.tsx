import { Button } from '@visor/ui/controls/controls';
import { Bone, skeleton } from '@visor/ui/feedback/Skeleton';
import { Maximize, Sparkles } from 'lucide-react';
import type { FC } from 'react';

import { ADD_NODE, canvasHeight, stagePlaces } from './stage-places';
import type { StageDraft } from './workflow-draft';
import './assets/stage-canvas.css';

type CanvasBarProps = {
  hintId?: string;
  onTidy?: () => void;
  onFit?: () => void;
  tidyDisabled?: boolean;
};

export const CanvasBar: FC<CanvasBarProps> = ({ hintId, onTidy, onFit, tidyDisabled = false }) => (
  <header className="stage-canvas-bar">
    <p id={hintId} className="stage-canvas-hint">
      Drag a stage&apos;s right handle to the next stage, or its top handle to an earlier one it can
      go back to. Drag a stage to move it. The stage&apos;s form below does the same.
    </p>
    <Button
      className="button button-quiet"
      isDisabled={!onTidy || tidyDisabled}
      data-vim-stop
      onPress={onTidy}
    >
      <Sparkles size={16} aria-hidden="true" />
      Tidy up
    </Button>
    <Button className="button button-quiet" isDisabled={!onFit} onPress={onFit} data-vim-stop>
      <Maximize size={16} aria-hidden="true" />
      Fit to view
    </Button>
  </header>
);

export const CanvasLegend: FC = () => (
  <ul className="stage-canvas-legend" aria-label="What the lines mean">
    <li>
      <svg aria-hidden="true" width="28" height="8" data-kind="next">
        <path d="M 1 4 L 20 4" />
        <path className="stage-line-head" d="M 27 4 L 19 0 L 19 8 Z" />
      </svg>
      Next stage
    </li>
    <li>
      <svg aria-hidden="true" width="28" height="8" data-kind="skip">
        <path d="M 1 4 L 27 4" />
      </svg>
      Can be left out
    </li>
    <li>
      <svg aria-hidden="true" width="28" height="8" data-kind="back">
        <path d="M 8 4 L 27 4" />
        <path className="stage-line-head" d="M 1 4 L 9 0 L 9 8 Z" />
      </svg>
      The picked stage can go back
    </li>
  </ul>
);

type StageCanvasSkeletonProps = {
  stages: readonly StageDraft[];
  width: number;
};

export const StageCanvasSkeleton: FC<StageCanvasSkeletonProps> = ({ stages, width }) => {
  const places = stagePlaces(stages, width);

  return (
    <section className="stage-canvas" {...skeleton('Loading the pipeline')}>
      <CanvasBar />
      <div className="stage-canvas-flow" style={{ height: canvasHeight(places) }}>
        <div className="stage-canvas-bones" aria-hidden="true">
          {[...stages.map((stage) => stage.id), ADD_NODE].map((id) => (
            <Bone key={id} width={56} height={56} className="bone-round" />
          ))}
        </div>
      </div>
      <CanvasLegend />
    </section>
  );
};
