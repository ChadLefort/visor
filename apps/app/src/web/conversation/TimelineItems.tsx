import type { LiveTool, Message, TicketStage } from '@visor/shared/types';
import { Fragment, type ReactNode } from 'react';

import { batchState, timelineItems } from './tools/tool-batches';
import { ToolBatch } from './tools/ToolBatch';

type TimelineMessage = Extract<ReturnType<typeof timelineItems>[number], { type: 'message' }>;

type TimelineItemsProps = {
  messages: Message[];
  tools: LiveTool[];
  running: boolean;
  /** A reply is streaming in, which the caller shows after these. */
  streaming: boolean;
  /** The ticket's stages, which name the stage a stage tool's call is about. */
  stages?: readonly TicketStage[];
  renderMessage: (item: TimelineMessage) => ReactNode;
  /** A message's key, for one that keeps the key it had while it streamed. */
  keyOf?: (message: Message) => string;
  /** What's streaming in, after the rest in the same list, so each keeps its place as it lands. */
  trailing?: readonly { key: string; node: ReactNode }[];
};

export const TimelineItems = ({
  messages,
  tools,
  running,
  streaming,
  stages,
  renderMessage,
  keyOf,
  trailing,
}: TimelineItemsProps) => {
  const items = timelineItems(messages, tools);

  return (
    <>
      {[
        ...items.map((item, position) =>
          item.type === 'batch' ? (
            <ToolBatch
              key={item.key}
              calls={item.calls}
              stages={stages}
              {...batchState(item.calls, {
                last: position === items.length - 1,
                running,
                streaming,
              })}
            />
          ) : (
            <Fragment key={keyOf?.(item.message) ?? item.message.id}>
              {renderMessage(item)}
            </Fragment>
          ),
        ),
        ...(trailing ?? []).map((item) => <Fragment key={item.key}>{item.node}</Fragment>),
      ]}
    </>
  );
};
