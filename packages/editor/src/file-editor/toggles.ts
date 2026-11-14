import type { Command } from '@visor/ui/commands/registry';
import { AlignLeft, ChevronsRight, ListOrdered, Sparkles, WrapText } from 'lucide-react';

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
import { setViewPreference, type ViewPreference, viewPreference } from './view-preferences';

const toggle = (session: FileSession, preference: ViewPreference, name: string) => () => {
  const on = !viewPreference(preference);

  setViewPreference(preference, on);
  session.announce(`${name} ${on ? 'on' : 'off'}`);
};

/** How the file's shown, which LazyVim's Space u keys and the palette change. */
export const viewToggleCommands = (session: FileSession): Command[] => [
  {
    id: TOGGLE_WORD_WRAP,
    leader: 'leader.word-wrap' as const,
    label: 'Toggle word wrap',
    icon: WrapText,
    run: () => {
      const on = !wrapsIn(session.path);

      setWrapIn(session.path, on);
      session.announce(`Word wrap ${on ? 'on' : 'off'}`);
    },
  },
  {
    id: TOGGLE_RELATIVE_NUMBERS,
    leader: 'leader.relative-numbers' as const,
    label: 'Toggle relative line numbers',
    icon: ListOrdered,
    run: toggle(session, 'relativeNumbers', 'Relative line numbers'),
  },
  {
    id: TOGGLE_INDENT_GUIDES,
    leader: 'leader.indent-guides' as const,
    label: 'Toggle indent guides',
    icon: AlignLeft,
    run: toggle(session, 'indentGuides', 'Indent guides'),
  },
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
