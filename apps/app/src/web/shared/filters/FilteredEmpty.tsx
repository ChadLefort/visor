import type { FC } from 'react';

export const FilteredEmpty: FC<{ what: string }> = ({ what }) => (
  <div className="filtered-empty" role="status">
    <p>No {what} match this search and filter.</p>
  </div>
);
