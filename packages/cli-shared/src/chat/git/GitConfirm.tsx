import type { ScrollBoxRenderable } from '@opentui/core';
import { useTerminalDimensions } from '@opentui/react';
import { useHex } from '@visor/cli-shared/theme/colors';
import { actionVerb, AGENT_ASK } from '@visor/shared/git/action-words';
import { useRef } from 'react';

import { Picker } from '../palette/Picker';
import type { PickerItem } from '../palette/Picker';
import { scrollbar } from '../window/scrollbar';
import { confirmLines, confirmTitle } from './confirm-body';
import type { Asking } from './useAsking';
import type { Git } from './useGit';

const TEXT_WIDTH = 70;
const CHROME = 12;
const CANCEL = 'cancel';

const cancel = (label: string): PickerItem => ({ id: CANCEL, label, run: () => {} });

const choicesFor = (asking: Asking, { run, confirm }: Git): PickerItem[] => {
  if (asking.kind === 'failed') return [cancel('Close')];

  if (asking.kind === 'agent') {
    return [{ id: 'confirm', label: AGENT_ASK.confirm, run: confirm }, cancel('Cancel')];
  }

  const { action, preview } = asking;

  if (!preview) return [cancel('Cancel')];

  const { refused, alternatives } = preview;

  return [
    ...(refused ? [] : [{ id: 'confirm', label: actionVerb(action), run: confirm }]),
    ...alternatives.map((other) => ({
      id: other.label,
      label: other.label,
      run: () => run(other.action),
    })),
    cancel(refused && !alternatives.length ? 'Close' : 'Cancel'),
  ];
};

const startsAt = (asking: Asking) =>
  asking.kind === 'preview' &&
  asking.preview &&
  !asking.preview.refused &&
  !asking.preview.lost.length
    ? 'confirm'
    : CANCEL;

const SCROLLS: Record<string, number> = {
  'ctrl+d': 0.5,
  pagedown: 0.5,
  'ctrl+u': -0.5,
  pageup: -0.5,
};

type ConfirmProps = { git: Git; asking: Asking };

const Confirm = ({ git, asking }: ConfirmProps) => {
  const hex = useHex();
  const window = useTerminalDimensions();
  const box = useRef<ScrollBoxRenderable>(null);
  const width = Math.min(TEXT_WIDTH, window.width - 9);
  const lines = confirmLines(asking, width);
  const items = choicesFor(asking, git);
  const room = Math.max(3, window.height - CHROME - items.length);

  return (
    <Picker
      title={confirmTitle(asking)}
      about={lines.length > room ? 'Ctrl-D and Ctrl-U scroll' : undefined}
      wide
      searchable={false}
      initial={startsAt(asking)}
      empty=""
      items={items}
      onKey={(key) => {
        const by = SCROLLS[key];

        if (by !== undefined) box.current?.scrollBy(by, 'viewport');

        return by !== undefined;
      }}
    >
      <scrollbox
        ref={box}
        height={Math.min(lines.length, room)}
        flexShrink={0}
        focusable={false}
        verticalScrollbarOptions={scrollbar(hex)}
      >
        {lines.map(({ text, tone }, index) => (
          <text key={`${index} ${text}`} fg={hex[tone]} wrapMode="none">
            {text || ' '}
          </text>
        ))}
      </scrollbox>
      <box height={1} flexShrink={0} />
    </Picker>
  );
};

export const GitConfirm = ({ git }: { git: Git }) => {
  const { asking } = git;

  if (!asking) return null;

  const stage = asking.kind === 'preview' && !asking.preview ? 'checking' : 'ready';

  return <Confirm key={`${asking.kind} ${stage}`} git={git} asking={asking} />;
};
