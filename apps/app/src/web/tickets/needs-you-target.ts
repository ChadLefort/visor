import { useNavigate } from '@tanstack/react-router';
import type { NeedsYouTarget } from '@visor/shared/needs-you';

/**
 * Opens what a Needs you row is about: the issue, the pull request, the event, the to-do, the
 * server, or where to pick another model.
 */
export const useOpenTarget = (onNavigate?: () => void) => {
  const navigate = useNavigate();

  // Where the owner picks another model: the cron, the heartbeat, voice, the memory review, or the
  // default in Settings.
  const openModel = ({ view, label }: Extract<NeedsYouTarget, { kind: 'model' }>) => {
    if (view === 'cron') return navigate({ to: '/bot', search: { q: label } });

    if (view === 'heartbeat') return navigate({ to: '/bot/heartbeat' });

    if (view === 'voice') return navigate({ to: '/bot/connectors' });

    return navigate({
      to: '/settings/$section',
      params: { section: view === 'memory' ? 'memory' : 'models' },
    });
  };

  const go = (target: NeedsYouTarget) => {
    switch (target.kind) {
      case 'jira':
        return navigate({ to: '/jira/$key', params: { key: target.key } });
      case 'pull': {
        const [owner = '', repo = ''] = target.repository.split('/');

        return navigate({
          to: '/github/$owner/$repo/pull/$number',
          params: { owner, repo, number: String(target.number) },
          search: (previous) => ({ ...previous, tab: undefined }),
        });
      }
      case 'todo':
        return navigate({ to: '/todos', search: { todo: target.id } });
      case 'model':
        return openModel(target);
      case 'server':
        return navigate({ to: '/servers/$id', params: { id: target.id } });
      case 'event':
        return navigate({
          to: '/calendar',
          search: {
            date: target.day,
            ...{
              pi: { event: target.id },
              'home-assistant': { home: target.id },
              google: { google: target.id },
            }[target.source],
          },
        });
    }
  };

  return (target: NeedsYouTarget) => {
    void go(target);
    onNavigate?.();
  };
};
