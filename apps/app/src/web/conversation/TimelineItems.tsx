import type { TicketStage } from '@visor/shared/chats/ticket';
import type { LiveTool, Message } from '@visor/shared/chats/transcript';
import { batchState, timelineItems } from '@visor/shared/transcript/tool-batches';
import { Fragment, useMemo } from 'react';
import type { ReactNode } from 'react';

import { RunSteps } from './tools/RunSteps';
import { ToolBatch } from './tools/ToolBatch';

type TimelineItem = ReturnType<typeof timelineItems>[number];

type TimelineMessage = Extract<TimelineItem, { type: 'message' }>;

type TimelineItemsProps = {
  messages: Message[];
  tools: LiveTool[];
  running: boolean;
  streaming: boolean;
  stages?: readonly TicketStage[];
  renderMessage: (item: TimelineMessage) => ReactNode;
  keyOf?: (message: Message) => string;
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
  // oxlint-disable-next-line visor/comments -- the React Compiler joins the rows with the list they end up in
  // The compiler would make every row again whenever `trailing` changes, which it does as it streams.
  const rows = useMemo(() => {
    const row = (item: TimelineItem, last: boolean): ReactNode => {
      if (item.type === 'run') {
        return (
          <RunSteps key={item.key} run={item} running={running} streaming={streaming}>
            {item.items.map((inner, at) => row(inner, !item.ended && at === item.items.length - 1))}
          </RunSteps>
        );
      }

      return item.type === 'batch' ? (
        <ToolBatch
          key={item.key}
          calls={item.calls}
          stages={stages}
          {...batchState(item.calls, { last, running, streaming })}
        />
      ) : (
        <Fragment key={keyOf?.(item.message) ?? item.message.id}>{renderMessage(item)}</Fragment>
      );
    };

    const items = timelineItems(messages, tools);

    return items.map((item, position) => row(item, position === items.length - 1));
  }, [messages, tools, running, streaming, stages, renderMessage, keyOf]);

  return (
    <>
      {[
        ...rows,
        ...(trailing ?? []).map((item) => <Fragment key={item.key}>{item.node}</Fragment>),
      ]}
    </>
  );
};
