import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { ReactFlow, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import type {
  AriaLabelConfig,
  EdgeChangeset,
  FitViewOptions,
  NodeChangeset,
  OnConnectStart,
  ReactFlowProps,
  XYPosition,
} from '@xyflow/react';
import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import type { FC, KeyboardEvent } from 'react';

import {
  canvasEdges,
  canvasNodes,
  connectedStages,
  readNodeChanges,
  tabStop,
  withoutLine,
} from './stage-canvas';
import type { CanvasEdge, CanvasNode } from './stage-canvas';
import { ADD_NODE, canvasHeight, stagePlaces } from './stage-places';
import { CanvasBar, CanvasLegend } from './StageCanvasFrame';
import { AddNode, StageLine, StageNode } from './StageNode';
import { placeStages, tidyStages } from './workflow-draft';
import type { StageDraft } from './workflow-draft';
import '@xyflow/react/dist/base.css';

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

const useCanvasKeys = ({ stages, picked, edges, editable, setStages }: KeysOptions) => {
  const lines = edges.filter((edge) => edge.data?.kind === 'back').map((edge) => edge.id);

  // React Flow takes Escape on a stage as picking or letting go of it, which the canvas doesn't
  // want. Stopped here, in React's capture, Vim's window listener has already had it.
  const onKeyDownCapture = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target instanceof Element ? event.target : undefined;

    if (event.key === 'Escape' && target?.closest('.react-flow__node, .react-flow__edge')) {
      event.stopPropagation();
    }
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

const useFlowGraph = ({
  stages,
  picked,
  onPick,
  setStages,
  onAdd,
  disabled,
  places,
  coarse,
}: FlowProps) => {
  const [dragged, setDragged] = useState<ReadonlyMap<string, XYPosition>>(new Map());

  const [measured, setMeasured] = useState<ReadonlyMap<string, { width: number; height: number }>>(
    new Map(),
  );

  const [chosenLine, setChosenLine] = useState<string>();
  const editable = !disabled;

  const nodes = canvasNodes(stages, picked, { places, editable, onAdd }).map((node) => {
    const size = measured.get(node.id);
    const position = dragged.get(node.id) ?? node.position;

    // React Flow's dragging library holds a touch that starts on a stage even with dragging off,
    // unless the stage says it doesn't drag.
    const touch = coarse && node.type === 'stage' ? { className: 'nodrag' } : {};

    return { ...node, ...touch, position, ...(size ? { measured: size } : {}) };
  });

  const edges = canvasEdges(
    stages,
    picked,
    editable,
    new Map(nodes.map((node) => [node.id, node.position])),
  ).map((edge) => (edge.id === chosenLine ? { ...edge, selected: true } : edge));

  const keep = (moved: ReadonlyMap<string, XYPosition>) => {
    setStages(placeStages(stages, new Map([...places, ...moved])));
    setDragged(new Map());
  };

  const onNodesChange = (changes: NodeChangeset<CanvasNode>) => {
    const { sizes, moving, ended, picked: chosen } = readNodeChanges(changes);

    if (sizes.size) setMeasured(new Map([...measured, ...sizes]));

    if (chosen) onPick(chosen);

    if (ended.size) keep(ended);
    else if (moving.size) setDragged(new Map([...dragged, ...moving]));
  };

  const onEdgesChange = (changes: EdgeChangeset<CanvasEdge>) => {
    for (const change of changes) {
      if (change.type === 'select') setChosenLine(change.selected ? change.id : undefined);
    }
  };

  return { nodes, edges, editable, onNodesChange, onEdgesChange };
};

const Flow: FC<FlowProps> = (props) => {
  const { stages, picked, onPick, setStages, fitRequest, width, coarse } = props;
  const { fitView } = useReactFlow<CanvasNode, CanvasEdge>();
  const { nodes, edges, editable, onNodesChange, onEdgesChange } = useFlowGraph(props);
  const order = stages.map((stage) => stage.id).join(' ');

  useEffect(() => {
    void fitView(FIT_FULL_SIZE);
  }, [fitView, width, order, fitRequest]);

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
      onEdgesChange={onEdgesChange}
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

type SectionProps = PipelineProps & { width: number; error?: string };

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
      <CanvasBar
        hintId={hintId}
        tidyDisabled={disabled || stages.every((stage) => !stage.position)}
        onTidy={() => {
          setStages(tidyStages(stages));
          setFitRequest((count) => count + 1);
        }}
        onFit={() => void fitView(FIT)}
      />
      <div className="stage-canvas-flow" style={{ height: canvasHeight(places) }}>
        <Flow {...props} places={places} fitRequest={fitRequest} width={width} coarse={coarse} />
      </div>
      <CanvasLegend />
      {error && <ErrorNotice>{error}</ErrorNotice>}
    </section>
  );
};

type StageCanvasProps = PipelineProps & {
  error?: string;
  width: number;
};

export const StageCanvas: FC<StageCanvasProps> = (props) => (
  <ReactFlowProvider>
    <CanvasSection {...props} />
  </ReactFlowProvider>
);
