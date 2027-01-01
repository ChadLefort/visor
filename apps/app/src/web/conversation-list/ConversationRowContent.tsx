import type { FC, ReactNode, Ref } from 'react';

import './assets/row.css';

type ConversationRowContentProps = {
  mark?: ReactNode;
  title: ReactNode;
  titleRef?: Ref<HTMLSpanElement>;
  tip?: string;
  about?: ReactNode;
  note?: ReactNode;
  children?: ReactNode;
};

export const ConversationRowContent: FC<ConversationRowContentProps> = ({
  mark,
  title,
  titleRef,
  tip,
  about,
  note,
  children,
}) => (
  <>
    <span className="row-mark">{mark}</span>
    <span className="row-text">
      <span ref={titleRef} className="ticket-summary" title={tip}>
        {title}
      </span>
      {about && <span className="row-about">{about}</span>}
    </span>
    {children}
    {note && <span className="row-note mono">{note}</span>}
  </>
);
