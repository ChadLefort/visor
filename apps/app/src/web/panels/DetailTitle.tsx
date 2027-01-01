import { Bone } from '@visor/ui/feedback/Skeleton';
import type { FC, ReactNode } from 'react';

import { PageTitle } from './PageBar';
import './assets/page-bar.css';
import './assets/page-skeletons.css';

type DetailTitleProps = {
  id: string;
  title?: ReactNode;
  loading?: boolean;
  children: ReactNode;
};

export const DetailTitle: FC<DetailTitleProps> = ({ id, title, loading, children }) => (
  <PageTitle>
    <div className="detail-title">
      <nav className="page-crumbs" aria-label="Breadcrumbs">
        {children}
      </nav>
      {title && <h1 id={id}>{title}</h1>}
      {!title && loading && (
        <h1 id={id} className="bone-lines">
          <Bone width="14em" />
          <Bone width="8em" className="bone-phone-line" />
        </h1>
      )}
    </div>
  </PageTitle>
);
