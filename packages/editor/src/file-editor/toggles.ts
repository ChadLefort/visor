import type { Command } from '@visor/ui/commands/registry';
import { AlignLeft, ChevronsRight, ListOrdered, Sparkles, WrapText } from 'lucide-react';

import { leaderCommand } from '../keys/leader-command';
import { editorSettings } from '../settings/store';
import {
  TOGGLE_BREADCRUMBS,
  TOGGLE_COPILOT,
  TOGGLE_INDENT_GUIDES,
  TOGGLE_RELATIVE_NUMBERS,
  TOGGLE_WORD_WRAP,
} from '../tab-commands';
import { setWrapIn, wrapsIn } from './per-language';
import type { FileSession } from './session';
import { setViewPreference, viewPreference } from './view-preferences';
import type { ViewPreference } from './view-preferences';

const toggle = (session: FileSession, preference: ViewPreference, name: string) => () => {
  const on = !viewPreference(preference);

  setViewPreference(preference, on);
  session.announce(`${name} ${on ? 'on' : 'off'}`);
};

export const viewToggleCommands = (session: FileSession): Command[] => [
  leaderCommand(TOGGLE_WORD_WRAP, 'leader.word-wrap', WrapText, () => {
    const on = !wrapsIn(session.path);

    setWrapIn(session.path, on);
    session.announce(`Word wrap ${on ? 'on' : 'off'}`);
  }),
  leaderCommand(
    TOGGLE_RELATIVE_NUMBERS,
    'leader.relative-numbers',
    ListOrdered,
    toggle(session, 'relativeNumbers', 'Relative line numbers'),
  ),
  leaderCommand(
    TOGGLE_INDENT_GUIDES,
    'leader.indent-guides',
    AlignLeft,
    toggle(session, 'indentGuides', 'Indent guides'),
  ),
  {
    id: TOGGLE_BREADCRUMBS,
    label: 'Toggle breadcrumbs',
    icon: ChevronsRight,
    run: toggle(session, 'breadcrumbs', 'Breadcrumbs'),
  },
  {
    id: TOGGLE_COPILOT,
    label: 'Toggle Copilot suggestions',
    icon: Sparkles,
    run: () => {
      const on = !editorSettings.getState().copilot;

      editorSettings.setState({ copilot: on });
      session.announce(`Copilot suggestions ${on ? 'on' : 'off'}`);
    },
  },
];
