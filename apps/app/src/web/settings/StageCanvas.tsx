import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import {
  type AriaLabelConfig,
  type FitViewOptions,
  type NodeChange,
  type OnConnectStart,
  ReactFlow,
  type ReactFlowProps,
  ReactFlowProvider,
  useReactFlow,
  type XYPosition,
} from '@xyflow/react';
import { Maximize, Sparkles } from 'lucide-react';
import {
  type FC,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import {
  ADD_NODE,
  CANVAS_MIN_WIDTH,
  type CanvasEdge,
  canvasEdges,
  canvasHeight,
  type CanvasNode,
  canvasNodes,
  connectedStages,
  readNodeChanges,
  stagePlaces,
  tabStop,
  withoutLine,
} from './stage-canvas';
import { AddNode, StageLine, StageNode } from './StageNode';
import { placeStages, type StageDraft, tidyStages } from './workflow-draft';
import '@xyflow/react/dist/base.css';
import './assets/stage-canvas.css';

const NODE_TYPES = { stage: StageNode, add: AddNode };
const EDGE_TYPES = { line: StageLine };

// Room above for the arcs over the first row, and never larger than the stages are drawn.
const FIT: FitViewOptions = {
  padding: { top: '132px', right: '24px', bottom: '24px', left: '24px' },
  maxZoom: 1,
  minZoom: 0.3,
};

// On load and after Tidy up the stages show at full size: the canvas grows with its rows rather
// than shrinking the text. Fit to view, pressed by hand, may zoom out.
const FIT_FULL_SIZE: FitViewOptions = { ...FIT, minZoom: 1 };

// React Flow's screen reader text, in Visor's words.
const ARIA_LABELS: Partial<AriaLabelConfig> = {
  // React Flow reads the "keyboard disabled" text when its keyboard support is on, and the other
  // when it's off.
  'node.a11yDescription.keyboardDisabled':
    'Press Enter to pick this stage. Once it is picked, the arrow keys move it.',
  'node.a11yDescription.default': 'Press Enter to pick this stage.',
  'node.a11yDescription.ariaLiveMessage': ({ direction }) => `Moved the stage ${direction}.`,
  'edge.a11yDescription.default': 'Press Delete to stop the picked stage going back here.',
  'handle.ariaLabel': 'Connection point',
};

// How the canvas takes the pointer and keys. Plain wheel and trackpad scrolling scroll the page;
// pinch, or Ctrl and the wheel, zoom. Keys that would fight Vim's or delete a stage are off: Remove
// stays in the form.
const VIEWPORT = {
  ariaLabelConfig: ARIA_LABELS,
  preventScrolling: false,
  zoomOnScroll: false,
  panOnScroll: false,
  zoomOnDoubleClick: false,
  deleteKeyCode: null,
  selectionKeyCode: null,
  multiSelectionKeyCode: null,
  panActivationKeyCode: null,
  zoomActivationKeyCode: null,
  nodeDragThreshold: 4,
  minZoom: FIT.minZoom,
  maxZoom: 1.5,
  proOptions: { hideAttribution: true },
} satisfies Partial<ReactFlowProps<CanvasNode, CanvasEdge>>;

// On a touch screen a swipe scrolls the page: the background doesn't pan and stages don't drag.
// The arrow keys, the form and Tidy up still move them, and the handles still draw connections.
const TOUCH = { panOnDrag: false, nodesDraggable: false } satisfies Partial<
  ReactFlowProps<CanvasNode, CanvasEdge>
>;

const COARSE_POINTER = '(pointer: coarse)';

const subscribeCoarse = (listener: () => void) => {
  const query = window.matchMedia(COARSE_POINTER);

  query.addEventListener('change', listener);

  return () => query.removeEventListener('change', listener);
};

const useCoarsePointer = () =>
  useSyncExternalStore(
    subscribeCoarse,
    () => window.matchMedia(COARSE_POINTER).matches,
    () => false,
  );

type PipelineProps = {
  stages: readonly StageDraft[];
  /** The stage the form below shows. */
  picked: string | undefined;
  onPick: (id: string) => void;
  setStages: (stages: StageDraft[]) => void;
  onAdd: () => void;
  disabled: boolean;
};

type FlowProps = PipelineProps & {
  places: ReadonlyMap<string, XYPosition>;
  fitRequest: number;
  width: number;
  /** A touch screen, where a swipe scrolls the page rather than pans or drags. */
  coarse: boolean;
};

type KeysOptions = Pick<PipelineProps, 'stages' | 'picked' | 'setStages'> & {
  edges: readonly CanvasEdge[];
  editable: boolean;
};

const canvasElement = (flow: Element | null | undefined, id: string) =>
  flow?.querySelector<HTMLElement | SVGElement>(
    id === ADD_NODE
      ? `.react-flow__node[data-id="${ADD_NODE}"] button`
      : `:is(.react-flow__node, .react-flow__edge)[data-id="${id}"]`,
  );

// The canvas's own keys: Tab through the stages with the picked one's ways back after it, and
// Delete or Backspace on a focused way back to remove it.
const useCanvasKeys = ({ stages, picked, edges, editable, setStages }: KeysOptions) => {
  const lines = edges.filter((edge) => edge.data?.kind === 'back').map((edge) => edge.id);

  // React Flow takes Escape on a stage as picking or letting go of it, which the canvas doesn't
  // want. Stopped here, in React's capture, Vim's window listener has already had it.
  const onKeyDownCapture = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target instanceof Element ? event.target : undefined;

    if (event.key === 'Escape' && target?.closest('.react-flow__node, .react-flow__edge'))
      event.stopPropagation();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target instanceof Element ? event.target : undefined;
    const flow = target?.closest('.react-flow');
    const from = target?.closest('[data-id]')?.getAttribute('data-id');

    if (event.key === 'Tab' && from) {
      const to = tabStop(stages, picked, lines, { from, back: event.shiftKey });

      if (!to) return;

      event.preventDefault();
      canvasElement(flow, to)?.focus();

      return;
    }

    if (event.key !== 'Delete' && event.key !== 'Backspace') return;

    const edge = edges.find((each) => each.id === from);
    const rest = edge && editable ? withoutLine(stages, edge) : undefined;

    if (!rest || !picked) return;

    event.preventDefault();
    setStages(rest);
    canvasElement(flow, picked)?.focus();
  };

  return { onKeyDown, onKeyDownCapture };
};

