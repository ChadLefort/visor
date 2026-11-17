import { Button } from '@visor/ui/controls';
import {
  BaseEdge,
  type EdgeProps,
  Handle,
  type NodeProps,
  Position,
  useConnection,
} from '@xyflow/react';
import { Plus } from 'lucide-react';
import type { FC } from 'react';

import {
  type AddNodeType,
  type CanvasEdge,
  HANDLE,
  linePath,
  type StageNodeType,
} from './stage-canvas';

// Where a line drawn now would land on this stage: somewhere it can go, or somewhere refused. React
// Flow only calls a landing invalid near a handle's middle, so anything short of valid is refused.
const useLanding = (id: string) =>
  useConnection((connection) => {
    if (!connection.inProgress || connection.toNode?.id !== id) return undefined;

    return connection.isValid === true ? 'allowed' : 'refused';
  });

const useConnecting = () => useConnection((connection) => connection.inProgress);

type StageHandlesProps = { isConnectable: boolean; canGoBack: boolean };

// The circle's handles: the ones only lines anchor to, and next and back, which the picked stage
// draws its connections from.
const StageHandles: FC<StageHandlesProps> = ({ isConnectable, canGoBack }) => (
  <>
    <Handle
      type="target"
      id={HANDLE.in}
      position={Position.Left}
      className="stage-node-anchor"
      isConnectable={false}
      aria-hidden="true"
    />
    <Handle
      type="target"
      id={HANDLE.topIn}
      position={Position.Top}
      className="stage-node-anchor"
      isConnectable={false}
      aria-hidden="true"
    />
    <Handle
      type="source"
      id={HANDLE.top}
      position={Position.Top}
      className="stage-node-anchor"
      isConnectable={false}
      aria-hidden="true"
    />
    <Handle
      type="source"
      id={HANDLE.next}
      position={Position.Right}
      className="stage-node-handle stage-node-next"
      isConnectable={isConnectable}
      title="Drag to the stage that comes next"
      aria-hidden="true"
    />
    <Handle
      type="source"
      id={HANDLE.back}
      position={Position.Top}
      className="stage-node-handle stage-node-back"
      isConnectable={isConnectable && canGoBack}
      data-off={canGoBack ? undefined : ''}
      title="Drag to an earlier stage this one can go back to"
      aria-hidden="true"
    />
  </>
);

/**
 * A stage on the canvas, as the site's factory rail draws one: its place in the order in a circle,
 * its name beneath, then its tags. The picked stage shows the handles that draw its connections.
 */
export const StageNode: FC<NodeProps<StageNodeType>> = ({ id, data, selected, isConnectable }) => {
  const landing = useLanding(id);
  const connecting = useConnecting();

  return (
    <div
      className="stage-node"
      data-off={data.off ? '' : undefined}
      data-landing={landing}
      data-connecting={connecting ? '' : undefined}
    >
      {/* The way through the fork this stage starts; its accessible name says so already. */}
      {data.lane && (
        <span className="stage-node-lane" aria-hidden="true">
          {data.lane}
        </span>
      )}
      <span className="stage-node-circle" data-picked={selected ? '' : undefined}>
        {data.number}
        <StageHandles isConnectable={isConnectable} canGoBack={data.canGoBack} />
      </span>
      <span className="stage-node-name">{data.label}</span>
      {data.tags.length > 0 && (
        <span className="stage-node-tags">
          {data.tags.map((tag) => (
            <span key={tag.label} className="stage-node-tag" data-kind={tag.kind}>
              {tag.label}
            </span>
          ))}
        </span>
      )}
      {/* Last, so it's on top while a line is drawn. */}
      <Handle
        type="target"
        id={HANDLE.drop}
        position={Position.Top}
        className="stage-node-drop"
        isConnectableStart={false}
        aria-hidden="true"
      />
    </div>
  );
};

/** The dashed circle after the last stage, which adds one at the end. */
export const AddNode: FC<NodeProps<AddNodeType>> = ({ data }) => (
  <Button
    className="stage-node stage-node-add"
    isDisabled={data.disabled}
    onPress={data.onAdd}
    data-vim-item
  >
    <span className="stage-node-circle">
      <Plus size={20} aria-hidden="true" />
    </span>
    <span className="stage-node-name">Add stage</span>
  </Button>
);

/** One of the canvas's three kinds of line, with its arrowhead. */
export const StageLine: FC<EdgeProps<CanvasEdge>> = ({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  data,
}) => {
  const kind = data?.kind ?? 'next';

  const { path, head } = linePath(kind, { sourceX, sourceY, targetX, targetY }, data?.lift ?? 0, {
    forked: data?.forked,
    rise: data?.rise,
  });

  return (
    <>
      <BaseEdge id={id} path={path} interactionWidth={kind === 'back' ? 16 : 0} />
      <path className="stage-line-head" d={head} />
    </>
  );
};
