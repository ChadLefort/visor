import { Button } from '@visor/ui/controls';
import { Bone, skeleton } from '@visor/ui/Skeleton';
import { Maximize, Sparkles } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import { ADD_NODE, CANVAS_MIN_WIDTH, canvasHeight, stagePlaces } from './stage-places';
import { useFrameWidth } from './useFrameWidth';
import type { StageDraft } from './workflow-draft';
import './assets/stage-canvas.css';

// The canvas's frame, bar and legend, apart from React Flow, so its place is kept while that loads.

type CanvasBarProps = {
  hintId?: string;
  /** Left out while the canvas loads, when neither button does anything yet. */
  onTidy?: () => void;
  onFit?: () => void;
  tidyDisabled?: boolean;
};

/** The hint, Tidy up and Fit to view above the canvas. */
export const CanvasBar: FC<CanvasBarProps> = ({ hintId, onTidy, onFit, tidyDisabled = false }) => (
  <header className="stage-canvas-bar">
    <p id={hintId} className="stage-canvas-hint">
      Drag from a stage&apos;s right handle onto the stage that comes next, or from its top handle
      onto an earlier stage it can go back to. Drag a stage to move it. The stage&apos;s form below
      does the same.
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
  /** What shows where the canvas won't be drawn, as the canvas itself does. */
  fallback: ReactNode;
};

/**
 * The canvas's place while React Flow loads: its frame at the height the stages will take, with
 * a circle for each where the rail starts, and the list where the canvas won't be drawn.
 */
export const StageCanvasSkeleton: FC<StageCanvasSkeletonProps> = ({ stages, fallback }) => {
  const [width, frame] = useFrameWidth();
  const places = stagePlaces(stages, width);

  return (
    <div ref={frame} className="stage-canvas-frame">
      {width >= CANVAS_MIN_WIDTH ? (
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
      ) : (
        fallback
      )}
    </div>
  );
};
