import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';

type GithubPRDetailKeyAction =
  'refresh' | 'open' | 'comments' | 'checks' | 'diff' | 'approve' | 'back' | null;

type GithubPRDetailKeyboardHandlers = Record<Exclude<GithubPRDetailKeyAction, null>, () => void>;

const githubPRDetailKeyActions: Record<string, Exclude<GithubPRDetailKeyAction, null>> = {
  r: 'refresh',
  o: 'open',
  c: 'checks',
  'shift+c': 'comments',
  d: 'diff',
  a: 'approve',
  h: 'back',
  q: 'back',
  escape: 'back',
};

const getGithubPRDetailKeyAction = (name: string, shift: boolean): GithubPRDetailKeyAction =>
  githubPRDetailKeyActions[shift ? `shift+${name}` : name] ??
  githubPRDetailKeyActions[name] ??
  null;

export const useGithubPRDetailKeyboard = (handlers: GithubPRDetailKeyboardHandlers) => {
  useViewKeyboard((event) => {
    if (event.eventType !== 'press') return;

    const action = getGithubPRDetailKeyAction(event.name, event.shift);

    if (action) {
      handlers[action]();
    }
  });
};
