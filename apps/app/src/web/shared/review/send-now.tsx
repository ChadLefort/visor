import { Send } from 'lucide-react';

import type { SubmitComment } from './Comment';

export const sendNowButton = (onPress: SubmitComment) => ({
  label: 'Send now',
  icon: <Send size={15} aria-hidden="true" />,
  onPress,
});