// The canvas itself. Nodes and lines come from the form's stages; only a node being dragged, and
// the sizes React Flow measures, live here.
const Flow: FC<FlowProps> = ({ stages, picked, onPick, setStages, onAdd, disabled, ...view }) => {
  const { places, fitRequest, width, coarse } = view;
  const { fitView } = useReactFlow<CanvasNode, CanvasEdge>();
  const [dragged, setDragged] = useState<ReadonlyMap<string, XYPosition>>(new Map());

  const [measured, setMeasured] = useState<ReadonlyMap<string, { width: number; height: number }>>(
    new Map(),
  );

  const [chosenLine, setChosenLine] = useState<string>();
  const editable = !disabled;
  const order = stages.map((stage) => stage.id).join(' ');

  const nodes = canvasNodes(stages, picked, { places, editable, onAdd }).map((node) => {
    const size = measured.get(node.id);
    const position = dragged.get(node.id) ?? node.position;

    // React Flow's dragging library holds a touch that starts on a stage even with dragging off,
    // unless the stage says it doesn't drag.
    const touch = coarse && node.type === 'stage' ? { className: 'nodrag' } : {};

    return { ...node, ...touch, position, ...(size ? { measured: size } : {}) };
  });

  const edges = canvasEdges(stages, picked, editable).map((edge) =>
    edge.id === chosenLine ? { ...edge, selected: true } : edge,
  );

  // Fitted on load, when the stages or the width change, and after Tidy up; never after a drag.
  useEffect(() => {
    void fitView(FIT_FULL_SIZE);
  }, [fitView, width, order, fitRequest]);

  // A drag that ends keeps the stage there, and every other stage where it's drawn, so the layout
  // the owner sees is the one that saves.
  const keep = (moved: ReadonlyMap<string, XYPosition>) => {
    const all = new Map([...places, ...moved]);

    setStages(placeStages(stages, all));
    setDragged(new Map());
  };

  const onNodesChange = (changes: NodeChange<CanvasNode>[]) => {
    const { sizes, moving, ended, picked: chosen } = readNodeChanges(changes);

    if (sizes.size) setMeasured(new Map([...measured, ...sizes]));

    if (chosen) onPick(chosen);

    if (ended.size) keep(ended);
    else if (moving.size) setDragged(new Map([...dragged, ...moving]));
  };

  const onConnectStart: OnConnectStart = (_event, { nodeId }) => {
    if (nodeId) onPick(nodeId);
  };

  const keys = useCanvasKeys({ stages, picked, edges, editable, setStages });

  return (
    <ReactFlow<CanvasNode, CanvasEdge>
      nodes={nodes}
      edges={edges}
      nodeTypes={NODE_TYPES}
      edgeTypes={EDGE_TYPES}
      onNodesChange={onNodesChange}
      onEdgesChange={(changes) => {
        for (const change of changes)
          if (change.type === 'select') setChosenLine(change.selected ? change.id : undefined);
      }}
      onConnectStart={onConnectStart}
      onConnect={(connection) => {
        const connected = connectedStages(stages, connection);

        if (connected) setStages(connected);
      }}
      isValidConnection={(connection) => connectedStages(stages, connection) !== undefined}
      {...keys}
      nodesConnectable={editable}
      nodesDraggable={editable}
      {...VIEWPORT}
      {...(coarse ? TOUCH : {})}
    />
  );
};

