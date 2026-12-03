import type { CouncilRun } from '@visor/shared/agents/council';
import { SegmentTab } from '@visor/ui/controls/controls';
import type { FC, ReactNode } from 'react';
import { TabList, TabPanel, Tabs } from 'react-aria-components';

type ReviewTabsProps = {
  reviews: CouncilRun['reviews'];
  children: (text: string) => ReactNode;
};

export const ReviewTabs: FC<ReviewTabsProps> = ({ reviews, children }) => {
  const [first] = reviews;

  if (reviews.length === 1 && first) return children(first.text);

  return (
    <Tabs>
      <TabList className="segmented" aria-label="Reviewers">
        {reviews.map((review) => (
          <SegmentTab key={review.number} id={String(review.number)} className="segment">
            Reviewer {review.number}
          </SegmentTab>
        ))}
      </TabList>
      {reviews.map((review) => (
        <TabPanel key={review.number} id={String(review.number)}>
          {children(review.text)}
        </TabPanel>
      ))}
    </Tabs>
  );
};
