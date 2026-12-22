import type { SlashCommand } from './slash-commands';

type Sections = {
  isClosed: (section: string) => boolean;
  close: (section: string, closed: boolean) => void;
};

const sectionList = new Intl.ListFormat('en-GB');

export const progressCommand = (
  sections: readonly string[],
  { isClosed, close }: Sections,
): SlashCommand => ({
  name: 'progress',
  argument: sections.join('|'),
  description: `Show or hide the ${sectionList.format(sections)} sections`,
  run: (name) => {
    const section = sections.find((item) => item === name.trim().toLowerCase());

    if (section) return close(section, !isClosed(section));

    const anyClosed = sections.some(isClosed);

    for (const item of sections) close(item, !anyClosed);
  },
});
