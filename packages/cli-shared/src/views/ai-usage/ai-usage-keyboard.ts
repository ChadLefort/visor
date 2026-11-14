type AiUsageKeyAction = 'refresh' | 'toggle-more' | 'back' | null;

const aiUsageKeyActions: Record<string, Exclude<AiUsageKeyAction, null>> = {
  r: 'refresh',
  m: 'toggle-more',
  h: 'back',
  q: 'back',
  escape: 'back',
};

export const getAiUsageKeyAction = (key: string, loading: boolean): AiUsageKeyAction => {
  const action = aiUsageKeyActions[key] ?? null;

  return action === 'refresh' && loading ? null : action;
};
