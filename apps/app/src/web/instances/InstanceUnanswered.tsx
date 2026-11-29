import type { FC, ReactNode } from 'react';

import './assets/instances.css';

export const InstanceUnanswered: FC<{ name: string | undefined }> = ({ name }) =>
  name ? (
    <span className="instance-unanswered" role="status">
      {name} isn&apos;t answering.
    </span>
  ) : null;

type UnansweredBesideProps = { name: string | undefined; children: ReactNode };

export const UnansweredBeside: FC<UnansweredBesideProps> = ({ name, children }) => (
  <span className="unanswered-beside">
    {children}
    <InstanceUnanswered name={name} />
  </span>
);
