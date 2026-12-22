import { providerColors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import type { Section, ViewTable } from './definition';
import type { View, ViewName } from './view';

export const homeSection: Section = {
  id: 'home',
  label: 'Home',
  icon: icons.home,
  iconColor: 'primary',
  key: 'h',
  hint: 'Needs you, worktrees, usage',
  view: { name: 'main-menu' },
};

export const sharedSections = {
  chat: {
    id: 'chat',
    label: 'Chat',
    icon: icons.chat,
    iconColor: 'success',
    key: 'c',
    hint: 'Talk to Visor about this project',
    view: { name: 'chat-menu' },
  },
  github: {
    id: 'github',
    label: 'GitHub',
    icon: icons.github,
    iconColor: 'secondary',
    key: 'g',
    hint: 'PRs, reviews, Actions',
    view: { name: 'github' },
  },
  worktrees: {
    id: 'worktrees',
    label: 'Worktrees',
    icon: icons.worktree,
    iconColor: 'purple',
    key: 'w',
    hint: 'What runs where, and new ones',
    view: { name: 'worktrees' },
  },
  usage: {
    id: 'usage',
    label: 'AI usage',
    icon: icons.chart,
    iconColor: providerColors.openai,
    key: 'a',
    hint: 'Provider limits',
    view: { name: 'ai-usage' },
  },
  tools: {
    id: 'tools',
    label: 'Tools',
    icon: icons.gear,
    iconColor: 'info',
    key: 't',
    hint: 'Ports, upgrades, fresh installs, theme',
    view: { name: 'tools' },
  },
} satisfies Record<string, Section>;

export const rootView = (section: Section): View =>
  section.view ?? { name: 'section-menu', section: section.id };

export const sectionFor = (sections: Section[], views: ViewTable, view: View): Section => {
  const id = view.name === 'section-menu' ? view.section : views[view.name]?.section;

  return (
    sections.find((section) => section.id === id || section.view?.name === view.name) ??
    sections[0] ??
    homeSection
  );
};

export const viewNames = (views: ViewTable) =>
  Object.keys(views).filter((key): key is ViewName => Object.hasOwn(views, key));

// Menus and leader keys only offer views without required parameters, so a name opens one.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- ViewSpec's Offer type only lets plain views have an entry or leader, which TypeScript can't carry back to the name.
export const plainView = (name: ViewName) => ({ name }) as View;

export const sectionEntries = (views: ViewTable, section: string) =>
  viewNames(views).flatMap((name) => {
    const spec = views[name];

    return spec?.section === section && spec.entry
      ? [{ ...spec.entry, view: plainView(name) }]
      : [];
  });
