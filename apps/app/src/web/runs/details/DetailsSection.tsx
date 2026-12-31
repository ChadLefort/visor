import { useId } from 'react';
import type { FC, ReactNode } from 'react';

import type { DetailsSectionId } from '~/web/runs/run-shape';

type DetailsSectionProps = {
  id: DetailsSectionId;
  title: string;
  accessory?: ReactNode;
  children: ReactNode;
};

export const DetailsSection: FC<DetailsSectionProps> = ({ id, title, accessory, children }) => {
  const titleId = useId();

  return (
    <section className="details-section" aria-labelledby={titleId} data-details-section={id}>
      <header className="details-heading">
        <h2 id={titleId}>{title}</h2>
        {accessory}
      </header>
      {children}
    </section>
  );
};
