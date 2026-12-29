import { useDashboardPart } from '~/web/data/dashboard';

export const useMessageSides = () => {
  const sides = useDashboardPart(({ appearance }) => appearance?.messageSides).data;

  return { 'data-message-sides': sides ? '' : undefined };
};
