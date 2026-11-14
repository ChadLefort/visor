import type { FC, ReactNode } from 'react';

import './assets/instances.css';

/**
 * Says which instance didn't answer when something was opened there; nothing until one hasn't. A
 * span, so it can sit inside a line of text too, like a conversation's title.
 */
export const InstanceUnanswered: FC<{ name: string | undefined }> = ({ name }) =>
  name ? (
    <span className="instance-unanswered" role="status">
      {name} isn&apos;t answering.
    </span>
  ) : null;

type UnansweredBesideProps = { name: string | undefined; children: ReactNode };

/** The same, on the line of the control it opened from, like a menu's button that closes. */
export const UnansweredBeside: FC<UnansweredBesideProps> = ({ name, children }) => (
  <span className="unanswered-beside">
    {children}
    <InstanceUnanswered name={name} />
  </span>
);
