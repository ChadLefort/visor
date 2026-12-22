import { pullLabel } from '@visor/shared/github/pull-label';
import type { LinkChoice } from '@visor/shared/link-picker/link-choice';

export const choiceName = (choice: LinkChoice, among: readonly LinkChoice[] = []) => {
  switch (choice.kind) {
    case 'ticket':
      return choice.key;
    case 'pull':
      return pullLabel(
        choice,
        among.filter((other) => other.kind === 'pull'),
      );
    case 'todo':
    case 'event':
      return choice.item.title;
    case 'chat':
      return choice.summary;
    case 'project':
      return choice.name;
    case 'url':
      return choice.url;
  }
};
