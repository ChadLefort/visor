import { PHONE_QUERY } from './breakpoints';
import { useMediaQuery } from './media-query';

export const useIsMobile = () => useMediaQuery(PHONE_QUERY);
