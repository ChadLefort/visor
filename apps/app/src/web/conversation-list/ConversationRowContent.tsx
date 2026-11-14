import type { ReactNode, Ref } from 'react';

type ConversationRowContentProps = {
  header: ReactNode;
  summary: ReactNode;
  detail?: ReactNode;
  detailClassName?: string;
  title?: string;
  inlineHeader?: boolean;
  summaryRef?: Ref<HTMLSpanElement>;
};

/** The sidebar's row layout, with each feature supplying its own marks and wording. */
export const ConversationRowContent = ({
  header,
  summary,
  detail,
  detailClassName,
  title,
  inlineHeader,
  summaryRef,
}: ConversationRowContentProps) => {
  const Heading = inlineHeader ? 'span' : 'div';

  return (
    <>
      <Heading className="ticket-item-top">{header}</Heading>
      <span ref={summaryRef} className="ticket-summary" title={title}>
        {summary}
      </span>
      {detail && (
        <span className={`ticket-item-stage${detailClassName ? ` ${detailClassName}` : ''}`}>
          {detail}
        </span>
      )}
    </>
  );
};
