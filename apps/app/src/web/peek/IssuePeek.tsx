import { useQuery } from '@tanstack/react-query';
import { JiraIcon } from '@visor/ui/marks/BrandIcons';
import type { FC } from 'react';

import { issueOptions } from '~/web/jira/queries';

import { PeekHeading, PeekRead, PeekText } from './PeekParts';

export const IssuePeek: FC<{ issueKey: string }> = ({ issueKey }) => {
  const { data, error } = useQuery(issueOptions(issueKey));

  if (!data) return <PeekRead error={error} />;

  return (
    <>
      <PeekHeading
        mark={<JiraIcon size={16} />}
        title={data.summary}
        facts={[issueKey, data.status]}
      />
      {data.description.trim() && <PeekText text={data.description} />}
    </>
  );
};
