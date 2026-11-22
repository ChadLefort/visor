import { useNavigate } from '@tanstack/react-router';
import type { NeedsYouItem, NeedsYouTarget } from '@visor/shared/needs-you';

import { switchInstance } from '@/web/instances/useInstances';
import { useOpenOnInstance } from '@/web/instances/useOpenOnInstance';

const MODEL_PAGES: Record<Extract<NeedsYouTarget, { kind: 'model' }>['view'], string> = {
  cron: '/bot',
  heartbeat: '/bot/heartbeat',
  voice: '/bot/connectors',
  memory: '/settings/memory',
  models: '/settings/models',
};

/**
 * The page a Needs you row opens, without the search a page here would add, for opening it on
 * another instance. A page that isn't a plain path, like a repository with a dot in its name,
 * opens that instance's home.
 */
export const targetPage = (target: NeedsYouTarget) => {
  switch (target.kind) {
    case 'jira':
      return `/jira/${target.key}`;
    case 'pull':
      return `/github/${target.repository}/pull/${target.number}`;
    case 'todo':
      return '/todos';
    case 'model':
      return MODEL_PAGES[target.view];
    case 'server':
      return `/servers/${target.id}`;
    case 'event':
      return '/calendar';
  }
};

/**
 * Opens what a Needs you row is about: the issue, the pull request, the event, the todo, the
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

/**
 * Opens a Needs you row where it lives: here, or on the linked instance that listed it, keeping the
 * name of one that didn't answer for `InstanceUnanswered`.
 */
export const useOpenNeed = (onNavigate?: () => void) => {
  const openTarget = useOpenTarget(onNavigate);
  const there = useOpenOnInstance();

  const open = ({ target, instance }: NeedsYouItem) => {
    if (!instance) return openTarget(target);

    void there.open(instance.name, () =>
      switchInstance(instance.url, targetPage(target), instance.name),
    );
  };

  return { open, opening: there.opening, unanswered: there.unanswered };
};