const Legend: FC = () => (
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

type SectionProps = PipelineProps & { width: number; error?: string };

// The canvas with its hint, Tidy up and fit above, and the legend below.
const CanvasSection: FC<SectionProps> = ({ width, error, ...props }) => {
  const { stages, setStages, disabled } = props;
  const { fitView } = useReactFlow();
  const [fitRequest, setFitRequest] = useState(0);
  const hintId = useId();
  const places = stagePlaces(stages, width);
  const coarse = useCoarsePointer();

  return (
    <section
      className="stage-canvas"
      data-coarse={coarse ? '' : undefined}
      aria-label="Pipeline"
      aria-describedby={hintId}
      data-setting-id="stages.list"
      // A pane of its own, so Ctrl+J and Ctrl+K step between the file actions, the stages and the
      // picked stage's form, whose Markdown editor would otherwise keep every key.
      data-vim-pane
    >
      <header className="stage-canvas-bar">
        <p id={hintId} className="stage-canvas-hint">
          Drag from a stage&apos;s right handle onto the stage that comes next, or from its top
          handle onto an earlier stage it can go back to. Drag a stage to move it. The stage&apos;s
          form below does the same.
        </p>
        <Button
          className="button button-quiet"
          isDisabled={disabled || stages.every((stage) => !stage.position)}
          data-vim-stop
          onPress={() => {
            setStages(tidyStages(stages));
            setFitRequest((count) => count + 1);
          }}
        >
          <Sparkles size={16} aria-hidden="true" />
          Tidy up
        </Button>
        <Button className="button button-quiet" onPress={() => void fitView(FIT)} data-vim-stop>
          <Maximize size={16} aria-hidden="true" />
          Fit to view
        </Button>
      </header>
      <div className="stage-canvas-flow" style={{ height: canvasHeight(places) }}>
        <Flow {...props} places={places} fitRequest={fitRequest} width={width} coarse={coarse} />
      </div>
      <Legend />
      {error && <ErrorNotice>{error}</ErrorNotice>}
    </section>
  );
};

type StageCanvasProps = PipelineProps & {
  /** Why the stages as a whole can't save, like none of them running. */
  error?: string;
  /** What shows where the canvas can't be drawn: too narrow for a row, or a page with no layout. */
  fallback: ReactNode;
};

// The width the canvas has to lay the rail out in, read before the first paint and on resizes.
const useWidth = () => {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const node = frame.current;

    if (!node) return;

    const read = () => setWidth(node.getBoundingClientRect().width);

    read();

    if (typeof ResizeObserver !== 'function') return;

    const observer = new ResizeObserver(read);

    observer.observe(node);

    return () => observer.disconnect();
  }, []);

  return [width, frame] as const;
};

/**
 * The stages as connected circles in the order they run, where there's room for six to a row, and
 * the list where there isn't, following the width as the window or the Settings sidebar changes.
 * Picking, connecting by drag and moving a stage all edit the form's stages, so Save, Discard and
 * the form's own errors work as they do for the list.
 */
export const StageCanvas: FC<StageCanvasProps> = ({ fallback, ...props }) => {
  const [width, frame] = useWidth();

  return (
    <div ref={frame} className="stage-canvas-frame">
      {width >= CANVAS_MIN_WIDTH ? (
        <ReactFlowProvider>
          <CanvasSection {...props} width={width} />
        </ReactFlowProvider>
      ) : (
        fallback
      )}
    </div>
  );
};
